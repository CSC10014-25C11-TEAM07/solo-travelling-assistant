# Solo Travelling — Workspace Guide

## Product Direction

A general-purpose, market-ready mobile travel discovery, itinerary planning, and trip companion app benchmarked against commercial travel platforms (Agoda, Traveloka, Google Maps, Wanderlog).

- **Multi-destination by architecture**: Support any destination, any transport mode (flight, car, bus, train, motorbike, local exploration), and any travel group (solo, couple, friends, family).
- **Curated-first rollout**: Đà Lạt is the first deeply curated destination with rich local verified data & photos; the system must never hardcode Đà Lạt, motorbike-only assumptions, or student-demo artifacts into core logic or UI copy. Other destinations work seamlessly via data-driven destination configs + live OSM/OSRM/Open-Meteo/Gemini services.
- **Commercial UX & logic bar**: Clean, destination-neutral consumer interface; realistic, opening-hour-valid, geographically clustered itineraries; direct user editing; zero visible academic/demo gimmicks.

## Tech Stack (Preserved)

- **Mobile**: Expo / React Native / TypeScript (`expo-router`, `expo-image`, `react-native-reanimated`, `react-native-webview` + Leaflet OSM/Esri map, `expo-location`, `expo-secure-store`).
- **Backend**: FastAPI / Python 3.10+, Pydantic v2, SQLite (built-in `sqlite3`, parameterized queries, `PRAGMA foreign_keys = ON`).
- **AI**: Google Gemini API via the official `google-genai` SDK (`GEMINI_API_KEY`, `GEMINI_MODEL` in backend `.env`).
- **External Free Services**: Open-Meteo (live weather), OSRM (road routing & travel-time matrix), OpenStreetMap Nominatim / Overpass (geocoding & live POI discovery).

## Core Capabilities

1. **Authentication & Traveler Profile**: Secure username/password auth (Argon2 + Bearer sessions) and general traveler preferences.
2. **Explore & Interactive Map**: Destination picker, global search, category/price/rating/open-now filters, map + bottom-sheet discovery, Wishlist (Saved Places), rich place details.
3. **Multi-Trip Planner (AI + Manual)**: Create and manage multiple trips, generate realistic constraint-checked multi-day itineraries or build from scratch, edit timeline directly (reorder, time/duration, swap, move day, optimize route).
4. **Smart Schedule Adjustment**: Preview-before-apply replanning for rain/weather, running late, crowd swaps, nearby essentials, and freeform AI requests.
5. **Bookings, Budget & Packing**: Stay/transport booking tracking, estimated vs actual expense tracker, destination- & weather-aware packing checklist, optional solo safety check-in.
6. **AI Travel Concierge**: General multi-destination AI travel assistant with grounded tools (place lookup, live weather, trip Q&A, expense logging, social review place extraction).

## Quick Windows Dev & Verification Commands

Backend server (from repo root):

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8002 --env-file backend/.env
```

Backend tests:

```powershell
$env:PYTHONUTF8 = '1'
.\backend\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

Mobile checks (from `mobile/`):

```powershell
npx.cmd tsc --noEmit
npm.cmd run lint
npx.cmd expo start
```
