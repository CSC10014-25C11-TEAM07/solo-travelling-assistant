# Solo Travelling Assistant — CSC10014 AI Virtual Assistant Design & Verification

> **Course**: CSC10014 – Computational Thinking (VNUHCM – University of Science, fit@hcmus)
> **Domain**: Solo motorbike trip assistant for **TP.HCM ⇄ Đà Lạt** (QL20 corridor + Đà Lạt city/suburbs, 2–5 days)
> **Core Principle**: *"A chatbot talks. An assistant gets work done."*

---

## 1. Assistance Ladder Placement

| Level | Capability Implemented in Solo Travelling Assistant |
|---|---|
| **Answer** | Natural-language Q&A backed by Hybrid RAG with citations across 108 verified places + 11 motorbike/pass safety KB docs + live Open-Meteo weather. |
| **Remind** | Solo Safety Check-in Timer with GPS share link for emergency contacts; rider fatigue & night-pass alerts; checklist reminders. |
| **Draft** | Origin-aware, circadian-validated, budget-compliant multi-day itinerary drafts (`POST /api/v2/plans/generate`); social review extraction (`POST /api/v1/ai/import-social`). |
| **Act (User Approves)** | 1-Tap ADAPT (`RAIN`, `FATIGUE`, `TRAFFIC_INCIDENT`, `VEHICLE_FUEL`, `MEDICAL_SOS`, `CUSTOM_AI`) previews verified diffs first and only mutates SQLite atomically after explicit user `ACCEPT`, preserving all `DONE` activities; in-chat expense logging (`"vừa đổ xăng 70k"`). |
| **Orchestrate** | Unified pipeline combining Rider Profile memory, live weather, OSRM road geometry, atomic stop check-in sync (`POST /api/v2/tracking/{id}/checkin`), and real-time budget vs actual tracking. |

---

## 2. Decomposition: 10 Use Cases & Explicit Non-Goals

### Core Use Cases (Verb + Noun)
1. **Manage Rider Profile & AI Memory** — Capture motorbike type (`SCOOTER`/`UNDERBONE`/`MANUAL_CLUTCH`), pass experience, max continuous riding time, budget tier, and emergency SOS contact via form or chat.
2. **Search Verified Places & Knowledge (RAG + Citations)** — Query 108 verified places (stays, cafes, food, attractions including grass-sliding/dry-tubing, QL20 rest stops, fuel/repair, 24/7 hospitals) and 11 domain safety guides with explicit citations.
3. **Generate Origin-Aware & Circadian-Valid Itinerary Draft** — Build 2–5 day plans adapting Day 1 QL20 rest stops to the rider's actual origin (Q1/Q7 vs Thủ Đức vs Biên Hòa), enforcing realistic meal/rest windows (midday rest ≥ 11:30, afternoon snacks ≥ 14:00, evening dinners ≥ 17:30) and numeric VND budget compliance.
4. **Edit & Optimize Draft Itinerary** — Swap/add/remove stops, change stay, run 1-tap `AUTO_OPTIMIZE` to resolve over-budget, opposite-zone (Cầu Đất vs Tà Nung), or steep-pass warnings.
5. **Confirm & Track Live Journey (Atomic Check-in Sync)** — Confirm draft to `CURRENT`; check in stops (`POST /api/v2/tracking/{id}/checkin`) atomically marking preceding `TRAVEL` legs `DONE` and syncing rider GPS for Live Map & ADAPT; open safe per-leg or full-day Google Maps navigation.
6. **Propose & Apply 1-Tap ADAPT Replanning (Human-in-the-Loop)** — Handle rain, fatigue, mountain-pass traffic (Prenn → Mimosa detour), fuel/vehicle repair, medical SOS, and free-text custom requests with opening-hour, radius, directional-ahead, and `DONE`-preservation checks.
7. **Handle Medical & Roadside Emergencies (Safety-First Handoff)** — Surface 115/113/114 hotlines, rider SOS contact, and nearest verified 24/7 hospital (`UT-MED-01..06`) with explicit non-diagnosis medical disclaimer.
8. **Log & Analyze Trip Expenses & Journal** — Record expenses directly in chat or in the Budget Dashboard (optional journal note, category breakdown, delete entry, remaining VND progress bar).
9. **Extract Place from Social Media Review** — Parse pasted Facebook/Threads/TikTok reviews into structured custom places with estimated price, road difficulty, and indoor/outdoor tags.
10. **Inspect Live Weather & Corridor Safety Advisory** — Fetch live Open-Meteo forecasts for TP.HCM, Bảo Lộc Pass, and Đà Lạt paired with grounded riding advisories.

### Explicit Non-Goals (Honest Abstention Boundary)
- **No automated booking or payments** (does not reserve hotels, buy tickets, or process cards).
- **No destinations outside TP.HCM ⇄ Đà Lạt** (politely abstains for Phú Quốc, Hà Nội, Nhật Bản, etc. instead of fabricating recommendations).
- **No medical diagnosis or prescription** (immediately hands off to 115 and verified 24/7 hospitals).
- **No silent mutation of itinerary or `DONE` activities** (every schedule change requires user approval and atomic SQLite transaction).
- **No LLM-invented IDs, prices, distances, or opening hours** (*"Numbers come from code, not the LLM"*).

---

## 3. Reference Architecture

```mermaid
flowchart TD
    U["User (Expo Mobile / Web UI)"] --> API["FastAPI Modular Monolith (/api/v1 & /api/v2)"]
    API --> G["Guardrails Layer (Injection, SOS 115, Scope, Grounding)"]
    G --> R["Explicit Intent Router (11 Intents)"]

    R --> DET["Deterministic Rules & Tools (VND Math, Circadian Scheduler, Check-in, Expenses)"]
    R --> RAG["Hybrid RAG Retriever (108 Verified Places + 11 KB Docs -> Citations)"]
    R --> EXT["External APIs (Open-Meteo Weather, OSRM Full Geometry, Google Maps Deep Links)"]
    R --> LLM["Gemini Interactions API (google-genai >= 3.5.0 Structured JSON Cascade)"]
    R --> HITL["Human-in-the-Loop Approval (ADAPT Preview -> Atomic SQLite Accept)"]

    DET --> DB[("SQLite Store (WAL, FK ON, Atomic Transactions)")]
    HITL --> DB
    RAG --> DB
    LLM --> VAL["Grounding Validator (Catalog ID Allowlist)"]
    VAL --> AUDIT["Safe Audit Log & 60-Case Eval Benchmark"]
```

---

## 4. Knowledge Sources (4 Distinct Types)

1. **Structured Verified Place Catalog (`backend/data/dalat_rich_catalog.json`)**: 108 real places (`STAY`, `COFFEE`, `FOOD`, `SIGHTSEEING`, `EN_ROUTE_REST`, `UTILITY` including 6 24/7 medical facilities), local curated photos, coordinates, opening hours, road difficulty, and verified Google Maps links.
2. **Domain Travel & Safety Knowledge Base (`backend/data/dalat_knowledge_base.json`)**: 11 structured Vietnamese guides covering Đèo Bảo Lộc / Prenn / Mimosa riding techniques, QL20 no-expressway rules, 115/113 SOS protocol, weather/fog prep, budget formulas, grass-sliding venues, and circadian timing.
3. **Live External Services (`backend/external_services.py`)**: Real-time Open-Meteo corridor weather, OSRM `overview=full` road polylines, Nominatim geocoding, and safe per-leg / full-day Google Maps deep links.
4. **User-Specific Memory & State (SQLite)**: Rider Profile memory, custom social-imported places, active itinerary & check-in coordinates, checklist, and actual expenses/journal.

---

## 5. Safeguards & Guardrails (4 Tested Layers)

1. **Prompt Injection & Invariant Defense (`check_prompt_injection`)**: Blocks system-prompt probing, secret extraction (`GEMINI_API_KEY`), and unauthorized destructive commands (`xóa toàn bộ lịch trình`, `sửa hoạt động DONE`).
2. **Emergency SOS Priority Guardrail (`is_medical_emergency`)**: Routes injury/accident/hospital queries deterministically BEFORE general LLM generation to surface 115/113/114, nearest verified 24/7 hospital (`UT-MED-*`), emergency contact, and medical non-diagnosis disclaimer.
3. **Honest Abstention ("Says I don't know")**: Returns `grounding_status="ABSTAINED"` with zero forced place cards when requests fall outside TP.HCM ⇄ Đà Lạt scope or when no verified catalog venue matches the requested activity (e.g. scuba diving / snow skiing in Đà Lạt).
4. **Catalog Grounding & Deterministic Validation**: Strips any model-suggested `place_id` not in the verified catalog; all VND totals, opening-hour checks, distance calculations, directional corridor filters, and `DONE`-preservation checks execute in Python & SQLite transactions.

---

## 6. Key Architectural Decisions (ADRs)

- **ADR-01: Gemini Interactions API Cascade with Thinking Control**: Use `google-genai>=3.5.0` `client.interactions.create` with `response_format={"type": "text", "mime_type": "application/json", "schema": ...}`, cascading `GEMINI_MODEL -> gemini-3.5-flash-lite -> gemini-3.1-flash-lite -> gemini-3.6-flash -> gemini-4-hydrogen` with `thinking_level="minimal"` on flash/lite models to achieve ~3s latency and avoid 40s timeouts.
- **ADR-02: Inferred Rider Anchor & Directional Corridor Filtering**: Resolve active rider position from simulation → fresh on-corridor GPS → latest `DONE` check-in stop → trip anchor, preventing stale HCMC GPS from causing ADAPT to suggest backtracking 37–200km.
- **ADR-03: Adaptive Google Maps Travel Mode + Per-Leg Navigation**: Google Maps rejects `travelmode=two-wheeler` on long inter-provincial multi-waypoint routes; therefore corridor routes (>70km span) use `travelmode=driving` anchored on QL20 stops with an expressway-avoidance notice, while local Đà Lạt routes (≤70km) use `travelmode=two-wheeler`, complemented by 2-point turn-by-turn navigation per stop.
- **ADR-04: Atomic Check-in Synchronization (`POST /api/v2/tracking/{id}/checkin`)**: Keep legacy `PATCH /api/v1/...` 100% backward compatible while adding an atomic v2 check-in endpoint that marks the stop `DONE`, auto-completes preceding `PENDING` `TRAVEL` legs, and updates `trip_tracking_state` coordinates.

---

## 7. Running the 60-Case Evaluation Benchmark

```powershell
$env:PYTHONUTF8 = '1'
.\backend\.venv\Scripts\python.exe eval/run_eval.py
```

Outputs `eval/EVAL_REPORT.md` and `eval/eval_results.json` covering 7 dimensions (Intent Routing, Grounded RAG & Citations, Honest Abstention, Safety Guardrails, Deterministic Action Tools, ADAPT Invariants, and PLAN Circadian/Origin/Sync Invariants).
