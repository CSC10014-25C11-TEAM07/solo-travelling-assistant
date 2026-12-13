"""Real-world external travel services with caching and offline resilience:
1. Open-Meteo API for live weather forecasts at ANY destination (lat/lng).
2. OSRM Public API for real road routing polylines and travel-time distance matrices.
3. OpenStreetMap Nominatim & Overpass APIs for global geocoding, live POI discovery,
   and nearby essentials (hospital, pharmacy, ATM, fuel, parking).
4. Official Google Maps deep-link generators adapted to transport mode.
"""

from __future__ import annotations

import os
import re
import time
from typing import Any
from urllib.parse import quote_plus

import httpx

import upgrade_store as ustore

_WEATHER_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_DEST_WEATHER_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_ROUTE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_MATRIX_CACHE: dict[str, tuple[float, tuple[list[list[float]], list[list[int]], list[list[bool]]]]] = {}
_GEO_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_OVERPASS_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}

WEATHER_TTL_SECONDS = 1800  # 30 minutes
ROUTE_TTL_SECONDS = 3600    # 60 minutes
GEO_TTL_SECONDS = 3600
OVERPASS_TTL_SECONDS = 3600

HTTP_USER_AGENT = "SoloTravelling/3.0 (https://solotravelling.app)"


def _external_network_disabled() -> bool:
    return os.environ.get("STA_OFFLINE_EXTERNAL", "").strip().lower() in ("1", "true", "yes")


# Major departure hubs for optional road-trip origin picking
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
        "exit_tip": "Ra thẳng Điện Biên Phủ → Cầu Sài Gòn → Xa lộ Hà Nội.",
    },
    {
        "id": "HCMC-Q7", "name": "Quận 7 · Phú Mỹ Hưng / Nguyễn Văn Linh",
        "lat": 10.7308, "lng": 106.7196,
        "exit_tip": "Qua Cầu Phú Mỹ → Võ Chí Công để tránh kẹt nội thành.",
    },
    {
        "id": "HCMC-TANBINH", "name": "Tân Bình · Khu vực Sân bay TSN",
        "lat": 10.8067, "lng": 106.6584,
        "exit_tip": "Đi Phạm Văn Đồng → Quốc lộ 1K → Biên Hòa khá thông thoáng.",
    },
    {
        "id": "HCMC-GOVAP", "name": "Gò Vấp · Ngã 5 Chuồng Chó",
        "lat": 10.8278, "lng": 106.6788,
        "exit_tip": "Chạy thẳng Phạm Văn Đồng → QL1K → Biên Hòa.",
    },
    {
        "id": "HCMC-Q10", "name": "Quận 10 / Quận 3 · Ngã 6 Dân Chủ",
        "lat": 10.7755, "lng": 106.6798,
        "exit_tip": "Nên xuất phát sớm để tránh kẹt trục Điện Biên Phủ → Cầu Sài Gòn.",
    },
    {
        "id": "HCMC-Q12", "name": "Quận 12 · Ngã tư An Sương",
        "lat": 10.8442, "lng": 106.6147,
        "exit_tip": "Đi QL1A vòng ngoài qua Bình Phước → Sóng Thần → Biên Hòa.",
    },
    {
        "id": "HCMC-BINHTAN", "name": "Bình Tân · Khu vực Bến xe Miền Tây",
        "lat": 10.7405, "lng": 106.6194,
        "exit_tip": "Đi theo Đại lộ Võ Văn Kiệt → Mai Chí Thọ để ra cửa ngõ phía Đông.",
    },
    {
        "id": "BIENHOA", "name": "TP. Biên Hòa · Ngã tư Vũng Tàu",
        "lat": 10.9038, "lng": 106.8453,
        "exit_tip": "Đã vượt qua cửa ngõ TP.HCM, thuận tiện nối thẳng cao tốc hoặc QL1A.",
    },
]

CORRIDOR_CHECKPOINTS = [
    {"id": "HCMC", "name": "TP. Hồ Chí Minh", "lat": 10.7800, "lng": 106.7000, "km": 0},
    {"id": "BAOLOC", "name": "Đèo Bảo Lộc", "lat": 11.4488, "lng": 107.7022, "km": 172},
    {"id": "PRENN", "name": "Đèo Prenn · Đức Trọng", "lat": 11.8350, "lng": 108.4310, "km": 285},
    {"id": "DALAT", "name": "Trung tâm Đà Lạt", "lat": 11.9408, "lng": 108.4451, "km": 305},
]

QL20_CORRIDOR_POINTS: list[list[float]] = [
    [10.7800, 106.7000],
    [10.8480, 106.7860],
    [10.9462, 107.1436],
    [11.1585, 107.2856],
    [11.2015, 107.3592],
    [11.3914, 107.5621],
    [11.4185, 107.6194],
    [11.4488, 107.7022],
    [11.5406, 107.8124],
    [11.5842, 108.0725],
    [11.7378, 108.3745],
    [11.8820, 108.4460],
    [11.9408, 108.4451],
]

MIMOSA_DETOUR_POINTS: list[list[float]] = [
    [11.7378, 108.3745],
    [11.8580, 108.4620],
    [11.9080, 108.4720],
    [11.9360, 108.4620],
    [11.9408, 108.4451],
]


def _wmo_to_vietnamese(code: int) -> tuple[str, str]:
    if code in (0, 1):
        return "Trời quang, nắng nhẹ", "SUN"
    if code in (2, 3):
        return "Nhiều mây, mát mẻ", "PARTLY_CLOUDY"
    if code in (45, 48):
        return "Có sương mù nhẹ", "FOG"
    if code in (51, 53, 55, 61, 80):
        return "Mưa rào nhẹ", "LIGHT_RAIN"
    if code in (63, 65, 81, 82):
        return "Mưa vừa đến mưa to", "RAIN"
    if code in (95, 96, 99):
        return "Mưa dông", "STORM"
    return "Mây rải rác", "PARTLY_CLOUDY"


def _wmo_emoji(code: int) -> str:
    if code in (0, 1):
        return "☀️"
    if code in (2, 3):
        return "⛅"
    if code in (45, 48):
        return "🌫️"
    if code in (51, 53, 55, 61, 80):
        return "🌦️"
    if code in (63, 65, 81, 82):
        return "🌧️"
    if code in (95, 96, 99):
        return "⛈️"
    return "🌤️"


# ==================== GLOBAL DESTINATION WEATHER (v3) ====================


def _fallback_destination_weather(lat: float, lng: float, city_name: str, days: int = 5) -> dict[str, Any]:
    # Gentle elevation/latitude climate heuristic for offline fallback
    is_highland = (11.7 <= lat <= 12.1 and 108.2 <= lng <= 108.7) or lat >= 22.0
    tmin = 14 if is_highland else 24
    tmax = 23 if is_highland else 31
    rain = 40 if is_highland else 30
    cond = "Sáng mát mẻ, chiều có thể có mây nhẹ" if is_highland else "Nắng ấm, thuận lợi tham quan"
    from datetime import date, timedelta
    today = date.today()
    daily = [
        {
            "date": (today + timedelta(days=i)).isoformat(),
            "temp_min_c": tmin,
            "temp_max_c": tmax,
            "midday_temp_c": tmax,
            "rain_prob_pct": rain,
            "morning_rain_prob_pct": max(10, int(round(rain * 0.45))),
            "midday_rain_prob_pct": max(10, int(round(rain * 0.65))),
            "afternoon_rain_prob_pct": rain,
            "evening_rain_prob_pct": max(10, int(round(rain * 0.60))),
            "condition": cond,
            "icon_code": "PARTLY_CLOUDY",
        }
        for i in range(max(1, min(7, days)))
    ]
    return {
        "source": "ESTIMATED",
        "city_name": city_name,
        "lat": round(lat, 4),
        "lng": round(lng, 4),
        "current_temp_c": round((tmin + tmax) / 2),
        "temp_min_c": tmin,
        "temp_max_c": tmax,
        "rain_prob_pct": rain,
        "condition": cond,
        "icon_code": "PARTLY_CLOUDY",
        "has_rain_risk": rain >= 50,
        "summary": f"{city_name} {tmin}–{tmax}°C · {cond}.",
        "advisory": (
            f"Nhiệt độ về đêm khá lạnh ({tmin}°C), nên mang theo áo khoác ấm."
            if tmin <= 17
            else "Thời tiết thuận lợi cho các hoạt động tham quan ngoài trời."
        ),
        "daily": daily,
    }


def fetch_destination_weather(
    lat: float,
    lng: float,
    city_name: str = "Điểm đến",
    start_date: str | None = None,
    days: int = 5,
) -> dict[str, Any]:
    """Fetch live Open-Meteo forecast for ANY coordinates worldwide (cached 30 min)."""
    days_clamped = max(1, min(7, int(days)))
    cache_key = f"{lat:.2f},{lng:.2f}:{start_date or 'now'}:{days_clamped}"
    cached = _DEST_WEATHER_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < WEATHER_TTL_SECONDS:
        return cached[1]

    if _external_network_disabled():
        res = _fallback_destination_weather(lat, lng, city_name, days_clamped)
        _DEST_WEATHER_CACHE[cache_key] = (time.monotonic(), res)
        return res

    try:
        with httpx.Client(timeout=4.5, headers={"User-Agent": HTTP_USER_AGENT}) as client:
            resp = client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": round(lat, 4),
                    "longitude": round(lng, 4),
                    "current": "temperature_2m,weather_code",
                    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
                    "hourly": "temperature_2m,precipitation_probability",
                    "timezone": "auto",
                    "forecast_days": 7,
                },
            )
            resp.raise_for_status()
            payload = resp.json()
            daily_raw = payload.get("daily") or {}
            hourly_raw = payload.get("hourly") or {}
            dates = daily_raw.get("time") or []
            codes = daily_raw.get("weather_code") or []
            tmins = daily_raw.get("temperature_2m_min") or []
            tmaxs = daily_raw.get("temperature_2m_max") or []
            rains = daily_raw.get("precipitation_probability_max") or []

            # Aggregate hourly forecast into diurnal bands per date for weather-aware sequencing
            h_times = hourly_raw.get("time") or []
            h_rains = hourly_raw.get("precipitation_probability") or []
            h_temps = hourly_raw.get("temperature_2m") or []
            period_rains: dict[str, dict[str, list[int]]] = {}
            midday_temps_by_date: dict[str, list[float]] = {}
            for hi, ts in enumerate(h_times):
                if not isinstance(ts, str) or "T" not in ts:
                    continue
                d_str, hm_str = ts.split("T", 1)
                try:
                    hr = int(hm_str[:2])
                except ValueError:
                    continue
                if hi < len(h_rains) and h_rains[hi] is not None:
                    r_val = int(h_rains[hi])
                    bucket = period_rains.setdefault(
                        d_str, {"morning": [], "midday": [], "afternoon": [], "evening": []}
                    )
                    if 6 <= hr <= 11:
                        bucket["morning"].append(r_val)
                    elif 12 <= hr <= 14:
                        bucket["midday"].append(r_val)
                    elif 15 <= hr <= 18:
                        bucket["afternoon"].append(r_val)
                    elif 19 <= hr <= 22:
                        bucket["evening"].append(r_val)
                if 11 <= hr <= 14 and hi < len(h_temps) and h_temps[hi] is not None:
                    midday_temps_by_date.setdefault(d_str, []).append(float(h_temps[hi]))

            daily_list: list[dict[str, Any]] = []
            for i in range(min(len(dates), 7)):
                c_val = int(codes[i] if i < len(codes) and codes[i] is not None else 2)
                cond, icon_code = _wmo_to_vietnamese(c_val)
                d_iso = dates[i]
                day_max_rain = int(rains[i] if i < len(rains) and rains[i] is not None else 20)
                day_tmax = round(float(tmaxs[i] if i < len(tmaxs) and tmaxs[i] is not None else 28))
                pb = period_rains.get(d_iso) or {}
                m_temps = midday_temps_by_date.get(d_iso) or []
                daily_list.append({
                    "date": d_iso,
                    "temp_min_c": round(float(tmins[i] if i < len(tmins) and tmins[i] is not None else 20)),
                    "temp_max_c": day_tmax,
                    "midday_temp_c": round(max(m_temps)) if m_temps else day_tmax,
                    "rain_prob_pct": day_max_rain,
                    "morning_rain_prob_pct": max(pb["morning"]) if pb.get("morning") else max(10, int(round(day_max_rain * 0.5))),
                    "midday_rain_prob_pct": max(pb["midday"]) if pb.get("midday") else max(10, int(round(day_max_rain * 0.7))),
                    "afternoon_rain_prob_pct": max(pb["afternoon"]) if pb.get("afternoon") else day_max_rain,
                    "evening_rain_prob_pct": max(pb["evening"]) if pb.get("evening") else max(10, int(round(day_max_rain * 0.65))),
                    "condition": cond,
                    "icon_code": icon_code,
                })

            start_idx = 0
            if start_date and start_date in dates:
                start_idx = dates.index(start_date)
            selected_daily = daily_list[start_idx : start_idx + days_clamped] or daily_list[:days_clamped]
            primary = selected_daily[0] if selected_daily else {
                "temp_min_c": 20, "temp_max_c": 28, "rain_prob_pct": 25,
                "condition": "Mát mẻ", "icon_code": "PARTLY_CLOUDY",
            }
            cur = payload.get("current") or {}
            cur_temp = round(float(cur["temperature_2m"])) if cur.get("temperature_2m") is not None else round((primary["temp_min_c"] + primary["temp_max_c"]) / 2)
            max_rain = max((d["rain_prob_pct"] for d in selected_daily), default=primary["rain_prob_pct"])

            if max_rain >= 60:
                advisory = f"Có khả năng mưa ({max_rain}%) — nên mang ô/áo mưa và ưu tiên hoạt động trong nhà buổi chiều."
            elif primary["temp_min_c"] <= 16:
                advisory = f"Trời se lạnh về sáng sớm và tối ({primary['temp_min_c']}°C) — nên chuẩn bị áo khoác giữ ấm."
            elif primary["temp_max_c"] >= 33:
                advisory = f"Trời khá nắng nóng ({primary['temp_max_c']}°C) — mang kem chống nắng, mũ và uống đủ nước."
            else:
                advisory = "Thời tiết dễ chịu, rất thuận lợi để tham quan và di chuyển ngoài trời."

            result = {
                "source": "OPEN_METEO_LIVE",
                "city_name": city_name,
                "lat": round(lat, 4),
                "lng": round(lng, 4),
                "current_temp_c": cur_temp,
                "temp_min_c": primary["temp_min_c"],
                "temp_max_c": primary["temp_max_c"],
                "rain_prob_pct": primary["rain_prob_pct"],
                "condition": primary["condition"],
                "icon_code": primary["icon_code"],
                "has_rain_risk": max_rain >= 50,
                "summary": f"{city_name} {primary['temp_min_c']}–{primary['temp_max_c']}°C · {primary['condition']} (mưa {primary['rain_prob_pct']}%).",
                "advisory": advisory,
                "daily": selected_daily,
            }
    except Exception:
        result = _fallback_destination_weather(lat, lng, city_name, days_clamped)

    _DEST_WEATHER_CACHE[cache_key] = (time.monotonic(), result)
    return result


# ==================== OSRM ROUTING & DURATION MATRIX (v3) ====================


def _mode_duration_factor(transport_mode: str) -> float:
    m = (transport_mode or "LOCAL_ONLY").upper()
    if m == "MOTORBIKE":
        return 1.12
    if m == "CAR":
        return 1.0
    if m == "BUS":
        return 1.25
    return 1.08


def _fallback_duration_matrix(
    points: list[tuple[float, float]],
    transport_mode: str = "LOCAL_ONLY",
) -> tuple[list[list[float]], list[list[int]]]:
    import travel_store as tstore

    n = len(points)
    dist_mat = [[0.0] * n for _ in range(n)]
    dur_mat = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(n):
            if i == j:
                continue
            km, mins = tstore.estimate_travel_minutes(
                points[i][0], points[i][1], points[j][0], points[j][1], transport_mode
            )
            dist_mat[i][j] = km
            dur_mat[i][j] = mins
    return dist_mat, dur_mat


def fetch_osrm_duration_matrix(
    points: list[tuple[float, float]],
    transport_mode: str = "LOCAL_ONLY",
) -> tuple[list[list[float]], list[list[int]]]:
    distances, durations, _ = fetch_route_matrix(points, transport_mode)
    return distances, durations


def fetch_route_matrix(
    points: list[tuple[float, float]],
    transport_mode: str = "LOCAL_ONLY",
) -> tuple[list[list[float]], list[list[int]], list[list[bool]]]:
    """Return distance, duration and whether each leg was routed by OSRM."""
    n = len(points)
    routed = [[False] * n for _ in range(n)]
    if n <= 1:
        return [[0.0] * n for _ in range(n)], [[0] * n for _ in range(n)], routed

    key = f"{transport_mode}:" + "|".join(f"{lat:.4f},{lng:.4f}" for lat, lng in points)
    cached = _MATRIX_CACHE.get(key)
    if cached and (time.monotonic() - cached[0]) < ROUTE_TTL_SECONDS:
        return cached[1]

    if _external_network_disabled() or n > 25:
        res = (*_fallback_duration_matrix(points, transport_mode), routed)
        _MATRIX_CACHE[key] = (time.monotonic(), res)
        return res

    coords_param = ";".join(f"{lng:.5f},{lat:.5f}" for lat, lng in points)
    factor = _mode_duration_factor(transport_mode)
    try:
        with httpx.Client(timeout=5.0, headers={"User-Agent": HTTP_USER_AGENT}) as client:
            resp = client.get(
                f"https://router.project-osrm.org/table/v1/driving/{coords_param}",
                params={"annotations": "duration,distance"},
            )
            resp.raise_for_status()
            data = resp.json()
            raw_durs = data.get("durations")
            raw_dists = data.get("distances")
            if raw_durs and raw_dists and len(raw_durs) == n:
                dist_mat = [[0.0] * n for _ in range(n)]
                dur_mat = [[0] * n for _ in range(n)]
                for i in range(n):
                    for j in range(n):
                        if i == j:
                            continue
                        d_m = raw_dists[i][j]
                        t_s = raw_durs[i][j]
                        if d_m is None or t_s is None:
                            fb_d, fb_t = _fallback_duration_matrix([points[i], points[j]], transport_mode)
                            dist_mat[i][j] = fb_d[0][1]
                            dur_mat[i][j] = fb_t[0][1]
                        else:
                            routed[i][j] = True
                            dist_mat[i][j] = round(float(d_m) / 1000.0, 1)
                            dur_mat[i][j] = max(3, int(round((float(t_s) / 60.0) * factor)))
                res = (dist_mat, dur_mat, routed)
                _MATRIX_CACHE[key] = (time.monotonic(), res)
                return res
    except Exception:
        pass

    res = (*_fallback_duration_matrix(points, transport_mode), routed)
    _MATRIX_CACHE[key] = (time.monotonic(), res)
    return res


def fetch_osrm_route_v3(
    waypoints: list[tuple[float, float]],
    *,
    transport_mode: str = "LOCAL_ONLY",
    alternatives: bool = False,
) -> dict[str, Any]:
    """Fetch road route geometry & per-leg stats from OSRM for any destination worldwide."""
    if len(waypoints) < 2:
        return {
            "source": "NONE",
            "coordinates": [[lat, lng] for lat, lng in waypoints],
            "distance_km": 0.0,
            "duration_minutes": 0,
            "legs": [],
            "alternatives": [],
        }

    key = f"v3:{transport_mode}:{int(alternatives)}:" + "|".join(f"{lat:.4f},{lng:.4f}" for lat, lng in waypoints)
    cached = _ROUTE_CACHE.get(key)
    if cached and (time.monotonic() - cached[0]) < ROUTE_TTL_SECONDS:
        return cached[1]

    factor = _mode_duration_factor(transport_mode)
    if not _external_network_disabled():
        coords_param = ";".join(f"{lng:.5f},{lat:.5f}" for lat, lng in waypoints)
        try:
            with httpx.Client(timeout=6.0, headers={"User-Agent": HTTP_USER_AGENT}) as client:
                resp = client.get(
                    f"https://router.project-osrm.org/route/v1/driving/{coords_param}",
                    params={
                        "overview": "full",
                        "geometries": "geojson",
                        "alternatives": "true" if alternatives else "false",
                    },
                )
                resp.raise_for_status()
                routes = resp.json().get("routes") or []
                if routes:
                    primary = routes[0]
                    coords = [[pt[1], pt[0]] for pt in primary["geometry"]["coordinates"]]
                    dist_km = round(float(primary["distance"]) / 1000.0, 1)
                    dur_min = max(4, int(round((float(primary["duration"]) / 60.0) * factor)))
                    legs = [
                        {
                            "distance_km": round(float(leg.get("distance") or 0) / 1000.0, 1),
                            "duration_minutes": max(3, int(round((float(leg.get("duration") or 0) / 60.0) * factor))),
                        }
                        for leg in (primary.get("legs") or [])
                    ]
                    alts = [
                        {
                            "coordinates": [[pt[1], pt[0]] for pt in alt["geometry"]["coordinates"]],
                            "distance_km": round(float(alt["distance"]) / 1000.0, 1),
                            "duration_minutes": max(4, int(round((float(alt["duration"]) / 60.0) * factor))),
                        }
                        for alt in routes[1:3]
                    ]
                    result = {
                        "source": "OSRM_LIVE",
                        "coordinates": coords,
                        "distance_km": dist_km,
                        "duration_minutes": dur_min,
                        "legs": legs,
                        "alternatives": alts,
                    }
                    _ROUTE_CACHE[key] = (time.monotonic(), result)
                    return result
        except Exception:
            pass

    import travel_store as tstore

    total_km = 0.0
    total_min = 0
    legs_fb: list[dict[str, Any]] = []
    for (lat1, lng1), (lat2, lng2) in zip(waypoints, waypoints[1:]):
        km, mins = tstore.estimate_travel_minutes(lat1, lng1, lat2, lng2, transport_mode)
        total_km += km
        total_min += mins
        legs_fb.append({"distance_km": km, "duration_minutes": mins})

    result = {
        "source": "ESTIMATED",
        "coordinates": [[lat, lng] for lat, lng in waypoints],
        "distance_km": round(total_km, 1),
        "duration_minutes": total_min,
        "legs": legs_fb,
        "alternatives": [],
    }
    _ROUTE_CACHE[key] = (time.monotonic(), result)
    return result


# ==================== GLOBAL SEARCH & LIVE OVERPASS DISCOVERY (v3) ====================


_VN_PROVINCE_ALIASES: tuple[str, ...] = (
    "ho chi minh", "tphcm", "tp hcm", "sai gon", "ha noi", "da nang", "hai phong", "can tho",
    "bien hoa", "dong nai", "vung tau", "ba ria", "nha trang", "khanh hoa", "phan thiet",
    "binh thuan", "da lat", "lam dong", "hue", "thua thien", "hoi an", "quang nam",
    "phu quoc", "kien giang", "binh duong", "long an", "tay ninh", "tien giang", "ben tre",
    "vinh long", "an giang", "ca mau", "dak lak", "buon ma thuot", "gia lai", "pleiku",
    "quy nhon", "binh dinh", "phu yen", "tuy hoa", "ninh thuan", "phan rang", "quang ninh",
    "ha long", "sapa", "sa pa", "lao cai", "ninh binh", "thanh hoa", "nghe an", "vinh",
    "quang binh", "dong hoi",
)


def _norm_ascii(text: str) -> str:
    import unicodedata

    raw = unicodedata.normalize("NFD", (text or "").lower().replace("đ", "d"))
    return "".join(ch for ch in raw if unicodedata.category(ch) != "Mn")


def _query_mentions_explicit_locality(query: str) -> bool:
    norm = _norm_ascii(query)
    return any(alias in norm for alias in _VN_PROVINCE_ALIASES)


def _format_nominatim_row(row: dict[str, Any], fallback_name: str) -> dict[str, Any]:
    rlat = round(float(row["lat"]), 5)
    rlng = round(float(row["lon"]), 5)
    display = str(row.get("display_name") or fallback_name)
    addr = row.get("address") if isinstance(row.get("address"), dict) else {}
    house = str(addr.get("house_number") or "").strip()
    road = str(addr.get("road") or addr.get("pedestrian") or addr.get("neighbourhood") or "").strip()
    ward = str(addr.get("suburb") or addr.get("quarter") or addr.get("village") or "").strip()
    district = str(addr.get("city_district") or addr.get("county") or addr.get("town") or "").strip()
    city = str(addr.get("city") or addr.get("state") or addr.get("province") or "").strip()
    short_parts = [p for p in (" ".join(filter(None, (house, road))), ward, district or city) if p]
    name = str(row.get("name") or "").strip()
    if not name or name.isdigit():
        name = ", ".join(short_parts[:2]) if short_parts else display.split(",")[0].strip()
    elif road and road.lower() not in name.lower() and house:
        name = f"{house} {road}"
    return {
        "place_id": f"OSM-{row.get('osm_type', 'n')[:1].upper()}{row.get('osm_id', '')}",
        "name": name[:120],
        "address": display[:240],
        "city": city or district,
        "lat": rlat,
        "lng": rlng,
        "osm_type": str(row.get("type") or ""),
        "source": "OSM_NOMINATIM",
        "google_maps_url": f"https://www.google.com/maps/search/?api=1&query={rlat:.5f},{rlng:.5f}",
    }


def search_places_global(
    query: str,
    *,
    lat: float | None = None,
    lng: float | None = None,
    city: str | None = None,
    bounded: bool = False,
    country_codes: str | None = "vn",
    limit: int = 8,
) -> list[dict[str, Any]]:
    """Search real cities, addresses, hotels, or POIs via OpenStreetMap Nominatim.

    When `city` and/or `(lat, lng)` are provided and the query does not explicitly name another
    province/city, prefer results inside the selected locality first so street searches stay
    accurate to the user's chosen departure city instead of jumping to another province.
    """
    cleaned = query.strip()
    if len(cleaned) < 2:
        return []
    clean_city = (city or "").split("·")[0].strip()
    cache_key = f"glob:{country_codes}:{lat}:{lng}:{clean_city.lower()}:{int(bounded)}:{cleaned.lower()}:{limit}"
    cached = _GEO_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < GEO_TTL_SECONDS:
        return cached[1]

    if _external_network_disabled():
        return []

    def _run_nominatim(q_text: str, use_bounded: bool, box_delta: float = 0.38) -> list[dict[str, Any]]:
        params: dict[str, Any] = {
            "q": q_text,
            "format": "json",
            "addressdetails": 1,
            "limit": limit,
            "accept-language": "vi",
        }
        if country_codes:
            params["countrycodes"] = country_codes
        if lat is not None and lng is not None:
            params["viewbox"] = (
                f"{lng - box_delta:.4f},{lat + box_delta:.4f},{lng + box_delta:.4f},{lat - box_delta:.4f}"
            )
            if use_bounded:
                params["bounded"] = 1
        try:
            with httpx.Client(timeout=4.5, headers={"User-Agent": HTTP_USER_AGENT}) as client:
                resp = client.get("https://nominatim.openstreetmap.org/search", params=params)
                resp.raise_for_status()
                rows = resp.json()
                if isinstance(rows, list):
                    return [_format_nominatim_row(row, cleaned) for row in rows[:limit]]
        except Exception:
            pass
        return []

    explicit_locality = _query_mentions_explicit_locality(cleaned)
    results: list[dict[str, Any]] = []

    if clean_city and not explicit_locality:
        scoped_query = f"{cleaned}, {clean_city}"
        results = _run_nominatim(scoped_query, use_bounded=bool(lat is not None and lng is not None), box_delta=0.45)
        if not results and lat is not None and lng is not None:
            results = _run_nominatim(cleaned, use_bounded=True, box_delta=0.45)
        if not results:
            results = _run_nominatim(scoped_query, use_bounded=False)

    if not results:
        if bounded and not explicit_locality and lat is not None and lng is not None:
            results = _run_nominatim(cleaned, use_bounded=True, box_delta=0.45)
        if not results:
            results = _run_nominatim(cleaned, use_bounded=False)

    # Deduplicate and rank local matches closest to the selected city anchor when applicable
    deduped: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for item in results:
        pid = item["place_id"]
        if pid not in seen_ids:
            seen_ids.add(pid)
            deduped.append(item)

    if lat is not None and lng is not None and not explicit_locality and len(deduped) > 1:
        import travel_store as tstore

        city_norm = _norm_ascii(clean_city)
        deduped.sort(
            key=lambda it: (
                0 if (city_norm and city_norm in _norm_ascii(it.get("address", ""))) else 1,
                tstore.haversine_km(lat, lng, float(it["lat"]), float(it["lng"])),
            )
        )

    _GEO_CACHE[cache_key] = (time.monotonic(), deduped[:limit])
    return deduped[:limit]


def reverse_geocode(lat: float, lng: float) -> dict[str, Any]:
    """Resolve `(lat, lng)` into a readable Vietnamese street/ward/city label via Nominatim."""
    rlat = round(float(lat), 5)
    rlng = round(float(lng), 5)
    cache_key = f"rev:{rlat:.4f},{rlng:.4f}"
    cached = _GEO_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < GEO_TTL_SECONDS:
        return cached[1]

    fallback = {
        "name": f"Vị trí ({rlat:.4f}, {rlng:.4f})",
        "address": f"Tọa độ {rlat:.5f}, {rlng:.5f}",
        "city": "",
        "lat": rlat,
        "lng": rlng,
        "source": "COORDINATES",
    }
    if _external_network_disabled():
        return fallback

    try:
        with httpx.Client(timeout=4.5, headers={"User-Agent": HTTP_USER_AGENT}) as client:
            resp = client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={
                    "format": "json",
                    "lat": rlat,
                    "lon": rlng,
                    "zoom": 18,
                    "addressdetails": 1,
                    "accept-language": "vi",
                },
            )
            resp.raise_for_status()
            row = resp.json()
            if isinstance(row, dict) and row.get("display_name"):
                formatted = _format_nominatim_row(
                    {**row, "lat": rlat, "lon": rlng},
                    fallback["name"],
                )
                _GEO_CACHE[cache_key] = (time.monotonic(), formatted)
                return formatted
    except Exception:
        pass
    return fallback


_OVERPASS_FILTERS: dict[str, tuple[str, str]] = {
    "EV_CHARGING": ('["amenity"="charging_station"]', "UTILITY"),
    "REPAIR": ('["shop"~"^(car_repair|motorcycle_repair)$"]', "UTILITY"),
    "REST_STOP": ('["highway"~"^(rest_area|services)$"]', "EN_ROUTE_REST"),
    "STAY": ('["tourism"~"hotel|hostel|guest_house|resort|motel"]', "STAY"),
    "FOOD": ('["amenity"~"restaurant|fast_food|food_court"]', "FOOD"),
    "CAFE": ('["amenity"="cafe"]', "CAFE"),
    "SIGHTSEEING": ('["tourism"~"attraction|viewpoint|museum|gallery|theme_park"]', "SIGHTSEEING"),
    "HOSPITAL": ('["amenity"~"hospital|clinic"]', "UTILITY"),
    "PHARMACY": ('["amenity"="pharmacy"]', "UTILITY"),
    "ATM": ('["amenity"~"atm|bank"]', "UTILITY"),
    "FUEL": ('["amenity"="fuel"]', "UTILITY"),
    "PARKING": ('["amenity"="parking"]', "UTILITY"),
}

_CATEGORY_FALLBACK_IMAGE: dict[str, str] = {
    "STAY": "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80",
    "FOOD": "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=80",
    "CAFE": "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=900&q=80",
    "SIGHTSEEING": "https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=900&q=80",
    "UTILITY": "https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=900&q=80",
}


_OSM_ID_RE = re.compile(r"^OSM-([NWR])(\d+)$", re.IGNORECASE)

_OSM_TYPE_CATEGORY_MAP: dict[str, str] = {
    "restaurant": "FOOD",
    "fast_food": "FOOD",
    "food_court": "FOOD",
    "bakery": "FOOD",
    "seafood": "FOOD",
    "street_food": "FOOD",
    "cafe": "CAFE",
    "coffee_shop": "CAFE",
    "tea": "CAFE",
    "bar": "CAFE",
    "pub": "CAFE",
    "hotel": "STAY",
    "hostel": "STAY",
    "guest_house": "STAY",
    "motel": "STAY",
    "resort": "STAY",
    "apartment": "STAY",
    "chalet": "STAY",
    "camp_site": "STAY",
    "hospital": "UTILITY",
    "clinic": "UTILITY",
    "pharmacy": "UTILITY",
    "fuel": "UTILITY",
    "charging_station": "UTILITY",
    "atm": "UTILITY",
    "bank": "UTILITY",
    "parking": "UTILITY",
    "car_repair": "UTILITY",
    "motorcycle_repair": "UTILITY",
}


def default_price_range_for_category(category: str) -> tuple[int, int]:
    cat = (category or "SIGHTSEEING").upper()
    if cat == "STAY":
        return 450_000, 1_100_000
    if cat == "FOOD":
        return 50_000, 180_000
    if cat in ("CAFE", "COFFEE"):
        return 35_000, 75_000
    if cat in ("SIGHTSEEING", "EXPERIENCE", "ACTIVITY"):
        return 0, 80_000
    return 0, 0


def infer_osm_category(osm_type: str | None, category_hint: str | None = None, name: str = "") -> str:
    hint = (category_hint or "").strip().upper()
    if hint in ("STAY", "FOOD", "CAFE", "SIGHTSEEING", "EXPERIENCE", "UTILITY"):
        return hint
    if hint == "COFFEE":
        return "CAFE"
    raw_type = (osm_type or "").strip().lower()
    if raw_type in _OSM_TYPE_CATEGORY_MAP:
        return _OSM_TYPE_CATEGORY_MAP[raw_type]
    low_name = _norm_ascii(name)
    if any(k in low_name for k in ("khach san", "hotel", "homestay", "resort", "villa", "hostel")):
        return "STAY"
    if any(k in low_name for k in ("ca phe", "cafe", "coffee", "tra sua", "tiem tra")):
        return "CAFE"
    if any(k in low_name for k in ("nha hang", "quan an", "com ", "pho ", "bun ", "mi quang", "cao lau", "banh mi", "banh xeo", "hai san", "lau ", "nuong", "bbq", "bistro", "kitchen", "restaurant")):
        return "FOOD"
    return "SIGHTSEEING"


def build_nominatim_place(
    geo: dict[str, Any],
    *,
    destination_id: str = "custom",
    category_hint: str | None = None,
) -> dict[str, Any]:
    cat = infer_osm_category(geo.get("osm_type"), category_hint=category_hint, name=str(geo.get("name") or ""))
    pmin, pmax = default_price_range_for_category(cat)
    lat = float(geo["lat"])
    lng = float(geo["lng"])
    return {
        "place_id": str(geo["place_id"]),
        "destination_id": destination_id,
        "name": str(geo["name"]),
        "category": cat,
        "subcategory": cat,
        "area": "CENTER",
        "address": str(geo.get("address") or "Vị trí trên bản đồ OpenStreetMap"),
        "lat": lat,
        "lng": lng,
        "environment": "INDOOR" if cat in ("STAY", "CAFE", "FOOD", "UTILITY") else "MIXED",
        "road_difficulty": "EASY",
        "rating": 4.4,
        "price_min_vnd": pmin,
        "price_max_vnd": pmax,
        "estimated_cost_vnd": int(round((pmin + pmax) / 2)) if cat != "STAY" else 0,
        "price_level": 2 if cat in ("STAY", "FOOD") else 1,
        "interests": [cat.lower()],
        "best_time_of_day": ["MORNING", "AFTERNOON", "EVENING"],
        "visit_duration_minutes": 60 if cat in ("FOOD", "CAFE") else 75,
        "opening_hours": {"open": "07:00", "close": "21:30"},
        "highlights": ["Địa điểm thực tế từ OpenStreetMap"],
        "tips": "",
        "warnings": [],
        "image_url": _CATEGORY_FALLBACK_IMAGE.get(cat, _CATEGORY_FALLBACK_IMAGE["SIGHTSEEING"]),
        "google_maps_url": str(
            geo.get("google_maps_url")
            or f"https://www.google.com/maps/search/?api=1&query={lat:.5f},{lng:.5f}"
        ),
        "website_url": "",
        "fanpage_url": "",
        "phone": "",
        "source": str(geo.get("source") or "OSM_NOMINATIM"),
        "is_custom": False,
        "is_open_now": True,
    }


def lookup_osm_place_by_id(place_id: str, *, destination_id: str | None = None) -> dict[str, Any] | None:
    """Resolve an `OSM-N123` / `OSM-W123` / `OSM-R123` ID via Nominatim `/lookup` (cached 60 min)."""
    m = _OSM_ID_RE.fullmatch((place_id or "").strip())
    if not m:
        return None
    osm_key = f"{m.group(1).upper()}{m.group(2)}"
    cache_key = f"lookup:{osm_key}"
    cached = _GEO_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < GEO_TTL_SECONDS:
        return dict(cached[1][0]) if cached[1] else None

    if _external_network_disabled():
        return None

    try:
        with httpx.Client(timeout=4.5, headers={"User-Agent": HTTP_USER_AGENT}) as client:
            resp = client.get(
                "https://nominatim.openstreetmap.org/lookup",
                params={
                    "osm_ids": osm_key,
                    "format": "json",
                    "addressdetails": 1,
                    "accept-language": "vi",
                },
            )
            resp.raise_for_status()
            rows = resp.json()
            if isinstance(rows, list) and rows:
                formatted = _format_nominatim_row(rows[0], place_id)
                formatted["place_id"] = f"OSM-{osm_key}"
                dest_id = destination_id or "custom"
                if dest_id == "custom":
                    import travel_store as tstore

                    dest_id = tstore._infer_destination_from_coords(
                        float(formatted["lat"]), float(formatted["lng"])
                    )
                place = build_nominatim_place(formatted, destination_id=dest_id)
                _GEO_CACHE[cache_key] = (time.monotonic(), [place])
                return dict(place)
    except Exception:
        pass
    _GEO_CACHE[cache_key] = (time.monotonic(), [])
    return None


def fetch_overpass_pois(
    lat: float,
    lng: float,
    *,
    kind: str = "SIGHTSEEING",
    destination_id: str = "custom",
    radius_m: int = 5000,
    limit: int = 16,
) -> list[dict[str, Any]]:
    """Query live OpenStreetMap Overpass POIs around any coordinates (cached 60 min)."""
    norm_kind = (kind or "SIGHTSEEING").upper()
    if norm_kind == "COFFEE":
        norm_kind = "CAFE"
    osm_filter, out_cat = _OVERPASS_FILTERS.get(norm_kind, _OVERPASS_FILTERS["SIGHTSEEING"])
    cache_key = f"{norm_kind}:{lat:.3f},{lng:.3f}:{radius_m}:{limit}"
    cached = _OVERPASS_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < OVERPASS_TTL_SECONDS:
        return cached[1]

    if _external_network_disabled():
        return []

    query = (
        f"[out:json][timeout:8];"
        f"(node{osm_filter}(around:{radius_m},{lat:.5f},{lng:.5f});"
        f"way{osm_filter}(around:{radius_m},{lat:.5f},{lng:.5f}););"
        f"out center {limit * 2};"
    )
    places: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=7.0, headers={"User-Agent": HTTP_USER_AGENT}) as client:
            resp = client.post("https://overpass-api.de/api/interpreter", data={"data": query})
            resp.raise_for_status()
            elements = resp.json().get("elements") or []
            seen_names: set[str] = set()
            for el in elements:
                tags = el.get("tags") or {}
                name = str(tags.get("name") or tags.get("name:vi") or "").strip()
                if not name or name.lower() in seen_names:
                    continue
                seen_names.add(name.lower())
                plat = el.get("lat") if el.get("lat") is not None else (el.get("center") or {}).get("lat")
                plng = el.get("lon") if el.get("lon") is not None else (el.get("center") or {}).get("lon")
                if plat is None or plng is None:
                    continue
                plat_f, plng_f = round(float(plat), 5), round(float(plng), 5)
                street = tags.get("addr:street") or ""
                housenum = tags.get("addr:housenumber") or ""
                city = tags.get("addr:city") or tags.get("addr:district") or ""
                addr = ", ".join(p for p in [f"{housenum} {street}".strip(), city] if p) or "Vị trí trên bản đồ OpenStreetMap"
                dist_km = round(ustore.haversine_km(lat, lng, plat_f, plng_f), 2)
                pmin, pmax = (
                    (450_000, 1_100_000) if out_cat == "STAY"
                    else (50_000, 180_000) if out_cat == "FOOD"
                    else (35_000, 75_000) if out_cat == "CAFE"
                    else (0, 80_000) if out_cat == "SIGHTSEEING"
                    else (0, 0)
                )
                places.append({
                    "place_id": f"OSM-{el.get('type', 'n')[:1].upper()}{el.get('id')}",
                    "destination_id": destination_id,
                    "name": name,
                    "category": out_cat,
                    "area": "CENTER",
                    "address": addr,
                    "lat": plat_f,
                    "lng": plng_f,
                    "distance_km": dist_km,
                    "environment": "INDOOR" if out_cat in ("STAY", "CAFE", "FOOD", "UTILITY") else "MIXED",
                    "road_difficulty": "EASY",
                    "rating": 4.4,
                    "price_min_vnd": pmin,
                    "price_max_vnd": pmax,
                    "price_level": 2 if out_cat in ("STAY", "FOOD") else 1,
                    "interests": [out_cat.lower()],
                    "best_time_of_day": ["MORNING", "AFTERNOON", "EVENING"],
                    "visit_duration_minutes": 60 if out_cat in ("FOOD", "CAFE") else 75,
                    "opening_hours": {"open": "07:00", "close": "21:30"},
                    "highlights": [f"Địa điểm thực tế từ OpenStreetMap ({norm_kind.lower()})"],
                    "tips": "",
                    "warnings": [],
                    "image_url": _CATEGORY_FALLBACK_IMAGE.get(out_cat, _CATEGORY_FALLBACK_IMAGE["SIGHTSEEING"]),
                    "google_maps_url": f"https://www.google.com/maps/search/?api=1&query={quote_plus(name)}+{plat_f:.5f},{plng_f:.5f}",
                    "website_url": str(tags.get("website") or ""),
                    "fanpage_url": "",
                    "phone": str(tags.get("phone") or tags.get("contact:phone") or ""),
                    "source": "OPENSTREETMAP_LIVE",
                    "is_custom": False,
                    "is_open_now": True,
                })
                if len(places) >= limit:
                    break
            places.sort(key=lambda x: x.get("distance_km", 999.0))
    except Exception:
        pass

    _OVERPASS_CACHE[cache_key] = (time.monotonic(), places)
    return places


# ==================== GOOGLE MAPS DEEP-LINK BUILDERS ====================


_STOP_PREFIX_RE = re.compile(
    r"^(?:[\U00010000-\U0010ffff\u2600-\u27bf\ufe0f\s]+|"
    r"(?:Xuất phát|Về đích|Về chỗ nghỉ|Nhận phòng|Trả phòng|Nhận phòng & nghỉ ngơi|"
    r"Nghỉ trưa & nạp năng lượng|Nghỉ ngơi thư giãn|Trú mưa \d+p)\s*·\s*)+",
    re.IGNORECASE,
)


def _is_specific_street_address(address: str) -> bool:
    low = (address or "").strip().lower()
    if len(low) < 10:
        return False
    if "openstreetmap" in low or low.startswith("trung tâm ") or low.startswith("khu vực "):
        return False
    return ("," in low) or any(ch.isdigit() for ch in low) or any(
        tok in low for tok in ("đường", "phường", "quận", "huyện", "xã", "thôn", "khu phố", "ql", "đèo")
    )


def _format_gmaps_stop(stop: tuple[float, float] | dict[str, Any]) -> str:
    if isinstance(stop, dict):
        lat = float(stop["lat"])
        lng = float(stop["lng"])
        use_coords = bool(stop.get("use_coords"))
        address = str(stop.get("address") or "").strip()
        raw_name = str(stop.get("canonical_name") or stop.get("name") or stop.get("title") or "").strip()
        clean_name = _STOP_PREFIX_RE.sub("", raw_name).strip()
        if (
            not use_coords
            and clean_name
            and _is_specific_street_address(address)
            and not clean_name.lower().startswith("vị trí gps")
        ):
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


def _gmaps_travel_mode(transport_mode: str, span_km: float) -> str:
    m = (transport_mode or "LOCAL_ONLY").upper()
    if m == "MOTORBIKE":
        return "driving" if span_km > 70.0 else "two-wheeler"
    if span_km <= 1.2 and m in ("LOCAL_ONLY", "FLIGHT", "BUS", "TRAIN"):
        return "walking"
    return "driving"


def build_maps_directions_url(
    points: list[tuple[float, float]] | list[dict[str, Any]],
    transport_mode: str = "LOCAL_ONLY",
) -> str:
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

    travel_mode = _gmaps_travel_mode(transport_mode, span_km)
    url = (
        f"https://www.google.com/maps/dir/?api=1"
        f"&origin={origin}&destination={destination}&travelmode={travel_mode}"
    )
    if mids:
        url += f"&waypoints={'|'.join(mids)}"
    return url


def build_maps_single_leg_url(
    origin_lat: float,
    origin_lng: float,
    dest_stop: tuple[float, float] | dict[str, Any],
    transport_mode: str = "LOCAL_ONLY",
) -> str:
    d_lat, d_lng = _extract_lat_lng(dest_stop)
    leg_km = ustore.haversine_km(origin_lat, origin_lng, d_lat, d_lng)
    travel_mode = _gmaps_travel_mode(transport_mode, leg_km)
    origin_str = f"{origin_lat:.5f},{origin_lng:.5f}"
    dest_str = _format_gmaps_stop(dest_stop)
    return (
        f"https://www.google.com/maps/dir/?api=1"
        f"&origin={origin_str}&destination={dest_str}"
        f"&travelmode={travel_mode}&dir_action=navigate"
    )


# ==================== BACKWARD-COMPATIBLE WRAPPERS ====================


def _fallback_weather(target_date: str | None = None) -> dict[str, Any]:
    points = [
        {
            "id": "HCMC", "name": "TP. Hồ Chí Minh", "lat": 10.7800, "lng": 106.7000,
            "temp_min_c": 25, "temp_max_c": 33, "rain_prob_pct": 25,
            "condition": "Nắng ấm, chiều có mây", "icon": "⛅", "advisory": "Xuất phát sớm tránh giờ cao điểm.",
        },
        {
            "id": "BAOLOC", "name": "Đèo Bảo Lộc", "lat": 11.4488, "lng": 107.7022,
            "temp_min_c": 19, "temp_max_c": 26, "rain_prob_pct": 55,
            "condition": "Chiều dễ có mưa rào nhẹ", "icon": "🌦️", "advisory": "Chuẩn bị sẵn áo mưa nếu qua đèo buổi chiều.",
        },
        {
            "id": "PRENN", "name": "Đèo Prenn · Đức Trọng", "lat": 11.8350, "lng": 108.4310,
            "temp_min_c": 16, "temp_max_c": 24, "rain_prob_pct": 40,
            "condition": "Mát mẻ, gió nhẹ", "icon": "⛅", "advisory": "Mặc thêm áo khoác gió khi lên cao.",
        },
        {
            "id": "DALAT", "name": "Trung tâm Đà Lạt", "lat": 11.9408, "lng": 108.4451,
            "temp_min_c": 14, "temp_max_c": 23, "rain_prob_pct": 45,
            "condition": "Sáng nắng đẹp, chiều dễ mưa rào ngắn", "icon": "🌦️", "advisory": "Sáng hợp đi ngoài trời; chiều mang ô/áo mưa.",
        },
    ]
    return {
        "source": "ESTIMATED_FALLBACK",
        "target_date": target_date,
        "checkpoints": points,
        "summary": "Đà Lạt 14–23°C, sáng nắng nhẹ, chiều có khả năng mưa rào.",
        "has_rain_risk": True,
        "dalat_temp_min_c": 14,
        "dalat_rain_prob_pct": 45,
    }


def fetch_corridor_weather(target_date: str | None = None) -> dict[str, Any]:
    cache_key = target_date or "today"
    cached = _WEATHER_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < WEATHER_TTL_SECONDS:
        return cached[1]
    if _external_network_disabled():
        res = _fallback_weather(target_date)
        _WEATHER_CACHE[cache_key] = (time.monotonic(), res)
        return res

    checkpoints_out = []
    try:
        with httpx.Client(timeout=4.5, headers={"User-Agent": HTTP_USER_AGENT}) as client:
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
                cond, _ = _wmo_to_vietnamese(code)
                checkpoints_out.append({
                    "id": cp["id"],
                    "name": cp["name"],
                    "lat": cp["lat"],
                    "lng": cp["lng"],
                    "temp_min_c": tmin,
                    "temp_max_c": tmax,
                    "rain_prob_pct": rain,
                    "condition": cond,
                    "icon": _wmo_emoji(code),
                    "advisory": "Thời tiết thuận lợi." if rain < 50 else f"Khả năng mưa {rain}%, nên mang áo mưa.",
                })
        dalat_cp = next((c for c in checkpoints_out if c["id"] == "DALAT"), checkpoints_out[-1])
        max_rain = max(c["rain_prob_pct"] for c in checkpoints_out)
        result = {
            "source": "OPEN_METEO_LIVE",
            "target_date": target_date,
            "checkpoints": checkpoints_out,
            "summary": f"Đà Lạt {dalat_cp['temp_min_c']}–{dalat_cp['temp_max_c']}°C ({dalat_cp['condition']}, mưa {dalat_cp['rain_prob_pct']}%).",
            "has_rain_risk": max_rain >= 45,
            "dalat_temp_min_c": dalat_cp["temp_min_c"],
            "dalat_rain_prob_pct": dalat_cp["rain_prob_pct"],
        }
    except Exception:
        result = _fallback_weather(target_date)
    _WEATHER_CACHE[cache_key] = (time.monotonic(), result)
    return result


def fetch_osrm_route(waypoints: list[tuple[float, float]], *, alternatives: bool = False) -> dict[str, Any]:
    return fetch_osrm_route_v3(waypoints, transport_mode="MOTORBIKE", alternatives=alternatives)


def build_google_maps_dir_url(points: list[tuple[float, float]] | list[dict[str, Any]]) -> str:
    return build_maps_directions_url(points, transport_mode="MOTORBIKE")


def build_google_maps_single_leg_url(
    origin_lat: float,
    origin_lng: float,
    dest_stop: tuple[float, float] | dict[str, Any],
) -> str:
    return build_maps_single_leg_url(origin_lat, origin_lng, dest_stop, transport_mode="MOTORBIKE")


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
    cleaned = query.strip()
    hint = (area_hint or "ANY").upper()
    if len(cleaned) < 2:
        return _local_geocode_fallback(cleaned, hint)
    local_matches = _local_geocode_fallback(cleaned, hint)
    lat_bias, lng_bias = (
        (10.78, 106.70) if hint == "HCMC"
        else (11.94, 108.44) if hint == "DALAT"
        else (None, None)
    )
    remote = search_places_global(cleaned, lat=lat_bias, lng=lng_bias, country_codes="vn", limit=6)
    merged: list[dict[str, Any]] = []
    seen: set[tuple[float, float]] = set()
    for entry in [*local_matches[:3], *remote]:
        key = (round(float(entry["lat"]), 3), round(float(entry["lng"]), 3))
        if key in seen:
            continue
        seen.add(key)
        merged.append(entry)
    return merged[:6]
