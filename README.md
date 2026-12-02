# LuxHome Hotel Management System

Hệ thống Quản lý Khách sạn 5 sao toàn diện bao gồm **Backend RESTful API + Socket.IO**, **Staff Web Dashboard**, và **Customer Mobile PWA App**.

---

##  Kiến Trúc & Công Nghệ

```
HotelManagement/
├── backend/                  ← Node.js + Express + Sequelize ORM + Socket.IO
│   ├── src/
│   │   ├── config/           ← Cấu hình DB & JWT
│   │   ├── middlewares/      ← Authentication & Authorization (RBAC)
│   │   ├── models/           ← Sequelize Models (Users, Rooms, Bookings, Housekeeping, Invoices...)
│   │   └── modules/          ← Auth, Rooms, Customers, Bookings, Checkin, HK, Services, Invoices, Dashboard
│   └── Dockerfile
├── frontend/
│   ├── staff-web/            ← Web Admin / Receptionist (React + Vite, Port 3001)
│   └── customer-pwa/         ← Web App PWA Khách hàng Đặt phòng & Order dịch vụ (React + Vite, Port 3000/3002)
├── database/
│   ├── schema.sql            ← Schema MySQL khởi tạo tự động
│   ├── seed.sql              ← Seed data với 3 role
│   └── migrations/           ← Migrations nâng cấp schema và dữ liệu
└── docker-compose.yml        ← Điều phối container 1-click launch
```

## Vai Trò & Phân Quyền

Hệ thống chỉ có 3 role:

| Role | Phạm vi |
|---|---|
| **Admin** | Quản trị hệ thống, dashboard/báo cáo và cấu hình khách sạn |
| **Receptionist** | Vận hành đặt phòng, check-in/out, phòng, dịch vụ, buồng phòng, hóa đơn và thanh toán tại quầy |
| **Customer** | Sử dụng Customer PWA, quản lý hồ sơ và chỉ xem các đặt phòng/đơn hàng của mình |

Staff Web chỉ cho phép **Admin** và **Receptionist** đăng nhập. Dashboard quản trị chỉ dành cho Admin.

Khi nâng cấp dữ liệu từ các role cũ, migration giữ nguyên tài khoản và ánh xạ:
`Manager`, `ChainAdmin`, `AreaManager`, `PropertyManager` → `Admin`;
`Staff`, `Housekeeping` → `Receptionist`; `Customer` giữ nguyên.

---

##  Hướng Dẫn Chạy Nhanh (Quick Start)

### Cách 1: Chạy bằng Docker Compose 

```bash
# 1. Clone repository
git clone <url_repo>
cd HotelManagement

# 2. Tạo file môi trường từ file mẫu
cp backend/.env.example backend/.env
cp frontend/staff-web/.env.example frontend/staff-web/.env
cp frontend/customer-pwa/.env.example frontend/customer-pwa/.env

# 3. Khởi chạy Docker
docker-compose up -d --build
```

Sau khi các container hoàn tất khởi động:
- 📊 **Staff Web Dashboard (Admin/Receptionist):** http://localhost:3001
- 📱 **Customer PWA (Khách hàng):** http://localhost:3002
- ⚡ **Backend API Server:** http://localhost:5000/api

Docker tự chạy migrations khi khởi tạo database volume mới. Với volume đã tồn tại, các script trong `docker-entrypoint-initdb.d` không tự chạy lại. Để áp dụng migration role lên database cũ bằng Docker:

```powershell
docker compose cp .\database\migrations\013_consolidate_three_roles.sql db:/tmp/013_consolidate_three_roles.sql
docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" < /tmp/013_consolidate_three_roles.sql'
docker compose exec -T db rm /tmp/013_consolidate_three_roles.sql
```

---

### Cách 2: Chạy Thủ Công Không Dùng Docker

# 1. Cấu hình DB MySQL
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS hotel_management;"
mysql -u root -p hotel_management < database/schema.sql
mysql -u root -p hotel_management < database/seed.sql

# Với database đã tồn tại và đã áp dụng migrations 001–006, áp dụng các migration còn thiếu theo thứ tự:
mysql -u root -p hotel_management < database/migrations/007_checkout_idempotency.sql
mysql -u root -p hotel_management < database/migrations/008_optional_branch_attribution.sql
mysql -u root -p hotel_management < database/migrations/009_auth_refresh_sessions.sql
mysql -u root -p hotel_management < database/migrations/010_booking_checkin_mvp.sql
mysql -u root -p hotel_management < database/migrations/011_payment_qr_order_support.sql
mysql -u root -p hotel_management < database/migrations/012_payment_provider_fields.sql
mysql -u root -p hotel_management < database/migrations/013_consolidate_three_roles.sql
mysql -u root -p hotel_management < database/migrations/014_partner_tour_car_requests.sql
mysql -u root -p hotel_management < database/migrations/015_checkin_checkout_flow.sql

# 2. Chạy Backend API (Cửa sổ Terminal 1)
cd backend
npm install   # 👈 Bổ sung lệnh này
cp .env.example .env
# Đặt JWT_SECRET, PAYMENT_WEBHOOK_SECRET và ID_ENC_KEY riêng cho môi trường triển khai.
npm run dev

# 3. Chạy Staff Web (Cửa sổ Terminal 2)
cd frontend/staff-web
npm install   # 👈 Bổ sung lệnh này
cp .env.example .env
npm run dev

# 4. Chạy Customer PWA (Cửa sổ Terminal 3)
cd frontend/customer-pwa
npm install   # 👈 Bổ sung lệnh này
cp .env.example .env
npm run dev

---

## 🔑 Tài Khoản Đăng Nhập Thử Nghiệm

Các tài khoản demo trong `seed.sql` đăng nhập bằng email; mật khẩu là `Password@123`:

| Vai Trò | Email |
|---|---|
| **Admin** | `admin@hotel.com` |
| **Receptionist** | `receptionist@hotel.com` |
| **Customer** | `customer@hotel.com` |

---

## 🔄 Quy Trình CI/CD (GitHub Actions)

Dự án đã tích hợp sẵn luồng **CI/CD tự động** thông qua GitHub Actions (`.github/workflows/ci-cd.yml`):

1. **Continuous Integration (CI)**:
   - Tự động chạy **Lint & Syntax Test** cho Backend Express Node.js với MySQL Service Container.
   - Tự động kiểm tra **Build Bundle** cho **Staff Web Dashboard** (React + Vite).
   - Tự động kiểm tra **Build Bundle & PWA Asset** cho **Customer PWA App** (React + Service Worker).
2. **Continuous Deployment (CD)**:
   - Tự động đóng gói và build các **Docker Image** (Backend, Staff Web, Customer PWA) mỗi khi code được push lên nhánh `main` hoặc `master`.

---

## 🛠️ Danh Sách API Chi Tiết (Backend Endpoints)

- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- **Phòng**: `GET /api/rooms/available`, `POST /api/rooms`, `PATCH /api/rooms/:id/status`
- **Đặt Phòng**: `POST /api/bookings`, `PUT /api/bookings/:id/cancel`, `GET /api/bookings/:id`
- **Check-in / Check-out**: `POST /api/checkin/:bookingId`, `POST /api/checkout/:bookingId`
- **Buồng Phòng**: `GET /api/housekeeping/tasks`, `PATCH /api/housekeeping/tasks/:id/status`
- **Order Dịch Vụ**: `GET /api/services`, `POST /api/service-orders`
- **Hóa Đơn & Thanh Toán**: `GET /api/invoices/:bookingId`, `POST /api/invoices/:id/pay`
- **Xác nhận chuyển khoản QR**: `GET /api/payments/staff/pending`, `POST /api/payments/staff/:paymentId/confirm` (chỉ Admin/Receptionist; bắt buộc đối chiếu sao kê và gửi `bankReference`)
- **Dashboard**: `GET /api/dashboard/summary`, `GET /api/dashboard/occupancy`

---

## ✨ Tính Năng Nổi Bật

1. **Dashboard Realtime**: Theo dõi tỷ lệ lấp đầy phòng, doanh thu trong ngày và số lượt Check-in/out.
2. **Sơ Đồ Phòng Trực Quan**: Phân loại theo tầng và mã màu trạng thái (Available, Occupied, Dirty, Maintenance).
3. **PWA Mobile**: Khách hàng có thể quét mã QR mở phòng, gọi đồ ăn bít tết/rượu vang tận phòng, xem tổng chi phí tức thì.
4. **Quy trình Check-out tự động**: Tính toán tiền phòng + phí dịch vụ phát sinh - tiền cọc và in hóa đơn giao dịch chuẩn nét.
