# HelmetHub — Motorcycle Helmet Rental System

Complete full-stack implementation of the **Motorcycle Helmet Rental System** (`Motorcycle Helmet Rental System.pdf` by `@Jasmir Saddalani`), built with **React (Vite + Tailwind CSS)** as the frontend and **PHP 8 + MySQL/SQLite** as the backend.

---

## Project Structure (`C:\Users\ASUS TUF\Music\Helmet`)

```text
Helmet/
├── backend/
│   ├── config.php                     # PDO connection (MySQL rental_helmet + automatic SQLite fallback & seeding)
│   ├── api.php                        # Complete REST API controller (availability, checkout, QR pick-up, return & fee calculator)
│   └── index.php                      # Entry router for PHP built-in server
├── database/
│   ├── rental_helmet_schema.sql       # 15 tables + 6 views + seed data (3 types, 120 units (10 per type per size), 6 extras, 1 admin, 1 staff, 5 customers)
│   └── helmet_queries.sql             # Ready-made demo queries for the terminal / Workbench
├── frontend/
│   ├── src/
│   │   ├── api.js                     # API client connected to PHP backend
│   │   ├── App.jsx                    # Top navigation bar, Login & Sign Up (session checked with `me` on load)
│   │   └── components/
│   │       ├── CustomerPortal.jsx     # Customer website (Browse & availability, Checkout, QR & Timeline, 5-star rating)
│   │       ├── StaffAdminPortal.jsx   # Staff console + view-only Owner console (Dashboard, 5-step Pick-up, Return & Fee Calculator, Helmets QR, Extras, Pricing, Staff, Settings, Reports)
│   │       └── QRCodeSVG.jsx          # Offline QR Code SVG generator, Helmet SVG illustrations & status badges
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js             # HelmetHub Design System (#1F2328 charcoal, #FF6B00 safety orange, Montserrat + Inter)
│   └── vite.config.js                 # Proxies /api.php to http://127.0.0.1:8000
├── .vscode/
│   └── tasks.json                     # One-click VS Code tasks to launch PHP & React
└── start-dev.bat                      # Double-click launcher for Windows
```

---

## How to Run in VS Code

### Option 1: Double-click `start-dev.bat` or Run in VS Code Terminal
1. Open the folder `C:\Users\ASUS TUF\Music\Helmet` in **VS Code**.
2. In VS Code, press `Ctrl+Shift+P` → **Tasks: Run Task** → **Run Full Stack (React + PHP)**, OR run in two terminals:

**Terminal 1 (PHP Backend):**
```powershell
C:\xampp\php\php.exe -S 127.0.0.1:8000 -t backend backend/index.php
```

**Terminal 2 (React Frontend):**
```powershell
cd frontend
npm run dev
```

3. Open **http://localhost:5173** in your browser.

> **Database Note:** If XAMPP MySQL is running, `backend/config.php` automatically connects to MySQL (`rental_helmet`) and imports `database/rental_helmet_schema.sql`. If MySQL is not running, it automatically initializes a local SQLite database (`backend/storage/helmet_rental.sqlite`) with all 15 tables and seed data so the project works immediately out of the box!

---

## Demo Accounts

Passwords are stored only as **bcrypt hashes**. There are no hardcoded or "master" passwords in the code.

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| **Admin (Owner)** | Jared Tuason | `admin@gmail.com` | `admin123` |
| **Staff** | Marco Reyes | `staff@gmail.com` | `staff123` |
| **Customer** | Rosa Dela Cruz | `rosa@gmail.com` | `password123` |
| Customers | Carlo, Angela, Miguel, Patricia | `carlo@example.test` … | `password123` |

> These demo passwords were created before the password rules. **New** passwords (sign-up, reset, change, new staff) must have 8+ characters with an uppercase letter, a lowercase letter, a number and a symbol (e.g. `Helmet#2026`). Mobile numbers must be 11 digits starting with 09.

New sign-ups and new staff accounts need a password of **at least 8 characters**.

---

## Security (how roles are enforced)

- **Login = PHP session.** `login` verifies the bcrypt hash, then stores only `user_id` in `$_SESSION`. The browser gets an **HttpOnly** cookie (`HELMETHUBSESSID`), which JavaScript can not read or change.
- **The server decides who you are.** Every protected endpoint loads the user from the session (`currentUser()` / `requireRole()` in `config.php`). Headers like `X-User-Role` and body fields like `staff_id` / `customer_id` are ignored, so a role can not be faked from the browser or Postman.
- **Access rules**
  - Public: `catalog`, `login`, `register`, `reset_password` (needs a reset code from staff), `public_reviews` (anyone can read feedback and replies)
  - Any signed-in user: `me`, `logout`, `update_profile`, `change_password`, `create_booking`, `bookings`, `booking`, `cancel_booking`, `extend_booking`, `submit_feedback`, `notifications`. Customers only ever see or change **their own** bookings.
  - **Owner (admin) = view-only:** can open every page (`bookings`, `booking`, `units`, `extras_manage`, `staff_manage`, `settings_manage`, `dashboard_stats`, `catalog`) but **every change returns `403`**, except two: the owner **adds new staff accounts** (`staff_manage`) and **replies to customer feedback** (`feedback_manage` reply). Checked once at the top of `api.php`.
  - **Staff** do all the work: `confirm_booking`, `pickup_booking`, `return_booking`, `units`, `extras_manage`, `pricing_manage`, `settings_manage`, `reset_code`, `feedback_manage` (reply + hide spam). Staff can see the staff list but cannot add staff (`403`).
  - Staff accounts have exactly **one role: staff** (new accounts are always created as `staff`; the staff list shows staff only).
- **Wrong passwords:** 5 wrong passwords in a row lock that account for 15 minutes (`users.failed_logins`, `users.locked_until`).
- **Forgot password (no email needed):** the customer shows a valid ID at the shop, staff open **Customers → Reset code**, and the customer enters the 6-digit code on **Forgot password?**. The code is stored hashed, works once, expires in 30 minutes, and is cancelled after 5 wrong tries.
- **SQL injection:** every query with user input uses PDO prepared statements.
- **CORS:** only `http://localhost:5173` may call the API with cookies (no `*`).
- **Errors:** the browser gets a generic message. Details go to the PHP terminal log.
- **Booking numbers** are `HH-(1040 + id)`, set after insert, so two customers booking at once can never collide.

---

## MySQL: Terminal, Workbench & ER Diagram

The app uses **XAMPP MySQL (MariaDB)** on `127.0.0.1:3306`, user `root`, no password, database **`rental_helmet`**.
Start it from the **XAMPP Control Panel → MySQL → Start** (or `start-dev.bat` starts it for you).

### Terminal (`mysql -u root`)
`C:
mpp\mysql\bin` is on your user PATH, so in a **new** terminal:

```sql
mysql -u root
USE rental_helmet;
SHOW FULL TABLES;              -- 15 tables + 6 views
SELECT * FROM v_bookings;      -- every booking with customer names & totals
SELECT * FROM v_booking_items; -- helmets + extras inside each booking
SELECT * FROM v_helmet_inventory;
SELECT * FROM v_daily_sales;
SELECT * FROM v_fees_by_type;
SELECT * FROM v_users;         -- accounts without password hashes
```

Tip: end a query with `\G` instead of `;` to show wide rows vertically.
More ready-made queries are in **`database/helmet_queries.sql`**. Run them all with:
`mysql -u root -t rental_helmet < database\helmet_queries.sql`

### MySQL Workbench: see the data
1. Open Workbench and click the saved connection **Local XAMPP (rental_helmet)** (root @ 127.0.0.1:3306).
   (If it says the server version is "not supported", click **Continue Anyway**. MariaDB works fine.)
2. In the left **Schemas** panel, expand `rental_helmet` → **Tables** / **Views**. Right-click a table → **Select Rows** to see the data in a grid.
3. **File → Open SQL Script** → `database/helmet_queries.sql`, click a query, press **Ctrl+Enter**.

### MySQL Workbench: EER diagram (model)
The finished model is in `database/workbench/`:
- `rental_helmet.mwb`: double-click to open the **EER Diagram** in Workbench (18 tables, 7 views, 28 relationships, crow's foot).
- `rental_helmet_eer.png` / `rental_helmet_eer.pdf`: the diagram as an image, for the paper or slides.

To rebuild it from the live database yourself: **Database → Reverse Engineer…** (Ctrl+R) → **Local XAMPP (rental_helmet)** →
tick **rental_helmet** → Execute → Finish, then **Arrange → Auto-Layout**.

### Normalization (3NF)
- **1NF:** every column holds one value; a booking with 3 helmets is 3 rows in `booking_helmets`, not a list.
- **2NF:** every table has a single-column primary key (`id`), so nothing depends on part of a key.
- **3NF:** no column depends on another non-key column. Values that can be worked out are **computed by the database**
  (GENERATED columns), so they are never stored twice and can never disagree:
  - `users` stores only the name parts (`last_name`, `first_name`, `middle_initial`, `suffix`); there is **no** `full_name`
    column. The app joins the parts into a full name when it reads them (`nameSql()` in `backend/config.php`).
  - `users.account_status` = 'active' / 'deactivated' from `is_active`
  - `booking_helmets.line_total` = hourly_rate × hours, `booking_extras.line_total` = qty × unit_price
  - `bookings.due_at` = actual pick-up time (or the planned one before pick-up) + hours
  - `charges` has exactly one parent (CHECK `chk_charges_one_parent`): a helmet line, an extra line, or the booking
    itself (late fee only). View `v_charges` shows the booking of every charge.
- **Not violations (on purpose):** `booking_helmets.hourly_rate` / `deposit_amount` are the price **at booking time**, so old
  receipts don't change when prices change; `deleted_accounts` keeps a copy of the name parts because the user row is gone.
  The booking totals (`rental_total`, `fees_total`, `hours`, …) are facts about the booking (they depend on its key, not on
  another column in the same row), saved so receipts and reports don't recalculate every line each time.

### Reset to the fresh seed data
In the terminal: `mysql -u root < database\rental_helmet_schema.sql`
(⚠ this erases every booking and account and reloads the seed data.)

---
## Test & Defense Checklist Verification

- [x] **Seed 3 helmet types, 120 units (10 of each size S, M, L, XL per type), 6 extras, 1 admin, 2 staff, 5 customers**
- [x] **Booking total matches the worked example**: Add to the cart in the Customer Portal (`Full-face M 3h = 150` + `Half-face L 3h = 120` + `Balaclava 10` + `Gloves 10` = **PHP 290**, Cash deposit **PHP 1,500**). Current rates: Full-face ₱50/hr, Half-face ₱40/hr, Open-face ₱30/hr, every extra ₱10. (The original PDF used ₱150 / ₱75 / ₱50 and ₱50 extras = PHP 775.)
- [x] **A fully booked size cannot be booked again for an overlapping time**: Real-time overlap query (`available/rented units minus overlapping bookings`).
- [x] **Return 50 minutes late on 2 helmets gives PHP 100 late fee; 10 minutes late gives none**: The return time is always the server's real clock (it cannot be back-dated): `10 min late = PHP 0` inside the 15-min grace period; `50 min late = 1 hr × 2 helmets × PHP 50 = PHP 100`.
- [x] **Lost full-face charges PHP 1,000 and removes the unit from availability**: Selecting `Lost Helmet` on a Full-face unit charges PHP 1,000 and sets the unit status to `lost`.
- [x] **Refund equals deposit minus fees (`1,500 − 150 = PHP 1,350`); fees above deposit show a balance to pay**.
- [x] **Owner (Admin) is view-only; Staff run the shop**: The owner sees every record but cannot change anything; only the owner adds staff accounts; staff handle bookings, helmets, prices and settings. Enforced in the React UI and in the PHP API from the **server-side session** (`403 Forbidden` for the owner, `401` if not signed in). Faking an `X-User-Role` header does nothing.
- [x] **Each helmet can have its own duration**: e.g. 1 helmet for 2 hrs + 1 helmet for a friend for 1 hr in the same booking. Price = rate × that helmet's hours (`booking_helmets.hours`); `bookings.hours`/`due_at` = the longest helmet. Each helmet has its own due time, and the late fee is counted **per helmet** from its own due time (friend's helmet returned at the 2-hr mark = 60 min late → PHP 50).

- [x] **Helmets still out are never double-booked**: an Active or Overdue helmet that is past its due time is counted as unavailable for every time slot until staff process its return.
- [x] **Late fees are capped**: a helmet's late fee never goes above its lost-helmet fee (Full-face ₱1,000, Half-face ₱500, Open-face ₱250 by default), so a forgotten rental can not reach tens of thousands of pesos.
- [x] **Every helmet is back before closing**: the pick-up time plus each helmet's hours must end by the shop's closing time (checked on the helmet card, at checkout, on the server, and when extending).
- [x] **Stale bookings expire by themselves**: a Confirmed booking not picked up within the no-show time (default 30 min) becomes **No-show**; a Pending one becomes **Cancelled**. Their helmets are released and the customer is notified.
- [x] **Owner deactivates / reactivates accounts**: Customers and Staff Accounts pages. Saved in `users.is_active` (+ readable `users.account_status` = active / deactivated, `status_changed_at`, `status_changed_by`, `status_reason`) and logged in `account_status_history`. A deactivated account cannot sign in and an open session is signed out.
- [x] **Owner deletes an account for good**: trash button on Customers / Staff Accounts (type the email to confirm). The database does the work, so deleting in phpMyAdmin behaves the same: a customer's bookings, payments, charges, feedback and notifications go with them (`ON DELETE CASCADE`); a staff member's handled bookings, payments and inspections stay with `handled_by` / `changed_by` set to NULL (`ON DELETE SET NULL`). Trigger `trg_users_before_delete` blocks deleting the Owner or a customer with an unfinished booking and logs every deletion in `deleted_accounts` (`deleted_by` NULL = deleted directly in phpMyAdmin).

---

## Customer-facing pages (single shop)

- **Homepage:** live hero panel, helmet cards, FAQ, shop location with Google Map + "Get directions", reviews from real customer ratings (appears after the first rating), footer with Rental Terms and Privacy Notice (Data Privacy Act, RA 10173).
- **Sign up** requires agreeing to the Rental Terms and Privacy Notice. **Sign in** has *Forgot password?*.
- **Account:** edit name / email / phone, change password, and a printable **receipt** for each booking (Print / Save as PDF).
- **Shop address, phone and Facebook page** are edited by Staff in **Shop Settings** and update the website, receipts and map.
- **Reports:** Today / Last 7 days / This month / All time filter, **Export CSV** (opens in Excel) and Print.
- **Feedback:** customers with an account tap **Write feedback** (stars + comment, max 3 a day) on the homepage or their account; visitors can read all feedback but must sign in to write. Staff and the Owner reply from the **Feedback** page; replies show publicly under the feedback and the customer gets a notification. Staff can hide spam or offensive posts.
