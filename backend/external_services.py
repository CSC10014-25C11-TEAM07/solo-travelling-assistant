"""Free real-world external services with caching and offline resilience:
1. Open-Meteo API for live weather forecasts along TP.HCM -> Bao Loc -> Prenn -> Da Lat.
2. OSRM Public API for motorbike route geometry and alternative pass routing.
"""

from __future__ import annotations

import re
import time
from typing import Any
from urllib.parse import quote_plus

import httpx

import upgrade_store as ustore

_WEATHER_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_ROUTE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_GEO_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
WEATHER_TTL_SECONDS = 1800  # 30 minutes
ROUTE_TTL_SECONDS = 3600    # 60 minutes
GEO_TTL_SECONDS = 3600

# Real major departure hubs across TP.HCM with local exit-route traffic advisories
HCMC_ORIGINS: list[dict[str, Any]] = [
    {
        "id": "HCMC-THUDUC", "name": "TP. Thủ Đức · Ngã tư Thủ Đức / Làng ĐH",
        "lat": 10.8489, "lng": 106.7717,
        "exit_tip": "Thoát QL1A → Cầu Đồng Nai → Dầu Giây nhanh nhất, tiết kiệm ~30–40 phút so với nội thành.",
    },
    {
        "id": "HCMC-Q1", "name": "Quận 1 · Trung tâm TP.HCM",
        "lat": 10.7798, "lng": 106.6990,
        "exit_tip": "Đi qua Hầm Thủ Thiêm / Xa lộ Hà Nội → Cầu Đồng Nai; tránh giờ cao điểm 07:00–08:30.",
    },
    {
        "id": "HCMC-BINHTHANH", "name": "Bình Thạnh · Ngã tư Hàng Xanh",
        "lat": 10.8012, "lng": 106.7118,
        "exit_tip": "Ra thẳng Điện Biên Phủ → Cầu Sài Gòn → Xa lộ Hà Nội đi Dầu Giây.",
    },
    {
        "id": "HCMC-Q7", "name": "Quận 7 · Phú Mỹ Hưng / Nguyễn Văn Linh",
        "lat": 10.7308, "lng": 106.7196,
        "exit_tip": "Qua Cầu Phú Mỹ → Võ Chí Công → Phà Cát Lái (hoặc Mai Chí Thọ → Xa lộ Hà Nội) để né kẹt trung tâm.",
    },
    {
        "id": "HCMC-TANBINH", "name": "Tân Bình · Khu vực Sân bay TSN",
        "lat": 10.8067, "lng": 106.6584,
        "exit_tip": "Đi Phạm Văn Đồng → Quốc lộ 1K → Biên Hòa → QL1A → Ngã tư Dầu Giây cực thoáng xe máy.",
    },
    {
        "id": "HCMC-GOVAP", "name": "Gò Vấp · Ngã 5 Chuồng Chó",
        "lat": 10.8278, "lng": 106.6788,
        "exit_tip": "Chạy thẳng Phạm Văn Đồng → QL1K → Biên Hòa → Dầu Giây tránh kẹt Xa lộ Hà Nội.",
    },
    {
        "id": "HCMC-Q10", "name": "Quận 10 / Quận 3 · Ngã 6 Dân Chủ",
        "lat": 10.7755, "lng": 106.6798,
        "exit_tip": "Nên xuất phát 05:00–05:30 để thoát trục Điện Biên Phủ → Cầu Sài Gòn trước giờ đi làm.",
    },
    {
        "id": "HCMC-Q12", "name": "Quận 12 · Ngã tư An Sương",
        "lat": 10.8442, "lng": 106.6147,
        "exit_tip": "Đi Quốc lộ 1A vòng ngoài qua Bình Phước → Sóng Thần → Biên Hòa → Dầu Giây (chú ý nhiều xe container).",
    },
    {
        "id": "HCMC-BINHTAN", "name": "Bình Tân · Khu vực Bến xe Miền Tây",
        "lat": 10.7405, "lng": 106.6194,
        "exit_tip": "Nên xuất phát sớm từ 04:45–05:15 theo Đại lộ Võ Văn Kiệt → Mai Chí Thọ → Xa lộ Hà Nội.",
    },
    {
        "id": "BIENHOA", "name": "TP. Biên Hòa · Ngã tư Vũng Tàu",
        "lat": 10.9038, "lng": 106.8453,
        "exit_tip": "Đã vượt qua cửa ngõ TP.HCM! Chạy thẳng QL1A ~35km tới Ngã tư Dầu Giây rẽ trái vào QL20.",
    },
]

CORRIDOR_CHECKPOINTS = [
    {"id": "HCMC", "name": "TP. Hồ Chí Minh", "lat": 10.7800, "lng": 106.7000, "km": 0},
    {"id": "BAOLOC", "name": "Đèo Bảo Lộc", "lat": 11.4488, "lng": 107.7022, "km": 172},
    {"id": "PRENN", "name": "Đèo Prenn · Đức Trọng", "lat": 11.8350, "lng": 108.4310, "km": 285},
    {"id": "DALAT", "name": "Trung tâm Đà Lạt", "lat": 11.9408, "lng": 108.4451, "km": 305},
]

# Realistic corridor polyline waypoints for fallback when offline
QL20_CORRIDOR_POINTS: list[list[float]] = [
    [10.7800, 106.7000],  # Bưu điện TP.HCM
    [10.8480, 106.7860],  # Thủ Đức
    [10.9462, 107.1436],  # Dầu Giây
    [11.1585, 107.2856],  # La Ngà
    [11.2015, 107.3592],  # Định Quán
    [11.3914, 107.5621],  # Madagui
    [11.4185, 107.6194],  # Chân Đèo Bảo Lộc
    [11.4488, 107.7022],  # Đỉnh Đèo Bảo Lộc
    [11.5406, 107.8124],  # TP. Bảo Lộc
    [11.5842, 108.0725],  # Di Linh
    [11.7378, 108.3745],  # Đức Trọng
    [11.8820, 108.4460],  # Đèo Prenn
    [11.9408, 108.4451],  # Đà Lạt
]

# Alternative Mimosa Pass detour near Da Lat (used when Prenn has traffic/incident)
MIMOSA_DETOUR_POINTS: list[list[float]] = [
    [11.7378, 108.3745],  # Đức Trọng
    [11.8580, 108.4620],  # Chân Đèo Mimosa
    [11.9080, 108.4720],  # Giữa Đèo Mimosa
    [11.9360, 108.4620],  # Khe Sanh / Hoàng Hoa Thám
    [11.9408, 108.4451],  # Trung tâm Đà Lạt
]


def _wmo_to_vietnamese(code: int) -> tuple[str, str]:
    """Return (label, icon) for Open-Meteo WMO weather interpretation code."""
    if code in (0, 1):
        return "Trời quang, nắng nhẹ", "☀️"
    if code in (2, 3):
        return "Nhiều mây, mát mẻ", "⛅"
    if code in (45, 48):
        return "Có sương mù trên đèo", "🌫️"
    if code in (51, 53, 55, 61, 80):
        return "Mưa rào nhẹ", "🌦️"
    if code in (63, 65, 81, 82):
        return "Mưa vừa đến mưa to", "🌧️"
    if code in (95, 96, 99):
        return "Mưa dông nguy hiểm", "⛈️"
    return "Mây rải rác", "🌤️"


def _fallback_weather(target_date: str | None = None) -> dict[str, Any]:
    points = [
        {
            "id": "HCMC", "name": "TP. Hồ Chí Minh", "lat": 10.7800, "lng": 106.7000,
            "temp_min_c": 25, "temp_max_c": 33, "rain_prob_pct": 25,
            "condition": "Nắng ấm, chiều có mây", "icon": "⛅", "advisory": "Xuất phát sớm trước 06:00 để mát và tránh kẹt xe.",
        },
        {
            "id": "BAOLOC", "name": "Đèo Bảo Lộc", "lat": 11.4488, "lng": 107.7022,
            "temp_min_c": 19, "temp_max_c": 26, "rain_prob_pct": 55,
            "condition": "Chiều dễ có mưa rào & sương nhẹ", "icon": "🌦️", "advisory": "Qua đèo trước 14:30 và chuẩn bị sẵn áo mưa bộ ở Madagui.",
        },
        {
            "id": "PRENN", "name": "Đèo Prenn · Đức Trọng", "lat": 11.8350, "lng": 108.4310,
            "temp_min_c": 16, "temp_max_c": 24, "rain_prob_pct": 40,
            "condition": "Mát mẻ, gió nhẹ", "icon": "⛅", "advisory": "Mặc thêm áo khoác gió tại Đức Trọng trước khi leo đèo.",
        },
        {
            "id": "DALAT", "name": "Trung tâm Đà Lạt", "lat": 11.9408, "lng": 108.4451,
            "temp_min_c": 14, "temp_max_c": 23, "rain_prob_pct": 45,
            "condition": "Sáng nắng đẹp, chiều dễ mưa rào ngắn", "icon": "🌦️", "advisory": "Sáng hợp đi ngoài trời/săn mây; chiều mang áo mưa & ưu tiên cafe trong nhà.",
        },
    ]
    return {
        "source": "ESTIMATED_FALLBACK",
        "target_date": target_date,
        "checkpoints": points,
        "summary": "Sáng nắng đẹp dọc tuyến; Đèo Bảo Lộc & Đà Lạt chiều có ~45–55% khả năng mưa rào, đêm Đà Lạt lạnh 14°C.",
        "has_rain_risk": True,
        "dalat_temp_min_c": 14,
        "dalat_rain_prob_pct": 45,
    }


def fetch_corridor_weather(target_date: str | None = None) -> dict[str, Any]:
    cache_key = target_date or "today"
    cached = _WEATHER_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < WEATHER_TTL_SECONDS:
        return cached[1]

    checkpoints_out = []
    try:
        with httpx.Client(timeout=4.5) as client:
            for cp in CORRIDOR_CHECKPOINTS:
                resp = client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    params={
                        "latitude": cp["lat"],
                        "longitude": cp["lng"],
                        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
                        "timezone": "Asia/Ho_Chi_Minh",
                        "forecast_days": 7,
                    },
                )
                resp.raise_for_status()
                daily = resp.json().get("daily", {})
                dates = daily.get("time", [])
                idx = dates.index(target_date) if (target_date and target_date in dates) else 0
                code = int((daily.get("weather_code") or [2])[idx])
                tmin = round(float((daily.get("temperature_2m_min") or [16])[idx]))
                tmax = round(float((daily.get("temperature_2m_max") or [25])[idx]))
                rain = int((daily.get("precipitation_probability_max") or [30])[idx] or 0)
                cond, icon = _wmo_to_vietnamese(code)

                if rain >= 60:
                    advisory = f"Nguy cơ mưa cao ({rain}%) — mang áo mưa bộ, giảm tốc trên đoạn cua dốc."
                elif cp["id"] == "DALAT" and tmin <= 16:
                    advisory = f"Đêm và sáng sớm se lạnh ({tmin}°C) — cần áo khoác giữ nhiệt & găng tay."
                elif cp["id"] in ("BAOLOC", "PRENN"):
                    advisory = "Thời tiết khá thuận lợi qua đèo; nên đi khung giờ sáng/đầu chiều."
                else:
                    advisory = "Thời tiết thuận lợi cho hành trình xe máy."

                checkpoints_out.append({
                    "id": cp["id"],
                    "name": cp["name"],
                    "lat": cp["lat"],
                    "lng": cp["lng"],
                    "temp_min_c": tmin,
                    "temp_max_c": tmax,
                    "rain_prob_pct": rain,
                    "condition": cond,
                    "icon": icon,
                    "advisory": advisory,
                })

        dalat_cp = next((c for c in checkpoints_out if c["id"] == "DALAT"), checkpoints_out[-1])
        baoloc_cp = next((c for c in checkpoints_out if c["id"] == "BAOLOC"), checkpoints_out[1])
        max_rain = max(c["rain_prob_pct"] for c in checkpoints_out)
        summary = (
            f"Đà Lạt {dalat_cp['temp_min_c']}–{dalat_cp['temp_max_c']}°C ({dalat_cp['condition']}, mưa {dalat_cp['rain_prob_pct']}%); "
            f"Đèo Bảo Lộc mưa {baoloc_cp['rain_prob_pct']}%."
        )
        result = {
            "source": "OPEN_METEO_LIVE",
            "target_date": target_date,
            "checkpoints": checkpoints_out,
            "summary": summary,
            "has_rain_risk": max_rain >= 45,
            "dalat_temp_min_c": dalat_cp["temp_min_c"],
            "dalat_rain_prob_pct": dalat_cp["rain_prob_pct"],
        }
    except Exception:
        result = _fallback_weather(target_date)

    _WEATHER_CACHE[cache_key] = (time.monotonic(), result)
    return result


def fetch_osrm_route(
    waypoints: list[tuple[float, float]],
    *,
    alternatives: bool = False,
) -> dict[str, Any]:
    """Fetch driving route polyline from public OSRM server with smooth fallback."""
    if len(waypoints) < 2:
        return {"source": "NONE", "coordinates": [[lat, lng] for lat, lng in waypoints], "distance_km": 0.0, "duration_minutes": 0, "alternatives": []}

    key = "|".join(f"{lat:.4f},{lng:.4f}" for lat, lng in waypoints) + f":{int(alternatives)}"
    cached = _ROUTE_CACHE.get(key)
    if cached and (time.monotonic() - cached[0]) < ROUTE_TTL_SECONDS:
        return cached[1]

    coords_param = ";".join(f"{lng:.5f},{lat:.5f}" for lat, lng in waypoints)
    try:
        with httpx.Client(timeout=6.0) as client:
            resp = client.get(
                f"https://router.project-osrm.org/route/v1/driving/{coords_param}",
                params={
                    "overview": "full",
                    "geometries": "geojson",
                    "alternatives": "true" if alternatives else "false",
                },
            )
            resp.raise_for_status()
            data = resp.json()
            routes = data.get("routes") or []
            if routes:
                primary = routes[0]
                primary_coords = [[pt[1], pt[0]] for pt in primary["geometry"]["coordinates"]]
                dist_km = round(primary["distance"] / 1000.0, 1)
                # Motorbike mountain factor: ~1.18x car OSRM estimate
                dur_min = max(5, int(round((primary["duration"] / 60.0) * 1.18)))
                alts = []
                for alt in routes[1:3]:
                    alts.append({
                        "coordinates": [[pt[1], pt[0]] for pt in alt["geometry"]["coordinates"]],
                        "distance_km": round(alt["distance"] / 1000.0, 1),
                        "duration_minutes": max(5, int(round((alt["duration"] / 60.0) * 1.18))),
                    })
                result = {
                    "source": "OSRM_LIVE",
                    "coordinates": primary_coords,
                    "distance_km": dist_km,
                    "duration_minutes": dur_min,
                    "alternatives": alts,
                }
                _ROUTE_CACHE[key] = (time.monotonic(), result)
                return result
    except Exception:
        pass

    # Fallback: straight segments (or real QL20 waypoints if long corridor)
    total_km = 0.0
    total_min = 0
    for (lat1, lng1), (lat2, lng2) in zip(waypoints, waypoints[1:]):
        total_km += ustore.haversine_km(lat1, lng1, lat2, lng2) * 1.32
        total_min += ustore.estimate_motorbike_minutes(lat1, lng1, lat2, lng2)

    coords = [[lat, lng] for lat, lng in waypoints]
    if total_km > 180:
        # Use smooth QL20 corridor backbone anchored to actual origin & destination
        going_up = waypoints[-1][0] > waypoints[0][0]
        backbone = list(QL20_CORRIDOR_POINTS) if going_up else list(reversed(QL20_CORRIDOR_POINTS))
        coords = [[waypoints[0][0], waypoints[0][1]], *backbone[1:-1], [waypoints[-1][0], waypoints[-1][1]]]

    result = {
        "source": "ESTIMATED_FALLBACK",
        "coordinates": coords,
        "distance_km": round(total_km, 1),
        "duration_minutes": total_min,
        "alternatives": [],
    }
    _ROUTE_CACHE[key] = (time.monotonic(), result)
    return result


_STOP_PREFIX_RE = re.compile(
    r"^(?:[\U00010000-\U0010ffff\u2600-\u27bf\ufe0f\s]+|"
    r"(?:Xuất phát|Về đích|Về chỗ nghỉ|Nhận phòng & nghỉ ngơi|Nghỉ trưa & nạp năng lượng|"
    r"Nghỉ ngơi thư giãn|Trú mưa \d+p|Safety-First · [^·]+|Nghỉ chờ thông đường \d+p)\s*·\s*)+",
    re.IGNORECASE,
)


def _format_gmaps_stop(stop: tuple[float, float] | dict[str, Any]) -> str:
    """Format a route stop cleanly for Google Maps directions URL.

    Uses verified 'Name, Address' for real named venues so Google Maps does not
    reverse-geocode raw coordinates into unrelated nearby buildings (e.g. Viettel offices),
    while keeping precise 'lat,lng' for custom GPS / hub origins and highway pass waypoints.
    """
    if isinstance(stop, dict):
        lat = float(stop["lat"])
        lng = float(stop["lng"])
        use_coords = bool(stop.get("use_coords"))
        address = str(stop.get("address") or "").strip()
        raw_name = str(stop.get("canonical_name") or stop.get("name") or "").strip()
        clean_name = _STOP_PREFIX_RE.sub("", raw_name).strip()
        if not use_coords and clean_name and address and not clean_name.lower().startswith("vị trí gps"):
            return quote_plus(f"{clean_name}, {address}")
        return f"{lat:.5f},{lng:.5f}"
    return f"{float(stop[0]):.5f},{float(stop[1]):.5f}"


def _extract_lat_lng(pt: tuple[float, float] | dict[str, Any]) -> tuple[float, float]:
    if isinstance(pt, dict):
        return float(pt["lat"]), float(pt["lng"])
    return float(pt[0]), float(pt[1])


def _total_span_km(points: list[tuple[float, float]] | list[dict[str, Any]]) -> float:
    if len(points) < 2:
        return 0.0
    total = 0.0
    for a, b in zip(points, points[1:]):
        la, lga = _extract_lat_lng(a)
        lb, lgb = _extract_lat_lng(b)
        total += ustore.haversine_km(la, lga, lb, lgb)
    return total


def build_google_maps_dir_url(points: list[tuple[float, float]] | list[dict[str, Any]]) -> str:
    """Build a reliable official Google Maps directions URL.

    Google Maps rejects `travelmode=two-wheeler` on long inter-provincial multi-waypoint routes
    across TP.HCM -> Dong Nai -> Lam Dong ("ngoài phạm vi chỉ đường xe mô tô hai bánh").
    Therefore:
      - Local Da Lat routes (<= 70 km span): use `travelmode=two-wheeler`.
      - Long inter-province corridor routes (> 70 km span): use `travelmode=driving` anchored on QL20 stops.
    """
    if not points:
        return "https://www.google.com/maps"

    span_km = _total_span_km(points)
    formatted: list[str] = []
    for pt in points:
        token = _format_gmaps_stop(pt)
        if not formatted or formatted[-1] != token:
            formatted.append(token)

    if len(formatted) == 1:
        return f"https://www.google.com/maps/search/?api=1&query={formatted[0]}"

    origin = formatted[0]
    destination = formatted[-1]
    mids = formatted[1:-1]
    if len(mids) > 9:
        step = (len(mids) - 1) / 8.0
        mids = [mids[round(i * step)] for i in range(9)]

    travel_mode = "driving" if span_km > 70.0 else "two-wheeler"
    url = (
        f"https://www.google.com/maps/dir/?api=1"
        f"&origin={origin}&destination={destination}&travelmode={travel_mode}"
    )
    if mids:
        wp_str = "|".join(mids)
        url += f"&waypoints={wp_str}"
    return url


def build_google_maps_single_leg_url(
    origin_lat: float,
    origin_lng: float,
    dest_stop: tuple[float, float] | dict[str, Any],
) -> str:
    """Build a 2-point turn-by-turn Google Maps navigation link from rider's current position to one stop."""
    d_lat, d_lng = _extract_lat_lng(dest_stop)
    leg_km = ustore.haversine_km(origin_lat, origin_lng, d_lat, d_lng)
    travel_mode = "driving" if leg_km > 45.0 else "two-wheeler"
    origin_str = f"{origin_lat:.5f},{origin_lng:.5f}"
    dest_str = _format_gmaps_stop(dest_stop)
    return (
        f"https://www.google.com/maps/dir/?api=1"
        f"&origin={origin_str}&destination={dest_str}"
        f"&travelmode={travel_mode}&dir_action=navigate"
    )


def _local_geocode_fallback(query: str, area_hint: str) -> list[dict[str, Any]]:
    q = query.strip().lower()
    matches: list[dict[str, Any]] = []
    if area_hint in ("HCMC", "ANY"):
        for hub in HCMC_ORIGINS:
            hay = f"{hub['name']} {hub['exit_tip']}".lower()
            if not q or q in hay:
                matches.append({
                    "name": hub["name"],
                    "address": f"{hub['name']}, TP. Hồ Chí Minh",
                    "lat": hub["lat"],
                    "lng": hub["lng"],
                    "exit_tip": hub["exit_tip"],
                    "source": "CURATED_HUB",
                    "google_maps_url": f"https://www.google.com/maps/search/?api=1&query={hub['lat']:.5f},{hub['lng']:.5f}",
                })
    if area_hint in ("DALAT", "ANY"):
        for item in ustore.load_rich_catalog():
            hay = f"{item['name']} {item.get('address', '')}".lower()
            if q and q in hay:
                matches.append({
                    "name": item["name"],
                    "address": item.get("address") or "Đà Lạt, Lâm Đồng",
                    "lat": item["lat"],
                    "lng": item["lng"],
                    "place_id": item["place_id"],
                    "category": item["category"],
                    "source": "CATALOG_VERIFIED",
                    "google_maps_url": item.get("google_maps_url") or f"https://www.google.com/maps/search/?api=1&query={item['lat']:.5f},{item['lng']:.5f}",
                })
    return matches[:6]


def geocode_vietnam_place(query: str, area_hint: str = "ANY") -> list[dict[str, Any]]:
    """Search real Vietnamese addresses/POIs via OpenStreetMap Nominatim with local curated fallback."""
    cleaned = query.strip()
    hint = (area_hint or "ANY").upper()
    if len(cleaned) < 2:
        return _local_geocode_fallback(cleaned, hint)

    cache_key = f"{hint}:{cleaned.lower()}"
    cached = _GEO_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < GEO_TTL_SECONDS:
        return cached[1]

    local_matches = _local_geocode_fallback(cleaned, hint)
    search_q = cleaned
    params: dict[str, Any] = {
        "q": search_q,
        "format": "json",
        "addressdetails": 1,
        "countrycodes": "vn",
        "limit": 6,
        "accept-language": "vi",
    }
    if hint == "HCMC":
        if "hồ chí minh" not in cleaned.lower() and "hcm" not in cleaned.lower() and "biên hòa" not in cleaned.lower():
            params["q"] = f"{cleaned}, Thành phố Hồ Chí Minh"
        params["viewbox"] = "106.35,11.16,107.05,10.37"
    elif hint == "DALAT":
        if "đà lạt" not in cleaned.lower() and "lâm đồng" not in cleaned.lower():
            params["q"] = f"{cleaned}, Đà Lạt, Lâm Đồng"
        params["viewbox"] = "108.28,12.08,108.62,11.80"
        params["bounded"] = 1

    remote_matches: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=4.5, headers={"User-Agent": "SoloTravellingAssistant/2.0 (student-project)"}) as client:
            resp = client.get("https://nominatim.openstreetmap.org/search", params=params)
            resp.raise_for_status()
            rows = resp.json()
            if isinstance(rows, list):
                for row in rows[:6]:
                    lat = float(row["lat"])
                    lng = float(row["lon"])
                    display = str(row.get("display_name") or cleaned)
                    short_name = str(row.get("name") or display.split(",")[0]).strip()
                    remote_matches.append({
                        "name": short_name,
                        "address": display,
                        "lat": round(lat, 5),
                        "lng": round(lng, 5),
                        "source": "OSM_NOMINATIM",
                        "google_maps_url": f"https://www.google.com/maps/search/?api=1&query={lat:.5f},{lng:.5f}",
                    })
    except Exception:
        pass

    # Merge unique results (catalog/curated first if exact match, then Nominatim real addresses)
    merged: list[dict[str, Any]] = []
    seen_coords: set[tuple[float, float]] = set()
    for entry in [*local_matches[:3], *remote_matches]:
        coord_key = (round(float(entry["lat"]), 3), round(float(entry["lng"]), 3))
        if coord_key in seen_coords:
            continue
        seen_coords.add(coord_key)
        merged.append(entry)
    result = merged[:6]
    _GEO_CACHE[cache_key] = (time.monotonic(), result)
    return result
