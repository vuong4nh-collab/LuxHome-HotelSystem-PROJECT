require('dotenv').config();
const express = require('express');
const http = require('http');
const net = require('net');
const path = require('path');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const jwt = require('jsonwebtoken');

const sequelize = require('./config/database');
const { authenticate, authorize } = require('./middlewares/auth');
const { errorHandler } = require('./middlewares/errorHandler');
const { lookupBooking, getArrivals, staffCheckIn } = require('./modules/bookings/bookings.controller');
const { startPaymentJobs } = require('./jobs/paymentExpiry.job');
const { verifySmtpConnection } = require('./services/email.service');

const validateRuntimeConfig = () => {
  if (process.env.NODE_ENV === 'test') return;

  const jwtSecret = String(process.env.JWT_SECRET || '').trim();
  const weakSecret = !jwtSecret ||
    jwtSecret.length < 32 ||
    /change.?me|change.?in.?production|super.?secret|replace.?with|your.?secret|placeholder/i.test(jwtSecret) ||
    /^(.)\1+$/.test(jwtSecret);
  if (weakSecret) {
    throw new Error('JWT_SECRET must be a non-placeholder secret of at least 32 characters.');
  }
};

// ── Route imports ────────────────────────────────────────────
const authRoutes         = require('./modules/auth/auth.routes');
const hotelsRoutes       = require('./modules/hotels/hotels.routes');
const locationsRoutes    = require('./modules/hotels/locations.routes');
const roomsRoutes        = require('./modules/rooms/rooms.routes');
const customersRoutes    = require('./modules/customers/customers.routes');
const bookingsRoutes     = require('./modules/bookings/bookings.routes');
const checkinRoutes      = require('./modules/checkin/checkin.routes');
const housekeepingRoutes = require('./modules/housekeeping/housekeeping.routes');
const servicesRoutes     = require('./modules/services/services.routes');
const invoicesRoutes     = require('./modules/invoices/invoices.routes');
const dashboardRoutes    = require('./modules/dashboard/dashboard.routes');
const notificationsRoutes= require('./modules/notifications/notifications.routes');
const aiRoutes           = require('./modules/ai/ai.routes');
const paymentsRoutes     = require('./modules/payments/payments.routes');
const toursRoutes        = require('./modules/tours/tours.routes');
const carRentalsRoutes   = require('./modules/car-rentals/car-rentals.routes');
const ordersRoutes       = require('./modules/orders/orders.routes');
const serviceRequestsRoutes = require('./modules/service-requests/serviceRequests.routes');
const staffRoutes        = require('./modules/staff/staff.routes');
const auditRoutes        = require('./modules/audit/audit.routes');
const ordersController   = require('./modules/orders/orders.controller');
const toursController    = require('./modules/tours/tours.controller');
const carRentalsController = require('./modules/car-rentals/car-rentals.controller');

// ── App setup ────────────────────────────────────────────────
const app = express();
const server = http.createServer(app);

// ── CORS Origins (AUD-018) ──────────────────────────────────
const allowedOrigins = [
  process.env.CLIENT_STAFF_URL,
  process.env.CLIENT_CUSTOMER_URL,
  process.env.PWA_URL,
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:3001', 'http://localhost:3002', 'http://localhost:3000'] : []),
].filter(Boolean);

// ── Socket.IO ────────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Authentication required'));
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = decoded.id;
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  console.log(`🔌 Socket connected: user ${socket.userId}`);
  socket.join(`user_${socket.userId}`);

  socket.on('join:room', (roomId) => socket.join(`room_${roomId}`));
  socket.on('leave:room', (roomId) => socket.leave(`room_${roomId}`));

  socket.on('disconnect', () => {
    console.log(`🔌 Socket disconnected: user ${socket.userId}`);
  });
});

// ── Middlewares ───────────────────────────────────────────────
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
morgan.token('sanitized-url', (req) => String(req.originalUrl || req.url || '').split('?')[0]);

app.use(morgan(':remote-addr - :remote-user [:date[clf]] ":method :sanitized-url HTTP/:http-version" :status :res[content-length] "-" ":user-agent"'));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Welcome & Health check
app.get(['/', '/api'], (_, res) => res.json({
  success: true,
  name: 'LuxStay Hotel Management REST API',
  version: '1.0.0',
  status: 'ONLINE',
  timestamp: new Date().toISOString(),
  endpoints: {
    health: '/health',
    auth: '/api/auth/login',
    availableRooms: '/api/rooms/available',
    staffDashboard: 'http://localhost:3001',
    customerPWA: 'http://localhost:3000',
  }
}));

app.get('/health', (_, res) => res.json({
  status: 'OK', timestamp: new Date().toISOString(), uptime: process.uptime(),
}));

// ── Routes ───────────────────────────────────────────────────
const API = '/api';
app.use(`${API}/auth`,          authRoutes);
app.use(`${API}/hotels`,        hotelsRoutes);
app.use(`${API}`,               locationsRoutes);
app.use(`${API}/rooms`,         roomsRoutes);
app.use(`${API}/customers`,     customersRoutes);
app.use(`${API}/bookings`,      bookingsRoutes);
app.use(`${API}/ai`,            aiRoutes);            // 🤖 AI Concierge (public, trước mount /api rộng)
app.use(`${API}`,               checkinRoutes);   // /api/checkin/:id & /api/checkout/:id
app.use(`${API}/housekeeping`,  housekeepingRoutes);
app.use(`${API}/services`,      servicesRoutes);
app.use(`${API}/invoices`,      invoicesRoutes);
app.use(`${API}/dashboard`,     dashboardRoutes);
app.use(`${API}/notifications`, notificationsRoutes);
app.use(`${API}/payments`,    paymentsRoutes);
app.use(`${API}/tours`,       toursRoutes);
app.use(`${API}/cars`,        carRentalsRoutes);
app.use(`${API}/orders`,      ordersRoutes);
app.use(`${API}/staff`,       staffRoutes);
app.use(`${API}/audit-logs`,  auditRoutes);
app.use(`${API}`,             serviceRequestsRoutes);
app.post(`${API}/checkout`,   ordersController.checkout);
app.post('/staff/bookings/lookup', authenticate, authorize('Admin','Receptionist'), lookupBooking);
app.get('/staff/arrivals', authenticate, authorize('Admin','Receptionist'), getArrivals);
app.post('/staff/bookings/:bookingId/check-in', authenticate, authorize('Admin','Receptionist'), staffCheckIn);

// City & Location nested endpoints for Tours & Cars
app.get(`${API}/cities/:cityId/tours`, toursController.getToursByCity);
app.get(`${API}/locations/:locationId/tours`, toursController.getToursByLocation);
app.get(`${API}/cities/:cityId/cars`, carRentalsController.getCarsByCity);
app.get(`${API}/locations/:locationId/cars`, carRentalsController.getCarsByLocation);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.method} ${req.url} not found` });
});

// Global error handler
app.use(errorHandler);

// ── Database connection & server start ───────────────────────
const PORT = process.env.PORT || 5000;
const DB_RETRY_DELAY_MS = 3000;
const RETRYABLE_DB_ERRORS = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
]);

const getAvailablePort = async (basePort = PORT, maxAttempts = 10) => {
  let port = Number(basePort);
  if (!Number.isInteger(port) || port <= 0) {
    port = 5000;
  }

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = port + attempt;
    const isAvailable = await new Promise((resolve) => {
      const tester = net.createServer();
      tester.once('error', (err) => {
        resolve(err.code !== 'EADDRINUSE');
      });
      tester.once('listening', () => {
        tester.close(() => resolve(true));
      });
      tester.listen(candidate, '0.0.0.0');
    });

    if (isAvailable) {
      return candidate;
    }
  }

  throw new Error(`No free port found starting from ${basePort} after ${maxAttempts} attempts.`);
};

const startServer = async () => {
  validateRuntimeConfig();
  while (true) {
    try {
      await sequelize.authenticate();
      break;
    } catch (err) {
      const code = err.original?.code || err.parent?.code || err.code;
      if (!RETRYABLE_DB_ERRORS.has(code)) {
        console.error('❌ Failed to start server:', err);
        process.exit(1);
      }

      console.error(`❌ Database unavailable (${code}); retrying in ${DB_RETRY_DELAY_MS / 1000}s`);
      await new Promise((resolve) => setTimeout(resolve, DB_RETRY_DELAY_MS));
    }
  }

  console.log('✅ Database connection established');

  // Auto-ensure critical tables exist (safe: CREATE TABLE IF NOT EXISTS, no alter/drop)
  try {
    const {
      CheckoutIdempotency,
      AuthRefreshSession,
      StayRegistration,
      AuditLog,
      Partner,
      PartnerService,
      ServiceRequest,
      EmailOtp,
      GuestPaymentToken,
    } = require('./models');
    await Promise.all([
      CheckoutIdempotency.sync(),
      AuthRefreshSession.sync(),
      StayRegistration.sync(),
      AuditLog.sync(),
      EmailOtp.sync(),
      GuestPaymentToken.sync(),
    ]);
    await Partner.sync();
    await PartnerService.sync();
    await ServiceRequest.sync();

    const [orderCols] = await sequelize.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME IN ('user_id','service_type','order_status')`
    );
    const colMap = Object.fromEntries((orderCols || []).map((c) => [c.COLUMN_NAME, c.COLUMN_TYPE]));
    if (!colMap.user_id) {
      await sequelize.query(`ALTER TABLE orders ADD COLUMN user_id INT NULL AFTER id`);
    }
    if (!colMap.service_type) {
      await sequelize.query(`ALTER TABLE orders ADD COLUMN service_type VARCHAR(20) NOT NULL DEFAULT 'hotel' AFTER customer_id`);
    }
    if (colMap.order_status && !String(colMap.order_status).includes('REQUESTED')) {
      await sequelize.query(
        `ALTER TABLE orders MODIFY COLUMN order_status ENUM('REQUESTED','PENDING_PAYMENT','CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED','REJECTED') NOT NULL DEFAULT 'PENDING_PAYMENT'`
      );
    }

    const partnerCount = await Partner.count();
    if (partnerCount === 0) {
      const [p1, p2, p3, p4] = await Partner.bulkCreate([
        { name: 'Đà Nẵng Discovery Travel', service_type: 'tour', contact_name: 'Nguyễn Minh Tuấn', phone: '0905123456', email: 'booking@danangdiscovery.vn', cancel_policy: 'Hủy miễn phí trước 24 giờ so với giờ khởi hành. Hủy trong vòng 24 giờ phụ thu 30% theo quy định đối tác.', is_active: true },
        { name: 'Phú Quốc Ocean Explorer', service_type: 'tour', contact_name: 'Trần Thu Hà', phone: '0918234567', email: 'ops@oceanexplorer.vn', cancel_policy: 'Hủy miễn phí trước 48 giờ. Thời tiết xấu không thể ra khơi sẽ được đổi ngày hoặc hủy miễn phí 100%.', is_active: true },
        { name: 'Miền Trung Auto Rent', service_type: 'car', contact_name: 'Lê Văn Hùng', phone: '0935987654', email: 'dieuhanh@mientrungcar.vn', cancel_policy: 'Hủy miễn phí trước 12 giờ so với giờ nhận xe. Khách kiểm tra xe và xuất trình CCCD/GPLX trực tiếp khi bàn giao.', is_active: true },
        { name: 'LuxDrive Việt Nam', service_type: 'car', contact_name: 'Phạm Quốc Bảo', phone: '0988765432', email: 'support@luxdrive.vn', cancel_policy: 'Hủy miễn phí trước 24 giờ. Hỗ trợ giao xe tận sảnh khách sạn hoặc sân bay; đối tác xác nhận lịch trống qua lễ tân.', is_active: true },
      ]);
      await PartnerService.bulkCreate([
        { partner_id: p1.id, service_type: 'tour', title: 'Tour Bà Nà Hills & Cầu Vàng trọn gói 1 ngày', description: 'Khám phá Làng Pháp, Cầu Vàng, Fantasy Park kèm xe đưa đón tại khách sạn và hướng dẫn viên bản địa.', city_name: 'Đà Nẵng', price_from: 1250000, price_unit: 'người', image_url: 'https://images.unsplash.com/photo-1570789210967-2cac24afeb00?w=800', is_active: true },
        { partner_id: p1.id, service_type: 'tour', title: 'Ngũ Hành Sơn – Phố cổ Hội An về đêm', description: 'Tham quan danh thắng Ngũ Hành Sơn, dạo thuyền thả hoa đăng trên sông Hoài và thưởng thức đặc sản Hội An.', city_name: 'Đà Nẵng', price_from: 550000, price_unit: 'người', image_url: 'https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?w=800', is_active: true },
        { partner_id: p2.id, service_type: 'tour', title: 'Tour Cano 4 Đảo Phú Quốc & Cáp Treo Hòn Thơm', description: 'Lặn ngắm san hô tại Hòn Gầm Ghì, Hòn Mây Rút, ăn trưa hải sản và trải nghiệm cáp treo vượt biển.', city_name: 'Phú Quốc', price_from: 850000, price_unit: 'người', image_url: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?w=800', is_active: true },
        { partner_id: p2.id, service_type: 'tour', title: 'Tour 3 Đảo Nha Trang & Tắm Bùn Hòn Tằm', description: 'Khám phá Hòn Mun, dùng bữa trưa làng chài và thư giãn tắm bùn khoáng nóng cao cấp.', city_name: 'Nha Trang', price_from: 750000, price_unit: 'người', image_url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800', is_active: true },
        { partner_id: p3.id, service_type: 'car', title: 'Hyundai Accent 2024 Tự lái (Sedan 5 chỗ)', description: 'Xe đời mới tiết kiệm nhiên liệu, giao nhận tận khách sạn hoặc sân bay Đà Nẵng.', city_name: 'Đà Nẵng', price_from: 600000, price_unit: 'ngày', image_url: 'https://images.unsplash.com/photo-1580273916550-e323be2ae537?w=800', is_active: true },
        { partner_id: p3.id, service_type: 'car', title: 'Toyota Fortuner 7 chỗ (Tự lái / Kèm tài xế)', description: 'SUV 7 chỗ gầm cao rộng rãi cho gia đình du lịch đường dài, hỗ trợ giao xe tận nơi.', city_name: 'Đà Nẵng', price_from: 1100000, price_unit: 'ngày', image_url: 'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?w=800', is_active: true },
        { partner_id: p4.id, service_type: 'car', title: 'VinFast VF8 Eco (SUV Điện cao cấp)', description: 'SUV điện êm ái, giao xe tại sân bay hoặc sảnh khách sạn LuxHome.', city_name: 'Phú Quốc', price_from: 1200000, price_unit: 'ngày', image_url: 'https://images.unsplash.com/photo-1617814076367-b759c7d7e738?w=800', is_active: true },
        { partner_id: p4.id, service_type: 'car', title: 'Xe Sedan đưa đón sân bay 1 chiều', description: 'Đón tiễn sân bay đúng giờ, tài xế chuyên nghiệp, bảng tên đón tại sảnh đến.', city_name: 'Đà Nẵng', price_from: 350000, price_unit: 'chuyến', image_url: 'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?w=800', is_active: true },
      ]);
    }
  } catch (syncErr) {
    console.warn('⚠️ Warning during model table sync:', syncErr.message);
  }

  const selectedPort = await getAvailablePort(PORT, 10);

  server.listen(selectedPort, '0.0.0.0', () => {
    console.log(`🚀 Hotel Management API running on port ${selectedPort}`);
    console.log(`📋 Environment: ${process.env.NODE_ENV}`);
    console.log(`🔗 Health: http://localhost:${selectedPort}/health`);
    verifySmtpConnection();
    startPaymentJobs();
  });

  return selectedPort;
};

if (require.main === module) {
  startServer();
}

module.exports = { app, io, startServer, getAvailablePort, validateRuntimeConfig };
