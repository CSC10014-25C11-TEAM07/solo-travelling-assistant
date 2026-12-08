# Hướng dẫn cào địa điểm thủ công từ Google Maps (`places_import_template.csv`)

## 1. Cách mở file mẫu không bị lỗi dấu tiếng Việt
- File [places_import_template.csv](places_import_template.csv) đã được lưu chuẩn **UTF-8 with BOM**: bạn mở trực tiếp bằng **Microsoft Excel** hoặc import lên **Google Sheets** đều giữ nguyên dấu tiếng Việt.
- Khi xong, chỉ cần lưu lại dưới dạng `.csv` hoặc `.xlsx` (kèm thư mục ảnh `.jpg` nếu có) rồi **gửi trực tiếp file đó cho AI** để tự động kiểm lỗi & nạp vào app.

## 2. Giải thích các cột (chỉ cần điền nhóm 10 cột đầu!)

### Nhóm cốt lõi (lấy trực tiếp từ Google Maps)
| Cột | Bắt buộc? | Cách lấy nhanh trên Google Maps | Ví dụ |
|---|---|---|---|
| `name` | **Có** | Tên địa điểm | `Tiệm Cà Phê Bình Minh Ơi` |
| `category` | **Có** | Chọn đúng 1 trong 6 mã: `STAY`, `COFFEE`, `FOOD`, `SIGHTSEEING`, `EN_ROUTE_REST`, `UTILITY` | `COFFEE` |
| `address` | **Có** | Địa chỉ trên Google Maps | `89 Hoàng Hoa Thám, P.10, Đà Lạt` |
| `lat_lng` | **Có** | **Chuột phải vào ghim đỏ trên Google Maps → bấm vào dòng tọa độ đầu tiên để copy** (hoặc dán thẳng link Maps có `@lat,lng`) | `11.9301, 108.4634` |
| `opening_hours` | Nên có | Dạng `HH:mm-HH:mm` hoặc `24/7` (để trống tự lấy mặc định theo loại) | `05:00-22:00` |
| `price_min_vnd` | Nên có | Giá thấp nhất (hỗ trợ `50000`, `50k`, `1.2tr`) | `55000` |
| `price_max_vnd` | Nên có | Giá cao nhất | `95000` |
| `rating` | Tùy chọn | Số sao Google Maps (`1.0`–`5.0`) | `4.7` |
| `phone` | Tùy chọn | Số điện thoại (rất quan trọng với Homestay / Sửa xe / Y tế) | `0912345678` |
| `website_or_fanpage` | Tùy chọn | Link website hoặc Fanpage Facebook | `https://www.facebook.com/...` |
| `image` | Nên có | **Cách A**: tên file ảnh bạn tải về đặt cùng thư mục (vd `binh-minh.jpg`). **Cách B**: dán link ảnh trực tiếp (`https://...`) — hệ thống sẽ tự tải lưu bản cục bộ để không bao giờ chết link | `binh-minh.jpg` |
| `notes` | Nên có | 1–2 câu ghi chú của bạn: điểm nổi bật, trong nhà hay ngoài trời, đường dốc hay dễ đi, chỗ đậu xe máy... | `View săn mây đẹp buổi sáng, đường dễ đi, có chỗ đậu xe máy rộng` |

### Nhóm nâng cao (KHÔNG bắt buộc — để trống hệ thống tự điền chuẩn)
| Cột | Khi nào cần điền? | Giá trị hợp lệ |
|---|---|---|
| `place_id` | Chỉ điền nếu muốn ghi đè chính xác 1 mã có sẵn (vd `DL-CF-001`) | `DL-CF-001`, `DL-SG-019`... |
| `area` | Để trống tự tính theo tọa độ | `HCMC`, `EN_ROUTE`, `DALAT_CENTER`, `DALAT_SOUTH`, `DALAT_NORTH`, `DALAT_CAUDAT`, `DALAT_TANUNG`, `DALAT_SUBURB` |
| `environment` | Rất hữu ích cho tính năng ADAPT tránh mưa | `INDOOR`, `OUTDOOR`, `MIXED` |
| `road_difficulty` | Độ khó đường xe máy | `EASY`, `MODERATE`, `STEEP_PASS` |
| `best_time_of_day` | Nhiều khung giờ ngăn cách bằng dấu `|` | `MORNING|AFTERNOON` |
| `visit_duration_minutes` | Thời lượng gợi ý (phút); `STAY` để trống | `60`, `90` |
| `interests` | Thẻ tìm kiếm AI ngăn cách bằng `|` | `coffee|sunrise|chill` |
| `solo_friendly` | Phù hợp đi 1 mình | `true` / `false` |
| `parking_safe` | Có chỗ đậu xe máy an toàn | `true` / `false` |
| `social_highlights` | Nhiều ý ngăn cách bằng `|` | `View rừng thông|Cà phê rang mộc` |
| `solo_tips` | Mẹo riêng cho người đi xe máy một mình | `Nên đi trước 07:00 để săn mây` |
| `warnings` | Cảnh báo ngăn cách bằng `|` | `Cuối tuần đông|Chỉ nhận tiền mặt` |

## 3. Lệnh CLI dành cho dev / AI (bạn không cần tự chạy nếu gửi file cho AI)
- **Kiểm tra lỗi trước khi nạp (Dry-run)**:
  ```powershell
  .\backend\.venv\Scripts\python.exe backend\scripts\import_places.py --input my_places.csv --photos-dir my_photos --mode dry-run
  ```
- **Gộp trực tiếp vào JSON & ảnh trong repo (để commit Git)**:
  ```powershell
  .\backend\.venv\Scripts\python.exe backend\scripts\import_places.py --input my_places.csv --photos-dir my_photos --mode json
  ```
- **Đẩy nóng trực tiếp lên Backend đang chạy (Local hoặc PythonAnywhere, không cần deploy lại code)**:
  ```powershell
  $env:STA_ADMIN_IMPORT_TOKEN = "<TOKEN>"
  .\backend\.venv\Scripts\python.exe backend\scripts\import_places.py --input my_places.csv --photos-dir my_photos --mode remote --api-url https://dangdao2007.pythonanywhere.com
  ```
- **Xuất snapshot các địa điểm đã nạp nóng về lại `dalat_rich_catalog.json`**:
  ```powershell
  .\backend\.venv\Scripts\python.exe backend\scripts\import_places.py --export-snapshot --api-url https://dangdao2007.pythonanywhere.com
  ```
