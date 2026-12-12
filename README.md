# Solo Travelling Assistant

Ứng dụng khám phá điểm đến, lập lịch trình du lịch thông minh bằng AI và đồng hành xuyên suốt chuyến đi — hỗ trợ cả **Web** và **ứng dụng Android**.

---

## Truy cập nhanh

Cả bản **Web** và **ứng dụng Android** đều kết nối chung máy chủ dữ liệu, nên tài khoản, lịch trình, địa điểm đã lưu và ngân sách được đồng bộ tự động giữa máy tính và điện thoại.

| Nền tảng | Truy cập ngay | Ghi chú |
| --- | --- | --- |
| **Web (Máy tính & Điện thoại)** | **[https://travelling-assistant.solotrip.workers.dev](https://travelling-assistant.solotrip.workers.dev)** | Mở trực tiếp trên trình duyệt, không cần cài đặt (host trên Cloudflare Workers). |
| **App Android (APK chính thức)** | **[Tải `solo-travelling-assistant.apk`](https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant/releases/download/android-main/solo-travelling-assistant.apk)** | Cài trực tiếp từ [GitHub Release `android-main`](https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant/releases/tag/android-main), tự cập nhật OTA. |
| **iPhone / iPad (iOS)** | **[https://travelling-assistant.solotrip.workers.dev](https://travelling-assistant.solotrip.workers.dev)** | Dùng trực tiếp trên Safari; có thể *Thêm vào Màn hình chính* để mở như app. |

---

## Hướng dẫn sử dụng cho người dùng

### 1. Truy cập trên Web (Cloudflare)

1. Mở trình duyệt bất kỳ (Chrome, Safari, Edge, Firefox...) trên máy tính hoặc điện thoại.
2. Vào địa chỉ: **https://travelling-assistant.solotrip.workers.dev**
3. Giao diện tự thích ứng theo thiết bị:
   - **Trên máy tính:** thanh điều hướng nổi gọn gàng ở cạnh dưới, bản đồ chia 2 cột kèm danh sách địa điểm, hình ảnh độ phân giải cao.
   - **Trên điện thoại:** giao diện cảm ứng tối ưu theo màn hình dọc.
4. **Mẹo ghim ra màn hình chính như ứng dụng:**
   - **iPhone / iPad (Safari):** Bấm nút **Chia sẻ (Share)** → chọn **Thêm vào Màn hình chính (Add to Home Screen)**.
   - **Android (Chrome):** Bấm nút menu **⋮** → chọn **Thêm vào màn hình chính** hoặc **Cài đặt ứng dụng**.

### 2. Cài đặt ứng dụng Android (APK từ GitHub)

1. Trên điện thoại Android, bấm vào link tải cố định:
   **https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant/releases/download/android-main/solo-travelling-assistant.apk**
   *(Hoặc vào trang [GitHub Release `android-main`](https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant/releases/tag/android-main) và chọn tệp `solo-travelling-assistant.apk`, dung lượng khoảng 111 MB.)*
2. Mở tệp `.apk` vừa tải về để cài đặt.
3. Nếu điện thoại hiện cảnh báo bảo mật khi cài ứng dụng ngoài Google Play:
   - Chọn **Cài đặt (Settings)** → bật **Cho phép từ nguồn này (Allow from this source)** → quay lại và bấm **Cài đặt (Install)**.
4. **Cập nhật phiên bản mới:**
   - Ứng dụng tự nhận bản cập nhật qua mạng (OTA — kênh Expo `main`). Khi có phiên bản mới, bạn chỉ cần mở app lúc có Internet, chờ tải xong rồi đóng và mở lại app.
   - Nếu có thay đổi ở tầng Android cần cài lại APK, tệp mới sẽ luôn được cập nhật tại đúng link cố định ở bước 1.

### 3. Đăng nhập và bắt đầu dùng

Tại màn hình đầu tiên trên cả Web và App Android, bạn có thể chọn:

- **Trải nghiệm nhanh không cần đăng ký:** Bấm **Trải nghiệm nhanh không cần đăng ký** để vào dùng thử ngay toàn bộ tính năng.
- **Tạo tài khoản mới:** Bấm **Chưa có tài khoản? Tạo tài khoản mới** (tên đăng nhập gồm 3–30 ký tự chữ thường `a–z`, số `0–9` hoặc `_`; mật khẩu tối thiểu 6 ký tự). Sau khi đăng ký, hệ thống tự đăng nhập và hướng dẫn thiết lập nhanh sở thích du lịch để tự động điền sẵn cho các chuyến đi sau.
- **Đăng nhập tài khoản đã có:** Dùng cùng tài khoản trên cả Web và Android để đồng bộ dữ liệu chuyến đi.

### 4. Các chức năng chính

- **Khám phá:** Chọn điểm đến, xem thời tiết trực tiếp, tìm kiếm và lọc địa điểm lưu trú, ẩm thực, cà phê, tham quan kèm hình ảnh và thông tin giờ mở cửa.
- **Bản đồ:** Bản đồ tương tác hiển thị địa điểm theo bộ lọc và các tiện ích thiết yếu quanh khu vực.
- **Chuyến đi:** Quản lý nhiều chuyến đi, tạo lịch trình tự động bằng AI hoặc tự xây dựng thủ công, chỉnh sửa trực tiếp thời gian/thứ tự điểm dừng, tối ưu tuyến đường, điều chỉnh nhanh khi gặp mưa/trễ giờ, đồng thời theo dõi đặt chỗ, chi phí thực tế và danh sách hành lý.
- **Trợ lý AI:** Trò chuyện hỏi đáp du lịch, tạo lịch trình theo yêu cầu tự nhiên và xem bảng so sánh **Trước → Sau** trước khi áp dụng thay đổi vào lịch trình.
- **Hồ Sơ:** Quản lý danh sách địa điểm **Đã lưu**, thông tin tài khoản và sở thích du lịch mặc định.

---

## Dành cho lập trình viên (Chạy cục bộ)

Phần này chỉ dành cho thành viên phát triển muốn chạy mã nguồn tại máy cá nhân (Windows, macOS hoặc Linux). Người dùng cuối chỉ cần dùng link Web hoặc tải APK ở mục [Truy cập nhanh](#truy-cập-nhanh).

### 1. Công cụ cần có

- [Git](https://git-scm.com/downloads)
- [Node.js LTS](https://nodejs.org/en/download) (đi kèm `npm` và `npx`)
- [Python 3.10+](https://www.python.org/downloads/) (khuyến nghị Python 3.12)
- Ứng dụng **Expo Go** trên điện thoại (chỉ cần nếu muốn chạy thử bản dev qua Wi-Fi LAN)

Clone repo và mở thư mục gốc `solo-travelling-assistant` (gồm `backend/`, `mobile/`, `start-app.bat` và `README.md`):

```powershell
git clone https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant.git
cd solo-travelling-assistant
```

### 2. Chuẩn bị môi trường Backend (thực hiện lần đầu)

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

*(Tùy chọn — bật AI thực tế)* Sao chép `backend/.env.example` thành `backend/.env` và điền `OPENAI_API_KEY` hoặc `GEMINI_API_KEY`. Nếu không cấu hình key, backend vẫn chạy đầy đủ bằng chế độ dự phòng thông minh (Smart Heuristic Fallback). Không bao giờ commit tệp `backend/.env`.

### 3. Cách 1: Khởi động 1-Click trên Windows (Khuyên dùng)

Tại thư mục gốc repo, nháy đúp vào [`start-app.bat`](start-app.bat) hoặc chạy từ Terminal:

```powershell
.\start-app.bat
```

Script sẽ tự động:
1. Kiểm tra Python (`backend/.venv` hoặc Python 3.12 trên máy) và cài `mobile/node_modules` qua `npm ci` nếu chưa có.
2. Tự dò IPv4 Wi-Fi thật (bỏ qua các card mạng ảo) và cập nhật `EXPO_PUBLIC_API_URL` trong `mobile/.env`.
3. Mở song song 2 cửa sổ:
   - **Backend FastAPI:** `http://127.0.0.1:8002/health` (và `http://<IP_LAN>:8002/health`)
   - **Expo Web (trình duyệt):** `http://localhost:8081`
   - **Expo Go (điện thoại cùng Wi-Fi):** quét mã QR hiển thị trong cửa sổ Expo

*(Để kiểm tra môi trường trước khi mở cửa sổ server, chạy `.\start-app.bat --check`.)*

### 4. Cách 2: Chạy thủ công (Windows / macOS / Linux)

**Terminal 1 — Chạy Backend** (tại thư mục gốc repo):

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --reload --host 0.0.0.0 --port 8002 --env-file backend/.env
```

*(Nếu chưa tạo `backend/.env`, bỏ phần `--env-file backend/.env`.)* Kiểm tra `http://127.0.0.1:8002/health` trả về `{"status":"ok"}`.

**Terminal 2 — Chạy Web & Mobile** (tại thư mục `mobile/`):

```powershell
cd mobile
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Mở `mobile/.env` và đặt `EXPO_PUBLIC_API_URL`:
- Chạy cục bộ cùng máy: `http://127.0.0.1:8002` (hoặc `http://<IPV4_WIFI_CUA_MAY>:8002` nếu cần quét QR trên điện thoại cùng Wi-Fi).
- Hoặc trỏ trực tiếp sang backend production trên Railway: `https://solo-travelling-assistant.up.railway.app`.

Khởi động Expo:

```powershell
# Mở đồng thời cho Expo Go (QR) và Web (nhấn phím w trong Terminal)
npx.cmd expo start --lan

# Hoặc mở thẳng trình duyệt Web tại http://localhost:8081
npx.cmd expo start --web
```

> **Lưu ý CORS cho Expo Web cục bộ:** Backend mặc định cho phép `http://localhost:8081`, `http://127.0.0.1:8081`, `http://localhost:8082` và `http://127.0.0.1:8082`. Nếu mở web bằng IP LAN hoặc cổng khác, xem thêm tại [mobile/README.md](mobile/README.md#expo-web-cục-bộ).

### 5. Kiểm thử & kiểm tra mã nguồn

```powershell
# Backend tests (tại thư mục gốc repo)
$env:PYTHONUTF8 = '1'
.\backend\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v

# Mobile typecheck, lint và unit tests (tại thư mục mobile/)
cd mobile
npx.cmd tsc --noEmit
npm.cmd run lint
node --experimental-strip-types --test tests/*.test.mjs
```

---

## Kiến trúc triển khai & Tài liệu liên quan

- **Frontend Web:** Expo Web xuất bản tự động lên **Cloudflare Workers** (`travelling-assistant.solotrip.workers.dev`) qua GitHub Actions ([`.github/workflows/web-main-release.yml`](.github/workflows/web-main-release.yml) & [`mobile/wrangler.jsonc`](mobile/wrangler.jsonc), yêu cầu secret `CLOUDFLARE_API_TOKEN` quyền *Edit Cloudflare Workers* và biến `CLOUDFLARE_ACCOUNT_ID`).
- **Mobile Android:** Tự động kiểm thử, phát hành OTA kênh Expo `main` và cập nhật APK tại GitHub Release `android-main` qua GitHub Actions ([chi tiết quy trình phát hành](docs/testing/android-release-channels.md)).
- **Backend API:** FastAPI + SQLite triển khai tự động trên **Railway** (`https://solo-travelling-assistant.up.railway.app/health`).
- **Tài liệu khác:**
  - [Lịch sử tính năng & cập nhật (`Updates/CHANGELOG.md`)](Updates/CHANGELOG.md)
  - [Hướng dẫn chi tiết thư mục Mobile & Expo Web](mobile/README.md)
  - [Nguồn dữ liệu địa điểm & kiểm thử](backend/data/README.md)
  - [Hướng dẫn nạp lại dữ liệu demo cho kiểm thử tích hợp](docs/testing/demo-reset-guide.md)

## Quy tắc đóng góp

- Tạo nhánh riêng cho từng đầu việc và mở Pull Request vào nhánh `main`.
- Ghi rõ thay đổi, cách kiểm thử và kết quả trong PR; cần có ít nhất một người review trước khi merge.
