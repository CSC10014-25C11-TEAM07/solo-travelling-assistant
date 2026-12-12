# Solo Travelling Assistant — Mobile & Web App

Ứng dụng client xây dựng bằng **React Native**, **Expo Router** và **TypeScript**, chạy trên **Web**, **Android** và **iOS**.

## Truy cập bản phát hành trực tuyến

Nếu bạn chỉ muốn sử dụng ứng dụng mà không cần chạy mã nguồn:

- **Bản Web (Cloudflare Workers):** https://travelling-assistant.solotrip.workers.dev
- **Bản Android chính thức (APK):** https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant/releases/download/android-main/solo-travelling-assistant.apk
- **Trang GitHub Release (`android-main`):** https://github.com/CSC10014-25C11-TEAM07/solo-travelling-assistant/releases/tag/android-main

Xem hướng dẫn chi tiết cho người dùng cuối tại [README.md](../README.md).

---

## Chạy cục bộ trên máy cá nhân

### Cách nhanh trên Windows

Từ thư mục gốc repo, chạy [`start-app.bat`](../start-app.bat) để tự động khởi động cả Backend FastAPI (`:8002`) và Expo Mobile & Web (`:8081`).

### Chạy thủ công

1. **Khởi động Backend** (từ thư mục gốc repo):

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 0.0.0.0 --port 8002
```

Kiểm tra backend hoạt động tại `http://127.0.0.1:8002/health` (`{"status":"ok"}`).

2. **Cài thư viện và cấu hình `mobile/.env`** (từ thư mục `mobile/`):

```powershell
cd mobile
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Chỉnh `EXPO_PUBLIC_API_URL` trong `mobile/.env`:
- Dùng với backend cục bộ trên cùng máy/Wi-Fi LAN: `http://<IPV4_WIFI_CUA_MAY>:8002` (tra bằng `ipconfig`).
- Hoặc dùng với backend production Railway: `https://solo-travelling-assistant.up.railway.app`.

3. **Khởi động Expo:**

```powershell
npx.cmd expo start --lan
```

- **Điện thoại (Expo Go):** Kết nối cùng Wi-Fi với máy tính rồi quét mã QR. Với iPhone, quét bằng Camera mặc định và đăng nhập cùng tài khoản Expo trên Expo Go và Expo CLI (`npx.cmd expo login`).
- **Sau khi sửa `.env`:** Nếu ứng dụng vẫn giữ địa chỉ API cũ, chạy lại bằng `npx.cmd expo start --lan --clear`.

## Expo Web cục bộ

- Chạy `npx.cmd expo start --web` hoặc nhấn **w** trong Terminal Expo để mở tại `http://localhost:8081`.
- Backend mặc định cho phép CORS từ `http://localhost:8081`, `http://127.0.0.1:8081`, `http://localhost:8082` và `http://127.0.0.1:8082`.
- Nếu mở Expo Web bằng IP Wi-Fi hoặc cổng khác, đặt biến `EXPO_WEB_ORIGINS` trước khi chạy Uvicorn:

```powershell
$env:EXPO_WEB_ORIGINS = 'http://localhost:8081,http://192.168.1.20:8081'
```

- `EXPO_WEB_ORIGINS` là địa chỉ **trang Web** được phép gọi API.
- `EXPO_PUBLIC_API_URL` là địa chỉ **máy chủ Backend**.

## Kiểm tra chất lượng

```powershell
npx.cmd tsc --noEmit
npm.cmd run lint
node --experimental-strip-types --test tests/*.test.mjs
```
