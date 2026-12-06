# MASTER Design System — Solo Travelling Assistant (Đà Lạt)

> **Source of Truth** cho toàn bộ giao diện ứng dụng mobile **Solo Travelling Assistant (TP.HCM ⇄ Đà Lạt)** trên Expo SDK 58 / React Native / Web.
> Tuân thủ kiến trúc token 3 lớp (`Primitive → Semantic → Component`) và các tiêu chuẩn `ui-ux-pro-max` (WCAG 2.1 AA, touch targets ≥ 44pt, safe areas, reduced motion, reduced transparency).

---

## 1. Tuyên ngôn thẩm mỹ & Tham chiếu ngành

### 1.1 Phong cách cốt lõi: **Sylvan Liquid Glass × Highland Editorial**
Kết hợp 3 trụ cột để tạo cảm giác **se lạnh 14°C–18°C, mát mẻ cây cối, sương sớm rừng thông Đà Lạt**, thoát hoàn toàn khỏi cảm giác thẻ trắng phẳng đại trà kiểu SaaS/AI:

1. **Apple iOS 26 Liquid Glass & Apple Weather**:
   - Không gian nền sống (Living Atmospheric Canvas) bằng ảnh rừng thông Đà Lạt phủ sương mờ dịu kết hợp dải mây sương se lạnh.
   - Bề mặt kính lỏng bán trong suốt (`GlassView` native trên iOS 26+, `BlurTargetView` + `BlurView` trên Android SDK 31+, `backdrop-filter: blur() saturate()` trên Web) có **viền khúc xạ sáng góc trên-trái (specular rim)**, ánh phản quang nhẹ 146° và bóng đổ chiều sâu Z-axis.
   - Thanh điều hướng đáy dạng **Floating Glass Capsule** tách rời viền màn hình, để nội dung trôi nhẹ phía sau lớp kính mờ.
2. **Polarsteps & AllTrails (Du lịch & Khám phá ngoài trời)**:
   - Ảnh địa điểm khổ rộng kiểu tạp chí (16:10), có lớp kính mờ chứa tiêu đề/badge đặt khéo léo lên cạnh ảnh.
   - Bố cục **Bento bất đối xứng (Asymmetric Bento)** thay cho các hàng thẻ đều tăm tắp giống nhau.
   - Bản đồ Live là trung tâm của màn hình Hành trình, các nút điều khiển nổi bằng kính mờ ngay trên bản đồ.
3. **Flighty (Telemetry chính xác thời gian thực)**:
   - Dữ liệu quan trọng cho người chạy xe máy một mình (km, nhiệt độ `14°C`, xác suất mưa `55%`, giờ khởi hành `05:30`, ETA, độ cao `1,500m`, ngân sách `2.1tr / 2.5tr`) được hiển thị bằng font monospace dạng số thẳng cột (`tabular-nums`) để liếc nhanh 1 giây là nắm trọn tình huống.

### 1.2 Design Dials (Cường độ thiết kế)

| Dial | Giá trị | Định hướng áp dụng |
|---|---|---|
| **Variance** | **8 / 10** (Bold / Asymmetric) | Bố cục Bento bất đối xứng (2:1, 1:2, thẻ nổi kích thước khác nhau), kết hợp ảnh toàn chiều ngang, thanh tab nổi lơ lửng và thẻ Hero đa lớp thay vì danh sách hộp phẳng lặp lại. |
| **Motion** | **8 / 10** (Expressive / Fluid) | Chuyển động chạy 100% trên UI thread với `react-native-reanimated`: spring physics tự nhiên (`damping: 18, stiffness: 165`), stagger xuất hiện theo nhịp (`40ms`), hiệu ứng parallax nhẹ cho nền rừng thông khi cuộn, trượt viên kính (morphing pill) cho Tab Bar / Segment / Theme Switcher. Tự động tắt/rút gọn khi bật `prefers-reduced-motion`. |
| **Density** | **5 / 10** (Balanced) | Nhịp khoảng cách 4/8pt thoáng vừa đủ (`16px` padding trang, `14px` gap khối, `16px` padding trong thẻ kính) để lớp kính thở và không gian sương rừng thông lộ ra giữa các khối. |

---

## 2. Kiến trúc Token 3 lớp (Primitive → Semantic → Component)

### 2.1 Layer 1 — Primitive Tokens (Bảng màu gốc "Sylvan Frost & Midnight Pine")

```text
/* Cool Highland Mist & Dew (Light canvas foundation) */
--glacier-50:   #F2FAF9
--glacier-100:  #E6F1EF   /* Nền sương sớm se lạnh */
--glacier-200:  #D2E6E3   /* Lớp sương sâu hơn ở viền dưới */
--glacier-300:  #B3D3CE

/* Dalat Pine Forest (Brand Evergreen) */
--pine-950:     #051918   /* Rừng thông đêm sâu */
--pine-900:     #082422   /* Mực chữ chính Light Mode */
--pine-850:     #0A3430   /* Kính rừng thông đậm (Hero Canopy) */
--pine-800:     #0A4D46   /* Màu thương hiệu chính Light Mode */
--pine-700:     #14665D
--pine-500:     #269E8C
--pine-400:     #44D4B6   /* Ngọc thông phát sáng Dark Mode */
--pine-200:     #B8EFE3
--pine-100:     #DCF6F1

/* Alpine Sky & Highland Rain (Cool Secondary) */
--alpine-700:   #155E7A   /* Xanh trời cao nguyên Light */
--alpine-400:   #6EC6ED   /* Xanh sương trăng Dark */
--alpine-100:   #E1F2FA

/* Cau Dat Dawn / Roasted Coffee Amber (Warm Focal Accent — dùng tiết chế!) */
--amber-800:    #8F3610   /* Chữ nhấn trên nền nhạt Light */
--amber-700:    #B84B1C   /* Nút ADAPT / điểm nhấn chính Light */
--amber-400:    #F28C52   /* Điểm nhấn ấm trên nền tối Dark */
--amber-100:    #FDECE3

/* Midnight Obsidian Pine (Dark canvas foundation) */
--abyss-950:    #071313   /* Nền đêm rừng thông */
--abyss-900:    #0B1C1C
--abyss-850:    #102423   /* Bề mặt kính tối */
--abyss-800:    #173130
--abyss-700:    #254846

/* Semantic Status Primitives */
--berry-700:    #B92B27   /* Danger Light */
--berry-400:    #FF827A   /* Danger Dark */
--moss-700:     #126942   /* Success Light */
--moss-400:     #49D697   /* Success Dark */
--ochre-700:    #945608   /* Warning Light */
--ochre-400:    #F5BE58   /* Warning Dark */
```

### 2.2 Layer 2 — Semantic Tokens (Light & Dark Mode — Đã kiểm chứng WCAG AA ≥ 4.5:1)

| Semantic Role | Light Mode — **Sương Sớm Rừng Thông** | Dark Mode — **Đêm Rừng Thông Sương** | Tỷ lệ tương phản kiểm chứng |
|---|---|---|---|
| `bg.canvas` | `#E6F1EF` + ảnh nền rừng thông phủ sương sáng | `#071313` + ảnh nền rừng thông sương đêm | — |
| `glass.surface` (Layer 1) | `rgba(244, 252, 250, 0.74)` | `rgba(16, 36, 35, 0.68)` | Đảm bảo đọc rõ chữ trên nền ảnh |
| `glass.clear` (Layer 2 — Dock / Pill) | `rgba(242, 251, 249, 0.62)` | `rgba(14, 34, 33, 0.62)` | Độ trong suốt cao hơn cho thanh nổi |
| `glass.inset` (Input / Sub-tile) | `rgba(224, 240, 237, 0.58)` | `rgba(25, 52, 50, 0.56)` | Không blur lồng nhau, chỉ dùng lớp phủ kính |
| `glass.canopy` (Layer 3 — Hero) | `rgba(10, 52, 48, 0.80)` | `rgba(9, 35, 34, 0.82)` | Kính xanh thông khói cho Hero & Passport |
| `glass.rimTop` (Specular Highlight) | `rgba(255, 255, 255, 0.88)` | `rgba(184, 244, 232, 0.28)` | Tạo gờ bắt sáng đặc trưng Liquid Glass |
| `glass.rimBottom` | `rgba(10, 77, 70, 0.16)` | `rgba(68, 212, 182, 0.10)` | Tách khối sắc nét ở cả 2 chế độ |
| `ink.primary` | `#082422` | `#EDF8F6` | Light `14.15:1` / Dark `14.91:1` (AAA) |
| `ink.secondary` | `#1D4340` | `#BAD6D1` | Light `9.43:1` / Dark `10.49:1` (AAA) |
| `ink.muted` | `#3A5F5B` | `#86AEA8` | Light `6.13:1` / Dark `6.65:1` (AA+) |
| `brand.primary` | `#0A4D46` (`onPrimary: #F4FCFA`) | `#44D4B6` (`onPrimary: #041E1A`) | Light `9.32:1` / Dark `9.40:1` (AAA) |
| `brand.coolAccent` | `#155E7A` (Alpine Sky) | `#6EC6ED` (Moonlit Mist) | Light `6.24:1` / Dark `8.44:1` (AA+) |
| `brand.warmAccent` | `#B84B1C` (`onAccent: #FFFFFF`) | `#F28C52` (`onAccent: #1E0B04`) | Light `5.17:1` / Dark `7.83:1` (AA+) |
| `hero.ink` / `hero.sub` | `#F2FCFA` / `#C4E6DF` | `#F2FCFA` / `#BAE0D9` | `12.98:1` / `10.17:1` (AAA) |
| `status.danger` | `#B92B27` trên `#FDECEB` | `#FF827A` trên `rgba(82, 24, 22, 0.72)` | ≥ 5.0:1 |
| `status.warning` | `#945608` trên `#FEF4E3` | `#F5BE58` trên `rgba(74, 52, 18, 0.72)` | ≥ 5.2:1 |
| `status.success` | `#126942` trên `#E2F6EC` | `#49D697` trên `rgba(18, 56, 39, 0.72)` | ≥ 5.5:1 |

> **Chế độ chuyển đổi Light / Dark / Tự động**: Giữ nguyên 100% tính năng chuyển đổi 3 chế độ (`Sáng · Sương Sớm` / `Tối · Đêm Thông` / `Tự động`) lưu bền vững qua `expo-secure-store` (native) và `localStorage` (web), có nút chuyển nhanh 1 chạm trên Trang chủ / Chi tiết / Đăng nhập và thanh trượt kính 3 chế độ trong Hồ sơ.

### 2.3 Layer 3 — Component Tokens & Liquid Glass Recipe

| Thành phần | Nền / Material | Blur & Saturation | Viền (Specular Rim) | Bo góc | Bóng đổ |
|---|---|---|---|---|---|
| `GlassCard` (Layer 1) | `glass.surface` + gradient sheen 146° | iOS: `GlassView(regular)` · Android: `BlurView(36)` · Web: `blur(18px) saturate(150%)` | `1px` (`rimTop` trên-trái, `rimBottom` dưới-phải) | `24px` | `0 10px 28px rgba(6,34,32,0.12)` (Light) / `0 12px 32px rgba(0,0,0,0.42)` (Dark) |
| `CanopyHeroGlass` (Layer 3) | `glass.canopy` + ánh xanh sương góc trên | `blur(22px) saturate(160%)` | `1px` `rgba(184,244,232,0.34)` | `28px` | `0 16px 38px rgba(5,28,26,0.28)` |
| `FloatingGlassDock` (Tab Bar) | `glass.clear` | iOS: `GlassView(clear)` · Android: `BlurView(42)` · Web: `blur(24px) saturate(170%)` | `1px` `rimTop` sắc nét | `999px` (capsule nổi cách đáy `12px + safeArea`) | `0 14px 36px rgba(5,28,26,0.20)` |
| `GlassInsetField` (Input / Sub-box) | `glass.inset` (không blur lồng) | — | `1px` bevel nội | `14px` | `inset 0 1px 2px` nhẹ |
| `GlassPillButton` (Toggle / Filter) | `glass.clear` / `brand.primary` khi active | `blur(12px)` | `1px` `rimTop` | `999px` | Min height `44px` |

---

## 3. Hệ thống Typography (Triple-Voice Travel Editorial)

Thoát khỏi kiểu 1 font sans phẳng đều bằng **3 giọng điệu chữ bổ trợ nhau** (100% hỗ trợ đầy đủ dấu tiếng Việt):

| Vai trò | Font chữ | Trọng lượng | Ứng dụng cụ thể |
|---|---|---|---|
| **Display / Destination Serif** | **Playfair Display** (fallback: `Georgia`) | `600 SemiBold`, `700 Bold`, `Italic` | Tiêu đề chào mừng (`Chào Đăng`), tên chuyến đi Hero (`Săn mây Cầu Đất & Cafe Chill`), tên thành phố/địa điểm nổi bật, tiêu đề Hộ chiếu hành trình & trích dẫn cảm nhận. |
| **UI & Reading Sans** | **Be Vietnam Pro** (fallback: System Sans) | `400`, `500`, `600`, `700`, `800` | Toàn bộ điều hướng, mô tả, nội dung chat AI, nút bấm, form, checklist — thiết kế riêng cho bộ dấu tiếng Việt. |
| **Telemetry Mono** | **JetBrains Mono** (fallback: System Mono) | `500 Medium`, `700 Bold` (`tabular-nums`) | Nhiệt độ `14°C – 23°C`, quãng đường `300.9 KM`, thời gian `05:30`, độ cao `1,500M`, xác suất mưa `55%`, phiên bản `v2`, ngân sách `2.1TR`. |

### Type Scale (Density 5/10)
- **Hero Display (Serif)**: `30–34px` / line-height `38–42px`, letter-spacing `-0.6px`
- **Screen Greeting (Serif)**: `26–28px` / line-height `34px`, letter-spacing `-0.4px`
- **Section Heading (Sans Bold)**: `17px` / line-height `22px`, letter-spacing `-0.2px`
- **Card Title (Sans Bold)**: `15–16px` / line-height `21px`
- **Body (Sans Regular/Medium)**: `14px` / line-height `21px`
- **Telemetry / Badge (Mono)**: `11–12px` / line-height `16px`, letter-spacing `+0.4px`

---

## 4. Thư viện Icon (Đề xuất lựa chọn cho người dùng duyệt)

Theo chuẩn `ui-ux-pro-max`, tuyệt đối **không dùng emoji làm icon cấu trúc**. Có 2 phương án kỹ thuật rõ ràng:

| Tiêu chí | **Phương án A (Khuyên dùng): Phosphor Icons** (`phosphor-react-native` + `react-native-svg`) | **Phương án B (OTA tức thì): `@expo/vector-icons`** (`Feather` + `Ionicons`) |
|---|---|---|
| **Thẩm mỹ với Liquid Glass** | Xuất sắc — hỗ trợ style **`duotone`** (2 lớp bán trong suốt đồng điệu tuyệt đối với kính lỏng!) + `regular` / `fill`. Đúng thư viện mặc định của `ui-ux-pro-max`. | Khá tốt — nét đơn mảnh (`Feather` / `Ionicons`), không có style `duotone`. |
| **Tác động phát hành Android** | Thêm `react-native-svg` làm đổi native fingerprint → CI `Android main release` tự build 1 bản APK mới (~10–15 phút) ở lần đầu, các lần sau cập nhật OTA bình thường. | Không đổi native fingerprint → cập nhật **OTA tức thì** trong ~2 phút mà không cần cài lại APK. |

---

## 5. Thay đổi bố cục chính theo từng màn hình (So với bản hiện tại)

### 5.1 Nền không gian & Thanh điều hướng (Toàn app)
- **Trước**: Nền màu kem phẳng `#F5F4EE`, thanh tab đáy dính sát cạnh màu trắng phẳng.
- **Sau**:
  - **Living Misty Pine Backdrop**: Ảnh nền rừng thông Đà Lạt phủ sương sớm (Light) và rừng thông sương đêm ánh trăng (Dark) kèm lớp sương mờ chuyển sắc se lạnh; nền cuộn parallax nhẹ (`0.18x`) tạo chiều sâu không gian.
  - **Floating Liquid Glass Tab Dock**: Thanh tab dạng viên nang kính trong suốt lơ lửng cách đáy, có viên kính active trượt mượt bằng spring physics và nút trung tâm **Trợ lý AI** dạng cầu kính phát sáng nhẹ.

### 5.2 Trang chủ (`Trang chủ` — Home Hub)
- **Trước**: Hàng dọc đơn điệu gồm 1 thanh memory trắng + 1 khối xanh đậm đặc + 4 ô vuông giống hệt nhau + thẻ thời tiết + danh sách checklist dài.
- **Sau (Asymmetric Bento — Variance 8/10)**:
  1. **Floating Atmospheric Header**: Dòng telemetry Mono (`ĐÀ LẠT · 15°C · 1,500M`), lời chào Serif (`Chào Đăng`), 2 nút tròn kính nổi (Đổi Sáng/Tối & Hỏi AI) và chip Hồ sơ AI gọn nhẹ (nhấn để mở rộng/sửa).
  2. **Canopy Liquid Glass Mission Hero**: Khối kính rừng thông khói đa lớp có ảnh mờ Đà Lạt tinh tế ở góc, tiêu đề chuyến đi bằng **Playfair Display**, vòng/thanh tiến độ có phát sáng hổ phách, dải telemetry Flighty dạng Mono (`3N2Đ · 300.9 KM · 2.1TR/2.5TR`), và cụm nút kính vát cạnh (`Bản đồ Live` + `1-Tap ADAPT`).
  3. **Bento Khám phá bất đối xứng (2:1 + 1:2)**:
     - Hàng 1: Thẻ rộng 2/3 **Homestay view rừng thông** (có ảnh thumbnail mờ + kính) bên trái + thẻ dọc 1/3 **Cafe săn mây** bên phải.
     - Hàng 2: Thẻ vuông 1/3 **Ẩm thực nóng** bên trái + thẻ rộng 2/3 **Dán Review MXH → AI trích xuất** ánh hổ phách bên phải.
  4. **Apple Weather Frost Strip (`Thời tiết dọc tuyến QL20`)**: Thẻ kính mờ trong suốt hiển thị dải nhiệt độ chuyển từ nóng TP.HCM (`33°C`) sang se lạnh Đà Lạt (`14°C`), sửa triệt để lỗi cắt chữ tên trạm (`Đèo Prenn · Đ...`).
  5. **Deck Chuẩn bị gọn gàng**: Thẻ kính có vòng tiến độ `1/11`, mặc định hiện 3 mục ưu tiên cao nhất và mở rộng mượt bằng spring animation.

### 5.3 Khám phá (`Khám phá` — Explore) & Chi tiết địa điểm
- **Trước**: Thanh chip danh mục bị che/cắt khuất phía sau thanh lọc phụ (lỗi layout trên ảnh chụp #4), thẻ địa điểm chỉ là hộp trắng xếp chồng.
- **Sau**:
  - Sửa triệt để lỗi che chip danh mục bằng container cố định chiều cao rõ ràng (`minHeight: 48`) tách biệt với hàng lọc nhanh.
  - Thanh tìm kiếm & nút `Bản đồ` nằm trong 1 cụm **Liquid Glass Bar** nổi; bên dưới là dải chip kính trong suốt.
  - **Thẻ địa điểm kiểu Polarsteps**: Ảnh lớn 16:10 tràn khung, cụm badge đánh giá + danh mục nổi bằng kính lỏng trên ảnh, phần nội dung dưới nền kính mờ có trích dẫn cộng đồng bằng Serif nghiêng (`Italic`) cực kỳ "du lịch".
  - **Chi tiết địa điểm**: Ảnh bìa cao tràn tai thỏ, cụm 4 ô Bento thông số kính (Giá / Đường / Không gian / Giờ mở) dùng số Mono.

### 5.4 Hành trình & Bản đồ Live (`Hành trình` — Trip) + **Sửa lỗi Bản đồ**
- **Sửa lỗi Bản đồ (Bắt buộc)**:
  - **Xóa bỏ hoàn toàn** 2 layer CartoDB (`Bản đồ Tối` & `Bản đồ Sáng` gây lỗi `API KEY REQUIRED carto.com/basemaps/apikey`).
  - **Chỉ giữ đúng 2 layer sạch không cần API key**: **`Đường phố (OSM)`** (mặc định) và **`Vệ tinh`** (Esri World Imagery).
  - Popup và nút điều khiển Leaflet vẫn đồng bộ theme Sáng/Tối mượt mà mà không đụng tới tile bên thứ ba yêu cầu key.
- **Nâng cấp bố cục (Polarsteps × Flighty)**:
  - Bản đồ cao hơn (`380px+`) đóng khung bo lớn như cửa sổ kính; thanh chuyển tab (`Bản đồ Live · Lịch trình · Nhật ký`) và nút `Mô phỏng` / `GPS` nổi bằng **Liquid Glass**.
  - Thẻ **Chặng tiếp theo** thiết kế kiểu bảng đồng hồ Flighty (số km & ETA lớn bằng JetBrains Mono + nút Check-in và Maps gọn sắc).
  - Tab **Lịch trình**: Đường ray timeline phát sáng xanh ngọc thông nối các thẻ kính mờ bán trong suốt, chạm vào bung chi tiết mượt bằng Reanimated spring.

### 5.5 Trợ lý AI (`Trợ lý AI`) & Hồ sơ (`Hồ sơ`)
- **Trợ lý AI**: Bối cảnh sương thông phía sau cuộc trò chuyện, bong bóng trả lời của AI là thẻ **Liquid Glass** nổi bật chiều sâu đối lập với bong bóng người dùng màu thông đậm, thanh nhập chat nổi bằng kính mờ phía trên Tab Dock.
- **Hồ sơ**: Bỏ khối xanh đặc nặng nề hiện tại → thay bằng **Rider Passport Glass Card** nhẹ và sang; thẻ **Giao diện & Hiển thị** dùng thanh trượt viên kính (`Sáng · Tối · Tự động`) có animation trượt spring mượt.

---

## 6. Hệ thống Chuyển động (Motion 8/10 — UI Thread `react-native-reanimated`)

| Hiệu ứng | Thông số vật lý | Áp dụng |
|---|---|---|
| **Stagger Reveal** | `FadeInDown.springify().damping(18).stiffness(160)`, delay `40ms × index` (tối đa 6 phần tử đầu) | Các khối Bento Trang chủ, thẻ Khám phá, bước Timeline |
| **Morphing Glass Pill** | `withSpring({ damping: 20, stiffness: 210, mass: 0.8 })` | Tab Bar đáy, Segment Bản đồ/Lịch trình/Nhật ký, Bộ chọn Sáng/Tối/Tự động |
| **Tactile Press** | `scale: 0.975` + tăng độ sáng viền specular (`120ms`) | Toàn bộ nút chính, thẻ Bento, thẻ địa điểm (không làm xô lệch layout) |
| **Backdrop Parallax** | `translateY = interpolate(scrollY, [0, 400], [0, -28])` | Ảnh nền rừng thông sương Đà Lạt tạo chiều sâu thực khi cuộn |
| **Reduced Motion** | Đọc `useReducedMotion()` của Reanimated + CSS `@media (prefers-reduced-motion: reduce)` | Bỏ dịch chuyển/parallax, chỉ giữ chuyển đổi tức thì hoặc fade nhẹ |

---

## 7. Checklist kiểm chứng trước khi phát hành

- [ ] Không còn lỗi `API KEY REQUIRED` trên bản đồ (chỉ còn `Đường phố (OSM)` và `Vệ tinh`).
- [ ] Sửa lỗi che/cắt dải chip danh mục ở màn hình Khám phá và lỗi cắt tên trạm thời tiết.
- [ ] Mọi cặp chữ/nền trên cả Light Mode (`Sương Sớm Rừng Thông`) và Dark Mode (`Đêm Rừng Thông Sương`) đạt WCAG AA ≥ 4.5:1 (có unit test tự động `theme-contrast.test.mjs`).
- [ ] Fallback an toàn khi bật `Reduce Transparency` hoặc trên thiết bị Android cũ (tăng opacity nền kính đảm bảo dễ đọc).
- [ ] Vùng chạm tối thiểu ≥ 44pt, tôn trọng safe-area trên màn hình có tai thỏ / gesture bar.
- [ ] `npx tsc --noEmit`, `npm run lint`, `node --experimental-strip-types --test tests/*.test.mjs`, và `expo export --platform web` đều PASS 0 lỗi.
