<?php
// =====================================================================
// Database & Fallback SQLite Adapter for HelmetHub (PHP 8 + MySQL/SQLite)
// =====================================================================

// CORS: only the React dev/preview servers may call this API (never "*" when cookies are used)
$allowedOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $allowedOrigins, true)) {
    header("Access-Control-Allow-Origin: {$origin}");
    header("Access-Control-Allow-Credentials: true");
    header("Vary: Origin");
}
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");
header("Content-Type: application/json; charset=UTF-8");

// Server-side login session (the browser only holds an HttpOnly cookie, never the role)
// Sessions are kept in HelmetHub's own folder for 8 hours of inactivity. In XAMPP's shared C:\xampp\tmp
// any PHP page could delete them after only 24 minutes, which signed people out without warning.
$sessionDir = __DIR__ . '/storage/sessions';
if (!is_dir($sessionDir)) @mkdir($sessionDir, 0777, true);
if (is_dir($sessionDir) && is_writable($sessionDir)) session_save_path($sessionDir);
ini_set('session.gc_maxlifetime', '28800');
session_name('HELMETHUBSESSID');
session_set_cookie_params([
    'lifetime' => 0,
    'path'     => '/',
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(200);
    exit;
}

date_default_timezone_set('Asia/Manila');

function getDB(): PDO {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $port = getenv('DB_PORT') ?: '3306';
    $dbname = getenv('DB_NAME') ?: 'rental_helmet';
    $user = getenv('DB_USER') ?: 'root';
    $pass = getenv('DB_PASS') ?: '';

    // If MySQL was found to be OFF in the last 20 seconds, skip straight to SQLite.
    // (On Windows a refused connection takes ~2 s, which made every page load slowly.)
    $downFlag = __DIR__ . '/storage/.mysql_down';
    $mysqlRecentlyDown = is_file($downFlag) && (time() - (int)@file_get_contents($downFlag)) < 20;

    try {
        if ($mysqlRecentlyDown) {
            throw new RuntimeException('MySQL was unreachable a moment ago; using SQLite.');
        }
        // Attempt MySQL connection (and auto-create database if MySQL is running)
        $dsnRoot = "mysql:host={$host};port={$port};charset=utf8mb4";
        $rootPdo = new PDO($dsnRoot, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_TIMEOUT => 2,
        ]);

        // Check if rental_helmet database exists
        $stmt = $rootPdo->query("SHOW DATABASES LIKE '{$dbname}'");
        if (!$stmt->fetch()) {
            $schemaFile = dirname(__DIR__) . '/database/rental_helmet_schema.sql';
            if (file_exists($schemaFile)) {
                $sql = file_get_contents($schemaFile);
                $rootPdo->exec($sql);
            }
        }

        $pdo = new PDO("mysql:host={$host};port={$port};dbname={$dbname};charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $GLOBALS['HH_DB_DRIVER'] = 'mysql';
        ensureUserProfileColumns($pdo);
        ensureFeedbackColumns($pdo);
        ensureAccountStatus($pdo);
        fillMissingNameParts($pdo);
        ensureDeleteRules($pdo);
        ensureTermsTables($pdo);
        ensureStrict3NF($pdo);
        if (is_file($downFlag)) @unlink($downFlag);
        return $pdo;
    } catch (Throwable $e) {
        if (!$mysqlRecentlyDown && $e instanceof PDOException) {
            if (!is_dir(__DIR__ . '/storage')) @mkdir(__DIR__ . '/storage', 0777, true);
            @file_put_contents($downFlag, (string)time());
            error_log('HelmetHub: MySQL not reachable (' . $e->getMessage() . '), using SQLite fallback.');
        }
        // Fallback to local SQLite if MySQL service isn't started yet so the app always works
        $sqlitePath = __DIR__ . '/storage/helmet_rental.sqlite';
        if (!is_dir(__DIR__ . '/storage')) {
            mkdir(__DIR__ . '/storage', 0777, true);
        }
        // users keeps only the name parts (no full_name column). An old fallback file that still has a
        // computed full_name drops it; one with a STORED full_name (before strict 3NF) is kept as a backup
        // and a fresh file is created.
        if (file_exists($sqlitePath) && filesize($sqlitePath) > 0) {
            $old = new PDO("sqlite:" . $sqlitePath);
            $hidden = null;
            foreach ($old->query("PRAGMA table_xinfo(users)")->fetchAll(PDO::FETCH_ASSOC) as $c) {
                if ($c['name'] === 'full_name') $hidden = (int)$c['hidden'];
            }
            if ($hidden !== null && $hidden !== 0) {
                try { $old->exec("ALTER TABLE users DROP COLUMN full_name"); $hidden = null; } catch (Throwable $e) { $hidden = 0; }
            }
            $old = null;
            if ($hidden === 0) {
                @rename($sqlitePath, __DIR__ . '/storage/helmet_rental.before-3nf-' . date('Ymd-His') . '.sqlite');
            }
        }
        $needsInit = !file_exists($sqlitePath) || filesize($sqlitePath) === 0;
        $pdo = new PDO("sqlite:" . $sqlitePath, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $pdo->exec("PRAGMA foreign_keys = ON;");
        $GLOBALS['HH_DB_DRIVER'] = 'sqlite';
        if ($needsInit) {
            initSqliteSchema($pdo);
            seedDemoFeedback($pdo);
        }
        ensureUserProfileColumns($pdo);
        ensureFeedbackColumns($pdo);
        ensureAccountStatus($pdo);
        ensureTermsTables($pdo);
        migrateDeletedAccountNames($pdo);
        return $pdo;
    }
}

/**
 * Account status (deactivate / reactivate) for existing databases.
 *  - users.is_active          1 = can sign in, 0 = blocked (the flag every query checks)
 *  - users.account_status     readable copy of is_active: 'active' or 'deactivated'.
 *                             Computed by the database itself, so it can never disagree with is_active.
 *  - users.status_changed_at / status_changed_by / status_reason   the last change
 *  - account_status_history   one row per deactivation or reactivation (who, when, why)
 */
function ensureAccountStatus(PDO $pdo): void {
    $sqlite = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    if ($sqlite) {
        $cols = array_column($pdo->query("PRAGMA table_xinfo(users)")->fetchAll(), 'name');
        $add = [
            'status_changed_at' => 'TEXT NULL',
            'status_changed_by' => 'INTEGER NULL',
            'status_reason' => 'TEXT NULL',
            'account_status' => "TEXT GENERATED ALWAYS AS (CASE WHEN is_active = 1 THEN 'active' ELSE 'deactivated' END) VIRTUAL",
        ];
        foreach ($add as $name => $def) {
            if (!in_array($name, $cols, true)) $pdo->exec("ALTER TABLE users ADD COLUMN {$name} {$def}");
        }
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS account_status_history (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL,
              action TEXT NOT NULL,
              reason TEXT NULL,
              changed_by INTEGER NULL,
              changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
              FOREIGN KEY (changed_by) REFERENCES users(id)
            )
        ");
        return;
    }
    $cols = [];
    foreach ($pdo->query("SHOW COLUMNS FROM users")->fetchAll() as $c) $cols[$c['Field']] = true;
    if (!isset($cols['account_status'])) {
        $pdo->exec("ALTER TABLE users ADD COLUMN account_status VARCHAR(12)
                    AS (IF(is_active = 1, 'active', 'deactivated')) VIRTUAL AFTER is_active");
    }
    $add = [
        'status_changed_at' => 'DATETIME NULL AFTER account_status',
        'status_changed_by' => 'INT NULL AFTER status_changed_at',
        'status_reason' => 'VARCHAR(255) NULL AFTER status_changed_by',
    ];
    foreach ($add as $name => $def) {
        if (!isset($cols[$name])) $pdo->exec("ALTER TABLE users ADD COLUMN {$name} {$def}");
    }
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS account_status_history (
          id          INT AUTO_INCREMENT PRIMARY KEY,
          user_id     INT NOT NULL,
          action      ENUM('deactivated','reactivated') NOT NULL,
          reason      VARCHAR(255) NULL,
          changed_by  INT NULL,
          changed_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (changed_by) REFERENCES users(id)
        )
    ");
}

/**
 * Deleting an account (MySQL): the database itself decides what happens to the rows that point at it.
 *  - a customer's own rows (bookings -> helmets, extras, payments, charges, history; feedback; notifications)
 *    are deleted with them: ON DELETE CASCADE
 *  - "done by" columns (staff who handled a booking, payment, inspection, reply ...) become NULL,
 *    so the shop's records stay: ON DELETE SET NULL
 *  - trigger trg_users_before_delete blocks deleting the Owner or a customer with an unfinished booking,
 *    and writes every deletion into deleted_accounts (also when deleted directly in phpMyAdmin)
 */
function ensureDeleteRules(PDO $pdo): void {
    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) !== 'mysql') return;
    $db = $pdo->query("SELECT DATABASE()")->fetchColumn();
    $rules = [
        // [table, column, referenced table, ON DELETE rule]
        ['bookings', 'customer_id', 'users', 'CASCADE'],
        ['feedback', 'customer_id', 'users', 'CASCADE'],
        ['notifications', 'user_id', 'users', 'CASCADE'],
        ['account_status_history', 'user_id', 'users', 'CASCADE'],
        ['charges', 'booking_helmet_id', 'booking_helmets', 'CASCADE'],
        ['charges', 'booking_extra_id', 'booking_extras', 'CASCADE'],
        ['bookings', 'handled_by', 'users', 'SET NULL'],
        ['payments', 'handled_by', 'users', 'SET NULL'],
        ['booking_status_history', 'changed_by', 'users', 'SET NULL'],
        ['charges', 'created_by', 'users', 'SET NULL'],
        ['inspections', 'inspected_by', 'users', 'SET NULL'],
        ['feedback', 'replied_by', 'users', 'SET NULL'],
        ['account_status_history', 'changed_by', 'users', 'SET NULL'],
        ['users', 'status_changed_by', 'users', 'SET NULL'],
    ];
    // all foreign keys of this database in one query: "table.column>ref" => [name, rule]
    $q = $pdo->prepare("
        SELECT k.TABLE_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.CONSTRAINT_NAME, rc.DELETE_RULE
        FROM information_schema.KEY_COLUMN_USAGE k
        JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
          ON rc.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND rc.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND rc.TABLE_NAME = k.TABLE_NAME
        WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL
    ");
    $q->execute([$db]);
    $fks = [];
    foreach ($q->fetchAll() as $r) {
        $fks["{$r['TABLE_NAME']}.{$r['COLUMN_NAME']}>{$r['REFERENCED_TABLE_NAME']}"] = $r;
    }
    foreach ($rules as [$table, $col, $ref, $rule]) {
        $fk = $fks["{$table}.{$col}>{$ref}"] ?? null;
        if ($fk && $fk['DELETE_RULE'] === $rule) continue;
        if ($fk) $pdo->exec("ALTER TABLE `{$table}` DROP FOREIGN KEY `{$fk['CONSTRAINT_NAME']}`");
        if ($rule === 'SET NULL') {
            // SET NULL needs a column that can be empty
            $c = $pdo->query("SHOW COLUMNS FROM `{$table}` LIKE '{$col}'")->fetch();
            if ($c && $c['Null'] === 'NO') $pdo->exec("ALTER TABLE `{$table}` MODIFY `{$col}` INT NULL");
        }
        $pdo->exec("ALTER TABLE `{$table}` ADD CONSTRAINT `fk_{$table}_{$col}` FOREIGN KEY (`{$col}`) REFERENCES `{$ref}`(id) ON DELETE {$rule}");
    }

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS deleted_accounts (
          id                INT AUTO_INCREMENT PRIMARY KEY,
          user_id           INT NOT NULL,
          last_name         VARCHAR(60) NOT NULL,
          first_name        VARCHAR(60) NOT NULL,
          middle_initial    VARCHAR(10) NULL,
          suffix            VARCHAR(20) NULL,
          role              VARCHAR(20) NOT NULL,
          bookings_deleted  INT NOT NULL DEFAULT 0,
          reason            VARCHAR(255) NULL,
          deleted_by        INT NULL,
          deleted_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    ");

    if (migrateDeletedAccountNames($pdo)) {
        $pdo->exec("DROP TRIGGER IF EXISTS trg_users_before_delete");   // re-created below with the name parts
    }

    $hasTrigger = $pdo->prepare("SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? AND TRIGGER_NAME = 'trg_users_before_delete'");
    $hasTrigger->execute([$db]);
    if (!(int)$hasTrigger->fetchColumn()) {
        // @hh_actor / @hh_delete_reason are set by the app just before it deletes; in phpMyAdmin they are NULL
        $pdo->exec("
            CREATE TRIGGER trg_users_before_delete BEFORE DELETE ON users FOR EACH ROW
            BEGIN
              IF OLD.role = 'admin' THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'The Owner account cannot be deleted.';
              END IF;
              IF EXISTS (SELECT 1 FROM bookings WHERE customer_id = OLD.id
                         AND status IN ('pending', 'confirmed', 'active', 'overdue')) THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This customer has a booking that is not finished yet. Finish or cancel it first.';
              END IF;
              INSERT INTO deleted_accounts (user_id, last_name, first_name, middle_initial, suffix, role, bookings_deleted, reason, deleted_by, deleted_at)
              VALUES (OLD.id, OLD.last_name, OLD.first_name, OLD.middle_initial, OLD.suffix, OLD.role,
                      (SELECT COUNT(*) FROM bookings WHERE customer_id = OLD.id),
                      @hh_delete_reason, @hh_actor, NOW());
            END
        ");
    }
}

/**
 * Owner deletes an account for good. Returns an error message, or null when it worked.
 * MySQL: one DELETE; the foreign keys + trigger above do the rest.
 * SQLite fallback: the same steps by hand.
 */
function deleteAccount(PDO $pdo, array $me, int $uid, string $reason): ?string {
    $stmt = $pdo->prepare("SELECT id, role, last_name, first_name, middle_initial, suffix, " . nameSql() . " AS full_name FROM users WHERE id = ?");
    $stmt->execute([$uid]);
    $target = $stmt->fetch();
    if (!$target) return 'Account not found.';
    if ((int)$target['id'] === (int)$me['id']) return 'You cannot delete your own account.';
    if ($target['role'] === 'admin') return 'The Owner account cannot be deleted.';
    $open = $pdo->prepare("SELECT COUNT(*) FROM bookings WHERE customer_id = ? AND status IN ('pending', 'confirmed', 'active', 'overdue')");
    $open->execute([$uid]);
    if ((int)$open->fetchColumn() > 0) return 'This customer has a booking that is not finished yet. Finish or cancel it first.';
    $reason = trim($reason);
    if (mb_strlen($reason) > 255) return 'Keep the reason under 255 characters.';

    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql') {
        try {
            $pdo->prepare("SET @hh_actor = ?, @hh_delete_reason = ?")->execute([(int)$me['id'], $reason !== '' ? $reason : null]);
            $pdo->prepare("DELETE FROM users WHERE id = ?")->execute([$uid]);
        } catch (PDOException $e) {
            if (($e->errorInfo[0] ?? '') === '45000') return $e->errorInfo[2] ?? 'This account cannot be deleted.';
            throw $e;
        } finally {
            $pdo->exec("SET @hh_actor = NULL, @hh_delete_reason = NULL");
        }
        return null;
    }

    // SQLite: same result step by step
    $pdo->beginTransaction();
    $bk = $pdo->prepare("SELECT COUNT(*) FROM bookings WHERE customer_id = ?");
    $bk->execute([$uid]);
    $bookingsDeleted = (int)$bk->fetchColumn();
    $sub = "SELECT id FROM bookings WHERE customer_id = {$uid}";
    foreach ([
        "DELETE FROM charges WHERE booking_id IN ({$sub})
            OR booking_helmet_id IN (SELECT id FROM booking_helmets WHERE booking_id IN ({$sub}))
            OR booking_extra_id IN (SELECT id FROM booking_extras WHERE booking_id IN ({$sub}))",
        "DELETE FROM inspections WHERE booking_helmet_id IN (SELECT id FROM booking_helmets WHERE booking_id IN ({$sub}))",
        "DELETE FROM payments WHERE booking_id IN ({$sub})",
        "DELETE FROM booking_status_history WHERE booking_id IN ({$sub})",
        "DELETE FROM booking_extras WHERE booking_id IN ({$sub})",
        "DELETE FROM booking_helmets WHERE booking_id IN ({$sub})",
        "DELETE FROM feedback WHERE customer_id = {$uid} OR booking_id IN ({$sub})",
        "DELETE FROM notifications WHERE user_id = {$uid} OR booking_id IN ({$sub})",
        "DELETE FROM bookings WHERE customer_id = {$uid}",
        "DELETE FROM account_status_history WHERE user_id = {$uid}",
        "UPDATE bookings SET handled_by = NULL WHERE handled_by = {$uid}",
        "UPDATE payments SET handled_by = NULL WHERE handled_by = {$uid}",
        "UPDATE booking_status_history SET changed_by = NULL WHERE changed_by = {$uid}",
        "UPDATE charges SET created_by = NULL WHERE created_by = {$uid}",
        "UPDATE inspections SET inspected_by = NULL WHERE inspected_by = {$uid}",
        "UPDATE feedback SET replied_by = NULL WHERE replied_by = {$uid}",
        "UPDATE account_status_history SET changed_by = NULL WHERE changed_by = {$uid}",
        "UPDATE users SET status_changed_by = NULL WHERE status_changed_by = {$uid}",
    ] as $sql) {
        $pdo->exec($sql);
    }
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS deleted_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, last_name TEXT NOT NULL, first_name TEXT NOT NULL,
          middle_initial TEXT NULL, suffix TEXT NULL, role TEXT NOT NULL,
          bookings_deleted INTEGER NOT NULL DEFAULT 0, reason TEXT NULL, deleted_by INTEGER NULL,
          deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    ");
    migrateDeletedAccountNames($pdo);
    $pdo->prepare("INSERT INTO deleted_accounts (user_id, last_name, first_name, middle_initial, suffix, role, bookings_deleted, reason, deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        ->execute([$uid, $target['last_name'], $target['first_name'], $target['middle_initial'], $target['suffix'], $target['role'], $bookingsDeleted, $reason !== '' ? $reason : null, (int)$me['id'], date('Y-m-d H:i:s')]);
    $pdo->prepare("DELETE FROM users WHERE id = ?")->execute([$uid]);
    $pdo->commit();
    return null;
}

/**
 * Split a full name into first name and last name for the users table.
 * "Rosa Dela Cruz" -> ["Rosa", "Dela Cruz"]; a middle initial like "A." is dropped.
 */
function splitFullName(string $full): array {
    $parts = preg_split('/\s+/u', trim($full)) ?: [];
    if (count($parts) > 2) {
        $parts = array_values(array_filter($parts, fn($p, $i) => $i === 0 || !preg_match('/^\p{L}\.?$/u', $p), ARRAY_FILTER_USE_BOTH));
    }
    if (count($parts) < 2) return [$parts[0] ?? $full, $parts[0] ?? $full];
    $first = array_shift($parts);
    return [$first, implode(' ', $parts)];
}

/**
 * Strict 3NF (MySQL / MariaDB). No column may depend on another non-key column, so:
 *  - users stores ONLY the name parts (last_name, first_name, middle_initial, suffix). There is no full_name
 *    column; the full name is worked out from the parts when it is read (nameSql()).
 *  - booking_helmets.line_total is COMPUTED as hourly_rate * hours
 *  - booking_extras.line_total  is COMPUTED as qty * unit_price
 *  - bookings.due_at            is COMPUTED as (picked_up_at, or pickup_at before pick-up) + hours
 *  - charges belongs to exactly ONE parent: a helmet line, an extra line, or (booking-wide charges such as the
 *    late fee) the booking itself. charges.booking_id is only filled for booking-wide charges, because for the
 *    others it would just repeat booking_helmets.booking_id / booking_extras.booking_id. View v_charges shows the
 *    booking of every charge.
 * Computed (GENERATED) columns are worked out by the database, so they can never disagree with their source.
 */
/**
 * SQL that works out a user's full name from the name parts, e.g. "Juan A. Dela Cruz Jr.".
 * $a = table alias (u, h, OLD ...). Used in SELECTs, searches, views and the delete trigger.
 */
function nameSql(string $a = ''): string {
    $p = $a !== '' ? $a . '.' : '';
    if (($GLOBALS['HH_DB_DRIVER'] ?? 'mysql') === 'sqlite') {
        return "TRIM(REPLACE(COALESCE(NULLIF({$p}first_name, ''), '') || ' ' || "
             . "COALESCE(NULLIF(RTRIM({$p}middle_initial, '.'), '') || '.', '') || ' ' || "
             . "COALESCE(NULLIF({$p}last_name, ''), '') || ' ' || COALESCE(NULLIF({$p}suffix, ''), ''), '  ', ' '))";
    }
    return "TRIM(CONCAT_WS(' ', NULLIF({$p}first_name, ''), "
         . "CASE WHEN NULLIF(TRIM(TRAILING '.' FROM {$p}middle_initial), '') IS NULL THEN NULL "
         . "ELSE CONCAT(TRIM(TRAILING '.' FROM {$p}middle_initial), '.') END, "
         . "NULLIF({$p}last_name, ''), NULLIF({$p}suffix, '')))";
}

function ensureStrict3NF(PDO $pdo): void {
    $gen = [];
    foreach ($pdo->query("
        SELECT CONCAT(table_name, '.', column_name) AS k, extra
        FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND ((table_name = 'users' AND column_name IN ('full_name', 'first_name', 'last_name'))
            OR (table_name IN ('booking_helmets', 'booking_extras') AND column_name = 'line_total')
            OR (table_name = 'bookings' AND column_name = 'due_at'))
    ")->fetchAll() as $r) {
        $gen[$r['k']] = stripos((string)$r['extra'], 'GENERATED') !== false || stripos((string)$r['extra'], 'VIRTUAL') !== false || stripos((string)$r['extra'], 'PERSISTENT') !== false;
    }
    if (array_key_exists('users.full_name', $gen)) {
        // remove users.full_name: only the name parts are kept
        fillMissingNameParts($pdo);   // first / last name must be filled before full_name goes
        $pdo->exec("ALTER TABLE users MODIFY first_name VARCHAR(60) NOT NULL, MODIFY last_name VARCHAR(60) NOT NULL");
        $pdo->exec("DROP TRIGGER IF EXISTS trg_users_before_delete");
        $pdo->exec("ALTER TABLE users DROP COLUMN full_name");
        ensureDeleteRules($pdo);      // puts the delete trigger back, now reading the name parts
        $pdo->exec("
            CREATE OR REPLACE VIEW v_bookings AS
            SELECT b.booking_no, " . nameSql('u') . " AS customer, b.status,
                   DATE_FORMAT(b.pickup_at, '%Y-%m-%d %H:%i') AS pickup_at,
                   DATE_FORMAT(b.due_at,    '%Y-%m-%d %H:%i') AS due_at,
                   b.hours,
                   (SELECT COUNT(*) FROM booking_helmets bh WHERE bh.booking_id = b.id) AS helmets,
                   b.rental_total + b.extras_total AS bill, b.fees_total AS fees, b.payment_method AS paid_via,
                   b.payment_status, b.deposit_type, b.deposit_total AS deposit, b.deposit_refund AS refund,
                   " . nameSql('h') . " AS handled_by
            FROM bookings b
            JOIN users u      ON u.id = b.customer_id
            LEFT JOIN users h ON h.id = b.handled_by
        ");
        $pdo->exec("
            CREATE OR REPLACE VIEW v_users AS
            SELECT id, last_name, first_name, middle_initial, suffix, email, phone, role, is_active, created_at
            FROM users
        ");
    }
    if (!($gen['booking_helmets.line_total'] ?? true)) {
        $pdo->exec("ALTER TABLE booking_helmets DROP COLUMN line_total");
        $pdo->exec("ALTER TABLE booking_helmets ADD COLUMN line_total DECIMAL(10,2) GENERATED ALWAYS AS (hourly_rate * hours) VIRTUAL AFTER hours");
    }
    if (!($gen['booking_extras.line_total'] ?? true)) {
        $pdo->exec("ALTER TABLE booking_extras DROP COLUMN line_total");
        $pdo->exec("ALTER TABLE booking_extras ADD COLUMN line_total DECIMAL(10,2) GENERATED ALWAYS AS (qty * unit_price) VIRTUAL AFTER unit_price");
    }
    if (!($gen['bookings.due_at'] ?? true)) {
        // due back = actual pick-up time (or the planned one before pick-up) + hours
        $pdo->exec("ALTER TABLE bookings DROP COLUMN due_at");
        $pdo->exec("ALTER TABLE bookings ADD COLUMN due_at DATETIME GENERATED ALWAYS AS (COALESCE(picked_up_at, pickup_at) + INTERVAL hours HOUR) VIRTUAL AFTER hours");
    }
    $hasCheck = (int)$pdo->query("
        SELECT COUNT(*) FROM information_schema.table_constraints
        WHERE constraint_schema = DATABASE() AND table_name = 'charges' AND constraint_name = 'chk_charges_one_parent'
    ")->fetchColumn();
    if (!$hasCheck) {
        $pdo->exec("ALTER TABLE charges MODIFY booking_id INT NULL COMMENT 'only for booking-wide charges (late fee); NULL when the charge is for a helmet or extra line'");
        $pdo->exec("UPDATE charges SET booking_id = NULL WHERE booking_helmet_id IS NOT NULL OR booking_extra_id IS NOT NULL");
        $pdo->exec("ALTER TABLE charges ADD CONSTRAINT chk_charges_one_parent CHECK ((booking_id IS NOT NULL) + (booking_helmet_id IS NOT NULL) + (booking_extra_id IS NOT NULL) = 1)");
    }
    $pdo->exec("
        CREATE OR REPLACE VIEW v_charges AS
        SELECT c.id, COALESCE(c.booking_id, bh.booking_id, be.booking_id) AS booking_id,
               c.booking_helmet_id, c.booking_extra_id, c.charge_type, c.damage_type_id,
               c.qty, c.amount, c.note, c.created_by, c.created_at
        FROM charges c
        LEFT JOIN booking_helmets bh ON bh.id = c.booking_helmet_id
        LEFT JOIN booking_extras  be ON be.id = c.booking_extra_id
    ");
}

/** Delete every charge of a booking: booking-wide ones and the ones on its helmet / extra lines. */
function deleteBookingCharges(PDO $pdo, int $bookingId): void {
    $pdo->prepare("
        DELETE FROM charges
        WHERE booking_id = ?
           OR booking_helmet_id IN (SELECT id FROM booking_helmets WHERE booking_id = ?)
           OR booking_extra_id  IN (SELECT id FROM booking_extras  WHERE booking_id = ?)
    ")->execute([$bookingId, $bookingId, $bookingId]);
}

/**
 * Split a typed full name into its parts (the users table stores only the parts).
 * "Juan A. Dela Cruz Jr." -> ['Juan', 'A', 'Dela Cruz', 'Jr.']
 */
function splitNameParts(string $full): array {
    $parts = preg_split('/\s+/u', trim($full)) ?: [];
    $suffix = '';
    if (count($parts) > 2 && preg_match('/^(jr|sr)\.?$|^(i{1,3}|iv|v)$/i', end($parts))) {
        $suffix = array_pop($parts);
    }
    $first = array_shift($parts) ?? '';
    $mi = '';
    if (count($parts) > 1 && preg_match('/^\p{L}{1,2}\.$|^\p{L}$/u', $parts[0])) {
        $mi = mb_strtoupper(rtrim(array_shift($parts), '.'));
    }
    $last = implode(' ', $parts);
    if ($last === '') $last = $first;
    return [$first, $mi, $last, $suffix];
}

/**
 * deleted_accounts used to keep one full_name text. It now keeps the same name parts as users
 * (last_name, first_name, middle_initial, suffix). Old rows are split into parts, then full_name is dropped.
 * Returns true when it changed the table.
 */
function migrateDeletedAccountNames(PDO $pdo): bool {
    $sqlite = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    $cols = $sqlite
        ? array_column($pdo->query("PRAGMA table_xinfo(deleted_accounts)")->fetchAll(), 'name')
        : array_column($pdo->query("SHOW COLUMNS FROM deleted_accounts")->fetchAll(), 'Field');
    if (!in_array('full_name', $cols, true)) return false;   // no table yet, or already done
    $add = $sqlite
        ? ['last_name' => 'TEXT NULL', 'first_name' => 'TEXT NULL', 'middle_initial' => 'TEXT NULL', 'suffix' => 'TEXT NULL']
        : ['last_name' => 'VARCHAR(60) NULL AFTER user_id', 'first_name' => 'VARCHAR(60) NULL AFTER last_name',
           'middle_initial' => 'VARCHAR(10) NULL AFTER first_name', 'suffix' => 'VARCHAR(20) NULL AFTER middle_initial'];
    foreach ($add as $col => $def) {
        if (!in_array($col, $cols, true)) $pdo->exec("ALTER TABLE deleted_accounts ADD COLUMN {$col} {$def}");
    }
    $upd = $pdo->prepare("UPDATE deleted_accounts SET last_name = ?, first_name = ?, middle_initial = ?, suffix = ? WHERE id = ?");
    foreach ($pdo->query("SELECT id, full_name FROM deleted_accounts")->fetchAll() as $r) {
        [$first, $mi, $last, $suffix] = splitNameParts((string)$r['full_name']);
        $upd->execute([$last, $first, $mi !== '' ? $mi : null, $suffix !== '' ? $suffix : null, $r['id']]);
    }
    if (!$sqlite) {
        $pdo->exec("ALTER TABLE deleted_accounts MODIFY last_name VARCHAR(60) NOT NULL, MODIFY first_name VARCHAR(60) NOT NULL");
    }
    $pdo->exec("ALTER TABLE deleted_accounts DROP COLUMN full_name");
    return true;
}

/** Before full_name was removed: any account with an empty first / last name gets them from the old full_name. */
function fillMissingNameParts(PDO $pdo): void {
    $hasFullName = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite'
        ? in_array('full_name', array_column($pdo->query("PRAGMA table_xinfo(users)")->fetchAll(), 'name'), true)
        : (bool)$pdo->query("SHOW COLUMNS FROM users LIKE 'full_name'")->fetch();
    if (!$hasFullName) return;
    $rows = $pdo->query("SELECT id, full_name FROM users WHERE first_name IS NULL OR first_name = '' OR last_name IS NULL OR last_name = ''")->fetchAll();
    $upd = $pdo->prepare("UPDATE users SET first_name = COALESCE(NULLIF(first_name, ''), ?), last_name = COALESCE(NULLIF(last_name, ''), ?) WHERE id = ?");
    foreach ($rows as $r) {
        [$first, $last] = splitFullName((string)$r['full_name']);
        $upd->execute([$first, $last, $r['id']]);
    }
}

/**
 * Owner deactivates or reactivates a customer or staff account.
 * Returns an error message, or null when it worked.
 */
function setAccountStatus(PDO $pdo, array $me, int $uid, bool $active, string $reason): ?string {
    $stmt = $pdo->prepare("SELECT id, role, is_active FROM users WHERE id = ?");
    $stmt->execute([$uid]);
    $target = $stmt->fetch();
    if (!$target) return 'Account not found.';
    if ((int)$target['id'] === (int)$me['id']) return 'You cannot deactivate your own account.';
    if ($target['role'] === 'admin') return 'The Owner account cannot be deactivated.';
    if ((int)$target['is_active'] === ($active ? 1 : 0)) {
        return $active ? 'This account is already active.' : 'This account is already deactivated.';
    }
    $reason = trim($reason);
    if (!$active && mb_strlen($reason) < 3) return 'Give a short reason for deactivating this account.';
    if (mb_strlen($reason) > 255) return 'Keep the reason under 255 characters.';
    if (!$active && $target['role'] === 'customer') {
        $out = $pdo->prepare("SELECT COUNT(*) FROM bookings WHERE customer_id = ? AND status IN ('active', 'overdue')");
        $out->execute([$uid]);
        if ((int)$out->fetchColumn() > 0) {
            return 'This customer still has a helmet out. Process the return first, then deactivate.';
        }
    }
    $now = date('Y-m-d H:i:s');
    $pdo->beginTransaction();
    $pdo->prepare("
        UPDATE users
        SET is_active = ?, status_changed_at = ?, status_changed_by = ?, status_reason = ?,
            reset_code_hash = NULL, reset_expires = NULL
        WHERE id = ?
    ")->execute([$active ? 1 : 0, $now, (int)$me['id'], $reason !== '' ? $reason : null, $uid]);
    $pdo->prepare("INSERT INTO account_status_history (user_id, action, reason, changed_by, changed_at) VALUES (?, ?, ?, ?, ?)")
        ->execute([$uid, $active ? 'reactivated' : 'deactivated', $reason !== '' ? $reason : null, (int)$me['id'], $now]);
    $pdo->commit();
    return null;
}

// Version of the Rental Terms + Privacy Notice + Account Policy. Change it whenever the text changes:
// everyone (except the Owner) is asked to scroll through and accept the new version on their next visit.
const TERMS_VERSION = '2026-12-14';

/** Who accepted which version of the terms, when, and from where (terms_acceptances + users.terms_*). */
function ensureTermsTables(PDO $pdo): void {
    $sqlite = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
    $cols = $sqlite
        ? array_column($pdo->query("PRAGMA table_xinfo(users)")->fetchAll(), 'name')
        : array_column($pdo->query("SHOW COLUMNS FROM users")->fetchAll(), 'Field');
    if (!in_array('terms_version', $cols, true)) {
        $pdo->exec("ALTER TABLE users ADD COLUMN terms_version " . ($sqlite ? 'TEXT NULL' : 'VARCHAR(20) NULL AFTER privacy_consent_at'));
    }
    if (!in_array('terms_accepted_at', $cols, true)) {
        $pdo->exec("ALTER TABLE users ADD COLUMN terms_accepted_at " . ($sqlite ? 'TEXT NULL' : 'DATETIME NULL AFTER terms_version'));
    }
    $pdo->exec($sqlite ? "
        CREATE TABLE IF NOT EXISTS terms_acceptances (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          terms_version TEXT NOT NULL,
          scrolled_to_end INTEGER NOT NULL DEFAULT 0,
          ip_address TEXT NULL,
          user_agent TEXT NULL,
          accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )" : "
        CREATE TABLE IF NOT EXISTS terms_acceptances (
          id               INT AUTO_INCREMENT PRIMARY KEY,
          user_id          INT NOT NULL,
          terms_version    VARCHAR(20) NOT NULL,
          scrolled_to_end  TINYINT(1) NOT NULL DEFAULT 0,
          ip_address       VARCHAR(45) NULL,
          user_agent       VARCHAR(255) NULL,
          accepted_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )");
}

/** Save one acceptance: a row in terms_acceptances + the user's latest version on users. */
function recordTermsAcceptance(PDO $pdo, int $uid, bool $scrolledToEnd): void {
    $now = date('Y-m-d H:i:s');
    $pdo->prepare("INSERT INTO terms_acceptances (user_id, terms_version, scrolled_to_end, ip_address, user_agent, accepted_at) VALUES (?, ?, ?, ?, ?, ?)")
        ->execute([$uid, TERMS_VERSION, $scrolledToEnd ? 1 : 0, $_SERVER['REMOTE_ADDR'] ?? null, substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255) ?: null, $now]);
    $pdo->prepare("UPDATE users SET terms_version = ?, terms_accepted_at = ?, privacy_consent_at = COALESCE(privacy_consent_at, ?) WHERE id = ?")
        ->execute([TERMS_VERSION, $now, $now, $uid]);
}

const DEACTIVATED_ERROR = 'This account has been deactivated. Please contact HelmetHub staff for help.';
const DELETED_ERROR = 'This account no longer exists. Please create a new account or contact HelmetHub staff.';

/**
 * Ensure split name columns exist on the users table for existing databases.
 * The gender column is no longer collected, so an old one is removed.
 */
function ensureUserProfileColumns(PDO $pdo): void {
    $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
    $userCols = $driver === 'sqlite'
        ? array_column($pdo->query("PRAGMA table_xinfo(users)")->fetchAll(), 'name')
        : array_column($pdo->query("SHOW COLUMNS FROM users")->fetchAll(), 'Field');
    if (in_array('gender', $userCols, true)) {
        $pdo->exec("ALTER TABLE users DROP COLUMN gender");
    }
    $columns = [
        'last_name' => $driver === 'sqlite' ? 'TEXT NULL' : 'VARCHAR(60) NULL',
        'first_name' => $driver === 'sqlite' ? 'TEXT NULL' : 'VARCHAR(60) NULL',
        'middle_initial' => $driver === 'sqlite' ? 'TEXT NULL' : 'VARCHAR(10) NULL',
        'suffix' => $driver === 'sqlite' ? 'TEXT NULL' : 'VARCHAR(20) NULL',
        // Sign-in protection: lock for 15 minutes after 5 wrong passwords in a row
        'failed_logins' => $driver === 'sqlite' ? 'INTEGER NOT NULL DEFAULT 0' : 'INT NOT NULL DEFAULT 0',
        'locked_until' => $driver === 'sqlite' ? 'TEXT NULL' : 'DATETIME NULL',
        // Forgot password: one-time reset code that staff give the customer after checking their ID
        'reset_code_hash' => $driver === 'sqlite' ? 'TEXT NULL' : 'VARCHAR(255) NULL',
        'reset_expires' => $driver === 'sqlite' ? 'TEXT NULL' : 'DATETIME NULL',
    ];

    if ($driver === 'sqlite') {
        $existing = [];
        foreach ($pdo->query("PRAGMA table_info(users)")->fetchAll() as $col) {
            $existing[$col['name']] = true;
        }
        foreach ($columns as $name => $def) {
            if (!isset($existing[$name])) {
                $pdo->exec("ALTER TABLE users ADD COLUMN {$name} {$def}");
            }
        }
        return;
    }

    $existing = [];
    foreach ($pdo->query("SHOW COLUMNS FROM users")->fetchAll() as $col) {
        $existing[$col['Field']] = true;
    }
    foreach ($columns as $name => $def) {
        if (!isset($existing[$name])) {
            $pdo->exec("ALTER TABLE users ADD COLUMN {$name} {$def}");
        }
    }
}

/**
 * Feedback upgrade for existing databases: general feedback (no booking needed),
 * a public reply from staff / owner, and a "hidden" flag for spam or offensive posts.
 */
function ensureFeedbackColumns(PDO $pdo): void {
    if ($pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
        $cols = [];
        foreach ($pdo->query("PRAGMA table_info(feedback)")->fetchAll() as $c) $cols[$c['name']] = $c;
        if (!$cols) return;
        if ((int)$cols['booking_id']['notnull'] || !isset($cols['is_hidden'])) {
        // SQLite cannot change a NOT NULL column, so rebuild the table and copy the rows over
        $pdo->exec("
            CREATE TABLE feedback_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              booking_id INTEGER NULL UNIQUE,
              customer_id INTEGER NOT NULL,
              rating INTEGER NOT NULL,
              comment TEXT NULL,
              reply TEXT NULL,
              replied_by INTEGER NULL,
              replied_at TEXT NULL,
              is_hidden INTEGER NOT NULL DEFAULT 0,
              created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
              FOREIGN KEY (customer_id) REFERENCES users(id)
            );
            INSERT INTO feedback_new (id, booking_id, customer_id, rating, comment, created_at)
              SELECT id, booking_id, customer_id, rating, comment, created_at FROM feedback;
            DROP TABLE feedback;
            ALTER TABLE feedback_new RENAME TO feedback;
        ");
        }
        // Customers can edit their feedback: remember when (shown as "Edited")
        $names = array_column($pdo->query("PRAGMA table_info(feedback)")->fetchAll(), 'name');
        if (!in_array('updated_at', $names, true)) $pdo->exec("ALTER TABLE feedback ADD COLUMN updated_at TEXT NULL");
        return;
    }
    $cols = [];
    foreach ($pdo->query("SHOW COLUMNS FROM feedback")->fetchAll() as $c) $cols[$c['Field']] = $c;
    if (($cols['booking_id']['Null'] ?? 'YES') === 'NO') {
        $pdo->exec("ALTER TABLE feedback MODIFY booking_id INT NULL");
    }
    $add = [
        'reply' => 'VARCHAR(500) NULL',
        'replied_by' => 'INT NULL',
        'replied_at' => 'DATETIME NULL',
        'is_hidden' => 'TINYINT(1) NOT NULL DEFAULT 0',
        'updated_at' => 'DATETIME NULL',   // set when the customer edits their feedback
    ];
    foreach ($add as $name => $def) {
        if (!isset($cols[$name])) $pdo->exec("ALTER TABLE feedback ADD COLUMN {$name} {$def}");
    }
}

function initSqliteSchema(PDO $pdo): void {
    $now = date('Y-m-d H:i:s');
    $pickup1 = date('Y-m-d H:i:s', strtotime('+1 hour'));
    $due1 = date('Y-m-d H:i:s', strtotime('+4 hours'));
    $pickup2 = date('Y-m-d H:i:s', strtotime('-4 hours'));
    $due2 = date('Y-m-d H:i:s', strtotime('-1 hour')); // Overdue sample
    $pickup3 = date('Y-m-d H:i:s', strtotime('-1 hour'));
    $due3 = date('Y-m-d H:i:s', strtotime('+2 hours')); // Active sample

    $pdo->exec("
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          -- only the name parts are stored (no full_name column)
          last_name TEXT NOT NULL,
          first_name TEXT NOT NULL,
          middle_initial TEXT NULL,
          suffix TEXT NULL,
          email TEXT NOT NULL UNIQUE,
          phone TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'customer',
          privacy_consent_at TEXT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE helmet_types (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          hourly_rate REAL NOT NULL,
          deposit_amount REAL NOT NULL,
          lost_fee REAL NOT NULL,
          has_visor INTEGER NOT NULL DEFAULT 1,
          photo TEXT NULL
        );

        CREATE TABLE helmet_units (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          helmet_type_id INTEGER NOT NULL,
          brand TEXT NULL,
          size TEXT NOT NULL,
          color TEXT NULL,
          photo TEXT NULL,
          status TEXT NOT NULL DEFAULT 'available',
          notes TEXT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (helmet_type_id) REFERENCES helmet_types(id)
        );

        CREATE TABLE extras (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          price REAL NOT NULL DEFAULT 50.00,
          lost_damage_fee REAL NOT NULL DEFAULT 100.00,
          is_returnable INTEGER NOT NULL DEFAULT 1,
          stock_qty INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE damage_types (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          fee REAL NOT NULL
        );

        CREATE TABLE bookings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_no TEXT NOT NULL UNIQUE,
          customer_id INTEGER NOT NULL,
          pickup_at TEXT NOT NULL,
          hours INTEGER NOT NULL,
          picked_up_at TEXT NULL,
          due_at TEXT GENERATED ALWAYS AS (datetime(COALESCE(picked_up_at, pickup_at), '+' || hours || ' hours')) VIRTUAL,
          returned_at TEXT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          rental_total REAL NOT NULL DEFAULT 0.00,
          extras_total REAL NOT NULL DEFAULT 0.00,
          fees_total REAL NOT NULL DEFAULT 0.00,
          payment_method TEXT NOT NULL,
          payment_status TEXT NOT NULL DEFAULT 'unpaid',
          deposit_type TEXT NOT NULL,
          deposit_total REAL NOT NULL DEFAULT 0.00,
          id_type TEXT NULL,
          id_last4 TEXT NULL,
          deposit_status TEXT NOT NULL DEFAULT 'pending',
          deposit_refund REAL NULL,
          cancel_reason TEXT NULL,
          notes TEXT NULL,
          handled_by INTEGER NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (customer_id) REFERENCES users(id),
          FOREIGN KEY (handled_by) REFERENCES users(id)
        );

        CREATE TABLE booking_helmets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NOT NULL,
          helmet_type_id INTEGER NOT NULL,
          size TEXT NOT NULL,
          helmet_unit_id INTEGER NULL,
          hourly_rate REAL NOT NULL,
          hours INTEGER NOT NULL,
          line_total REAL GENERATED ALWAYS AS (hourly_rate * hours) VIRTUAL,
          deposit_amount REAL NOT NULL,
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
          FOREIGN KEY (helmet_type_id) REFERENCES helmet_types(id),
          FOREIGN KEY (helmet_unit_id) REFERENCES helmet_units(id)
        );

        CREATE TABLE booking_extras (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NOT NULL,
          extra_id INTEGER NOT NULL,
          qty INTEGER NOT NULL,
          unit_price REAL NOT NULL,
          line_total REAL GENERATED ALWAYS AS (qty * unit_price) VIRTUAL,
          returned_qty INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
          FOREIGN KEY (extra_id) REFERENCES extras(id)
        );

        CREATE TABLE inspections (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_helmet_id INTEGER NOT NULL,
          stage TEXT NOT NULL,
          result TEXT NOT NULL DEFAULT 'ok',
          notes TEXT NULL,
          photo TEXT NULL,
          inspected_by INTEGER NOT NULL,
          inspected_at TEXT NOT NULL,
          FOREIGN KEY (booking_helmet_id) REFERENCES booking_helmets(id) ON DELETE CASCADE,
          FOREIGN KEY (inspected_by) REFERENCES users(id)
        );

        CREATE TABLE charges (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NULL,          -- only for booking-wide charges (late fee)
          booking_helmet_id INTEGER NULL,
          booking_extra_id INTEGER NULL,
          charge_type TEXT NOT NULL,
          damage_type_id INTEGER NULL,
          qty INTEGER NOT NULL DEFAULT 1,
          amount REAL NOT NULL,
          note TEXT NULL,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CHECK ((booking_id IS NOT NULL) + (booking_helmet_id IS NOT NULL) + (booking_extra_id IS NOT NULL) = 1),
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
          FOREIGN KEY (booking_helmet_id) REFERENCES booking_helmets(id) ON DELETE CASCADE,
          FOREIGN KEY (booking_extra_id) REFERENCES booking_extras(id) ON DELETE CASCADE,
          FOREIGN KEY (damage_type_id) REFERENCES damage_types(id),
          FOREIGN KEY (created_by) REFERENCES users(id)
        );
        CREATE VIEW v_charges AS
        SELECT c.id, CAST(COALESCE(c.booking_id, bh.booking_id, be.booking_id) AS INTEGER) AS booking_id,  -- CAST: SQLite compares typed
               c.booking_helmet_id, c.booking_extra_id, c.charge_type, c.damage_type_id,
               c.qty, c.amount, c.note, c.created_by, c.created_at
        FROM charges c
        LEFT JOIN booking_helmets bh ON bh.id = c.booking_helmet_id
        LEFT JOIN booking_extras  be ON be.id = c.booking_extra_id;

        CREATE TABLE payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NOT NULL,
          purpose TEXT NOT NULL,
          method TEXT NOT NULL,
          amount REAL NOT NULL,
          reference_no TEXT NULL,
          screenshot TEXT NULL,
          status TEXT NOT NULL DEFAULT 'confirmed',
          handled_by INTEGER NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
          FOREIGN KEY (handled_by) REFERENCES users(id)
        );

        CREATE TABLE booking_status_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NOT NULL,
          status TEXT NOT NULL,
          note TEXT NULL,
          changed_by INTEGER NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
          FOREIGN KEY (changed_by) REFERENCES users(id)
        );

        CREATE TABLE notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          booking_id INTEGER NULL,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id),
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
        );

        CREATE TABLE feedback (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          booking_id INTEGER NULL UNIQUE,
          customer_id INTEGER NOT NULL,
          rating INTEGER NOT NULL,
          comment TEXT NULL,
          reply TEXT NULL,
          replied_by INTEGER NULL,
          replied_at TEXT NULL,
          is_hidden INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NULL,
          FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
          FOREIGN KEY (customer_id) REFERENCES users(id)
        );

        CREATE TABLE settings (
          setting_key TEXT PRIMARY KEY,
          setting_value TEXT NOT NULL
        );
    ");

    $hashAdmin = password_hash('admin123', PASSWORD_DEFAULT);
    $hashStaff = password_hash('staff123', PASSWORD_DEFAULT);
    $hashCust  = password_hash('password123', PASSWORD_DEFAULT);

    $pdo->exec("
        INSERT INTO helmet_types (id, name, hourly_rate, deposit_amount, lost_fee, has_visor) VALUES
          (1, 'Full-face',  50.00, 1000.00, 1000.00, 1),
          (2, 'Half-face',  40.00,  500.00,  500.00, 1),
          (3, 'Open-face',  30.00,  250.00,  250.00, 1);

        INSERT INTO damage_types (id, code, name, fee) VALUES
          (1, 'scratch',      'Scratch',      50.00),
          (2, 'broken_visor', 'Broken visor', 200.00);

        INSERT INTO extras (id, name, price, lost_damage_fee, is_returnable, stock_qty, is_active) VALUES
          (1, 'Balaclava',    10.00, 100.00, 0, 50, 1),
          (2, 'Hairnet',      10.00, 100.00, 0, 100, 1),
          (3, 'Liner',        10.00, 100.00, 1, 20, 1),
          (4, 'Raincoat',     10.00, 100.00, 1, 15, 1),
          (5, 'Phone holder', 10.00, 100.00, 1, 10, 1),
          (6, 'Gloves',       10.00, 100.00, 1, 20, 1);

        INSERT INTO settings (setting_key, setting_value) VALUES
          ('late_fee_per_hour', '50'),
          ('grace_minutes',     '15'),
          ('min_hours',         '1'),
          ('no_show_minutes',   '30'),
          ('open_time',         '07:00'),
          ('close_time',        '21:00'),
          ('gcash_number',      '09170000000'),
          ('shop_address',      'Normal Road, Baliwasan, Zamboanga City'),
          ('shop_phone',        '0917 000 0000'),
          ('shop_facebook',     'facebook.com/HelmetHubPH');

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
    ");

    // Stock: top every type + size up to 10 helmets (3 types x 4 sizes x 10 = 120 units), e.g. FF-M-04 ... FF-M-10
    $stmtUnit = $pdo->prepare("INSERT INTO helmet_units (code, helmet_type_id, brand, size, color, status) VALUES (?, ?, ?, ?, ?, 'available')");
    $brands = ['LS2', 'HJC', 'EVO', 'Spyder', 'Zebra'];
    $colors = ['Black', 'Matte Black', 'White', 'Carbon Gray', 'Racing Red', 'Cobalt Blue', 'Nardo Gray', 'Safety Orange'];
    foreach ([1 => 'FF', 2 => 'HF', 3 => 'OF'] as $typeId => $prefix) {
        foreach (['S', 'M', 'L', 'XL'] as $size) {
            $cnt = $pdo->prepare("SELECT COUNT(*) FROM helmet_units WHERE helmet_type_id = ? AND size = ?");
            $cnt->execute([$typeId, $size]);
            for ($i = (int)$cnt->fetchColumn() + 1; $i <= 10; $i++) {
                $stmtUnit->execute([sprintf('%s-%s-%02d', $prefix, $size, $i), $typeId, $brands[$i % 5], $size, $colors[$i % 8]]);
            }
        }
    }

    // users stores only the name parts
    $stmtUser = $pdo->prepare("INSERT INTO users (id, first_name, last_name, email, phone, password_hash, role, privacy_consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $users = [
        [1, 'Jared',    'Tuason',     'admin@gmail.com',      '09171111111', $hashAdmin, 'admin',    $now, $now],
        [2, 'Marco',    'Reyes',      'staff@gmail.com',      '09172222222', $hashStaff, 'staff',    $now, $now],
        [4, 'Rosa',     'Dela Cruz',  'rosa@gmail.com',       '09175555555', $hashCust,  'customer', $now, $now],
        [5, 'Carlo',    'Mendoza',    'carlo@example.test',   '09176666666', $hashCust,  'customer', $now, $now],
        [6, 'Angela',   'Bautista',   'angela@example.test',  '09177777777', $hashCust,  'customer', $now, $now],
        [7, 'Miguel',   'Villanueva', 'miguel@example.test',  '09178888888', $hashCust,  'customer', $now, $now],
        [8, 'Patricia', 'Gomez',      'patricia@example.test','09179999999', $hashCust,  'customer', $now, $now],
    ];
    foreach ($users as $u) {
        $stmtUser->execute($u);
    }

    // Seed Booking 1: HH-1042 (Rosa Dela Cruz - Worked example in PDF: Full-face M + Half-face L, 3 hrs, Balaclava + Gloves = PHP 290 at current prices, ready for Pick-up)
    $pdo->exec("
        INSERT INTO bookings (
          id, booking_no, customer_id, pickup_at, hours, status,
          rental_total, extras_total, fees_total, payment_method, payment_status,
          deposit_type, deposit_total, deposit_status, handled_by, created_at
        ) VALUES (
          1, 'HH-1042', 4, '{$pickup1}', 3, 'confirmed',
          270.00, 20.00, 0.00, 'gcash', 'paid',
          'cash', 1500.00, 'pending', 2, '{$now}'
        );

        INSERT INTO booking_helmets (id, booking_id, helmet_type_id, size, hourly_rate, hours, deposit_amount) VALUES
          (1, 1, 1, 'M', 50.00, 3, 1000.00),
          (2, 1, 2, 'L', 40.00, 3,  500.00);

        INSERT INTO booking_extras (id, booking_id, extra_id, qty, unit_price, returned_qty) VALUES
          (1, 1, 1, 1, 10.00, 0),
          (2, 1, 6, 1, 10.00, 0);

        INSERT INTO payments (booking_id, purpose, method, amount, reference_no, status, handled_by, created_at) VALUES
          (1, 'rental', 'gcash', 290.00, 'GC-908172635', 'confirmed', 2, '{$now}');

        INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES
          (1, 'pending', 'Booking created by Rosa Dela Cruz (GCash ref: GC-908172635)', 4, '{$now}'),
          (1, 'confirmed', 'GCash payment verified by Marco Reyes', 2, '{$now}');

        INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES
          (4, 1, 'Booking Confirmed (HH-1042)', 'Your GCash payment of PHP 290.00 has been verified. Show your QR code at the shop for pick-up.', 0, '{$now}');
    ");

    // Seed Booking 2: HH-1041 (Carlo Mendoza - Active rental currently out)
    $pdo->exec("
        INSERT INTO bookings (
          id, booking_no, customer_id, pickup_at, hours, picked_up_at, status,
          rental_total, extras_total, fees_total, payment_method, payment_status,
          deposit_type, deposit_total, id_type, id_last4, deposit_status, handled_by, created_at
        ) VALUES (
          2, 'HH-1041', 5, '{$pickup3}', 3, '{$pickup3}', 'active',
          150.00, 10.00, 0.00, 'cash', 'paid',
          'id', 0.00, 'PhilSys National ID', '4829', 'held', 2, '{$pickup3}'
        );

        INSERT INTO booking_helmets (id, booking_id, helmet_type_id, size, helmet_unit_id, hourly_rate, hours, deposit_amount) VALUES
          (3, 2, 1, 'L', 5, 50.00, 3, 1000.00);

        INSERT INTO booking_extras (id, booking_id, extra_id, qty, unit_price, returned_qty) VALUES
          (3, 2, 5, 1, 10.00, 0);

        INSERT INTO inspections (booking_helmet_id, stage, result, notes, inspected_by, inspected_at) VALUES
          (3, 'pickup', 'ok', 'Clean visor and shell', 2, '{$pickup3}');

        INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by, created_at) VALUES
          (2, 'rental', 'cash', 160.00, 'confirmed', 2, '{$pickup3}');

        INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES
          (2, 'pending', 'Booking created by Carlo Mendoza', 5, '{$pickup3}'),
          (2, 'confirmed', 'Confirmed by staff', 2, '{$pickup3}'),
          (2, 'active', 'Picked up helmet FF-L-01; PhilSys National ID (4829) held', 2, '{$pickup3}');
    ");

    // Seed Booking 3: HH-1040 (Angela Bautista - Overdue rental for testing return & late fee calculator)
    $pdo->exec("
        INSERT INTO bookings (
          id, booking_no, customer_id, pickup_at, hours, picked_up_at, status,
          rental_total, extras_total, fees_total, payment_method, payment_status,
          deposit_type, deposit_total, deposit_status, handled_by, created_at
        ) VALUES (
          3, 'HH-1040', 6, '{$pickup2}', 3, '{$pickup2}', 'overdue',
          120.00, 10.00, 0.00, 'gcash', 'paid',
          'cash', 500.00, 'held', 2, '{$pickup2}'
        );

        INSERT INTO booking_helmets (id, booking_id, helmet_type_id, size, helmet_unit_id, hourly_rate, hours, deposit_amount) VALUES
          (4, 3, 2, 'M', 9, 40.00, 3, 500.00);

        INSERT INTO booking_extras (id, booking_id, extra_id, qty, unit_price, returned_qty) VALUES
          (4, 3, 4, 1, 10.00, 0);

        INSERT INTO inspections (booking_helmet_id, stage, result, notes, inspected_by, inspected_at) VALUES
          (4, 'pickup', 'ok', 'No damage at check-out', 2, '{$pickup2}');

        INSERT INTO payments (booking_id, purpose, method, amount, reference_no, status, handled_by, created_at) VALUES
          (3, 'rental', 'gcash', 130.00, 'GC-11223344', 'confirmed', 2, '{$pickup2}'),
          (3, 'deposit_in', 'cash', 500.00, NULL, 'confirmed', 2, '{$pickup2}');

        INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES
          (3, 'pending', 'Booking created by Angela Bautista', 6, '{$pickup2}'),
          (3, 'confirmed', 'GCash verified', 2, '{$pickup2}'),
          (3, 'active', 'Picked up helmet HF-M-01; Cash deposit PHP 500 received', 2, '{$pickup2}'),
          (3, 'overdue', 'Automatically marked Overdue past 15-min grace period', NULL, '{$due2}');

        INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES
          (6, 3, 'Rental Overdue (HH-1040)', 'Your helmet rental is past the 15-minute grace period. Late fees of PHP 50/hr per helmet apply.', 0, '{$due2}');
    ");
}

/**
 * Demo data: finished rentals with customer ratings, so the homepage "What riders say"
 * section and the Reports ratings have something to show. Runs on a fresh database and
 * on "Reset Demo Data". Skipped when the database already has ratings.
 */
function seedDemoFeedback(PDO $pdo): void {
    if ((int)$pdo->query("SELECT COUNT(*) FROM feedback")->fetchColumn() > 0) return;
    $rates = [1 => 50, 2 => 40, 3 => 30];
    $deposits = [1 => 1000, 2 => 500, 3 => 250];
    // [customer_id, days ago, helmet type, size, hours, stars, comment, cash deposit?]
    $demo = [
        [5, 12, 1, 'L', 3, 5, 'Helmet was super clean and fit perfectly. Pick-up took less than 5 minutes with the QR code.', true],
        [6, 9, 2, 'M', 2, 5, 'Booked online in 2 minutes and paid with GCash. Very convenient!', false],
        [7, 7, 3, 'M', 4, 4, 'Good price and friendly staff. Wish they had more colors for open-face.', true],
        [8, 5, 1, 'S', 2, 5, 'First time renting a helmet. Staff explained the late fee clearly and the deposit was returned right away.', true],
        [7, 3, 2, 'L', 5, 4, 'Smooth booking on the website. Visor had a tiny scratch but staff noted it at pick-up so no charge.', false],
        [6, 1, 1, 'M', 1, 5, 'Fast and easy. The helmet smelled fresh, you can tell they sanitize every one.', true],
    ];
    $replies = [
        2 => 'Thanks Miguel! More open-face colors are arriving next month.',
        4 => 'Thank you! That is why we check every helmet with you at pick-up.',
    ];
    $insB = $pdo->prepare("INSERT INTO bookings (booking_no, customer_id, pickup_at, hours, picked_up_at, returned_at, status,
        rental_total, extras_total, fees_total, payment_method, payment_status, deposit_type, deposit_total, id_type, id_last4,
        deposit_status, deposit_refund, handled_by) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, 0, ?, 'paid', ?, ?, ?, ?, ?, ?, 2)");
    $insH = $pdo->prepare("INSERT INTO booking_helmets (booking_id, helmet_type_id, size, hourly_rate, hours, deposit_amount)
        VALUES (?, ?, ?, ?, ?, ?)");
    $insF = $pdo->prepare("INSERT INTO feedback (booking_id, customer_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)");
    foreach ($demo as $i => [$cid, $daysAgo, $type, $size, $hours, $stars, $comment, $cash]) {
        $pickTs = strtotime("-{$daysAgo} days 10:00");
        $pick = date('Y-m-d H:i:s', $pickTs);
        $due = date('Y-m-d H:i:s', $pickTs + $hours * 3600);
        $back = date('Y-m-d H:i:s', $pickTs + $hours * 3600 - 600);   // returned 10 minutes early
        $rental = $rates[$type] * $hours;
        $dep = $cash ? $deposits[$type] : 0;
        $insB->execute(['TMP-' . $i . '-' . uniqid(), $cid, $pick, $hours, $pick, $back, $rental, 0,
            $cash ? 'cash' : 'gcash', $cash ? 'cash' : 'id', $dep, $cash ? null : 'PhilSys National ID', $cash ? null : '7310',
            $cash ? 'settled' : 'id_returned', $cash ? $dep : null]);
        $bid = (int)$pdo->lastInsertId();
        $pdo->prepare("UPDATE bookings SET booking_no = ? WHERE id = ?")->execute(['HH-' . (1040 + $bid), $bid]);
        $insH->execute([$bid, $type, $size, $rates[$type], $hours, $deposits[$type]]);
        $insF->execute([$bid, $cid, $stars, $comment, date('Y-m-d H:i:s', $pickTs + $hours * 3600 + 1800)]);
        if (isset($replies[$i])) {
            // Sample shop reply from staff Marco Reyes
            $pdo->prepare("UPDATE feedback SET reply = ?, replied_by = 2, replied_at = ? WHERE id = ?")->execute([
                $replies[$i],
                date('Y-m-d H:i:s', $pickTs + $hours * 3600 + 7200), (int)$pdo->lastInsertId(),
            ]);
        }
    }
}

// ---------- Form rules (same as frontend/src/validators.js) ----------

// Philippine mobile number: exactly 11 digits starting with 09. "+63 917..." is accepted and stored as "0917...".
function phPhoneOrNull($raw): ?string {
    $digits = preg_replace('/\D/', '', (string)$raw);
    if (strlen($digits) === 12 && str_starts_with($digits, '63')) $digits = '0' . substr($digits, 2);
    return preg_match('/^09\d{9}$/', $digits) ? $digits : null;
}

const PHONE_ERROR = 'Mobile number must be 11 digits and start with 09 (e.g. 09171234567).';

// Password strength (PASKIL rules): 8+ characters, upper and lowercase letters, a number and a symbol.
function passwordProblem(string $pw): ?string {
    $missing = [];
    if (strlen($pw) < 8) $missing[] = '8+ characters';
    if (!preg_match('/[A-Z]/', $pw)) $missing[] = 'an uppercase letter';
    if (!preg_match('/[a-z]/', $pw)) $missing[] = 'a lowercase letter';
    if (!preg_match('/[0-9]/', $pw)) $missing[] = 'a number';
    if (!preg_match('/[^A-Za-z0-9]/', $pw)) $missing[] = 'a symbol';
    return $missing ? 'Password needs ' . implode(', ', $missing) . '.' : null;
}

// Names: letters (with ñ / accents), spaces, hyphens, periods and apostrophes.
function isValidPersonName(string $name, int $max = 60): bool {
    return $name !== '' && mb_strlen($name) <= $max && preg_match("/^[\p{L}][\p{L}\s.'-]*$/u", $name) === 1;
}

function jsonResponse($data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data);
    exit;
}

// ---------------------------------------------------------------------
// AUTH HELPERS: the logged-in user always comes from $_SESSION, never
// from a header or the request body, so it cannot be faked.
// ---------------------------------------------------------------------
function currentUser(PDO $pdo): ?array {
    static $cached = false;
    if ($cached !== false) return $cached;
    $cached = null;
    $uid = (int)($_SESSION['user_id'] ?? 0);
    if ($uid > 0) {
        $stmt = $pdo->prepare("SELECT id, " . nameSql() . " AS full_name, last_name, first_name, middle_initial, suffix, email, phone, role, privacy_consent_at, terms_version, terms_accepted_at, is_active, created_at FROM users WHERE id = ? AND is_active = 1");
        $stmt->execute([$uid]);
        $cached = $stmt->fetch() ?: null;
        if (!$cached) {
            $_SESSION = [];   // account deleted or deactivated -> drop the session
            $gone = $pdo->prepare("SELECT is_active FROM users WHERE id = ?");
            $gone->execute([$uid]);
            $row = $gone->fetch();
            $GLOBALS['hh_session_deactivated'] = $row && (int)$row['is_active'] === 0;
            $GLOBALS['hh_session_deleted'] = !$row;   // the Owner deleted this account
        }
    }
    return $cached;
}

function requireLogin(PDO $pdo): array {
    $u = currentUser($pdo);
    if (!$u) {
        $deact = !empty($GLOBALS['hh_session_deactivated']);
        $deleted = !empty($GLOBALS['hh_session_deleted']);
        $msg = $deact ? DEACTIVATED_ERROR : ($deleted ? DELETED_ERROR : 'Please sign in first.');
        jsonResponse(['error' => $msg, 'deactivated' => $deact, 'deleted' => $deleted], 401);
    }
    return $u;
}

function requireRole(PDO $pdo, array $roles): array {
    $u = requireLogin($pdo);
    if (!in_array($u['role'], $roles, true)) {
        jsonResponse(['error' => 'You do not have permission to do this.'], 403);
    }
    return $u;
}

function isStaffOrAdmin(array $u): bool {
    return $u['role'] === 'staff' || $u['role'] === 'admin';
}

function getJsonBody(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function getSettings(PDO $pdo): array {
    $rows = $pdo->query("SELECT setting_key, setting_value FROM settings")->fetchAll();
    $settings = [
        'late_fee_per_hour' => '50',
        'grace_minutes' => '15',
        'min_hours' => '1',
        'no_show_minutes' => '30',
        'open_time' => '07:00',
        'close_time' => '21:00',
        'gcash_number' => '09170000000',
        'shop_address' => 'Normal Road, Baliwasan, Zamboanga City',
        'shop_phone' => '0917 000 0000',
        'shop_facebook' => 'facebook.com/HelmetHubPH',
        // '1' shows the defense helpers (Load Worked Example, Demo HH-1042, Reset Demo Data).
        // Staff switch it off in Shop Settings when real customers use the site.
        'demo_mode' => '1'
    ];
    foreach ($rows as $r) {
        $settings[$r['setting_key']] = $r['setting_value'];
    }
    return $settings;
}

// ---------------------------------------------------------------------
// Per-helmet duration: every helmet in a booking can have its own hours
// (e.g. rider 2 hrs, friend 1 hr). bookings.hours / due_at = the LONGEST helmet,
// so a helmet with fewer hours is due (booking hours - its hours) earlier.
// ---------------------------------------------------------------------
function helmetDueTs(array $booking, array $bh): int {
    $diffHours = max(0, (int)$booking['hours'] - (int)$bh['hours']);
    return strtotime($booking['due_at']) - $diffHours * 3600;
}

// Late fee is counted per helmet from ITS OWN due time (15-min grace, then every started hour).
// Cap: a helmet's late fee never goes above its lost-helmet fee (a rider never owes more for
// being late than for losing the helmet), so pass $lateFeePerHr to apply the cap.
function lateBreakdown(array $booking, int $refTs, int $graceMins, float $lateFeePerHr = 0): array {
    $lines = [];
    $totalLateHours = 0;
    $maxMinsLate = 0;
    foreach ($booking['helmets'] as $bh) {
        $dueTs = helmetDueTs($booking, $bh);
        $mins = max(0, (int)floor(($refTs - $dueTs) / 60));
        $lateHrs = ($mins <= $graceMins) ? 0 : (int)ceil($mins / 60);
        $capped = false;
        $lostFee = (float)($bh['lost_fee'] ?? 0);
        if ($lateFeePerHr > 0 && $lostFee > 0) {
            $capHrs = (int)floor($lostFee / $lateFeePerHr);
            if ($lateHrs > $capHrs) {
                $lateHrs = $capHrs;
                $capped = true;
            }
        }
        $totalLateHours += $lateHrs;
        $maxMinsLate = max($maxMinsLate, $mins);
        $lines[] = [
            'booking_helmet_id' => (int)$bh['id'],
            'due_at' => date('Y-m-d H:i:s', $dueTs),
            'minutes_late' => $mins,
            'late_hours' => $lateHrs,
            'late_fee_capped' => $capped,
        ];
    }
    return ['lines' => $lines, 'total_late_hours' => $totalLateHours, 'max_minutes_late' => $maxMinsLate];
}

function syncOverdueBookings(PDO $pdo): void {
    $settings = getSettings($pdo);
    $grace = (int)($settings['grace_minutes'] ?? 15);

    // Bookings nobody picked up: once pick-up time + no_show_minutes has passed, release the helmets.
    // Confirmed -> no_show (the customer did not come). Pending -> cancelled (the shop never confirmed it).
    $noShowMins = (int)($settings['no_show_minutes'] ?? 30);
    $cutoff = date('Y-m-d H:i:s', time() - $noShowMins * 60);
    $stale = $pdo->prepare("SELECT id, booking_no, customer_id, status FROM bookings WHERE status IN ('pending', 'confirmed') AND pickup_at < ?");
    $stale->execute([$cutoff]);
    foreach ($stale->fetchAll() as $s) {
        $now = date('Y-m-d H:i:s');
        $isNoShow = $s['status'] === 'confirmed';
        $newStatus = $isNoShow ? 'no_show' : 'cancelled';
        $reason = $isNoShow
            ? "Automatically marked No-show (not picked up within {$noShowMins} mins of pick-up time)"
            : "Automatically cancelled (not confirmed before the pick-up time passed)";
        $upd = $pdo->prepare("UPDATE bookings SET status = ?, cancel_reason = ? WHERE id = ? AND status = ?");
        $upd->execute([$newStatus, $reason, $s['id'], $s['status']]);
        if ($upd->rowCount() === 0) continue;   // another request already handled it
        $pdo->prepare("INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES (?, ?, ?, NULL, ?)")
            ->execute([$s['id'], $newStatus, $reason, $now]);
        $pdo->prepare("INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)")
            ->execute([
                $s['customer_id'], $s['id'],
                ($isNoShow ? 'Booking No-show' : 'Booking Cancelled') . " ({$s['booking_no']})",
                "Booking {$s['booking_no']}: {$reason}. Please book again if you still need a helmet.",
                $now
            ]);
    }

    // A rental is overdue as soon as ANY of its helmets is past its own due time + grace
    // (the shortest helmet is due first: booking due_at minus (hours - shortest hours)).
    $stmt = $pdo->query("
        SELECT b.id, b.booking_no, b.customer_id, b.due_at, b.hours, MIN(bh.hours) AS min_hours
        FROM bookings b JOIN booking_helmets bh ON bh.booking_id = b.id
        WHERE b.status = 'active'
        GROUP BY b.id, b.booking_no, b.customer_id, b.due_at, b.hours
    ");
    $overdueList = array_filter($stmt->fetchAll(), function ($b) use ($grace) {
        $firstDueTs = strtotime($b['due_at']) - max(0, (int)$b['hours'] - (int)$b['min_hours']) * 3600;
        return $firstDueTs < time() - $grace * 60;
    });

    foreach ($overdueList as $b) {
        $now = date('Y-m-d H:i:s');
        $upd = $pdo->prepare("UPDATE bookings SET status = 'overdue' WHERE id = ?");
        $upd->execute([$b['id']]);

        $hist = $pdo->prepare("INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES (?, 'overdue', ?, NULL, ?)");
        $hist->execute([$b['id'], "Automatically marked Overdue ({$grace} mins past due time)", $now]);

        $notif = $pdo->prepare("INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)");
        $notif->execute([
            $b['customer_id'],
            $b['id'],
            "Rental Overdue ({$b['booking_no']})",
            "Your rental {$b['booking_no']} is past the {$grace}-minute grace period. PHP {$settings['late_fee_per_hour']}/hr per helmet late fee applies.",
            $now
        ]);
    }
}

function computeAvailableUnits(PDO $pdo, int $typeId, string $size, string $start, string $end, ?int $excludeBookingId = null): int {
    // Active physical units count (only 'available' and 'rented' count as part of active fleet for time windows; PDF rule: "units in maintenance or sanitizing are not counted")
    $stmtUnits = $pdo->prepare("
        SELECT COUNT(*) FROM helmet_units
        WHERE helmet_type_id = ? AND size = ?
          AND status IN ('available', 'rented')
    ");
    $stmtUnits->execute([$typeId, $size]);
    $totalActive = (int)$stmtUnits->fetchColumn();

    $sqlOverlap = "
        SELECT COUNT(*) FROM booking_helmets bh
        JOIN bookings b ON b.id = bh.booking_id
        WHERE bh.helmet_type_id = ? AND bh.size = ?
          AND b.status IN ('pending', 'confirmed', 'active', 'overdue')
          AND b.pickup_at < ?
          AND (b.due_at > ? OR (b.status IN ('active', 'overdue') AND b.due_at <= ?))
    ";
    // A helmet that is out and already past its due time is still with the customer,
    // so it is not free for ANY window until it is returned.
    $params = [$typeId, $size, $end, $start, date('Y-m-d H:i:s')];
    if ($excludeBookingId !== null) {
        $sqlOverlap .= " AND b.id != ?";
        $params[] = $excludeBookingId;
    }
    $stmtOverlap = $pdo->prepare($sqlOverlap);
    $stmtOverlap->execute($params);
    $overlapping = (int)$stmtOverlap->fetchColumn();

    return max(0, $totalActive - $overlapping);
}

// Privacy: show "Rosa D." instead of the full name on public pages
function publicName(string $fullName): string {
    $parts = preg_split('/\s+/', trim($fullName));
    return $parts[0] . (count($parts) > 1 ? ' ' . mb_strtoupper(mb_substr(end($parts), 0, 1)) . '.' : '');
}
