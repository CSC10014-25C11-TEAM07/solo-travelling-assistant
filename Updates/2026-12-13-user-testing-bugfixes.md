# Khắc phục 6 Lỗi Kiểm thử Người dùng trên Laptop / Web (2026-12-13)

## Tóm tắt
Đợt vá lỗi này xử lý dứt điểm toàn bộ 6 lỗi thực tế (cơ sở dữ liệu, đồng bộ phiên, tìm kiếm địa điểm trực tuyến, tự động tính chi phí, kẹt bản đồ và lỗi cuộn header Chuyến đi) được phát hiện trong đợt kiểm thử người dùng trên bản Web laptop.

## Chi tiết Thay đổi

### 1. Cô lập dữ liệu tài khoản Khách (Guest Data Isolation)
- **Backend (`backend/auth.py`, `backend/travel_store.py`)**:
  - Thêm endpoint `POST /api/v1/auth/guest-login` tạo tài khoản ẩn danh cô lập riêng (`guest_<12-hex>`) cho từng trình duyệt/thiết bị với phiên Bearer 30 ngày và tự động dọn dẹp các phiên khách đã hết hạn, chấm dứt tình trạng dùng chung `demo_rider` gây rò rỉ lịch sử chat AI, hồ sơ và chuyến đi giữa các khách.
  - Bổ sung helper `is_guest_username()` / `is_guest_or_demo_username()` để bảo vệ tài khoản khách khỏi thao tác đổi/khôi phục mật khẩu và tự động bỏ qua màn hình onboarding bắt buộc. Giữ nguyên `/api/v1/auth/demo-login` tương thích ngược cho bộ test tự động.
- **Mobile/Web (`mobile/src/services/travel-api.ts`, `v2-api.ts`, `utils/guest-account.ts`, `profile.tsx`, `assistant.tsx`, `login.tsx`)**:
  - Chuyển nút *"Tiếp tục với chế độ Khách"* sang `POST /api/v1/auth/guest-login`.
  - Hiển thị tên thân thiện `"Khách trải nghiệm"` cùng ghi chú phiên riêng tư trong Hồ sơ, reset sạch state khi đăng nhập/đăng xuất và nạp lại lịch sử Trợ lý AI theo `profile.user_id`.

### 2. Sửa lỗi 404 khi bấm địa điểm AI / tìm kiếm trực tuyến
- **Backend (`backend/travel_schema.sql`, `travel_store.py`, `external_services.py`, `travel_api.py`, `travel_ai.py`, `planner_engine.py`)**:
  - Thêm bảng SQLite `discovered_places` và hàm `cache_discovered_places()` / `get_discovered_place()` để lưu đệm mọi địa điểm khám phá trực tuyến từ OpenStreetMap (Nominatim & Overpass) ở Explore, Search, AI Concierge, Nearby Essentials và Replan.
  - Bổ sung tra cứu 3 tầng cho `GET /api/v3/explore/places/{place_id}`: `catalog_by_id` → `discovered_places` → fallback trực tiếp Nominatim `/lookup?osm_ids=...` (`lookup_osm_place_by_id`).
  - Suy luận đúng danh mục (`FOOD`/`CAFE`/`STAY`/`SIGHTSEEING`) và khoảng giá mặc định thực tế cho kết quả Nominatim thay vì hardcode `0đ`.
- **Mobile/Web (`mobile/src/services/place-cache.ts`, `travel-api.ts`, `app/place/[id].tsx`)**:
  - Thêm bộ đệm snapshot địa điểm phía client (`place-cache.ts`) dự phòng khi gặp lỗi mạng thoáng qua, loại bỏ màn hình lỗi cụt `"Không tìm thấy địa điểm này."`.

### 3. Chống mất / nhấp nháy dữ liệu khi tải lại (F5) và gia cố SQLite
- **Backend (`backend/auth.py`)**: Tự động tạo thư mục cha cho `STA_DATABASE_PATH` (sẵn sàng cho Railway Persistent Volume `/data/app.sqlite3`), bật `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = NORMAL` và `PRAGMA busy_timeout = 15000`.
- **Mobile/Web (`mobile/src/features/travel/context.tsx`, `app/_layout.tsx`, `app/(tabs)/trip.tsx`)**:
  - Bổ sung bộ đệm phiên theo token fingerprint trên Web (`sessionStorage`, tự xóa khi đăng xuất để không rò rỉ giữa các tài khoản) giúp F5 giữ tức thì lịch trình hiện tại ở khung hình đầu tiên.
  - Thêm trạng thái `hydrated` + `loadError`: khi đang tải hiện màn hình đồng bộ thay vì nhấp nháy `"Chưa có chuyến đi nào"`; khi lỗi mạng hiện nút **Thử tải lại** thay vì xóa trắng dữ liệu; xử lý rõ `401` về `/login`; bỏ khóa chết `hydratedRef` trong `SessionGuard`.

### 4. Tự động tính toán và hiển thị chi phí chính xác khi thêm ẩm thực từ Khám phá
- **Backend (`backend/travel_api.py`, `backend/planner_engine.py`)**:
  - Sửa `add_item_to_day()` để fallback sang `discovered_places` và `place_snapshot` khi `place_id` là điểm OSM ngoài Đà Lạt, đồng thời cache lại điểm đó vào `discovered_places`.
  - Cập nhật `avg_price()` và `_place_to_item()` để tận dụng `estimated_cost_vnd` và áp dụng mức ước tính mặc định hợp lý (`FOOD`: `80.000đ`, `CAFE`: `55.000đ`) khi dữ liệu OSM thiếu giá; trả thêm `added_estimated_cost_vnd` trong API response.
- **Mobile/Web (`mobile/src/components/travel/AddToTripSheet.tsx`, `app/(tabs)/trip.tsx`, `app/(tabs)/index.tsx`)**:
  - Hiển thị chi phí dự kiến của món ăn ngay trong `AddToTripSheet` và thông báo chi tiết `+XX.000đ · Dự kiến mới: X.XXX.000đ` ngay trong toast khi thêm thành công.
  - Đổi hiển thị KPI tab **Ngân sách** và thẻ chuyến đi trên **Khám phá** sang `formatCurrencyVnd` chính xác từng đồng (tránh làm tròn `3.1tr` che mất khoản cộng thêm), đồng thời hiển thị rõ **Dự kiến còn lại** (`estimated_remaining_vnd`).

### 5 & 6. Sửa triệt để lỗi Bản đồ kẹt phía dưới màn hình & Header Chuyến đi bị cắt / khóa cuộn
- **Nguyên nhân chung đã xác minh**: `explore.tsx` gán cứng `mapHeight = winHeight - 166` khiến `<iframe>` Leaflet tràn xuống dưới khung tab `~68px`; trên Web, inactive tab của Expo Router chỉ ẩn bằng `zIndex: -1` nên làm khung bọc `overflow: hidden` bị đẩy `scrollTop` xuống `68px`, đồng thời đẩy header Chuyến đi lên `-68px` (không cuộn ngược bằng chuột được) và hở dải bản đồ phía dưới dock.
- **Sửa lỗi (`LiveJourneyMap.web.tsx`, `LiveJourneyMap.native.tsx`, `explore.tsx`, `(tabs)/_layout.tsx`, `trip.tsx`, `index.tsx`, `profile.tsx`, `assistant.tsx`, `global.css`)**:
  - Thêm prop `fillContainer` cho `LiveJourneyMap` và khóa `minHeight: 0; overflow: hidden` trên tất cả container tab + ScrollView để bản đồ vừa khít 100% không tràn dù ở bất kỳ kích thước cửa sổ nào.
  - Dùng `useIsFocused()` từ `expo-router` để chỉ mount `LiveJourneyMap` khi tab `Bản đồ` (hoặc tab `Chuyến đi`) đang được mở.
  - Thêm bộ bảo vệ đặt lại `scrollTop = 0` trên Web khi chuyển tab trong `(tabs)/_layout.tsx` và khóa `#root { height: 100%; max-height: 100%; overflow: hidden; }` trong `global.css`.

## Kiểm chứng
- Backend: **264/264** tests PASS (`backend/tests/test_user_testing_bugfixes.py` 4/4 mới + 260 test hiện có).
- Mobile/Web: `tsc --noEmit` (0 lỗi), `expo lint` (0 lỗi/cảnh báo), **95/95** unit tests PASS (`mobile/tests/guest-and-cache.test.mjs` 4/4 mới), `npm run build:web` + `wrangler deploy --dry-run` PASS.
