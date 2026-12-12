"""Shared validation, normalization, smart-dedup, and photo checks for catalog imports.

Used by both the secured Admin Import API (places_api.py) and CLI tool (scripts/import_places.py)
so offline dry-runs and live API imports enforce identical invariants.
"""

from __future__ import annotations

from difflib import SequenceMatcher
import math
import re
from typing import Any
import unicodedata
from urllib.parse import quote_plus

VALID_CATEGORIES = ("STAY", "COFFEE", "FOOD", "SIGHTSEEING", "EN_ROUTE_REST", "UTILITY")
VALID_AREAS = (
    "HCMC",
    "EN_ROUTE",
    "DALAT_CENTER",
    "DALAT_SOUTH",
    "DALAT_TUYENLAM",
    "DALAT_NORTH",
    "DALAT_CAUDAT",
    "DALAT_TANUNG",
    "DALAT_SUBURB",
)
VALID_ENVIRONMENTS = ("INDOOR", "OUTDOOR", "MIXED")
VALID_ROAD_DIFFICULTIES = ("EASY", "MODERATE", "STEEP_PASS")
VALID_BEST_TIMES = ("MORNING", "LUNCH", "AFTERNOON", "EVENING")

CATEGORY_PREFIX = {
    "STAY": "DL-STAY",
    "COFFEE": "DL-CF",
    "FOOD": "DL-FD",
    "SIGHTSEEING": "DL-SG",
    "EN_ROUTE_REST": "EN-STOP",
    "UTILITY": "UT-IMP",
}

DEFAULT_OPENING_HOURS = {
    "STAY": ("00:00", "23:59"),
    "COFFEE": ("07:00", "21:30"),
    "FOOD": ("07:00", "21:00"),
    "SIGHTSEEING": ("07:00", "17:30"),
    "EN_ROUTE_REST": ("06:00", "21:00"),
    "UTILITY": ("06:00", "22:00"),
}

DEFAULT_DURATION_MIN = {
    "STAY": None,
    "COFFEE": 60,
    "FOOD": 50,
    "SIGHTSEEING": 90,
    "EN_ROUTE_REST": 25,
    "UTILITY": 25,
}

DEFAULT_PRICES = {
    "STAY": (400000, 800000),
    "COFFEE": (45000, 85000),
    "FOOD": (45000, 140000),
    "SIGHTSEEING": (0, 100000),
    "EN_ROUTE_REST": (25000, 70000),
    "UTILITY": (20000, 150000),
}

PHOTO_FILENAME_RE = re.compile(r"^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$")
PLACE_ID_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,31}$")
CLOCK_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

MAX_PHOTO_BYTES = 5 * 1024 * 1024
DALAT_CENTER = (11.9424, 108.4375)
HCMC_CENTER = (10.7798, 106.6990)

# Corridor bounding box covering TP.HCM -> Đồng Nai -> QL20 -> Bảo Lộc -> Di Linh -> Đức Trọng -> Đà Lạt
LAT_MIN, LAT_MAX = 10.55, 12.25
LNG_MIN, LNG_MAX = 106.45, 108.75


def norm_text(text: str) -> str:
    raw = (text or "").strip().lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", raw)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", stripped).strip()


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def validate_photo_bytes(filename: str, data: bytes) -> tuple[bool, str, str]:
    """Validate uploaded/downloaded image bytes & safe filename.

    Returns (ok, error_or_media_type, safe_filename).
    """
    clean_name = (filename or "").strip().lower()
    if not PHOTO_FILENAME_RE.fullmatch(clean_name):
        return False, f"Tên file ảnh không hợp lệ: '{filename}' (chỉ cho phép a-z, 0-9, -, _ và đuôi jpg/jpeg/png/webp).", clean_name
    if len(data) < 100:
        return False, f"Ảnh '{clean_name}' quá nhỏ hoặc rỗng ({len(data)} bytes).", clean_name
    if len(data) > MAX_PHOTO_BYTES:
        return False, f"Ảnh '{clean_name}' vượt giới hạn 5MB ({len(data)} bytes).", clean_name

    if data.startswith(b"\xff\xd8\xff"):
        return True, "image/jpeg", clean_name
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return True, "image/png", clean_name
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True, "image/webp", clean_name
    return False, f"File '{clean_name}' không phải định dạng ảnh hợp lệ (JPEG/PNG/WebP).", clean_name


def media_type_for_filename(filename: str) -> str:
    low = filename.lower()
    if low.endswith(".png"):
        return "image/png"
    if low.endswith(".webp"):
        return "image/webp"
    return "image/jpeg"


def parse_bool(value: Any, default: bool) -> bool:
    if value is None or str(value).strip() == "":
        return default
    if isinstance(value, bool):
        return value
    s = norm_text(str(value))
    if s in ("true", "1", "yes", "y", "co", "ok"):
        return True
    if s in ("false", "0", "no", "n", "khong"):
        return False
    return default


def parse_vnd(value: Any) -> int | None:
    if value is None or str(value).strip() == "":
        return None
    if isinstance(value, (int, float)):
        return int(round(value))
    s = norm_text(str(value)).replace("vnd", "").replace("đ", "").replace("d", "").strip()
    m_tr = re.fullmatch(r"(\d+(?:[.,]\d+)?)\s*(?:tr|trieu)", s)
    if m_tr:
        return int(round(float(m_tr.group(1).replace(",", ".")) * 1_000_000))
    m_k = re.fullmatch(r"(\d+(?:[.,]\d+)?)\s*(?:k|nghin|ngan)", s)
    if m_k:
        return int(round(float(m_k.group(1).replace(",", ".")) * 1_000))
    digits = re.sub(r"[.,\s]", "", s)
    if digits.isdigit():
        return int(digits)
    raise ValueError(f"Giá VNĐ không hợp lệ: '{value}'")


def parse_lat_lng(raw_lat_lng: Any, raw_lat: Any, raw_lng: Any) -> tuple[float, float]:
    lat: float | None = None
    lng: float | None = None

    if raw_lat is not None and str(raw_lat).strip() != "" and raw_lng is not None and str(raw_lng).strip() != "":
        try:
            lat = float(str(raw_lat).strip().replace(",", "."))
            lng = float(str(raw_lng).strip().replace(",", "."))
        except ValueError as exc:
            raise ValueError(f"Tọa độ lat/lng không phải số hợp lệ: ({raw_lat}, {raw_lng})") from exc
    elif raw_lat_lng is not None and str(raw_lat_lng).strip() != "":
        s = str(raw_lat_lng).strip()
        # Also support full Google Maps URL containing @lat,lng
        m_url = re.search(r"@(-?\d+\.\d+),(-?\d+\.\d+)", s)
        if m_url:
            lat = float(m_url.group(1))
            lng = float(m_url.group(2))
        else:
            parts = [p.strip() for p in re.split(r"[,;/\s]+", s) if p.strip()]
            if len(parts) != 2:
                raise ValueError(f"Cột lat_lng cần đúng 2 số dạng '11.9412, 108.4365' (nhận: '{s}')")
            try:
                lat = float(parts[0])
                lng = float(parts[1])
            except ValueError as exc:
                raise ValueError(f"Cột lat_lng không phải số hợp lệ: '{s}'") from exc

    if lat is None or lng is None:
        raise ValueError("Thiếu tọa độ (điền cột lat_lng dạng '11.9412, 108.4365' hoặc tách lat + lng).")

    if lat > 90.0 and -90.0 <= lng <= 90.0:
        raise ValueError(f"Tọa độ bị đảo ngược lat/lng (lat={lat}, lng={lng}). Hãy đảo lại đúng thứ tự vĩ độ, kinh độ.")

    if not (LAT_MIN <= lat <= LAT_MAX and LNG_MIN <= lng <= LNG_MAX):
        raise ValueError(
            f"Tọa độ ({lat:.5f}, {lng:.5f}) nằm ngoài hành lang TP.HCM – QL20 – Đà Lạt "
            f"(lat {LAT_MIN}..{LAT_MAX}, lng {LNG_MIN}..{LNG_MAX})."
        )
    return round(lat, 6), round(lng, 6)


def parse_opening_hours(raw: Any, category: str) -> dict[str, str]:
    default_open, default_close = DEFAULT_OPENING_HOURS.get(category, ("07:00", "21:00"))
    if raw is None or str(raw).strip() == "":
        return {"open": default_open, "close": default_close}
    if isinstance(raw, dict):
        op = str(raw.get("open", "")).strip()
        cl = str(raw.get("close", "")).strip()
    else:
        s = norm_text(str(raw))
        if s in ("24/7", "24/24", "24h", "ca ngay", "mo ca ngay"):
            return {"open": "00:00", "close": "23:59"}
        m = re.fullmatch(r"(\d{1,2}:\d{2})\s*[-–—~to]+\s*(\d{1,2}:\d{2})", s)
        if not m:
            raise ValueError(f"Giờ mở cửa không đúng định dạng 'HH:mm-HH:mm' (vd 07:00-21:30), nhận: '{raw}'")
        op, cl = m.group(1), m.group(2)
        if len(op) == 4:
            op = "0" + op
        if len(cl) == 4:
            cl = "0" + cl

    if not CLOCK_RE.fullmatch(op) or not CLOCK_RE.fullmatch(cl):
        raise ValueError(f"Giờ mở/đóng không hợp lệ: open='{op}', close='{cl}' (cần HH:mm 00:00–23:59).")
    return {"open": op, "close": cl}


def infer_area_from_coords(lat: float, lng: float) -> str:
    if haversine_km(lat, lng, HCMC_CENTER[0], HCMC_CENTER[1]) <= 32.0:
        return "HCMC"
    dist_dl = haversine_km(lat, lng, DALAT_CENTER[0], DALAT_CENTER[1])
    if dist_dl > 28.0:
        return "EN_ROUTE"
    if lng >= 108.525:
        return "DALAT_CAUDAT"
    if lng <= 108.375:
        return "DALAT_TANUNG"
    if lat <= 11.910:
        return "DALAT_SOUTH"
    if lat >= 11.975:
        return "DALAT_NORTH"
    if dist_dl <= 3.6:
        return "DALAT_CENTER"
    return "DALAT_SUBURB"


def _split_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    raw = str(value).strip()
    if not raw:
        return []
    return [part.strip() for part in re.split(r"[|;\n]+", raw) if part.strip()]


def _infer_environment(category: str, notes: str, name: str) -> str:
    blob = norm_text(f"{name} {notes}")
    if category == "STAY":
        return "INDOOR"
    if any(k in blob for k in ("trong nha", "indoor", "mai che", "bao tang", "am cung", "phong kin", "benh vien", "phong kham")):
        return "INDOOR"
    if any(k in blob for k in ("ngoai troi", "outdoor", "san may", "thac", "doi ", "truot co", "truot phao", "vuon hoa", "cam trai")):
        return "OUTDOOR"
    if category == "FOOD":
        return "INDOOR"
    if category == "SIGHTSEEING":
        return "OUTDOOR"
    return "MIXED"


def _infer_road_difficulty(area: str, notes: str, name: str) -> str:
    blob = norm_text(f"{name} {notes}")
    if any(k in blob for k in ("deo doc", "doc gat", "duong kho", "tay lai cung", "steep", "offroad", "deo ta nung")):
        return "STEEP_PASS"
    if any(k in blob for k in ("hem doc", "doc nhe", "hoi doc", "moderate")):
        return "MODERATE"
    if area in ("DALAT_CAUDAT", "DALAT_TANUNG"):
        return "MODERATE"
    return "EASY"


def _infer_best_times(category: str, opening_hours: dict[str, str], notes: str, name: str) -> list[str]:
    blob = norm_text(f"{name} {notes}")
    open_h = int(opening_hours["open"].split(":")[0])
    close_h = int(opening_hours["close"].split(":")[0])
    if category == "STAY":
        return ["EVENING", "MORNING"]
    if any(k in blob for k in ("san may", "binh minh")):
        return ["MORNING"]
    if open_h >= 15 or any(k in blob for k in ("lau", "nuong", "cho dem", "bbq", "acoustic", "buoi toi")):
        return ["EVENING"] if open_h >= 15 else ["AFTERNOON", "EVENING"]
    if any(k in blob for k in ("kem bo", "an vat", "hoang hon")):
        return ["AFTERNOON", "EVENING"]
    times: list[str] = []
    if open_h <= 10:
        times.append("MORNING")
    if open_h <= 12 and close_h >= 13 and category == "FOOD":
        times.append("LUNCH")
    if close_h >= 15:
        times.append("AFTERNOON")
    if close_h >= 20 and category in ("FOOD", "COFFEE"):
        times.append("EVENING")
    return times or ["MORNING", "AFTERNOON"]


def _infer_interests(category: str, name: str, notes: str) -> list[str]:
    blob = norm_text(f"{name} {notes}")
    tags: list[str] = []
    cat_default = {
        "STAY": "stay",
        "COFFEE": "coffee",
        "FOOD": "food",
        "SIGHTSEEING": "nature",
        "EN_ROUTE_REST": "corridor_stop",
        "UTILITY": "rescue",
    }
    if category in cat_default:
        tags.append(cat_default[category])
    keyword_tags = {
        "sunrise": ("san may", "binh minh"),
        "grass_slide": ("truot co", "truot phao"),
        "nature": ("rung thong", "thac", "ho ", "doi ", "vuon", "thung lung"),
        "culture": ("bao tang", "nha tho", "chua", "dinh", "kien truc", "lich su"),
        "chill": ("chill", "yen tinh", "doc sach", "view dep", "hoang hon"),
        "photo": ("check in", "song ao", "chup anh", "view"),
        "food": ("lau", "nuong", "banh can", "banh mi", "bun bo", "com nieu", "kem bo", "an vat"),
        "coffee": ("ca phe", "cafe", "coffee", "tiem tra"),
        "medical": ("benh vien", "trung tam y te", "phong kham", "cap cuu", "y te"),
        "fuel": ("cay xang", "petrolimex", "do xang"),
    }
    for tag, kws in keyword_tags.items():
        if any(k in blob for k in kws) and tag not in tags:
            tags.append(tag)
    return tags[:6]


def _extract_gmaps_place_id(url: Any) -> str | None:
    s = str(url or "").strip()
    if not s:
        return None
    m = re.search(r"query_place_id=([^&\s]+)", s)
    return m.group(1).strip() if m else None


def _norm_phone(phone: Any) -> str | None:
    digits = re.sub(r"\D+", "", str(phone or ""))
    if digits.startswith("84") and len(digits) >= 10:
        digits = "0" + digits[2:]
    return digits if len(digits) >= 9 else None


_GENERIC_NAME_TOKENS = frozenset({
    "da", "lat", "dalat", "quan", "tiem", "ca", "phe", "cafe", "coffee",
    "homestay", "hotel", "nha", "hang", "cho", "thue", "xe", "may", "vuon",
    "khu", "du", "lich", "kdl", "tram", "sac", "cay", "xang", "sua", "an",
    "bar", "pub", "cocktail", "lam", "dong", "viet", "nam", "tai", "o",
})


def find_duplicate_place(
    name: str,
    lat: float,
    lng: float,
    requested_place_id: str | None,
    existing_by_id: dict[str, dict[str, Any]],
    *,
    google_maps_url: str | None = None,
    phone: str | None = None,
) -> dict[str, Any] | None:
    """Smart duplicate detector: exact place_id, Google Maps place_id, phone+proximity, or name+proximity."""
    if requested_place_id and requested_place_id in existing_by_id:
        return existing_by_id[requested_place_id]

    target_gpid = _extract_gmaps_place_id(google_maps_url)
    target_phone = _norm_phone(phone)
    target_norm = norm_text(name)
    target_tokens = {t for t in re.findall(r"[a-z0-9]+", target_norm) if len(t) >= 2 and t not in _GENERIC_NAME_TOKENS}

    for existing in existing_by_id.values():
        if target_gpid:
            ex_gpid = _extract_gmaps_place_id(existing.get("google_maps_url"))
            if ex_gpid and ex_gpid == target_gpid:
                return existing

        dist_km = haversine_km(lat, lng, float(existing["lat"]), float(existing["lng"]))
        if dist_km > 0.5:
            continue

        ex_norm = norm_text(existing.get("name", ""))
        if not ex_norm or not target_norm:
            continue

        ratio = SequenceMatcher(None, target_norm, ex_norm).ratio()
        short_len = min(len(target_norm), len(ex_norm))
        contained = short_len >= 5 and (target_norm in ex_norm or ex_norm in target_norm)

        if dist_km <= 0.15 and (ratio >= 0.78 or contained):
            return existing

        # Reordered-name duplicate within 500m (e.g., "Memory Acoustic" vs "Acoustic Memory")
        ex_tokens = {t for t in re.findall(r"[a-z0-9]+", ex_norm) if len(t) >= 2 and t not in _GENERIC_NAME_TOKENS}
        if target_tokens and ex_tokens:
            overlap = target_tokens & ex_tokens
            union = target_tokens | ex_tokens
            jaccard = len(overlap) / len(union)
            if len(overlap) >= 2 and jaccard >= 0.78:
                return existing

        # Same phone number within 500m with moderate name similarity
        if target_phone:
            ex_phone = _norm_phone(existing.get("phone"))
            if ex_phone and ex_phone == target_phone and (ratio >= 0.50 or (target_tokens & ex_tokens)):
                return existing
    return None


def next_place_id(category: str, existing_ids: set[str], name: str = "") -> str:
    prefix = CATEGORY_PREFIX.get(category, "DL-IMP")
    if category == "UTILITY":
        n = norm_text(name)
        if any(k in n for k in ("benh vien", "y te", "phong kham")):
            prefix = "UT-MED"
        elif any(k in n for k in ("xang", "petrolimex")):
            prefix = "UT-FUEL"
        elif any(k in n for k in ("sua xe", "va vo", "honda", "yamaha")):
            prefix = "UT-FIX"
    max_num = 0
    pat = re.compile(rf"^{re.escape(prefix)}-(\d+)$")
    for pid in existing_ids:
        m = pat.match(pid)
        if m:
            max_num = max(max_num, int(m.group(1)))
    width = 3 if prefix.startswith("DL-") else 2
    candidate = f"{prefix}-{max_num + 1:0{width}d}"
    while candidate in existing_ids:
        max_num += 1
        candidate = f"{prefix}-{max_num + 1:0{width}d}"
    return candidate


def normalize_and_validate_place(
    raw: dict[str, Any],
    existing_by_id: dict[str, dict[str, Any]],
    *,
    row_label: str = "row",
) -> tuple[dict[str, Any] | None, str | None, str]:
    """Validate and normalize one incoming place row against existing catalog.

    Returns (normalized_place, error_message, action) where action in {'INSERT', 'UPDATE', 'ERROR'}.
    """
    errors: list[str] = []

    name = str(raw.get("name") or "").strip()
    if len(name) < 2:
        errors.append("Thiếu tên địa điểm (`name`).")

    category = str(raw.get("category") or "").strip().upper()
    if category not in VALID_CATEGORIES:
        errors.append(f"Loại địa điểm (`category`) không hợp lệ: '{category}'. Chỉ nhận: {', '.join(VALID_CATEGORIES)}.")

    address = str(raw.get("address") or "").strip()
    if len(address) < 4:
        errors.append("Thiếu địa chỉ (`address`).")

    lat: float | None = None
    lng: float | None = None
    try:
        lat, lng = parse_lat_lng(raw.get("lat_lng"), raw.get("lat"), raw.get("lng"))
    except ValueError as exc:
        errors.append(str(exc))

    opening_hours: dict[str, str] | None = None
    try:
        opening_hours = parse_opening_hours(raw.get("opening_hours"), category if category in VALID_CATEGORIES else "COFFEE")
    except ValueError as exc:
        errors.append(str(exc))

    price_min: int | None = None
    price_max: int | None = None
    try:
        price_min = parse_vnd(raw.get("price_min_vnd"))
        price_max = parse_vnd(raw.get("price_max_vnd"))
    except ValueError as exc:
        errors.append(str(exc))

    if price_min is not None and price_min < 0:
        errors.append("`price_min_vnd` không được âm.")
    if price_max is not None and price_max < 0:
        errors.append("`price_max_vnd` không được âm.")
    if price_min is not None and price_max is not None and price_min > price_max:
        errors.append(f"`price_min_vnd` ({price_min}) lớn hơn `price_max_vnd` ({price_max}).")

    rating_val = raw.get("rating")
    rating = 4.5
    if rating_val is not None and str(rating_val).strip() != "":
        try:
            rating = round(float(str(rating_val).strip().replace(",", ".")), 1)
            if not (1.0 <= rating <= 5.0):
                errors.append(f"`rating` phải nằm trong 1.0–5.0 (nhận: {rating}).")
        except ValueError:
            errors.append(f"`rating` không phải số hợp lệ: '{rating_val}'.")

    req_pid = str(raw.get("place_id") or "").strip().upper() or None
    if req_pid and not PLACE_ID_RE.fullmatch(req_pid):
        errors.append(f"`place_id` không hợp lệ: '{req_pid}' (dùng chữ in hoa, số, dấu -/_).")

    raw_area = str(raw.get("area") or "").strip().upper()
    if raw_area and raw_area not in VALID_AREAS:
        errors.append(f"`area` không hợp lệ: '{raw_area}'. Chọn: {', '.join(VALID_AREAS)}.")

    raw_env = str(raw.get("environment") or "").strip().upper()
    if raw_env and raw_env not in VALID_ENVIRONMENTS:
        errors.append(f"`environment` không hợp lệ: '{raw_env}'. Chọn: {', '.join(VALID_ENVIRONMENTS)}.")

    raw_road = str(raw.get("road_difficulty") or "").strip().upper()
    if raw_road and raw_road not in VALID_ROAD_DIFFICULTIES:
        errors.append(f"`road_difficulty` không hợp lệ: '{raw_road}'. Chọn: {', '.join(VALID_ROAD_DIFFICULTIES)}.")

    if errors:
        return None, f"{row_label}: " + " ".join(errors), "ERROR"

    assert lat is not None and lng is not None and opening_hours is not None

    duplicate = find_duplicate_place(
        name,
        lat,
        lng,
        req_pid,
        existing_by_id,
        google_maps_url=str(raw.get("google_maps_url") or "").strip() or None,
        phone=str(raw.get("phone") or "").strip() or None,
    )
    action = "UPDATE" if duplicate else "INSERT"
    place_id = duplicate["place_id"] if duplicate else (req_pid or next_place_id(category, set(existing_by_id.keys()), name))

    notes = str(raw.get("notes") or "").strip()
    area = raw_area or (duplicate.get("area") if duplicate else None) or infer_area_from_coords(lat, lng)
    environment = raw_env or (duplicate.get("environment") if duplicate else None) or _infer_environment(category, notes, name)
    road_difficulty = raw_road or (duplicate.get("road_difficulty") if duplicate else None) or _infer_road_difficulty(area, notes, name)

    def_min, def_max = DEFAULT_PRICES.get(category, (40000, 100000))
    if price_min is None and price_max is None:
        if duplicate:
            price_min = int(duplicate.get("price_min_vnd") or def_min)
            price_max = int(duplicate.get("price_max_vnd") or def_max)
        else:
            price_min, price_max = def_min, def_max
    elif price_min is not None and price_max is None:
        price_max = price_min
    elif price_min is None and price_max is not None:
        price_min = price_max

    raw_best = [t.upper() for t in _split_list(raw.get("best_time_of_day")) if t.upper() in VALID_BEST_TIMES]
    best_time_of_day = raw_best or (duplicate.get("best_time_of_day") if duplicate else None) or _infer_best_times(category, opening_hours, notes, name)

    raw_dur = raw.get("visit_duration_minutes")
    if category == "STAY":
        visit_duration_minutes = None
    elif raw_dur is not None and str(raw_dur).strip() != "":
        visit_duration_minutes = max(15, min(360, int(float(str(raw_dur).strip()))))
    elif duplicate and duplicate.get("visit_duration_minutes"):
        visit_duration_minutes = duplicate["visit_duration_minutes"]
    else:
        visit_duration_minutes = DEFAULT_DURATION_MIN.get(category, 60)

    raw_interests = [norm_text(x).replace(" ", "_") for x in _split_list(raw.get("interests"))]
    interests = raw_interests or (duplicate.get("interests") if duplicate else None) or _infer_interests(category, name, notes)

    raw_highlights = _split_list(raw.get("social_highlights"))
    if not raw_highlights:
        if notes:
            raw_highlights = [notes[:180]]
        elif duplicate and duplicate.get("social_highlights"):
            raw_highlights = list(duplicate["social_highlights"])
        else:
            raw_highlights = [f"Địa điểm {category.lower()} được xác minh tọa độ & giờ mở cửa tại {address}."]

    solo_tips = str(raw.get("solo_tips") or "").strip()
    if not solo_tips:
        if duplicate and duplicate.get("solo_tips"):
            solo_tips = duplicate["solo_tips"]
        elif notes:
            solo_tips = notes[:240]
        else:
            solo_tips = "Phù hợp đi xe máy một mình; kiểm tra giờ mở cửa và thời tiết trước khi xuất phát."

    raw_warnings = _split_list(raw.get("warnings"))
    if not raw_warnings and duplicate and duplicate.get("warnings"):
        raw_warnings = list(duplicate["warnings"])

    phone = str(raw.get("phone") or "").strip() or (duplicate.get("phone") if duplicate else None)
    web_or_fb = str(raw.get("website_or_fanpage") or "").strip()
    website_url = str(raw.get("website_url") or "").strip() or (duplicate.get("website_url") if duplicate else "")
    fanpage_url = str(raw.get("fanpage_url") or "").strip() or (duplicate.get("fanpage_url") if duplicate else "")
    if web_or_fb:
        if "facebook.com" in web_or_fb.lower() or "fb.com" in web_or_fb.lower():
            fanpage_url = web_or_fb
        else:
            website_url = web_or_fb

    dist_center = round(haversine_km(lat, lng, DALAT_CENTER[0], DALAT_CENTER[1]), 1)
    km_hcmc = round(haversine_km(lat, lng, HCMC_CENTER[0], HCMC_CENTER[1]) * 1.32) if area == "EN_ROUTE" else (duplicate.get("km_from_hcmc") if duplicate else None)

    maps_url = str(raw.get("google_maps_url") or "").strip()
    if not maps_url:
        q = quote_plus(f"{name}, {address}")
        maps_url = f"https://www.google.com/maps/search/?api=1&query={q}"

    image_url = str(raw.get("image_url") or "").strip()
    if not image_url:
        if duplicate and duplicate.get("image_url"):
            image_url = duplicate["image_url"]
        else:
            image_url = f"/api/v1/places/photos/{place_id.lower()}.jpg"

    raw_reviews = raw.get("review_count")
    review_count: int | None = None
    if raw_reviews is not None and str(raw_reviews).strip() != "":
        try:
            review_count = max(0, int(float(re.sub(r"[,\s]", "", str(raw_reviews).strip()))))
        except ValueError:
            review_count = None
    elif duplicate and duplicate.get("review_count") is not None:
        review_count = int(duplicate["review_count"])

    normalized: dict[str, Any] = {
        "place_id": place_id,
        "name": name,
        "category": category,
        "area": area,
        "address": address,
        "lat": lat,
        "lng": lng,
        "environment": environment,
        "road_difficulty": road_difficulty,
        "solo_friendly": parse_bool(raw.get("solo_friendly"), duplicate.get("solo_friendly", True) if duplicate else True),
        "parking_safe": parse_bool(raw.get("parking_safe"), duplicate.get("parking_safe", True) if duplicate else True),
        "rating": rating,
        "review_count": review_count,
        "price_min_vnd": int(price_min or 0),
        "price_max_vnd": int(price_max or 0),
        "interests": interests,
        "best_time_of_day": best_time_of_day,
        "visit_duration_minutes": visit_duration_minutes,
        "opening_hours": opening_hours,
        "social_highlights": raw_highlights,
        "solo_tips": solo_tips,
        "warnings": raw_warnings,
        "image_url": image_url,
        "km_from_hcmc": km_hcmc,
        "dist_to_center_km": dist_center,
        "google_maps_url": maps_url,
        "website_url": website_url,
        "fanpage_url": fanpage_url,
        "phone": phone,
        "verified_source": str(raw.get("verified_source") or "").strip() or "Manual Google Maps Verified Import",
    }
    return normalized, None, action
