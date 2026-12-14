-- =====================================================================
-- HelmetHub · Demo queries for the terminal or MySQL Workbench
--
-- Terminal:   mysql -u root rental_helmet
--             then copy/paste any query below, or run the whole file:
--             mysql -u root -t rental_helmet < database\helmet_queries.sql
-- Workbench:  open this file (File > Open SQL Script), put the cursor on
--             a query and press Ctrl+Enter to run just that one.
-- =====================================================================

USE rental_helmet;

-- 1. What tables and views does my system have?
SHOW FULL TABLES;

-- 2. All bookings, readable (customer names instead of ids)
SELECT * FROM v_bookings ORDER BY booking_no;

-- 3. What is inside each booking (helmets + extras)
SELECT * FROM v_booking_items ORDER BY booking_no, item;

-- 4. Every physical helmet and its status
SELECT * FROM v_helmet_inventory ORDER BY code;

-- 5. How many helmets per status (available / rented / sanitizing / lost ...)
SELECT status, COUNT(*) AS helmets
FROM helmet_units
GROUP BY status;

-- 6. Accounts (password hashes hidden)
SELECT * FROM v_users;

-- 7. Proof passwords are NOT stored as plain text
SELECT email, role, LEFT(password_hash, 20) AS bcrypt_hash_start FROM users;

-- 8. Money in per day
SELECT * FROM v_daily_sales ORDER BY day DESC;

-- 9. Late / damage / lost fees collected
SELECT * FROM v_fees_by_type;

-- 10. Timeline of one booking (change HH-1042 to any booking number)
SELECT sh.created_at, sh.status, sh.note, CONCAT_WS(' ', u.first_name, u.last_name) AS changed_by
FROM booking_status_history sh
JOIN bookings b  ON b.id = sh.booking_id
LEFT JOIN users u ON u.id = sh.changed_by
WHERE b.booking_no = 'HH-1042'
ORDER BY sh.id;

-- 11. Rentals that are out right now or overdue
SELECT booking_no, customer, status, due_at
FROM v_bookings
WHERE status IN ('active', 'overdue');

-- 12. Availability check (the same overlap rule the app uses):
--     free Full-face (type 1) size M helmets between two times
SELECT
  (SELECT COUNT(*) FROM helmet_units
    WHERE helmet_type_id = 1 AND size = 'M' AND status IN ('available', 'rented'))
  -
  (SELECT COUNT(*) FROM booking_helmets bh
    JOIN bookings b ON b.id = bh.booking_id
    WHERE bh.helmet_type_id = 1 AND bh.size = 'M'
      AND b.status IN ('pending', 'confirmed', 'active', 'overdue')
      AND b.pickup_at < '2026-12-20 13:00:00'
      AND b.due_at    > '2026-12-20 10:00:00') AS free_full_face_M;

-- 13. Customer ratings
SELECT b.booking_no, CONCAT_WS(' ', u.first_name, u.last_name) AS customer, f.rating, f.comment
FROM feedback f
JOIN bookings b ON b.id = f.booking_id
JOIN users u    ON u.id = f.customer_id;

-- 14. Current prices and shop settings
SELECT name, hourly_rate, deposit_amount, lost_fee FROM helmet_types;
SELECT * FROM settings;
