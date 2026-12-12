# 2026-12-12 — Thiết lập tự động deploy bản Web lên Cloudflare Workers

## Tóm tắt
Thiết lập quy trình CI/CD tự động build và deploy bản Expo Web lên Cloudflare Workers (`https://travelling-assistant.solotrip.workers.dev`) mỗi khi có cập nhật mới trên nhánh `main` (đồng thời chạy kiểm tra dry-run trên mọi Pull Request vào `main`).

---

## Các thay đổi chính
1. **Cấu hình Cloudflare Workers Static Assets (`mobile/wrangler.jsonc`)**:
   - Trỏ đúng Worker `travelling-assistant`, `compatibility_date: "2026-12-12"`, phục vụ thư mục `./dist` với `not_found_handling: "single-page-application"`.
   - Bật sẵn `observability.enabled = true` và `observability.traces.enabled = true`.
   - Bổ sung `.wrangler/` vào `mobile/.gitignore`.
2. **Script chuẩn hóa asset xuất bản (`mobile/scripts/prepare-cloudflare-dist.mjs`, `mobile/package.json`)**:
   - Thêm script `npm run build:web` (`expo export --platform web && node ./scripts/prepare-cloudflare-dist.mjs`) không làm thay đổi `dependencies` (giữ nguyên Expo Android EAS fingerprint).
   - Tự động kiểm tra `dist/index.html` và loại bỏ các file tĩnh vượt quá ngưỡng an toàn `24 MiB` khỏi `dist/` trước khi upload (tránh lỗi giới hạn cứng `25 MiB`/file của Cloudflare Workers Static Assets — cụ thể lọc `videos/183315-870892242_medium.mp4` 56.09 MiB, video này tự động fallback phát trực tiếp qua Railway `/media/login-videos/` bằng `SequentialVideoBackdrop`).
3. **GitHub Actions workflow (`.github/workflows/web-main-release.yml`)**:
   - **Trên PR vào `main`**: chạy `tsc --noEmit`, unit tests `tests/*.test.mjs`, `npm run build:web` và `npx wrangler@4 deploy --dry-run` (không cần secret).
   - **Khi push / merge vào `main` (hoặc bấm Run workflow thủ công)**: tải artifact `mobile/dist` đã kiểm định, kiểm tra `/health` của Railway, deploy lên Worker `travelling-assistant` qua `cloudflare/wrangler-action@v3` với `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`, và smoke-test URL production `https://travelling-assistant.solotrip.workers.dev`.
4. **Cấu hình biến GitHub & tài liệu (`README.md`)**:
   - Đã thiết lập sẵn biến repository `CLOUDFLARE_ACCOUNT_ID` trên GitHub.
   - Cập nhật mục triển khai trong `README.md`.

## Kiểm chứng thực tế
- `npx tsc --noEmit`: **0 lỗi**.
- `node --experimental-strip-types --test tests/*.test.mjs`: **100% PASS**.
- `npm run build:web`: export thành công `mobile/dist`, tự động lọc `videos/183315-870892242_medium.mp4` (`56.09 MiB`), còn `65` file (`70.19 MiB`, file lớn nhất `19.15 MiB < 25 MiB`).
- `npx wrangler@4 deploy --dry-run`: **PASS** (`Read 102 files from the assets directory`, `0` lỗi cấu hình).
