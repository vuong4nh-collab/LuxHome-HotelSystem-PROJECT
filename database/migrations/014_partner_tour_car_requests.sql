USE hotel_management;
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. PARTNERS TABLE (Đối tác cung cấp Tour / Thuê xe ngoài)
CREATE TABLE IF NOT EXISTS partners (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  service_type  VARCHAR(20) NOT NULL,
  contact_name  VARCHAR(100),
  phone         VARCHAR(30),
  email         VARCHAR(150),
  cancel_policy TEXT,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_partners_type_active (service_type, is_active)
);

-- 2. PARTNER SERVICES TABLE (Dịch vụ cụ thể: tour hoặc xe)
CREATE TABLE IF NOT EXISTS partner_services (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  partner_id   INT NOT NULL,
  service_type VARCHAR(20) NOT NULL,
  title        VARCHAR(200) NOT NULL,
  description  TEXT,
  city_name    VARCHAR(100),
  price_from   DECIMAL(12,0) NOT NULL DEFAULT 0,
  price_unit   VARCHAR(30) NOT NULL DEFAULT 'người',
  image_url    VARCHAR(300),
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_ps_type_active (service_type, is_active),
  KEY idx_ps_partner (partner_id),
  CONSTRAINT fk_partner_services_partner FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE
);

-- 3. ALTER ORDERS (bổ sung user_id, service_type và mở rộng order_status cho luồng đối tác)
SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'user_id') = 0,
    'ALTER TABLE orders ADD COLUMN user_id INT NULL AFTER id, ADD KEY idx_orders_user (user_id), ADD CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = IF((SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'service_type') = 0,
    "ALTER TABLE orders ADD COLUMN service_type VARCHAR(20) NOT NULL DEFAULT 'hotel' AFTER customer_id", 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

ALTER TABLE orders MODIFY COLUMN order_status ENUM('REQUESTED','PENDING_PAYMENT','CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED','REJECTED') NOT NULL DEFAULT 'PENDING_PAYMENT';

-- 4. SERVICE REQUESTS TABLE (Chi tiết yêu cầu Tour / Thuê xe qua đối tác)
CREATE TABLE IF NOT EXISTS service_requests (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  order_id        INT NOT NULL,
  partner_id      INT NOT NULL,
  service_id      INT NOT NULL,
  start_at        DATETIME NOT NULL,
  end_at          DATETIME NULL,
  people_count    INT NULL,
  pickup_location VARCHAR(255) NULL,
  customer_note   TEXT,
  status          VARCHAR(20) NOT NULL DEFAULT 'requested',
  staff_note      TEXT,
  handled_by      INT NULL,
  handled_at      DATETIME NULL,
  created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_sr_status (status, created_at),
  KEY idx_sr_order (order_id),
  KEY idx_sr_partner (partner_id),
  KEY idx_sr_service (service_id),
  CONSTRAINT fk_sr_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_sr_partner FOREIGN KEY (partner_id) REFERENCES partners(id),
  CONSTRAINT fk_sr_service FOREIGN KEY (service_id) REFERENCES partner_services(id),
  CONSTRAINT fk_sr_handler FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 5. EMAIL OTPS TABLE (Đăng nhập khách hàng bằng OTP email, lưu băm)
CREATE TABLE IF NOT EXISTS email_otps (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  email      VARCHAR(100) NOT NULL,
  otp_hash   VARCHAR(128) NOT NULL,
  attempts   INT NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  used_at    DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  KEY idx_email_otps_lookup (email, expires_at)
);

-- 6. SEED SAMPLE PARTNERS & SERVICES
INSERT INTO partners (id, name, service_type, contact_name, phone, email, cancel_policy, is_active) VALUES
(1, 'Đà Nẵng Discovery Travel', 'tour', 'Nguyễn Minh Tuấn', '0905123456', 'booking@danangdiscovery.vn', 'Hủy miễn phí trước 24 giờ so với giờ khởi hành. Hủy trong vòng 24 giờ phụ thu 30% theo quy định đối tác.', TRUE),
(2, 'Phú Quốc Ocean Explorer', 'tour', 'Trần Thu Hà', '0918234567', 'ops@oceanexplorer.vn', 'Hủy miễn phí trước 48 giờ. Thời tiết xấu không thể ra khơi sẽ được đổi ngày hoặc hủy miễn phí 100%.', TRUE),
(3, 'Miền Trung Auto Rent', 'car', 'Lê Văn Hùng', '0935987654', 'dieuhanh@mientrungcar.vn', 'Hủy miễn phí trước 12 giờ so với giờ nhận xe. Khách kiểm tra xe và xuất trình CCCD/GPLX trực tiếp khi bàn giao.', TRUE),
(4, 'LuxDrive Việt Nam', 'car', 'Phạm Quốc Bảo', '0988765432', 'support@luxdrive.vn', 'Hủy miễn phí trước 24 giờ. Hỗ trợ giao xe tận sảnh khách sạn hoặc sân bay; đối tác xác nhận lịch trống qua lễ tân.', TRUE)
ON DUPLICATE KEY UPDATE name = VALUES(name), cancel_policy = VALUES(cancel_policy), is_active = VALUES(is_active);

INSERT INTO partner_services (id, partner_id, service_type, title, description, city_name, price_from, price_unit, image_url, is_active) VALUES
(1, 1, 'tour', 'Tour Bà Nà Hills & Cầu Vàng trọn gói 1 ngày', 'Khám phá Làng Pháp, Cầu Vàng, Fantasy Park kèm xe đưa đón tại khách sạn và hướng dẫn viên bản địa.', 'Đà Nẵng', 1250000, 'người', 'https://images.unsplash.com/photo-1570789210967-2cac24afeb00?w=800', TRUE),
(2, 1, 'tour', 'Ngũ Hành Sơn – Phố cổ Hội An về đêm', 'Tham quan danh thắng Ngũ Hành Sơn, dạo thuyền thả hoa đăng trên sông Hoài và thưởng thức đặc sản Hội An.', 'Đà Nẵng', 550000, 'người', 'https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?w=800', TRUE),
(3, 2, 'tour', 'Tour Cano 4 Đảo Phú Quốc & Cáp Treo Hòn Thơm', 'Lặn ngắm san hô tại Hòn Gầm Ghì, Hòn Mây Rút, ăn trưa hải sản và trải nghiệm cáp treo vượt biển.', 'Phú Quốc', 850000, 'người', 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?w=800', TRUE),
(4, 2, 'tour', 'Tour 3 Đảo Nha Trang & Tắm Bùn Hòn Tằm', 'Khám phá Hòn Mun, dùng bữa trưa làng chài và thư giãn tắm bùn khoáng nóng cao cấp.', 'Nha Trang', 750000, 'người', 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800', TRUE),
(5, 3, 'car', 'Hyundai Accent 2024 Tự lái (Sedan 5 chỗ)', 'Xe đời mới tiết kiệm nhiên liệu, giao nhận tận khách sạn hoặc sân bay Đà Nẵng.', 'Đà Nẵng', 600000, 'ngày', 'https://images.unsplash.com/photo-1580273916550-e323be2ae537?w=800', TRUE),
(6, 3, 'car', 'Toyota Fortuner 7 chỗ (Tự lái / Kèm tài xế)', 'SUV 7 chỗ gầm cao rộng rãi cho gia đình du lịch đường dài, hỗ trợ giao xe tận nơi.', 'Đà Nẵng', 1100000, 'ngày', 'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?w=800', TRUE),
(7, 4, 'car', 'VinFast VF8 Eco (SUV Điện cao cấp)', 'SUV điện êm ái, giao xe tại sân bay hoặc sảnh khách sạn LuxHome.', 'Phú Quốc', 1200000, 'ngày', 'https://images.unsplash.com/photo-1617814076367-b759c7d7e738?w=800', TRUE),
(8, 4, 'car', 'Xe Sedan đưa đón sân bay 1 chiều', 'Đón tiễn sân bay đúng giờ, tài xế chuyên nghiệp, bảng tên đón tại sảnh đến.', 'Đà Nẵng', 350000, 'chuyến', 'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?w=800', TRUE)
ON DUPLICATE KEY UPDATE title = VALUES(title), price_from = VALUES(price_from), is_active = VALUES(is_active);

SET FOREIGN_KEY_CHECKS = 1;
