# Nâng cấp 4 Hạng mục UX & Logic Nghiệp vụ theo Phản hồi Người dùng (2026-12-13)

## Tổng quan
Phân tích Business Analyst (BA) và nâng cấp trọn vẹn 4 hạng mục phản hồi UX/Logic từ tài liệu kiểm thử người dùng, đảm bảo nhất quán luồng dữ liệu **Đầu vào → Tính toán → Đầu ra**, tách bạch ngữ cảnh chọn lưu trú vs. điểm ghé thăm, lọc chip đã chọn theo từng danh mục và tái thiết kế dòng chảy thời gian trên Timeline chuyến đi.

---

## 1. Tự động tính "Giờ đến dự kiến" & "Giờ về dự kiến" từ dữ liệu đầu vào

- **Vấn đề trước đó:** Bước 1 của `TripWizardModal` yêu cầu người dùng tự nhập `Giờ đến dự kiến` (`10:00`) và `Giờ về dự kiến` (`16:00`) ngay dưới chọn ngày, trước cả khi chọn phương tiện, điểm xuất phát, giờ khởi hành và giờ nhận/trả phòng.
- **Nâng cấp đã triển khai:**
  - **Backend (`backend/planner_engine.py`, `backend/travel_api.py`)**:
    - Thêm `estimate_trip_schedule_window(...)` hỗ trợ đầy đủ 6 phương tiện (`FLIGHT`, `CAR`, `BUS`, `TRAIN`, `MOTORBIKE`, `LOCAL_ONLY`), tính toán chính xác theo khoảng cách thực tế `origin → destination`, trạm dừng chân dọc tuyến (kèm EV nếu bật), trung chuyển sân bay/bến xe/ga tàu, chuyến xe/tàu đêm qua nửa đêm và tương quan với giờ `check_in` / `check_out`.
    - Gắn trường `estimated_schedule` vào phản hồi `POST /api/v3/trips/estimate-budget` (tương thích ngược 100%).
    - Cập nhật `generate_realistic_trip(...)` tự động lùi mốc nhận phòng nếu người dùng đến sau giờ nhận phòng chuẩn và hỗ trợ trả phòng sớm hợp lệ trước giờ rời đi.
  - **Frontend (`mobile/src/utils/trip-schedule-calc.ts`, `mobile/src/services/travel-api.ts`, `mobile/src/components/travel/TripWizardModal.tsx`)**:
    - Gỡ 2 ô nhập tay `Giờ đến dự kiến` & `Giờ về dự kiến` khỏi đầu Bước 1; thay bằng khối nhập **Giờ khởi hành của bạn** đặt đúng vị trí sau Điểm đến, Ngày, Phương tiện và Điểm xuất phát (nhãn và mặc định tự thích ứng theo phương tiện).
    - Tại Bước 2: luôn hiển thị gọn cặp ô **Giờ nhận phòng (`14:00`) / Giờ trả phòng (`12:00`)** cho chuyến ≥ 2 ngày (kể cả khi AI tự chọn lưu trú), đồng thời hiển thị **Thẻ Đầu ra `Khung giờ đến & về dự kiến (Tự động tính)`** minh bạch cả mốc **Giờ đến** và cặp **Rời điểm đến → Về đến điểm xuất phát**, kèm gợi ý tương quan check-in/check-out và tùy chọn phụ **"Đã có vé cố định? Tự chỉnh giờ"**.

---

## 2. Tách bạch hoàn toàn "Chọn nơi lưu trú" và "Điểm muốn ghé"

- **Vấn đề trước đó:** Bấm `Chọn` ở mục Lưu trú vẫn mở modal 2 tab có lẫn `Điểm muốn ghé` và footer gộp chung cả hai mục.
- **Nâng cấp đã triển khai (`PreferredLocationPickerModal.tsx`, `TripWizardModal.tsx`):**
  - Bổ sung prop `pickerMode: 'STAY' | 'PLACES' | 'BOTH'` và tách 2 nhóm rõ ràng ở Bước 2:
    - **Nơi lưu trú (`pickerMode="STAY"`)**: tiêu đề `"Chọn nơi lưu trú"`, ẩn hoàn toàn thanh 2 tab, footer chỉ tóm tắt lưu trú + nút `"Xác nhận lưu trú"`.
    - **Điểm muốn ghé (`pickerMode="PLACES"`)**: tiêu đề `"Chọn điểm muốn ghé"`, ẩn hoàn toàn thanh 2 tab, footer chỉ tóm tắt số điểm ưu tiên + nút `"Xác nhận điểm ghé"`.

---

## 3. Lọc chip "Địa điểm đã chọn" theo đúng mục đang chọn & gộp `EXPERIENCE` vào `Tham quan`

- **Vấn đề trước đó:** Khi lọc tab `Tham quan` trong picker Điểm muốn ghé, hàng chip đã chọn vẫn hiển thị lẫn mọi danh mục khác và hơi sát mép thẻ danh sách phía dưới; ngoài ra các địa điểm nhóm `EXPERIENCE` (workshop, nông trại, khu vui chơi) bị sót khỏi tab `Tham quan`.
- **Nâng cấp đã triển khai (`backend/travel_store.py`, `mobile/src/utils/location-picker.ts`, `PreferredLocationPickerModal.tsx`):**
  - Hợp nhất `EXPERIENCE` vào bộ lọc `SIGHTSEEING` (`Tham quan`) đồng bộ cả backend `query_places` lẫn frontend `matchesPlaceFilter`.
  - Thanh chip đã chọn chỉ hiển thị đúng các địa điểm đã chọn thuộc tab đang mở (kèm tiêu đề bộ đếm và thông báo gọn khi mục hiện tại chưa chọn điểm nào), đồng thời thêm số đếm `(n)` trên từng tab lọc và nới khoảng cách đệm phía dưới chống đè trên Web/Mobile.

---

## 4. Tái thiết kế Timeline: Điểm đầu – Khoảng giữa (Dừng chân) – Điểm cuối & Chặng di chuyển

- **Vấn đề trước đó:** Cột thời gian bên trái hiển thị `12:00` → `12:30` → `30p` (thời lượng đặt dưới giờ kết thúc gây hiểu nhầm) và chip chặng di chuyển thiếu nhãn hành động cùng phần thời gian linh hoạt giữa 2 điểm.
- **Nâng cấp đã triển khai (`mobile/src/utils/itinerary-groups.ts`, `mobile/src/app/(tabs)/trip.tsx`):**
  - Bổ sung `computeStopDurationMinutes`, `computeInterStopGapMinutes`, và `buildTransitConnectorMeta`.
  - **Desktop:** Cột thời gian trái kéo giãn theo chiều cao thẻ hiển thị rõ **`Điểm đầu (12:00)`** ở đỉnh → thanh nối dọc + pill **`Dừng 30p`** ở giữa → **`Điểm cuối (12:30)`** ở đáy.
  - **Mobile:** Thanh thời gian ngang ngay đầu thẻ theo đúng thứ tự **`12:00` — `[Dừng 30p]` — `12:30`**.
  - **Chặng chuyển tiếp giữa 2 điểm (và chặng cuối về nơi lưu trú):** Hiển thị rõ **`Di chuyển 15p · 3.2 km`** (hoặc `Đi bộ`), tự động cộng minh bạch **`· Nghỉ/linh hoạt Xp`** khi khoảng trống lịch lớn hơn thời gian chạy xe ≥ 5 phút, nối trực tiếp từ điểm cuối điểm trên xuống điểm đầu điểm tiếp theo.

---

## Kiểm thử & Xác minh
- **Backend:** `267/267` unit & API tests PASS (gồm 3 bài test hồi quy mới trong `backend/tests/test_ux_feedback_v2.py`).
- **Mobile:** `104/104` unit tests PASS (gồm 9 test mới trong `trip-schedule-calc.test.mjs`, `location-picker.test.mjs`, `itinerary-groups.test.mjs`), `tsc --noEmit` 0 lỗi, `expo lint` 0 lỗi/cảnh báo, `npm run build:web` thành công.
