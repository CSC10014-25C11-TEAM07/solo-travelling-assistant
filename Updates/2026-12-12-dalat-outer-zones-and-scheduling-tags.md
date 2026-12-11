# 2026-12-12 — Mở rộng 115 địa điểm ngoại ô Đà Lạt (815 tổng) & Đồng bộ 5-Rule State Machine

## Tóm tắt
Hoàn tất đợt làm sạch catalog Đà Lạt, thu thập & xác minh **115 địa điểm ngoại ô mới** (kèm ảnh thật JPEG 560px, tuyệt đối không bịa đặt dữ liệu), tích hợp đồng bộ trực tiếp vào hệ thống `location_metadata.py` + `refine_catalog_metadata.py` + SQLite `location_metadata` (`815/815` bản ghi hợp lệ, `0` lỗi), đồng bộ giới hạn phân trang backend/mobile, sửa 2 lỗi biên phát hiện trong kiểm thử và bổ sung bộ test kiểm định sẵn sàng 5 quy tắc sinh học trên từng khu vực.

---

## 1. Làm sạch catalog gốc & Nâng cấp chống trùng (`backend/catalog_import_utils.py`, `backend/data/dalat_rich_catalog.json`)
- **Xóa bản ghi trùng chính xác**: xóa `DL-CF-069` (trùng Google Place ID `ChIJ5aTO4wITcTER2e8QW8IBp6k` với `DL-CF-032`) và xóa ảnh `backend/static/places/dl-cf-069.jpg`.
- **Chuẩn hóa mã ID & hiển thị**: đổi `UT-MED-07` (`CHO THUÊ XE MÁY TERRY`) thành `UT-IMP-20` (đổi tên ảnh sang `ut-imp-20.jpg`); chuẩn hóa tên `DL-SG-049` thành `Lê Thơ Art Space`.
- **Sửa 7 giờ mở cửa `00:00-23:59` bất hợp lý** trên các điểm không mở 24/24 (`DL-FD-077`, `DL-CF-031`, `DL-SG-030`, `DL-SG-036`, `DL-SG-038`, `DL-SG-053`, `DL-SG-060`); giữ nguyên `DL-CF-107` (*Cafe Võng 24h*).
- **Trích xuất & bảo toàn `review_count` thực tế**: trích xuất nguyên vẹn số lượt đánh giá từ dữ liệu gốc cho **578/815** địa điểm; các địa điểm mới giữ `review_count: null` (tuyệt đối không bịa đặt số lượt đánh giá).
- **Nâng cấp `find_duplicate_place()`**: bổ sung so khớp Google `query_place_id`, số điện thoại chuẩn hóa Việt Nam (`+84`/`0` trong bán kính 500m), và token-Jaccard (`>= 0.78` trong bán kính 500m); thêm `DALAT_TUYENLAM` vào `VALID_AREAS`.

## 2. Bổ sung 115 địa điểm ngoại ô Đà Lạt đã xác minh + Ảnh thật 560px
Thu thập từ OpenStreetMap Overpass, Wikipedia/Wikimedia Commons và xác minh thực địa qua web (loại toàn bộ điểm trùng/sai ảnh/thiếu tọa độ; **0 trùng lặp, 0 ảnh lỗi**):
- **Tổng catalog**: `701 → 815` địa điểm (`577` trong Đà Lạt + `237` `EN_ROUTE` + `1` `HCMC`), phân loại theo hạng mục mới thêm: **+49 `SIGHTSEEING`**, **+32 `COFFEE`**, **+30 `FOOD`**, **+4 `STAY`**.
- **Nhóm điểm nổi bật mới bổ sung theo vùng**:
  - **Hồ Tuyền Lâm (`tuyen_lam_lake`, +24)**: *Dalat Wonderland, Thác Prenn, Rừng Thông Núi Voi, KDL Đá Tiên, Kombi Land, Happy Hill, F Cánh Đồng Hoa, Vườn Thượng Uyển Bay, Cổng Trời Bali, Rừng Thông Mơ Farm & Bistro, Đà Lạt View Coffee, Sivananda Yoga Resort, Dalat Edensee Lake Resort & Spa, Swiss-Belresort Tuyền Lâm, Bình An Village Resort, Cereja Resort, Quán Vườn Thương, Đào Nguyên Quán, Quán Cây Rừng, Reo Campsite...*
  - **Cầu Đất – Trại Mát – Xuân Thọ (`cau_dat`, +42)**: *Samten Hills Dalat, Nhà Hàng Chay Samten Hills, Chika Farm, Mộc Trà Farm, Vườn Hoa Bất Tử, Bảo Tàng Trà Cổ Cầu Đất, Bảo Tàng Trà Long Đỉnh, KDL Đồi Mây, Đường Hầm Hỏa Xa Cổ, Cầu Gỗ Săn Mây, Gió Cầu Đất, The Diff House's, Cloud9 Glamping, Chuyện Của Nắng, Hiên Nhà Có Mây, Trên Đồi Có Mây, Vườn Hoa Cẩm Tú Cầu Trại Mát, Nhà Lao Thiếu Nhi, Chùa Thiên Vương Cổ Sát, Thánh Thất Đa Phước, Ga Trại Mát, Kapi Café Capybara, Trạm Ký Ức, Panorama, Sunny Farm, Kong Cafe, IXORA, Lẩu Nướng Bòn Bon, Chuyến Tàu Hoàng Hôn, Thung Lũng Đèn...*
  - **Suối Vàng – Lạc Dương – Langbiang (`suoi_vang` + `langbiang_north`, +23)**: *Núi Langbiang, Langbiang Land, Vườn Thú Zoodoo Đà Lạt, Thung Lũng Vàng, Ma Rừng Lữ Quán, Cây Thông Cô Đơn, Thác Ankroet, KDL Quỷ Núi, Đồi Vô Ảnh, Lạc Dương Tiên Cảnh, K'Ho Coffee Farm, Cù Lần Coffee, XQ Đà Lạt Sử Quán, 10 quán cơm lam gà nướng / lẩu cá tầm / buffet rau...*
  - **Cung đường Tà Nung – Thác Voi (`ta_nung`, +12)**: *The Florest, Hoa Sơn Điền Trang, God Valley, Thúy Thuận Coffee, Chuồn Chuồn Coffee & Bistro, Tám Trình Coffee Experiences, Nhà Hàng Rau DaWa, Cơm Niêu Sen Việt, Trại Dế Thiện An, Em Tà Nung Coffee Farm, Hồ Trên Mây, Thôn 13.*
  - **Trung tâm bổ sung di sản & wellness (`city_center`, +14)**: *Dinh I Bảo Đại, Museum Madam De Dalat, Dalat Fairytale Land & Hầm Rượu Vang Vĩnh Tiến, Trường Cao Đẳng Sư Phạm, Thác Cam Ly, 3D World Dalat, Chùa Linh Phong, Tổ Đình Chùa Linh Quang, Clover Spa, Charm Spa Grand, Đà Lạt Hana Spa, Vườn Yên Cafe...*

## 3. Tích hợp `location_metadata.py`, `scheduling_state_machine.py` & Ma trận sẵn sàng 5 quy tắc
- **Mở rộng nhận diện vùng ngoại ô & mục đích trong `backend/location_metadata.py`**: cập nhật từ khóa phân vùng (`suoi_vang` ưu tiên trước `cau_dat` cho Zoodoo/Đạ Nhim, cùng các cụm `cau_dat`, `ta_nung`, `tuyen_lam_lake`), nhận diện `rest` cho các spa/massage/yoga (`Sivananda Yoga`, `Clover Spa`, `Charm Spa Grand`, `Đà Lạt Hana Spa`), nhận diện `nightlife` cho `4:20 Grill`, và chuẩn hóa thời lượng `bao tang tra` (`45–75` phút).
- **Sửa lỗi biên Rule 4 (`backend/scheduling_state_machine.py`)**: truyền `block_early_morning` vào `_pick_recovery_candidate()` để Rule 1/2/3 không chèn nhầm quán săn mây `early_morning` vào ngày sau đêm muộn.
- **Chạy đồng bộ `refine_catalog_metadata.py`**: toàn bộ **815/815** bản ghi (kèm tag semantic `meal_roles`, `ideal_time_slots`, `suitable_groups`, `vibe_tags` đã làm giàu bằng `gpt-6.2-sol`) đạt `0` lỗi validate và đồng bộ trọn vẹn vào bảng SQLite `location_metadata`.

| `zone_id` | Tổng | Attraction | Food (Savory) | Cafe | Wellness/Rest | Nightlife | Recovery | Post-lunch | Rain-safe |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `city_center` | 375 | 37 | 158 (142) | 70 | 4 | 16 | 232 | 209 | 266 |
| `cau_dat` | 55 | 14 | 11 (11) | 30 | 0 | 0 | 41 | 38 | 43 |
| `tuyen_lam_lake` | 43 | 15 | 8 (8) | 10 | 1 | 0 | 19 | 20 | 21 |
| `suburb_hills` | 43 | 7 | 12 (12) | 10 | 0 | 0 | 22 | 20 | 23 |
| `ta_nung` | 20 | 9 | 4 (3) | 6 | 0 | 0 | 10 | 8 | 8 |
| `suoi_vang` | 20 | 11 | 7 (7) | 2 | 0 | 0 | 9 | 8 | 8 |
| `langbiang_north` | 16 | 10 | 3 (3) | 2 | 1 | 0 | 6 | 7 | 7 |
| `prenn_south` | 5 | 2 | 0 (0) | 2 | 0 | 0 | 2 | 2 | 2 |

## 4. Đồng bộ API, Mobile & Kết quả kiểm thử
- **Backend & Mobile**: expose `review_count` qua `_normalize_place()` (`backend/travel_store.py`), thêm `DALAT_NORTH` & mở rộng `bbox` (`backend/data/destinations.json`, giữ nguyên `dalat-hero-hd.jpg`), nâng giới hạn `limit` (`places_api.py`, `travel_api.py`, `eval_planner_quality.py`, `explore.tsx`, `PreferredLocationPickerModal.tsx`, `PlanBuilderModal.tsx`) và mở rộng type `PlaceV3` (`mobile/src/services/travel-api.ts`).
- **Kiểm thử tự động**:
  - Thêm `backend/tests/test_dalat_catalog_readiness.py` và bổ sung test chống trùng trong `backend/tests/test_catalog_import.py`.
  - **Backend `unittest`**: **251/251 PASS** (`100%`, bao gồm `test_dalat_catalog_readiness`, `test_state_machine_spec`, `test_database_metadata`, `test_smart_scheduling`, `test_catalog_import`, `test_travel_v3`, `test_ai_planner_v4`, `test_upgrade_v2`, `test_adapt_f05`).
  - **Mobile**: `npx tsc --noEmit` **0 lỗi**, **68/68** unit tests trong `mobile/tests/` PASS.
