-- =====================================================================
-- Motorcycle Helmet Rental System (single shop) - HelmetHub
-- MySQL 8 / MariaDB 10.4+ (XAMPP)  ·  15 tables + complete seed data
-- Import: phpMyAdmin > Import > rental_helmet_schema.sql
-- =====================================================================

DROP DATABASE IF EXISTS rental_helmet;
CREATE DATABASE rental_helmet CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE rental_helmet;

-- 1. USERS ------------------------------------------------------------
CREATE TABLE users (
  id                  INT AUTO_INCREMENT PRIMARY KEY,
  -- only the name parts are stored; the app works out the full name from them when it reads it
  last_name           VARCHAR(60)  NOT NULL,
  first_name          VARCHAR(60)  NOT NULL,
  middle_initial      VARCHAR(10)  NULL,
  suffix              VARCHAR(20)  NULL,
  email               VARCHAR(150) NOT NULL UNIQUE,
  phone               VARCHAR(20)  NOT NULL UNIQUE,
  password_hash       VARCHAR(255) NOT NULL,
  role                ENUM('admin','staff','customer') NOT NULL DEFAULT 'customer',
  privacy_consent_at  DATETIME NULL,
  terms_version       VARCHAR(20) NULL,                     -- latest Terms & Conditions version accepted
  terms_accepted_at   DATETIME NULL,                        -- when it was accepted
  is_active           TINYINT(1) NOT NULL DEFAULT 1,           -- 1 = can sign in, 0 = deactivated by the Owner
  account_status      VARCHAR(12) AS (IF(is_active = 1, 'active', 'deactivated')) VIRTUAL,  -- readable status, always matches is_active
  status_changed_at   DATETIME NULL,                        -- last deactivation / reactivation
  status_changed_by   INT NULL,                             -- Owner who made that change
  status_reason       VARCHAR(255) NULL,                    -- why
  failed_logins       INT NOT NULL DEFAULT 0,               -- wrong passwords in a row
  locked_until        DATETIME NULL,                        -- sign-in locked after 5 wrong passwords
  reset_code_hash     VARCHAR(255) NULL,                    -- one-time reset code from staff (hashed)
  reset_expires       DATETIME NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (status_changed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 1b. ACCOUNT STATUS HISTORY: every deactivation and reactivation ------
CREATE TABLE account_status_history (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  action      ENUM('deactivated','reactivated') NOT NULL,
  reason      VARCHAR(255) NULL,
  changed_by  INT NULL,
  changed_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 1d. TERMS ACCEPTANCES: every time someone scrolls through and accepts the Terms & Conditions
CREATE TABLE terms_acceptances (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  user_id          INT NOT NULL,
  terms_version    VARCHAR(20) NOT NULL,          -- e.g. 2026-12-14
  scrolled_to_end  TINYINT(1) NOT NULL DEFAULT 0, -- 1 = Accept was pressed after reading to the end
  ip_address       VARCHAR(45) NULL,
  user_agent       VARCHAR(255) NULL,
  accepted_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 1c. DELETED ACCOUNTS: audit log, one row per deleted user ------------
-- Filled by the trigger trg_users_before_delete (created by backend/config.php),
-- so it also records deletes made directly in phpMyAdmin (deleted_by = NULL then).
CREATE TABLE deleted_accounts (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  user_id           INT NOT NULL,                 -- id the account had
  last_name         VARCHAR(60) NOT NULL,         -- name parts copied from users (the user row is gone)
  first_name        VARCHAR(60) NOT NULL,
  middle_initial    VARCHAR(10) NULL,
  suffix            VARCHAR(20) NULL,
  role              VARCHAR(20) NOT NULL,
  bookings_deleted  INT NOT NULL DEFAULT 0,       -- bookings removed with it (customers)
  reason            VARCHAR(255) NULL,
  deleted_by        INT NULL,                     -- Owner who deleted it (NULL = deleted in phpMyAdmin)
  deleted_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. HELMET TYPES (rates and fees live here) ----------------------------
CREATE TABLE helmet_types (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(50) NOT NULL UNIQUE,
  hourly_rate     DECIMAL(10,2) NOT NULL,
  deposit_amount  DECIMAL(10,2) NOT NULL,
  lost_fee        DECIMAL(10,2) NOT NULL,
  has_visor       TINYINT(1) NOT NULL DEFAULT 1,
  photo           VARCHAR(255) NULL
);

-- 3. HELMET UNITS (each physical helmet, QR-labelled) ---------------------
CREATE TABLE helmet_units (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  code            VARCHAR(20) NOT NULL UNIQUE,      -- printed as QR, e.g. FF-M-03
  helmet_type_id  INT NOT NULL,
  brand           VARCHAR(50) NULL,
  size            ENUM('S','M','L','XL') NOT NULL,
  color           VARCHAR(30) NULL,
  photo           VARCHAR(255) NULL,
  status          ENUM('available','rented','sanitizing','maintenance','lost','retired')
                  NOT NULL DEFAULT 'available',
  notes           VARCHAR(255) NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (helmet_type_id) REFERENCES helmet_types(id)
);

-- 4. EXTRAS -----------------------------------------------------------
CREATE TABLE extras (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  name             VARCHAR(50) NOT NULL UNIQUE,
  price            DECIMAL(10,2) NOT NULL DEFAULT 50.00,   -- per booking, not per hour
  lost_damage_fee  DECIMAL(10,2) NOT NULL DEFAULT 100.00,
  is_returnable    TINYINT(1) NOT NULL DEFAULT 1,          -- 0 = customer keeps it
  stock_qty        INT NOT NULL DEFAULT 0,
  is_active        TINYINT(1) NOT NULL DEFAULT 1
);

-- 5. DAMAGE TYPES -----------------------------------------------------
CREATE TABLE damage_types (
  id    INT AUTO_INCREMENT PRIMARY KEY,
  code  VARCHAR(30) NOT NULL UNIQUE,
  name  VARCHAR(50) NOT NULL,
  fee   DECIMAL(10,2) NOT NULL
);

-- 6. BOOKINGS ---------------------------------------------------------
CREATE TABLE bookings (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  booking_no       VARCHAR(20) NOT NULL UNIQUE,
  customer_id      INT NOT NULL,
  pickup_at        DATETIME NOT NULL,
  hours            INT NOT NULL CHECK (hours >= 1),
  -- due back: actual pick-up time (or the planned one before pick-up) + hours. COMPUTED (3NF)
  due_at           DATETIME GENERATED ALWAYS AS (COALESCE(picked_up_at, pickup_at) + INTERVAL hours HOUR) VIRTUAL,
  picked_up_at     DATETIME NULL,
  returned_at      DATETIME NULL,
  status           ENUM('pending','confirmed','active','overdue','returned',
                        'completed','cancelled','no_show') NOT NULL DEFAULT 'pending',
  rental_total     DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  extras_total     DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  fees_total       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  payment_method   ENUM('gcash','cash') NOT NULL,
  payment_status   ENUM('unpaid','for_verification','paid') NOT NULL DEFAULT 'unpaid',
  deposit_type     ENUM('cash','id') NOT NULL,
  deposit_total    DECIMAL(10,2) NOT NULL DEFAULT 0.00,     -- 0 when an ID is held
  id_type          VARCHAR(50) NULL,                        -- e.g. 'PhilSys National ID'
  id_last4         CHAR(4) NULL,
  deposit_status   ENUM('pending','held','settled','id_returned') NOT NULL DEFAULT 'pending',
  deposit_refund   DECIMAL(10,2) NULL,
  cancel_reason    VARCHAR(255) NULL,
  notes            VARCHAR(255) NULL,
  handled_by       INT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,   -- deleting a customer deletes their bookings
  FOREIGN KEY (handled_by)  REFERENCES users(id) ON DELETE SET NULL   -- deleting a staff member keeps the booking
);

-- 7. BOOKING HELMETS (rates copied at booking time) ----------------------
CREATE TABLE booking_helmets (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  booking_id      INT NOT NULL,
  helmet_type_id  INT NOT NULL,
  size            ENUM('S','M','L','XL') NOT NULL,
  helmet_unit_id  INT NULL,                                 -- assigned at pick-up (QR scan)
  hourly_rate     DECIMAL(10,2) NOT NULL,
  hours           INT NOT NULL,
  line_total      DECIMAL(10,2) GENERATED ALWAYS AS (hourly_rate * hours) VIRTUAL,   -- computed
  deposit_amount  DECIMAL(10,2) NOT NULL,
  FOREIGN KEY (booking_id)     REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (helmet_type_id) REFERENCES helmet_types(id),
  FOREIGN KEY (helmet_unit_id) REFERENCES helmet_units(id)
);

-- 8. BOOKING EXTRAS ---------------------------------------------------
CREATE TABLE booking_extras (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  booking_id    INT NOT NULL,
  extra_id      INT NOT NULL,
  qty           INT NOT NULL CHECK (qty > 0),
  unit_price    DECIMAL(10,2) NOT NULL,
  line_total    DECIMAL(10,2) GENERATED ALWAYS AS (qty * unit_price) VIRTUAL,       -- computed
  returned_qty  INT NOT NULL DEFAULT 0,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (extra_id)   REFERENCES extras(id)
);

-- 9. INSPECTIONS (before / after) ----------------------------------------
CREATE TABLE inspections (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  booking_helmet_id  INT NOT NULL,
  stage              ENUM('pickup','return') NOT NULL,
  result             ENUM('ok','damaged','lost') NOT NULL DEFAULT 'ok',
  notes              VARCHAR(255) NULL,
  photo              VARCHAR(255) NULL,
  inspected_by       INT NULL,
  inspected_at       DATETIME NOT NULL,
  FOREIGN KEY (booking_helmet_id) REFERENCES booking_helmets(id) ON DELETE CASCADE,
  FOREIGN KEY (inspected_by)      REFERENCES users(id) ON DELETE SET NULL
);

-- 10. CHARGES (every fee, itemized) --------------------------------------
-- A charge belongs to exactly ONE parent: a helmet line, an extra line, or the whole booking (late fee).
-- booking_id is only filled for booking-wide charges; for the others it would repeat
-- booking_helmets.booking_id / booking_extras.booking_id (a transitive dependency). See view v_charges.
CREATE TABLE charges (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  booking_id         INT NULL,
  booking_helmet_id  INT NULL,
  booking_extra_id   INT NULL,
  charge_type        ENUM('late','damage','lost_helmet','extra_lost_damaged') NOT NULL,
  damage_type_id     INT NULL,
  qty                INT NOT NULL DEFAULT 1,               -- e.g. late hours
  amount             DECIMAL(10,2) NOT NULL,
  note               VARCHAR(255) NULL,
  created_by         INT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_charges_one_parent
    CHECK ((booking_id IS NOT NULL) + (booking_helmet_id IS NOT NULL) + (booking_extra_id IS NOT NULL) = 1),
  FOREIGN KEY (booking_id)        REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (booking_helmet_id) REFERENCES booking_helmets(id) ON DELETE CASCADE,
  FOREIGN KEY (booking_extra_id)  REFERENCES booking_extras(id) ON DELETE CASCADE,
  FOREIGN KEY (damage_type_id)    REFERENCES damage_types(id),
  FOREIGN KEY (created_by)        REFERENCES users(id) ON DELETE SET NULL
);

-- 11. PAYMENTS (money in and out) ---------------------------------------
CREATE TABLE payments (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  booking_id    INT NOT NULL,
  purpose       ENUM('rental','deposit_in','deposit_refund','fee') NOT NULL,
  method        ENUM('cash','gcash') NOT NULL,
  amount        DECIMAL(10,2) NOT NULL,
  reference_no  VARCHAR(50) NULL,
  screenshot    VARCHAR(255) NULL,
  status        ENUM('for_verification','confirmed') NOT NULL DEFAULT 'confirmed',
  handled_by    INT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 12. BOOKING STATUS HISTORY --------------------------------------------
CREATE TABLE booking_status_history (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  booking_id  INT NOT NULL,
  status      VARCHAR(30) NOT NULL,
  note        VARCHAR(255) NULL,
  changed_by  INT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- 13. NOTIFICATIONS -----------------------------------------------------
CREATE TABLE notifications (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  booking_id  INT NULL,
  title       VARCHAR(100) NOT NULL,
  message     VARCHAR(255) NOT NULL,
  is_read     TINYINT(1) NOT NULL DEFAULT 0,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id)    REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
);

-- 14. FEEDBACK ----------------------------------------------------------
CREATE TABLE feedback (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  booking_id   INT NULL UNIQUE,                    -- set when rating a finished rental; NULL = general feedback
  customer_id  INT NOT NULL,
  rating       TINYINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment      VARCHAR(500) NULL,
  reply        VARCHAR(500) NULL,                  -- public reply from staff or the owner
  replied_by   INT NULL,
  replied_at   DATETIME NULL,
  is_hidden    TINYINT(1) NOT NULL DEFAULT 0,      -- staff can hide spam / offensive posts from the website
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NULL,                      -- set when the customer edits their feedback
  FOREIGN KEY (booking_id)  REFERENCES bookings(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (replied_by)  REFERENCES users(id) ON DELETE SET NULL
);

-- 15. SETTINGS (key / value) --------------------------------------------
CREATE TABLE settings (
  setting_key    VARCHAR(50) PRIMARY KEY,
  setting_value  VARCHAR(255) NOT NULL
);

-- =====================================================================
-- SEED DATA (matches Test and Defense Checklist)
-- =====================================================================
INSERT INTO helmet_types (name, hourly_rate, deposit_amount, lost_fee, has_visor) VALUES
  ('Full-face',  50.00, 1000.00, 1000.00, 1),
  ('Half-face',  40.00,  500.00,  500.00, 1),
  ('Open-face',  30.00,  250.00,  250.00, 1);

INSERT INTO damage_types (code, name, fee) VALUES
  ('scratch',      'Scratch',      50.00),
  ('broken_visor', 'Broken visor', 200.00);

INSERT INTO extras (name, price, lost_damage_fee, is_returnable, stock_qty) VALUES
  ('Balaclava',    10.00, 100.00, 0, 50),
  ('Hairnet',      10.00, 100.00, 0, 100),
  ('Liner',        10.00, 100.00, 1, 20),
  ('Raincoat',     10.00, 100.00, 1, 15),
  ('Phone holder', 10.00, 100.00, 1, 10),
  ('Gloves',       10.00, 100.00, 1, 20);

INSERT INTO settings (setting_key, setting_value) VALUES
  ('late_fee_per_hour', '50'),        -- per helmet, per hour late
  ('grace_minutes',     '15'),
  ('min_hours',         '1'),
  ('no_show_minutes',   '30'),
  ('open_time',         '07:00'),
  ('close_time',        '21:00'),
  ('gcash_number',      '09170000000'),
  ('shop_address',      'Normal Road, Baliwasan, Zamboanga City'),  -- shown on the website (edit in Shop Settings)
  ('shop_phone',        '0917 000 0000'),
  ('shop_facebook',     'facebook.com/HelmetHubPH');

-- 16 hand-made helmet units (the demo bookings use these), topped up to 10 per size below
INSERT INTO helmet_units (id, code, helmet_type_id, brand, size, color, status) VALUES
  (1,  'FF-S-01',  1, 'LS2',    'S',  'Matte Black',  'available'),
  (2,  'FF-M-01',  1, 'LS2',    'M',  'Black',        'available'),
  (3,  'FF-M-02',  1, 'HJC',    'M',  'Carbon Gray',  'available'),
  (4,  'FF-M-03',  1, 'EVO',    'M',  'Safety Orange','available'),
  (5,  'FF-L-01',  1, 'HJC',    'L',  'Black',        'rented'),
  (6,  'FF-L-02',  1, 'LS2',    'L',  'Pearl White',  'available'),
  (7,  'FF-XL-01', 1, 'Spyder', 'XL', 'Racing Red',   'available'),
  (8,  'HF-S-01',  2, 'Zebra',  'S',  'White',        'available'),
  (9,  'HF-M-01',  2, 'EVO',    'M',  'Black',        'rented'),
  (10, 'HF-L-01',  2, 'Spyder', 'L',  'Nardo Gray',   'available'),
  (11, 'HF-L-02',  2, 'HJC',    'L',  'Cobalt Blue',  'available'),
  (12, 'HF-XL-01', 2, 'LS2',    'XL', 'Matte Black',  'sanitizing'),
  (13, 'OF-S-01',  3, 'Zebra',  'S',  'Cream White',  'available'),
  (14, 'OF-M-01',  3, 'Zebra',  'M',  'Matte Black',  'available'),
  (15, 'OF-L-01',  3, 'EVO',    'L',  'Vintage Brown','available'),
  (16, 'OF-XL-01', 3, 'Spyder', 'XL', 'Black',        'available');

-- Stock: top every type + size up to 10 helmets (3 types x 4 sizes x 10 = 120 units)
-- e.g. FF-M-01..03 above, then FF-M-04 ... FF-M-10 are generated here
INSERT INTO helmet_units (code, helmet_type_id, brand, size, color, status)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10),
     sz(size) AS (SELECT 'S' UNION ALL SELECT 'M' UNION ALL SELECT 'L' UNION ALL SELECT 'XL'),
     have AS (SELECT t.id AS type_id, sz.size,
                     (SELECT COUNT(*) FROM helmet_units u WHERE u.helmet_type_id = t.id AND u.size = sz.size) AS cnt
              FROM helmet_types t CROSS JOIN sz)
SELECT CONCAT(CASE h.type_id WHEN 1 THEN 'FF' WHEN 2 THEN 'HF' ELSE 'OF' END, '-', h.size, '-',
              IF(n.i < 100, LPAD(n.i, 2, '0'), n.i)),
       h.type_id,
       ELT(1 + (n.i % 5), 'LS2', 'HJC', 'EVO', 'Spyder', 'Zebra'),
       h.size,
       ELT(1 + (n.i % 8), 'Black', 'Matte Black', 'White', 'Carbon Gray', 'Racing Red', 'Cobalt Blue', 'Nardo Gray', 'Safety Orange'),
       'available'
FROM have h
JOIN n ON n.i > h.cnt;

-- 1 Admin, 1 Staff, 5 Customers  (passwords are stored ONLY as bcrypt hashes)
-- Admin login:    admin@gmail.com / admin123
-- Staff login:    staff@gmail.com / staff123
-- Customer login: rosa@gmail.com  / password123 (all 5 customers use password123)
INSERT INTO users (id, first_name, last_name, email, phone, password_hash, role, privacy_consent_at) VALUES
  (1, 'Jared', 'Tuason',          'admin@gmail.com',       '09171111111', '$2y$10$lWuICbBgxUhFPxduU71ihOwpGg6DJ7/UtCm5TMv/HrvDL/Z6Chl6a', 'admin',    NOW()),
  (2, 'Marco', 'Reyes',           'staff@gmail.com',       '09172222222', '$2y$10$IFsYJ78lpSZG5xqwK.4.Re0Ta.ASbVMYZA9hUf60r0y4KiPeGZdmO', 'staff',    NOW()),
  (4, 'Rosa', 'Dela Cruz',        'rosa@gmail.com',        '09175555555', '$2y$10$yCB/oZIjvZF36OQRZ54Ps.0YMqK03BC5t7N7CwiGqZhQTAyaxpupC', 'customer', NOW()),
  (5, 'Carlo', 'Mendoza',         'carlo@example.test',    '09176666666', '$2y$10$yCB/oZIjvZF36OQRZ54Ps.0YMqK03BC5t7N7CwiGqZhQTAyaxpupC', 'customer', NOW()),
  (6, 'Angela', 'Bautista',       'angela@example.test',   '09177777777', '$2y$10$yCB/oZIjvZF36OQRZ54Ps.0YMqK03BC5t7N7CwiGqZhQTAyaxpupC', 'customer', NOW()),
  (7, 'Miguel', 'Villanueva',     'miguel@example.test',   '09178888888', '$2y$10$yCB/oZIjvZF36OQRZ54Ps.0YMqK03BC5t7N7CwiGqZhQTAyaxpupC', 'customer', NOW()),
  (8, 'Patricia', 'Gomez',        'patricia@example.test', '09179999999', '$2y$10$yCB/oZIjvZF36OQRZ54Ps.0YMqK03BC5t7N7CwiGqZhQTAyaxpupC', 'customer', NOW());

-- Seed Booking 1: HH-1042 (matches Worked Example in PDF: Full-face M + Half-face L, 3 hrs, Balaclava + Gloves = PHP 290 at current prices)
INSERT INTO bookings (
  id, booking_no, customer_id, pickup_at, hours, status,
  rental_total, extras_total, fees_total, payment_method, payment_status,
  deposit_type, deposit_total, deposit_status, handled_by
) VALUES (
  1, 'HH-1042', 4, DATE_ADD(NOW(), INTERVAL 1 HOUR), 3, 'confirmed',
  270.00, 20.00, 0.00, 'gcash', 'paid',
  'cash', 1500.00, 'pending', 2
);

INSERT INTO booking_helmets (id, booking_id, helmet_type_id, size, hourly_rate, hours, deposit_amount) VALUES
  (1, 1, 1, 'M', 50.00, 3, 1000.00),
  (2, 1, 2, 'L', 40.00, 3,  500.00);

INSERT INTO booking_extras (id, booking_id, extra_id, qty, unit_price, returned_qty) VALUES
  (1, 1, 1, 1, 10.00, 0),
  (2, 1, 6, 1, 10.00, 0);

INSERT INTO payments (booking_id, purpose, method, amount, reference_no, status, handled_by) VALUES
  (1, 'rental', 'gcash', 290.00, 'GC-908172635', 'confirmed', 2);

INSERT INTO booking_status_history (booking_id, status, note, changed_by) VALUES
  (1, 'pending', 'Booking created by Rosa Dela Cruz (GCash ref: GC-908172635)', 4),
  (1, 'confirmed', 'GCash payment verified by Marco Reyes', 2);

INSERT INTO notifications (user_id, booking_id, title, message, is_read) VALUES
  (4, 1, 'Booking Confirmed (HH-1042)', 'Your GCash payment of PHP 290.00 has been verified. Show your QR code at the shop for pick-up.', 0);

-- Seed Booking 2: HH-1041 (Carlo Mendoza - Active rental currently out)
INSERT INTO bookings (
  id, booking_no, customer_id, pickup_at, hours, picked_up_at, status,
  rental_total, extras_total, fees_total, payment_method, payment_status,
  deposit_type, deposit_total, id_type, id_last4, deposit_status, handled_by
) VALUES (
  2, 'HH-1041', 5, DATE_SUB(NOW(), INTERVAL 1 HOUR), 3, DATE_SUB(NOW(), INTERVAL 1 HOUR), 'active',
  150.00, 10.00, 0.00, 'cash', 'paid',
  'id', 0.00, 'PhilSys National ID', '4829', 'held', 2
);

INSERT INTO booking_helmets (id, booking_id, helmet_type_id, size, helmet_unit_id, hourly_rate, hours, deposit_amount) VALUES
  (3, 2, 1, 'L', 5, 50.00, 3, 1000.00);

INSERT INTO booking_extras (id, booking_id, extra_id, qty, unit_price, returned_qty) VALUES
  (3, 2, 5, 1, 10.00, 0);

INSERT INTO inspections (booking_helmet_id, stage, result, notes, inspected_by, inspected_at) VALUES
  (3, 'pickup', 'ok', 'Clean visor and shell', 2, DATE_SUB(NOW(), INTERVAL 1 HOUR));

INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by) VALUES
  (2, 'rental', 'cash', 160.00, 'confirmed', 2);

INSERT INTO booking_status_history (booking_id, status, note, changed_by) VALUES
  (2, 'pending', 'Booking created by Carlo Mendoza', 5),
  (2, 'confirmed', 'Confirmed by staff', 2),
  (2, 'active', 'Picked up helmet FF-L-01; PhilSys National ID (4829) held', 2);

-- Seed Booking 3: HH-1040 (Angela Bautista - Overdue rental for testing return & late fee calculator)
INSERT INTO bookings (
  id, booking_no, customer_id, pickup_at, hours, picked_up_at, status,
  rental_total, extras_total, fees_total, payment_method, payment_status,
  deposit_type, deposit_total, deposit_status, handled_by
) VALUES (
  3, 'HH-1040', 6, DATE_SUB(NOW(), INTERVAL 4 HOUR), 3, DATE_SUB(NOW(), INTERVAL 4 HOUR), 'overdue',
  120.00, 10.00, 0.00, 'gcash', 'paid',
  'cash', 500.00, 'held', 2
);

INSERT INTO booking_helmets (id, booking_id, helmet_type_id, size, helmet_unit_id, hourly_rate, hours, deposit_amount) VALUES
  (4, 3, 2, 'M', 9, 40.00, 3, 500.00);

INSERT INTO booking_extras (id, booking_id, extra_id, qty, unit_price, returned_qty) VALUES
  (4, 3, 4, 1, 10.00, 0);

INSERT INTO inspections (booking_helmet_id, stage, result, notes, inspected_by, inspected_at) VALUES
  (4, 'pickup', 'ok', 'No damage at check-out', 2, DATE_SUB(NOW(), INTERVAL 4 HOUR));

INSERT INTO payments (booking_id, purpose, method, amount, reference_no, status, handled_by) VALUES
  (3, 'rental', 'gcash', 130.00, 'GC-11223344', 'confirmed', 2),
  (3, 'deposit_in', 'cash', 500.00, NULL, 'confirmed', 2);

INSERT INTO booking_status_history (booking_id, status, note, changed_by) VALUES
  (3, 'pending', 'Booking created by Angela Bautista', 6),
  (3, 'confirmed', 'GCash verified', 2),
  (3, 'active', 'Picked up helmet HF-M-01; Cash deposit PHP 500 received', 2),
  (3, 'overdue', 'Automatically marked Overdue past 15-min grace period', NULL);

INSERT INTO notifications (user_id, booking_id, title, message, is_read) VALUES
  (6, 3, 'Rental Overdue (HH-1040)', 'Your helmet rental is past the 15-minute grace period. Late fees of PHP 50/hr per helmet apply.', 0);

-- =====================================================================
-- VIEWS (ready-made readable tables for the terminal / Workbench)
--   SELECT * FROM v_bookings;          SELECT * FROM v_helmet_inventory;
--   SELECT * FROM v_booking_items;     SELECT * FROM v_daily_sales;
--   SELECT * FROM v_fees_by_type;      SELECT * FROM v_users;
-- =====================================================================

-- Every booking with the customer's name, money totals and deposit result
CREATE OR REPLACE VIEW v_bookings AS
SELECT b.booking_no,
       TRIM(CONCAT_WS(' ', u.first_name, NULLIF(CONCAT(TRIM(TRAILING '.' FROM u.middle_initial), '.'), '.'),
                       u.last_name, NULLIF(u.suffix, '')))                AS customer,
       b.status,
       DATE_FORMAT(b.pickup_at, '%Y-%m-%d %H:%i') AS pickup_at,
       DATE_FORMAT(b.due_at,    '%Y-%m-%d %H:%i') AS due_at,
       b.hours,
       (SELECT COUNT(*) FROM booking_helmets bh WHERE bh.booking_id = b.id) AS helmets,
       b.rental_total + b.extras_total            AS bill,
       b.fees_total                               AS fees,
       b.payment_method                           AS paid_via,
       b.payment_status,
       b.deposit_type,
       b.deposit_total                            AS deposit,
       b.deposit_refund                           AS refund,
       TRIM(CONCAT_WS(' ', h.first_name, NULLIF(CONCAT(TRIM(TRAILING '.' FROM h.middle_initial), '.'), '.'),
                       h.last_name, NULLIF(h.suffix, '')))                AS handled_by
FROM bookings b
JOIN users u      ON u.id = b.customer_id
LEFT JOIN users h ON h.id = b.handled_by;

-- Every physical helmet and its current status
CREATE OR REPLACE VIEW v_helmet_inventory AS
SELECT hu.code, ht.name AS type, hu.size, hu.brand, hu.color, hu.status,
       ht.hourly_rate, ht.deposit_amount, ht.lost_fee
FROM helmet_units hu
JOIN helmet_types ht ON ht.id = hu.helmet_type_id;

-- What is inside each booking (helmets + extras on one list)
CREATE OR REPLACE VIEW v_booking_items AS
SELECT b.booking_no, 'helmet' AS item, ht.name AS name, bh.size, hu.code AS unit_code,
       1 AS qty, bh.hourly_rate AS rate, bh.hours, bh.line_total
FROM booking_helmets bh
JOIN bookings b      ON b.id = bh.booking_id
JOIN helmet_types ht ON ht.id = bh.helmet_type_id
LEFT JOIN helmet_units hu ON hu.id = bh.helmet_unit_id
UNION ALL
SELECT b.booking_no, 'extra', e.name, NULL, NULL,
       be.qty, be.unit_price, NULL, be.line_total
FROM booking_extras be
JOIN bookings b ON b.id = be.booking_id
JOIN extras e   ON e.id = be.extra_id;

-- Confirmed money in, per day
CREATE OR REPLACE VIEW v_daily_sales AS
SELECT DATE(created_at) AS day,
       SUM(CASE WHEN purpose = 'rental' THEN amount ELSE 0 END)         AS rentals,
       SUM(CASE WHEN purpose = 'fee'    THEN amount ELSE 0 END)         AS fees,
       SUM(CASE WHEN purpose = 'deposit_in' THEN amount ELSE 0 END)     AS deposits_in,
       SUM(CASE WHEN purpose = 'deposit_refund' THEN amount ELSE 0 END) AS deposits_refunded
FROM payments
WHERE status = 'confirmed'
GROUP BY DATE(created_at);

-- Every charge with the booking it belongs to (booking-wide, helmet-line or extra-line charges)
CREATE OR REPLACE VIEW v_charges AS
SELECT c.id, COALESCE(c.booking_id, bh.booking_id, be.booking_id) AS booking_id,
       c.booking_helmet_id, c.booking_extra_id, c.charge_type, c.damage_type_id,
       c.qty, c.amount, c.note, c.created_by, c.created_at
FROM charges c
LEFT JOIN booking_helmets bh ON bh.id = c.booking_helmet_id
LEFT JOIN booking_extras  be ON be.id = c.booking_extra_id;

-- Late / damage / lost charges summary
CREATE OR REPLACE VIEW v_fees_by_type AS
SELECT charge_type, COUNT(*) AS times_charged, SUM(amount) AS total
FROM charges
GROUP BY charge_type;

-- Accounts WITHOUT the password hash
CREATE OR REPLACE VIEW v_users AS
SELECT id, last_name, first_name, middle_initial, suffix, email, phone, role, is_active, created_at
FROM users;
