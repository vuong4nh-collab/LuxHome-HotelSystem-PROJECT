# LuxHome Hotel Management System

Hệ thống Quản lý Khách sạn đa giao diện bao gồm **Backend RESTful API + Socket.IO (cấu hình nền)**, **Staff Web Dashboard** và **Customer Mobile PWA App**.

---

## Kiến Trúc & Công Nghệ

```text
LuxHome-HotelSystem-PROJECT/
├── backend/                  ← Node.js + Express + Sequelize ORM + MySQL2 + Socket.IO
│   ├── src/
│   │   ├── config/           ← Cấu hình Sequelize/MySQL
│   │   ├── jobs/             ← Cron job hết hạn thanh toán (paymentExpiry.job.js)
│   │   ├── middlewares/      ← Xác thực JWT/Cookie, phân quyền RBAC, rate limiter, xử lý lỗi
│   │   ├── models/           ← Sequelize Models (Hotels, Rooms, Bookings, Orders, Partners, Audit...)
│   │   ├── modules/          ← auth, hotels, rooms, customers, bookings, checkin, housekeeping,
│   │   │                        services, invoices, payments, orders, tours, car-rentals,
│   │   │                        service-requests, staff, audit, dashboard, notifications, ai
│   │   ├── services/         ← Email SMTP, Audit log, Guest payment access
│   │   └── utils/            ← Booking code, mã hóa CCCD (AES-256-GCM), xử lý giá VND
│   ├── test/                 ← Bộ test tự động (node --test)
│   ├── uploads/rooms/        ← Ảnh thumbnail phòng tải lên từ Staff Web (phát sinh khi chạy)
│   ├── .env.example          ← Mẫu biến môi trường Backend
│   └── Dockerfile            ← node:20-alpine
├── frontend/
│   ├── staff-web/            ← Web Admin / Receptionist (React 18 + Vite 5, Port 3001)
│   └── customer-pwa/         ← PWA Khách hàng đặt phòng, tour & thuê xe (React 18 + Vite 5, Port 3000/3002)
├── database/
│   ├── schema.sql            ← Schema MySQL khởi tạo tự động
│   ├── seed.sql              ← Dữ liệu mẫu (chuỗi khách sạn, 3 role, 7 tài khoản demo, phòng, dịch vụ...)
│   └── migrations/           ← 18 migration nâng cấp schema và dữ liệu (001–018)
├── .github/workflows/
│   └── ci-cd.yml             ← GitHub Actions (test backend, build 2 frontend, validate Docker build)
├── .env.example              ← Mẫu biến môi trường gốc cho Docker Compose
└── docker-compose.yml        ← Điều phối 4 container (db, backend, staff-web, customer-pwa)
```

---

## Vai Trò & Phân Quyền

Hệ thống sử dụng **3 role**:

| Role | Phạm vi |
|---|---|
| **Admin** | Quản trị hệ thống, dashboard thống kê, quản lý nhân viên, cập nhật bảng giá, xem audit log, quản lý đối tác & dịch vụ, thêm/sửa/xóa phòng và tải ảnh thumbnail phòng |
| **Receptionist** | Vận hành đặt phòng, check-in/check-out, sơ đồ phòng (đổi trạng thái), dịch vụ phòng, buồng phòng, hóa đơn, xác nhận thanh toán tại quầy và xử lý yêu cầu tour/xe |
| **Customer** | Sử dụng Customer PWA, đăng nhập mật khẩu/OTP email, quản lý hồ sơ, xem và theo dõi đặt phòng/đơn hàng của chính mình |

- **Staff Web** chỉ cho phép `Admin` và `Receptionist` đăng nhập.
- Nhân viên mới tạo hoặc vừa reset mật khẩu nhận mật khẩu tạm một lần và bắt buộc đổi mật khẩu (`PasswordChangeGate`) trước khi sử dụng chức năng khác.
- Giá và tổng tiền trên booking/order được lưu dạng **price snapshot**, không đổi khi Admin cập nhật bảng giá.
- Khi nâng cấp dữ liệu từ role cũ bằng migration `013_consolidate_three_roles.sql`:
  `Manager`, `ChainAdmin`, `AreaManager`, `PropertyManager` → `Admin`;
  `Staff`, `Housekeeping` → `Receptionist`; `Customer` giữ nguyên.

---

## Yêu Cầu Môi Trường

### Chạy bằng Docker (khuyến nghị)
- **Docker Desktop** (hoặc Docker Engine) có hỗ trợ **Docker Compose v2** (`docker compose`)
- **Node.js ≥ 20** (tuỳ chọn, chỉ cần nếu muốn sinh secret nhanh hoặc chạy test cục bộ)
- Các cổng trống trên máy host: `3000`, `3001`, `3002`, `3307`, `5000`

### Chạy thủ công không dùng Docker
- **Node.js 20+** và **npm** (Dockerfile sử dụng `node:20-alpine`)
- **MySQL 8.0** (cổng mặc định `3306`)
- Các cổng trống trên máy host: `3000`, `3001`, `5000`

---

## Hướng Dẫn Cài Đặt & Chạy Nhanh

### Cách 1: Chạy bằng Docker Compose (khuyến nghị)

#### Bước 1. Clone repository

```bash
git clone https://github.com/vuong4nh-collab/LuxHome-HotelSystem-PROJECT.git
cd LuxHome-HotelSystem-PROJECT
```

#### Bước 2. Tạo các file môi trường `.env`

> **Lưu ý:** Repo chỉ có file mẫu tại `.env.example`, `backend/.env.example` và `frontend/customer-pwa/.env.example`. Thư mục `frontend/staff-web/` **không có** `.env.example` (xem mục [Cấu hình biến môi trường](#cấu-hình-biến-môi-trường)).

**Trên macOS / Linux (Bash):**
```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/customer-pwa/.env.example frontend/customer-pwa/.env
```

**Trên Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\customer-pwa\.env.example frontend\customer-pwa\.env
```

#### Bước 3. Sinh khóa bảo mật & cấu hình tối thiểu

Sinh chuỗi ngẫu nhiên 64 ký tự hex (dùng cho `JWT_SECRET` và `ID_ENC_KEY`, mỗi biến nên dùng **một giá trị khác nhau**):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Mở **file `.env` ở thư mục gốc** và điền tối thiểu:
- `JWT_SECRET=<chuỗi_ngẫu_nhiên_tối_thiểu_32_ký_tự>` (**bắt buộc** — `docker-compose.yml` và `backend/src/app.js` sẽ từ chối khởi động nếu để trống, ngắn hơn 32 ký tự hoặc dùng placeholder).
- Tuỳ chọn: thêm `GEMINI_API_KEY=<key>` nếu muốn dùng Gemini AI cho LuxBot (nếu không cấu hình, chatbot vẫn trả lời được 3 nhóm FAQ cố định).

Mở **file `backend/.env`** và điền:
- `JWT_SECRET=<cùng_hoặc_khác_chỉ_cần_>=32_ký_tự>` (khi chạy Docker, `JWT_SECRET` trong `.env` gốc sẽ ghi đè lên `backend/.env`).
- `ID_ENC_KEY=<chuỗi_64_ký_tự_hex>` (bắt buộc nếu sử dụng chức năng mã hóa/giải mã CCCD AES-256-GCM khi check-in).
- `PAYMENT_WEBHOOK_SECRET=<chuỗi_ngẫu_nhiên>` (bắt buộc nếu sử dụng webhook/sandbox thanh toán).
- Tuỳ chọn: cấu hình `SMTP_*` (gửi email OTP/xác nhận đơn/hóa đơn), `MOMO_*`, `ZLP_*`, `BANK_*`, `GEMINI_API_KEY`.

> **Quan trọng về thứ tự ưu tiên trong Docker Compose:** Service `backend` nạp `backend/.env` trước, sau đó block `environment:` trong `docker-compose.yml` sẽ **ghi đè** các biến: `NODE_ENV`, `PORT`, `DB_HOST=db`, `DB_PORT=3306`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CLIENT_STAFF_URL`, `CLIENT_CUSTOMER_URL`, `GEMINI_API_KEY`.

#### Bước 4. Khởi chạy Docker Compose

```bash
docker compose up -d --build
```

Kiểm tra trạng thái container:

```bash
docker compose ps
```

Các địa chỉ truy cập sau khi khởi động xong:
- **Staff Web Dashboard (Admin / Receptionist):** http://localhost:3001
- **Customer PWA (Khách hàng):** http://localhost:3002 (hoặc http://localhost:3000)
- **Backend REST API:** http://localhost:5000/api
- **Health check:** http://localhost:5000/health
- **MySQL 8.0 (từ máy host):** `localhost:3307` (database: `hotel_management`, user mặc định: `hotel_user`)

#### Bước 5. Khởi tạo & nâng cấp database trong Docker

- Với **volume database mới**, Docker tự động chạy `schema.sql`, `seed.sql` và các migration được gắn trong `docker-entrypoint-initdb.d` (`002`–`013`, `015`–`018`). Migration `001` đã được gộp sẵn trong `schema.sql`; các bảng của migration `014` (`partners`, `partner_services`, `service_requests`, `email_otps`) cùng bảng `stay_registrations`, `guest_payment_tokens`, `audit_logs`, `checkout_idempotency`, `auth_refresh_sessions` được backend tự động đồng bộ (`sync()`) và tự seed 4 đối tác / 8 gói dịch vụ mẫu khi khởi động.
- Với **volume database đã tồn tại**, các script trong `docker-entrypoint-initdb.d` **không tự chạy lại**. Để áp dụng thủ công một migration trên Docker (ví dụ `013` và `018`):

```powershell
docker compose cp .\database\migrations\013_consolidate_three_roles.sql db:/tmp/013_consolidate_three_roles.sql
docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" hotel_management < /tmp/013_consolidate_three_roles.sql'
docker compose exec -T db rm /tmp/013_consolidate_three_roles.sql

docker compose cp .\database\migrations\018_admin_staff_pricing_audit.sql db:/tmp/018_admin_staff_pricing_audit.sql
docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" hotel_management < /tmp/018_admin_staff_pricing_audit.sql'
docker compose exec -T db rm /tmp/018_admin_staff_pricing_audit.sql
```

*(Nếu muốn xóa toàn bộ dữ liệu cũ và khởi tạo lại từ đầu: `docker compose down -v && docker compose up -d --build`.)*

---

### Cách 2: Chạy Thủ Công Không Dùng Docker

#### Bước 1. Khởi tạo MySQL Database

```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS hotel_management CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p hotel_management < database/schema.sql
mysql -u root -p hotel_management < database/seed.sql
```

Áp dụng các migration bổ sung theo thứ tự (tùy theo phiên bản database hiện có; bỏ qua `001` nếu vừa chạy `schema.sql` mới nhất):

```bash
mysql -u root -p hotel_management < database/migrations/002_hotel_search_demo_rooms.sql
mysql -u root -p hotel_management < database/migrations/003_actor_role_consolidation.sql
mysql -u root -p hotel_management < database/migrations/004_city_location_hotel_search.sql
mysql -u root -p hotel_management < database/migrations/005_tour_car_unified_order.sql
mysql -u root -p hotel_management < database/migrations/006_demo_tour_car_orders.sql
mysql -u root -p hotel_management < database/migrations/007_checkout_idempotency.sql
mysql -u root -p hotel_management < database/migrations/008_optional_branch_attribution.sql
mysql -u root -p hotel_management < database/migrations/009_auth_refresh_sessions.sql
mysql -u root -p hotel_management < database/migrations/010_booking_checkin_mvp.sql
mysql -u root -p hotel_management < database/migrations/011_payment_qr_order_support.sql
mysql -u root -p hotel_management < database/migrations/012_payment_provider_fields.sql
mysql -u root -p hotel_management < database/migrations/013_consolidate_three_roles.sql
mysql -u root -p hotel_management < database/migrations/014_partner_tour_car_requests.sql
mysql -u root -p hotel_management < database/migrations/015_checkin_checkout_flow.sql
mysql -u root -p hotel_management < database/migrations/016_guest_payment_access_tokens.sql
mysql -u root -p hotel_management < database/migrations/017_remove_booking_qr_tokens.sql
mysql -u root -p hotel_management < database/migrations/018_admin_staff_pricing_audit.sql
```

#### Bước 2. Chạy Backend API (Terminal 1)

```bash
cd backend
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
# Chỉnh DB_HOST=localhost, DB_PORT=3306, DB_USER, DB_PASSWORD, JWT_SECRET (>=32 ký tự),
# ID_ENC_KEY (64 hex chars), PAYMENT_WEBHOOK_SECRET trong backend/.env
npm run dev
```

#### Bước 3. Chạy Staff Web (Terminal 2)

```bash
cd frontend/staff-web
npm install
# (Tuỳ chọn) Tạo frontend/staff-web/.env với nội dung:
# VITE_API_URL=http://localhost:5000/api
npm run dev
```

#### Bước 4. Chạy Customer PWA (Terminal 3)

```bash
cd frontend/customer-pwa
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npm run dev
```

> **Lưu ý proxy khi chạy không dùng Docker:** Cả `frontend/staff-web/vite.config.js` và `frontend/customer-pwa/vite.config.js` đang đặt target proxy `/api` và `/uploads` là `http://backend:5000` (tên service trong Docker). Nếu chạy thủ công ngoài Docker:
> - Đặt `VITE_API_URL=http://localhost:5000/api` trong `.env` của từng frontend để gọi trực tiếp API, và
> - Nếu cần hiển thị ảnh upload đường dẫn tương đối (`/uploads/rooms/...`) qua dev server frontend, tạm đổi `http://backend:5000` thành `http://localhost:5000` trong `vite.config.js` (không commit nếu vẫn dùng Docker).

---

## Cấu Hình Biến Môi Trường

### 1. File `.env` gốc (dùng cho `docker-compose.yml`)

| Biến | Bắt buộc | Mặc định / Ghi chú |
|---|---|---|
| `DB_ROOT_PASSWORD` | Không | `rootpassword` |
| `DB_NAME` | Không | `hotel_management` |
| `DB_USER` | Không | `hotel_user` |
| `DB_PASSWORD` | Không | `hotel123` |
| `JWT_SECRET` | **Có** | Chuỗi ngẫu nhiên ≥ 32 ký tự, không dùng placeholder |
| `JWT_EXPIRES_IN` | Không | `30m` trong `.env.example` (hiện backend cố định access token `30m`, refresh session `7 ngày`) |
| `PAYMENT_WEBHOOK_SECRET` | Tuỳ tính năng | Khóa bí mật chia sẻ với cổng thanh toán / webhook |
| `ENABLE_PAYMENT_SANDBOX` | Không | `false` (chỉ bật `true` khi `NODE_ENV=development` để test `/api/payments/sandbox-confirm`) |
| `GEMINI_API_KEY` | Không | Không có sẵn trong `.env.example`, nhưng `docker-compose.yml` đọc từ `.env` gốc để truyền vào backend |
| `VITE_PAYMENT_QR_IMAGE_URL` | Không | Mặc định `/my-payment-qr.png` |
| `NODE_ENV` | Không | `development` |
| `PORT` | Không | `5000` |

### 2. File `backend/.env`

| Nhóm | Biến | Bắt buộc | Mô tả |
|---|---|---|---|
| **Database** | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Có (manual) | Docker tự ghi đè `DB_HOST=db`, `DB_PORT=3306` |
| **App & CORS** | `NODE_ENV`, `PORT`, `CLIENT_STAFF_URL`, `CLIENT_CUSTOMER_URL`, `PWA_URL`, `PUBLIC_API_URL` | Một phần | `CLIENT_STAFF_URL` / `CLIENT_CUSTOMER_URL` cấu hình CORS; `PUBLIC_API_URL` dùng cho callback thanh toán |
| **Auth & Mã hóa** | `JWT_SECRET`, `ID_ENC_KEY` | `JWT_SECRET` bắt buộc | `JWT_SECRET` ≥ 32 ký tự; `ID_ENC_KEY` đúng **64 ký tự hex** (AES-256-GCM cho CCCD) |
| **AI Concierge** | `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | Không | Mặc định fallback: `gemini-2.5-flash` → `gemini-2.5-pro` → `gemini-2.0-flash`; thiếu key sẽ dùng 3 FAQ cứng |
| **Email SMTP** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Không | Gmail cần **App Password 16 ký tự** (bỏ khoảng trắng); `SMTP_SECURE=true` cho port `465`, `false` cho `587`. Thiếu SMTP sẽ tắt gửi email (OTP/xác nhận/hóa đơn) |
| **Thanh toán VietQR** | `BANK_ID`, `BANK_ACCOUNT`, `BANK_ACCOUNT_NAME`, `BANK_NAME` | Không | Thông tin tài khoản nhận chuyển khoản VietQR (nên thay bằng tài khoản môi trường của bạn, không dùng thông tin mẫu trong production) |
| **MoMo / ZaloPay** | `MOMO_PARTNER_CODE`, `MOMO_ACCESS_KEY`, `MOMO_SECRET_KEY`, `MOMO_ENDPOINT`, `MOMO_QUERY_ENDPOINT`, `ZLP_APP_ID`, `ZLP_KEY1`, `ZLP_KEY2`, `ZLP_ENDPOINT`, `ZLP_QUERY_ENDPOINT` | Không | Endpoint mặc định trỏ tới sandbox MoMo/ZaloPay |
| **Webhook** | `PAYMENT_WEBHOOK_SECRET`, `ENABLE_PAYMENT_SANDBOX` | Tuỳ tính năng | Xác thực webhook & endpoint sandbox dev/test |

### 3. Frontend (`.env`)

| Ứng dụng | Biến | Mặc định khi Docker | Ghi chú |
|---|---|---|---|
| `frontend/staff-web` | `VITE_API_URL` | `http://localhost:5000/api` | Nếu không đặt, `src/api.js` fallback về `/api` (dùng Vite proxy). Chưa có file `.env.example` |
| `frontend/customer-pwa` | `VITE_API_URL` | `/api` | `.env.example` đặt `http://localhost:5000/api`; khi chạy Docker được ghi đè thành `/api` |
| `frontend/customer-pwa` | `VITE_PAYMENT_QR_IMAGE_URL` | `/my-payment-qr.png` | Đường dẫn ảnh QR tĩnh hiển thị ở bước thanh toán chuyển khoản |

---

## Kiểm Thử & Build

```bash
# Chạy toàn bộ test tự động backend (node:test)
cd backend
node --test

# Kiểm tra build production của 2 frontend
cd ../frontend/staff-web
npm run build

cd ../frontend/customer-pwa
npm run build
```

---

## Tài Khoản Đăng Nhập Thử Nghiệm

Toàn bộ tài khoản demo trong `database/seed.sql` sử dụng mật khẩu: **`Password@123`**

| Vai Trò | Email | Ghi chú |
|---|---|---|
| **Admin** | `admin@hotel.com` | Toàn quyền Staff Web |
| **Admin** | `chainadmin@luxstay.vn` | Admin chuỗi (đã gộp về role `Admin`) |
| **Admin** | `area.manager@luxstay.vn` | Admin khu vực (đã gộp về role `Admin`) |
| **Admin** | `manager@hotel.com` | Admin chi nhánh (đã gộp về role `Admin`) |
| **Receptionist** | `receptionist@hotel.com` | Vận hành lễ tân |
| **Receptionist** | `housekeeping@hotel.com` | Buồng phòng (đã gộp về role `Receptionist`) |
| **Customer** | `customer@hotel.com` | Khách hàng trên Customer PWA |

---

## Xử Lý Sự Cố Thường Gặp (Troubleshooting)

1. **`JWT_SECRET must be a non-placeholder secret of at least 32 characters`**
   → Kiểm tra biến `JWT_SECRET` trong `.env` gốc (khi chạy Docker) hoặc `backend/.env` (khi chạy thủ công). Sinh mới bằng `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
2. **Lỗi không kết nối được MySQL (`ECONNREFUSED`)**
   → Chạy Docker: kiểm tra `docker compose ps` xem `hotel_db` đã `healthy` chưa. Chạy thủ công: dùng `DB_HOST=localhost`, `DB_PORT=3306` (nếu kết nối từ máy host tới MySQL trong Docker thì dùng cổng **`3307`**).
3. **Thay đổi code nhưng Docker frontend chưa cập nhật**
   → Khởi động lại container tương ứng: `docker compose restart staff-web customer-pwa` (hoặc `docker compose up -d --build`).
4. **Không tải được ảnh thumbnail phòng (`/uploads/rooms/...`) trên máy dev thủ công**
   → Xem lưu ý proxy `/uploads` ở Bước 4 của Cách 2. Ảnh tải lên được lưu tại `backend/uploads/rooms/` và yêu cầu định dạng `JPG`, `PNG` hoặc `WEBP`, dung lượng ≤ 5 MB.
5. **Email OTP không gửi được**
   → Kiểm tra log backend: nếu thấy `[email] SMTP is not configured; outgoing email is disabled`, hãy cấu hình đầy đủ `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` trong `backend/.env`.
6. **PowerShell báo `npm.ps1 cannot be loaded because running scripts is disabled`**
   → Gọi trực tiếp `npm.cmd` (ví dụ `npm.cmd install`) hoặc `node --test` thay vì `npm test`.
7. **LuxBot trả lời fallback thay vì Gemini AI**
   → Kiểm tra `GEMINI_API_KEY` trong `.env` gốc (Docker) hoặc `backend/.env` (manual). Khi chưa cấu hình hoặc hết quota, chatbot chỉ trả lời tự động 3 nhóm FAQ cố định (ăn sáng, WiFi, đưa đón sân bay).

---

## Quy Trình CI (GitHub Actions)

Workflow tại `.github/workflows/ci-cd.yml` hiện thực hiện **CI và kiểm tra build Docker** (chưa push image lên registry hay deploy tự động lên server):

1. **Backend CI (`test-backend`)**: Chạy `node --test` trên Node.js 20 kèm service container MySQL 8.0.
2. **Staff Web CI (`build-staff-web`)**: Chạy `npm ci && npm run build` cho `frontend/staff-web`.
3. **Customer PWA CI (`build-customer-pwa`)**: Chạy `npm ci && npm run build` cho `frontend/customer-pwa`.
4. **Docker Build Validation (`docker-build-and-deploy`)**: Khi push lên `main`/`master`, chạy `docker compose build` để xác nhận toàn bộ image đóng gói thành công.

---

## Danh Sách Nhóm API Chính (Backend)

| Nhóm | Prefix / Endpoint tiêu biểu |
|---|---|
| **Health** | `GET /health`, `GET /api` |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`, `PUT /api/auth/change-password` |
| **Quản lý nhân viên (Admin)** | `GET/POST /api/staff`, `PATCH /api/staff/:id`, `PATCH /api/staff/:id/status`, `POST /api/staff/:id/reset-password` |
| **Audit log (Admin)** | `GET /api/audit-logs` (chỉ đọc; lọc theo actor, action, thời gian) |
| **Khách sạn & Địa điểm** | `GET /api/hotels/cities`, `GET /api/hotels/search`, `GET /api/locations` |
| **Phòng & Thumbnail** | `GET /api/rooms` (hỗ trợ lọc `city_id`, `city`, `hotel_id`, `hotel_branch_id`), `GET /api/rooms/available`, `GET /api/rooms/types`, `POST /api/rooms`, `PUT /api/rooms/:id`, `POST /api/rooms/thumbnail` (Admin), `PATCH /api/rooms/:id/status`, `DELETE /api/rooms/:id`, `PATCH /api/rooms/types/:id/price` (Admin) |
| **Đặt phòng & Tra cứu** | `POST /api/bookings`, `GET /api/bookings/:id`, `PUT /api/bookings/:id/cancel`, `GET /api/bookings/staff/lookup`, `POST /api/bookings/lookup` |
| **Check-in / Check-out** | `POST /api/checkin/:bookingId`, `POST /api/checkout/:bookingId` |
| **Buồng phòng** | `GET /api/housekeeping/tasks`, `PATCH /api/housekeeping/tasks/:id/status` |
| **Dịch vụ & Giá (Admin)** | `GET /api/services`, `POST /api/service-orders`, `PATCH /api/services/:id/price` |
| **Hóa đơn & Thanh toán** | `GET /api/invoices/:bookingId`, `POST /api/invoices/:id/pay`, `GET /api/payments/staff/pending`, `POST /api/payments/staff/:paymentId/confirm`, `POST /api/payments/sandbox-confirm` (dev/test) |
| **Đơn hàng hợp nhất** | `POST /api/checkout`, `/api/orders` |
| **Đối tác Tour & Xe** | `/api/tours`, `/api/cars`, `/api/staff/service-requests`, `GET /api/cities/:cityId/tours`, `GET /api/cities/:cityId/cars` |
| **Dashboard (Admin)** | `GET /api/dashboard/summary`, `GET /api/dashboard/revenue`, `GET /api/dashboard/occupancy` |
| **Trợ lý AI Concierge** | `/api/ai` |
| **Thông báo** | `/api/notifications` |

---

## Tính Năng Nổi Bật

1. **Sơ đồ phòng phân cấp theo Địa điểm → Khách sạn**: Lọc theo thành phố, chi nhánh, trạng thái (`Available`, `Occupied`, `Dirty`/`Cleaning`, `Maintenance`), tìm số phòng/loại phòng, hỗ trợ tải ảnh thumbnail riêng cho từng phòng (URL hoặc upload trực tiếp ≤ 5 MB).
2. **Customer PWA**: Tìm phòng theo điểm đến/khu vực, xem & gửi yêu cầu Tour/Thuê xe đối tác, đăng nhập bằng mật khẩu hoặc OTP email, theo dõi đơn hàng bằng mã đơn / `short_code`.
3. **Check-in / Check-out thủ công an toàn**: Nhân viên tra cứu bằng mã đơn, `short_code`, SĐT, họ tên hoặc email (giới hạn tần suất, che mờ SĐT); mã hóa số CCCD bằng AES-256-GCM.
4. **Hóa đơn & Đối soát thanh toán**: Tính tiền phòng + dịch vụ phát sinh + VAT, hỗ trợ VietQR/MoMo/ZaloPay, job tự hết hạn thanh toán và xác nhận chuyển khoản QR thủ công bắt buộc kèm `bankReference`.
5. **Quản trị có kiểm soát**: Phân quyền 3 role ở cả UI và API, quản lý nhân viên (reset mật khẩu tạm + buộc đổi), cập nhật bảng giá giữ price snapshot và ghi Audit log trong transaction.
