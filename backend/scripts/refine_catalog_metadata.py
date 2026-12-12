"""Repeatable data-refinement pipeline for `backend/data/dalat_rich_catalog.json`.

Fixes misclassified indoor/outdoor environments, cleans fake 24h operating hours on daytime farms/sights,
refines geographic zones (`zone_id` / `route_tag`), attaches all strongly-typed AI scheduling metadata flags
and continuous weight scores (`rain_tolerance_score`, `solo_suitability_score`, `safety_score_night`),
validates 100% of records, and refreshes the SQLite `location_metadata` table.
"""

from __future__ import annotations

from collections import Counter
import json
from pathlib import Path
import sys
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import location_metadata as loc_meta  # noqa: E402
import travel_store as tstore  # noqa: E402
import upgrade_store as ustore  # noqa: E402

CATALOG_PATH = BACKEND_ROOT / "data" / "dalat_rich_catalog.json"


def refine_catalog_file(path: Path = CATALOG_PATH) -> dict[str, Any]:
    raw_items: list[dict[str, Any]] = json.loads(path.read_text(encoding="utf-8-sig"))
    env_fixes = 0
    hours_fixes = 0
    zone_updates = 0
    refined_items: list[dict[str, Any]] = []
    all_errors: list[str] = []

    for item in raw_items:
        rec = dict(item)
        old_env = str(rec.get("environment") or "MIXED").upper()
        old_hours = dict(rec.get("opening_hours") or {})
        old_area = str(rec.get("area") or "")

        meta = loc_meta.derive_location_metadata(
            rec,
            destination_id="dalat",
            refine_existing=True,
        )

        # Synchronize refined venue_type & operating_hours back onto legacy fields for full consistency
        new_env = meta["venue_type"].upper()
        if new_env != old_env:
            env_fixes += 1
        rec["environment"] = new_env

        if meta["operating_hours"] != old_hours:
            hours_fixes += 1
        rec["opening_hours"] = dict(meta["operating_hours"])

        # Refine overly generic DALAT_SUBURB / DALAT_SOUTH legacy area when a tighter Da Lat corridor zone matched
        mapped_legacy = loc_meta.ZONE_ID_TO_LEGACY_AREA.get(meta["zone_id"])
        if old_area in ("DALAT_SUBURB", "DALAT_SOUTH") and mapped_legacy and mapped_legacy != old_area and mapped_legacy.startswith("DALAT_"):
            rec["area"] = mapped_legacy
            zone_updates += 1

        # Fill missing visit_duration_minutes on non-STAY venues from typical bounds midpoint
        if rec.get("visit_duration_minutes") is None and str(rec.get("category") or "").upper() != "STAY":
            mid_dur = int(round((meta["typical_duration_min"] + meta["typical_duration_max"]) / 2.0 / 5.0) * 5)
            rec["visit_duration_minutes"] = mid_dur

        # Attach all strongly-typed AI scheduling metadata fields
        rec.update(meta)

        errs = loc_meta.validate_location_metadata(rec)
        all_errors.extend(errs)
        refined_items.append(rec)

    if all_errors:
        raise ValueError(f"Validation failed on {len(all_errors)} metadata errors:\n" + "\n".join(all_errors[:20]))

    path.write_text(json.dumps(refined_items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Clear cached loaders & re-sync SQLite `location_metadata` table
    if hasattr(ustore.load_rich_catalog, "cache_clear"):
        ustore.load_rich_catalog.cache_clear()
    tstore.initialize_travel_db()
    synced = tstore.sync_location_metadata_table(force=True)

    return {
        "total": len(refined_items),
        "synced_sqlite": synced,
        "env_fixes": env_fixes,
        "hours_fixes": hours_fixes,
        "zone_updates": zone_updates,
        "zones": dict(Counter(x["zone_id"] for x in refined_items)),
        "venue_types": dict(Counter(x["venue_type"] for x in refined_items)),
        "venue_purposes": dict(Counter(x["venue_purpose"] for x in refined_items)),
        "vibe_tags": dict(Counter(x["vibe_tag"] for x in refined_items)),
        "energy_levels": dict(Counter(x["energy_level"] for x in refined_items)),
        "elevation_levels": dict(sorted(Counter(x["elevation_level"] for x in refined_items).items())),
        "elevation_warning": dict(Counter(x["elevation_warning"] for x in refined_items)),
        "post_lunch_friendly": dict(Counter(x["is_post_lunch_friendly"] for x in refined_items)),
        "alcohol_served": dict(Counter(x["alcohol_served"] for x in refined_items)),
        "rain_friendly": dict(Counter(x["rain_friendly"] for x in refined_items)),
        "celestial_dependent": sum(1 for x in refined_items if x["sunset_sunrise_dependent"]),
        "solo_vibes": dict(Counter(x["solo_vibe"] for x in refined_items)),
        "solo_ratings": dict(sorted(Counter(x["solo_rating"] for x in refined_items).items())),
        "is_night_safe": dict(Counter(x["is_night_safe"] for x in refined_items)),
        "safety_level_night": dict(sorted(Counter(x["safety_level_night"] for x in refined_items).items())),
    }


if __name__ == "__main__":
    summary = refine_catalog_file()
    print(json.dumps(summary, ensure_ascii=False, indent=2))
