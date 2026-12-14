<?php
// =====================================================================
// HelmetHub REST API Router & Controller (PHP 8)
// =====================================================================

require_once __DIR__ . '/config.php';

$pdo = getDB();
syncOverdueBookings($pdo);

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
$body = getJsonBody();

// Helper to hydrate full booking details
function getFullBooking(PDO $pdo, int $bookingId): ?array {
    $stmt = $pdo->prepare("
        SELECT b.*, " . nameSql('u') . " AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
               " . nameSql('h') . " AS handler_name
        FROM bookings b
        JOIN users u ON u.id = b.customer_id
        LEFT JOIN users h ON h.id = b.handled_by
        WHERE b.id = ?
    ");
    $stmt->execute([$bookingId]);
    $booking = $stmt->fetch();
    if (!$booking) return null;

    // Helmets
    $stmtH = $pdo->prepare("
        SELECT bh.*, ht.name AS type_name, ht.has_visor, ht.lost_fee,
               hu.code AS unit_code, hu.brand AS unit_brand, hu.color AS unit_color, hu.status AS unit_status
        FROM booking_helmets bh
        JOIN helmet_types ht ON ht.id = bh.helmet_type_id
        LEFT JOIN helmet_units hu ON hu.id = bh.helmet_unit_id
        WHERE bh.booking_id = ?
    ");
    $stmtH->execute([$bookingId]);
    $booking['helmets'] = $stmtH->fetchAll();

    // Inspections for each booking helmet
    foreach ($booking['helmets'] as &$bh) {
        $stmtInsp = $pdo->prepare("
            SELECT i.*, " . nameSql('u') . " AS inspector_name
            FROM inspections i
            LEFT JOIN users u ON u.id = i.inspected_by
            WHERE i.booking_helmet_id = ?
            ORDER BY i.id ASC
        ");
        $stmtInsp->execute([$bh['id']]);
        $bh['inspections'] = $stmtInsp->fetchAll();
    }
    unset($bh);   // break the reference, or a later "foreach ... as $bh" overwrites the last helmet

    // Extras
    $stmtE = $pdo->prepare("
        SELECT be.*, e.name AS extra_name, e.is_returnable, e.lost_damage_fee
        FROM booking_extras be
        JOIN extras e ON e.id = be.extra_id
        WHERE be.booking_id = ?
    ");
    $stmtE->execute([$bookingId]);
    $booking['extras'] = $stmtE->fetchAll();

    // Charges
    $stmtC = $pdo->prepare("
        SELECT c.*, dt.name AS damage_name, dt.code AS damage_code
        FROM v_charges c
        LEFT JOIN damage_types dt ON dt.id = c.damage_type_id
        WHERE c.booking_id = ?
        ORDER BY c.id ASC
    ");
    $stmtC->execute([$bookingId]);
    $booking['charges'] = $stmtC->fetchAll();

    // Payments
    $stmtP = $pdo->prepare("SELECT * FROM payments WHERE booking_id = ? ORDER BY id ASC");
    $stmtP->execute([$bookingId]);
    $booking['payments'] = $stmtP->fetchAll();

    // Status History
    $stmtHist = $pdo->prepare("
        SELECT sh.*, " . nameSql('u') . " AS changed_by_name
        FROM booking_status_history sh
        LEFT JOIN users u ON u.id = sh.changed_by
        WHERE sh.booking_id = ?
        ORDER BY sh.id ASC
    ");
    $stmtHist->execute([$bookingId]);
    $booking['history'] = $stmtHist->fetchAll();

    // Feedback
    $stmtF = $pdo->prepare("SELECT * FROM feedback WHERE booking_id = ?");
    $stmtF->execute([$bookingId]);
    $booking['feedback'] = $stmtF->fetch() ?: null;

    // Computed late metrics
    $settings = getSettings($pdo);
    $graceMins = (int)($settings['grace_minutes'] ?? 15);
    $lateFeePerHr = (float)($settings['late_fee_per_hour'] ?? 50);

    $refTime = $booking['returned_at'] ? strtotime($booking['returned_at']) : time();
    $helmetCount = count($booking['helmets']);

    // Each helmet has its own hours -> its own due time and its own late minutes
    $late = lateBreakdown($booking, $refTime, $graceMins, $lateFeePerHr);
    foreach ($booking['helmets'] as $i => $bh) {
        $booking['helmets'][$i]['late_fee_capped'] = $late['lines'][$i]['late_fee_capped'];
        $booking['helmets'][$i]['due_at'] = $late['lines'][$i]['due_at'];
        $booking['helmets'][$i]['minutes_late'] = $late['lines'][$i]['minutes_late'];
        $booking['helmets'][$i]['late_hours'] = $late['lines'][$i]['late_hours'];
    }
    $lateHoursMax = 0;
    foreach ($late['lines'] as $ln) $lateHoursMax = max($lateHoursMax, $ln['late_hours']);

    $booking['computed'] = [
        'minutes_late' => $late['max_minutes_late'],     // the most-late helmet
        'late_hours' => $lateHoursMax,
        'total_late_hours' => $late['total_late_hours'], // summed over all helmets
        'grace_minutes' => $graceMins,
        'late_fee_per_hour' => $lateFeePerHr,
        'helmet_count' => $helmetCount,
        'estimated_late_fee' => $late['total_late_hours'] * $lateFeePerHr,
        'total_bill' => (float)$booking['rental_total'] + (float)$booking['extras_total']
    ];

    return $booking;
}

try {
    // The Owner (admin) account is VIEW-ONLY: it can sign in and look at every record
    // (bookings, helmets, extras, prices, staff, settings, reports), but every change is
    // done by Staff. Enforced here on the server, so it cannot be bypassed from the browser.
    $viewer = currentUser($pdo);
    if ($viewer && $viewer['role'] === 'admin') {
        $ownerCanView = ['catalog', 'me', 'bookings', 'booking', 'units', 'extras_manage', 'customers', 'public_reviews', 'feedback_manage',
                         'staff_manage', 'settings_manage', 'dashboard_stats', 'notifications', 'account_status_history', 'account_delete_preview', 'deleted_accounts'];
        // sign in/out, mark own notifications read, and update the owner's own profile / password
        $ownerCanPost = ['login', 'logout', 'notifications', 'update_profile', 'change_password'];
        // The Owner can also add new staff accounts
        $ownerAddsStaff = $action === 'staff_manage' && in_array($body['sub_action'] ?? 'create', ['create', 'toggle_active'], true);
        // ...deactivates / reactivates customer and staff accounts
        $ownerAccounts = in_array($action, ['account_status', 'account_delete'], true);
        // ...and replies to customer feedback
        $ownerReplies = $action === 'feedback_manage' && ($body['sub_action'] ?? '') === 'reply';
        // ...and is the ONLY one who changes prices and fees (helmet rates, deposits, lost/damage fees,
        // extras prices, late fee per hour). Staff cannot change any price or fee.
        $ownerPrices = in_array($action, ['pricing_manage', 'settings_manage'], true)
                    || ($action === 'extras_manage' && isset($body['price'], $body['lost_damage_fee']));
        $allowed = $method === 'GET' ? in_array($action, array_merge($ownerCanView, $ownerCanPost), true)
                                     : (in_array($action, $ownerCanPost, true) || $ownerAddsStaff || $ownerReplies || $ownerAccounts || $ownerPrices);
        if (!$allowed) {
            jsonResponse(['error' => 'The owner account is view-only here. Staff handle bookings, helmets and shop settings; the Owner changes prices and fees.'], 403);
        }
    }

    switch ($action) {
        // -----------------------------------------------------------------
        // 1. CATALOG & AVAILABILITY (Public / Customer / Staff)
        // -----------------------------------------------------------------
        case 'catalog': {
            $pickupAt = $_GET['pickup_at'] ?? date('Y-m-d H:i:s', strtotime('+30 minutes'));
            $hours = max(1, (int)($_GET['hours'] ?? 3));
            $startTs = strtotime($pickupAt) ?: strtotime('+30 minutes');
            $startStr = date('Y-m-d H:i:s', $startTs);
            $endStr = date('Y-m-d H:i:s', $startTs + ($hours * 3600));

            $types = $pdo->query("SELECT * FROM helmet_types ORDER BY id ASC")->fetchAll();
            $sizes = ['S', 'M', 'L', 'XL'];

            foreach ($types as &$t) {
                $t['hourly_rate'] = (float)$t['hourly_rate'];
                $t['deposit_amount'] = (float)$t['deposit_amount'];
                $t['lost_fee'] = (float)$t['lost_fee'];
                $avail = [];
                foreach ($sizes as $sz) {
                    $avail[$sz] = computeAvailableUnits($pdo, (int)$t['id'], $sz, $startStr, $endStr);
                }
                $t['availability'] = $avail;
            }

            $extras = $pdo->query("SELECT * FROM extras WHERE is_active = 1 ORDER BY id ASC")->fetchAll();
            foreach ($extras as &$ex) {
                $ex['price'] = (float)$ex['price'];
                $ex['lost_damage_fee'] = (float)$ex['lost_damage_fee'];
                $ex['is_returnable'] = (int)$ex['is_returnable'];
                $ex['stock_qty'] = (int)$ex['stock_qty'];
            }

            $damageTypes = $pdo->query("SELECT * FROM damage_types ORDER BY id ASC")->fetchAll();
            foreach ($damageTypes as &$dt) {
                $dt['fee'] = (float)$dt['fee'];
            }

            $settings = getSettings($pdo);

            jsonResponse([
                'helmet_types' => $types,
                'extras' => $extras,
                'damage_types' => $damageTypes,
                'settings' => $settings,
                'terms_version' => TERMS_VERSION,   // current Terms & Conditions version (scroll-to-accept)
                'window' => [
                    'pickup_at' => $startStr,
                    'due_at' => $endStr,
                    'hours' => $hours
                ]
            ]);
            break;
        }

        // -----------------------------------------------------------------
        // 2. AUTHENTICATION (Login, Sign Up)
        // -----------------------------------------------------------------
        case 'login': {
            $email = strtolower(trim($body['email'] ?? ''));
            $password = $body['password'] ?? '';

            if (!$email || !$password) {
                jsonResponse(['error' => 'Please enter both email and password.'], 400);
            }

            $stmt = $pdo->prepare("SELECT users.*, " . nameSql() . " AS full_name FROM users WHERE LOWER(email) = ?");
            $stmt->execute([$email]);
            $user = $stmt->fetch();

            // Locked after too many wrong passwords?
            if ($user && !empty($user['locked_until']) && strtotime($user['locked_until']) > time()) {
                $mins = (int)ceil((strtotime($user['locked_until']) - time()) / 60);
                jsonResponse(['error' => "Too many wrong passwords. Sign-in is locked for {$mins} more minute(s), or ask staff to reset your password."], 429);
            }

            // Only the stored bcrypt hash is accepted — no hardcoded passwords
            if (!$user || !password_verify($password, $user['password_hash'])) {
                if ($user) {
                    // 5 wrong passwords in a row -> lock this account for 15 minutes
                    $fails = (int)($user['failed_logins'] ?? 0) + 1;
                    $lockUntil = $fails >= 5 ? date('Y-m-d H:i:s', time() + 15 * 60) : null;
                    $pdo->prepare("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?")
                        ->execute([$fails >= 5 ? 0 : $fails, $lockUntil, $user['id']]);
                    if ($lockUntil) {
                        jsonResponse(['error' => 'Too many wrong passwords. Sign-in is locked for 15 minutes.'], 429);
                    }
                }
                jsonResponse(['error' => 'Email or password is incorrect.'], 401);
            }

            // Right password, but the Owner deactivated this account -> no sign-in
            // (only said after the correct password, so strangers cannot probe which emails exist)
            if ((int)$user['is_active'] !== 1) {
                jsonResponse(['error' => DEACTIVATED_ERROR, 'deactivated' => true], 403);
            }

            $pdo->prepare("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?")->execute([$user['id']]);
            session_regenerate_id(true);           // prevent session fixation
            $_SESSION['user_id'] = (int)$user['id'];

            unset($user['password_hash'], $user['reset_code_hash'], $user['reset_expires'], $user['failed_logins'], $user['locked_until'],
                  $user['status_changed_at'], $user['status_changed_by'], $user['status_reason']);
            jsonResponse(['user' => $user]);
            break;
        }

        case 'me': {
            $u = currentUser($pdo);
            jsonResponse([
                'user' => $u,
                'deactivated' => !$u && !empty($GLOBALS['hh_session_deactivated']),
                'deleted' => !$u && !empty($GLOBALS['hh_session_deleted']),
            ]);
            break;
        }

        case 'logout': {
            $_SESSION = [];
            if (ini_get('session.use_cookies')) {
                $p = session_get_cookie_params();
                setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
            }
            session_destroy();
            jsonResponse(['message' => 'Signed out.']);
            break;
        }

        // -----------------------------------------------------------------
        // ACCOUNT: edit profile, change password, forgot password (reset code)
        // -----------------------------------------------------------------
        case 'update_profile': {
            $me = requireLogin($pdo);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $name = trim($body['full_name'] ?? '');
            $email = strtolower(trim($body['email'] ?? ''));
            $phone = phPhoneOrNull($body['phone'] ?? '');
            if (mb_strlen($name) < 2 || !isValidPersonName($name, 150)) jsonResponse(['error' => 'Enter your full name (letters only).'], 400);
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) jsonResponse(['error' => 'Enter a valid email address.'], 400);
            if ($phone === null) jsonResponse(['error' => PHONE_ERROR], 400);
            $dup = $pdo->prepare("SELECT id FROM users WHERE (LOWER(email) = ? OR phone = ?) AND id != ?");
            $dup->execute([$email, $phone, $me['id']]);
            if ($dup->fetch()) jsonResponse(['error' => 'Another account already uses that email or phone number.'], 409);
            if ($name !== (string)$me['full_name']) {
                // name changed -> save its parts (the full name is worked out from them when it is read)
                [$first, $mi, $last, $suffix] = splitNameParts($name);
                $pdo->prepare("UPDATE users SET first_name = ?, middle_initial = ?, last_name = ?, suffix = ? WHERE id = ?")
                    ->execute([$first, $mi !== '' ? $mi : null, $last, $suffix !== '' ? $suffix : null, $me['id']]);
            }
            $pdo->prepare("UPDATE users SET email = ?, phone = ? WHERE id = ?")
                ->execute([$email, $phone, $me['id']]);
            $stmt = $pdo->prepare("SELECT id, " . nameSql() . " AS full_name, last_name, first_name, middle_initial, suffix, gender, email, phone, role, privacy_consent_at, terms_version, terms_accepted_at, is_active, created_at FROM users WHERE id = ?");
            $stmt->execute([$me['id']]);
            jsonResponse(['user' => $stmt->fetch(), 'message' => 'Profile updated.']);
            break;
        }

        case 'change_password': {
            $me = requireLogin($pdo);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $current = $body['current_password'] ?? '';
            $new = $body['new_password'] ?? '';
            $stmt = $pdo->prepare("SELECT password_hash FROM users WHERE id = ?");
            $stmt->execute([$me['id']]);
            if (!password_verify($current, (string)$stmt->fetchColumn())) {
                jsonResponse(['error' => 'Your current password is incorrect.'], 400);
            }
            if ($weak = passwordProblem($new)) jsonResponse(['error' => $weak], 400);
            if ($new === $current) jsonResponse(['error' => 'Choose a new password that is different from the current one.'], 400);
            $pdo->prepare("UPDATE users SET password_hash = ?, reset_code_hash = NULL, reset_expires = NULL WHERE id = ?")
                ->execute([password_hash($new, PASSWORD_DEFAULT), $me['id']]);
            session_regenerate_id(true);
            jsonResponse(['message' => 'Password changed.']);
            break;
        }

        // Forgot password (no email needed): the customer shows a valid ID at the shop or calls,
        // staff create a one-time 6-digit code (valid 30 minutes), the customer enters it with a new password.
        case 'reset_code': {
            $me = requireRole($pdo, ['staff']);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $uid = (int)($body['user_id'] ?? 0);
            $stmt = $pdo->prepare("SELECT id, " . nameSql() . " AS full_name, email, role FROM users WHERE id = ? AND is_active = 1");
            $stmt->execute([$uid]);
            $target = $stmt->fetch();
            if (!$target || $target['role'] === 'admin') jsonResponse(['error' => 'Account not found.'], 404);
            $code = (string)random_int(100000, 999999);
            $expires = date('Y-m-d H:i:s', time() + 30 * 60);
            $pdo->prepare("UPDATE users SET reset_code_hash = ?, reset_expires = ?, failed_logins = 0, locked_until = NULL WHERE id = ?")
                ->execute([password_hash($code, PASSWORD_DEFAULT), $expires, $uid]);
            jsonResponse([
                'code' => $code,
                'expires_at' => $expires,
                'message' => "Give this code to {$target['full_name']} only after checking a valid ID. It works once, for 30 minutes.",
            ]);
            break;
        }

        case 'reset_password': {
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $email = strtolower(trim($body['email'] ?? ''));
            $code = preg_replace('/\D/', '', $body['code'] ?? '');
            $new = $body['new_password'] ?? '';
            if ($weak = passwordProblem($new)) jsonResponse(['error' => $weak], 400);
            $stmt = $pdo->prepare("SELECT id, reset_code_hash, reset_expires, failed_logins FROM users WHERE LOWER(email) = ? AND is_active = 1");
            $stmt->execute([$email]);
            $u = $stmt->fetch();
            $valid = $u && $u['reset_code_hash'] && strtotime((string)$u['reset_expires']) > time()
                && password_verify($code, $u['reset_code_hash']);
            if (!$valid) {
                if ($u && $u['reset_code_hash']) {
                    // 5 wrong codes -> the code is cancelled; staff must create a new one
                    $fails = (int)$u['failed_logins'] + 1;
                    if ($fails >= 5) {
                        $pdo->prepare("UPDATE users SET reset_code_hash = NULL, reset_expires = NULL, failed_logins = 0 WHERE id = ?")->execute([$u['id']]);
                    } else {
                        $pdo->prepare("UPDATE users SET failed_logins = ? WHERE id = ?")->execute([$fails, $u['id']]);
                    }
                }
                jsonResponse(['error' => 'The email or reset code is wrong, or the code has expired. Ask staff for a new code.'], 400);
            }
            $pdo->prepare("UPDATE users SET password_hash = ?, reset_code_hash = NULL, reset_expires = NULL, failed_logins = 0, locked_until = NULL WHERE id = ?")
                ->execute([password_hash($new, PASSWORD_DEFAULT), $u['id']]);
            jsonResponse(['message' => 'Password reset. You can sign in with your new password now.']);
            break;
        }

        // Customer list for the counter (staff + owner view): find a customer, see their bookings count
        case 'customers': {
            requireRole($pdo, ['staff', 'admin']);
            $q = '%' . strtolower(trim($_GET['search'] ?? '')) . '%';
            $stmt = $pdo->prepare("
                SELECT u.id, " . nameSql('u') . " AS full_name, u.email, u.phone, u.is_active, u.account_status, u.status_changed_at, u.status_reason,
                       (SELECT " . nameSql('a') . " FROM users a WHERE a.id = u.status_changed_by) AS status_changed_by_name,
                       u.created_at, u.locked_until,
                       (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = u.id) AS bookings_count,
                       (SELECT COALESCE(SUM(b.rental_total + b.extras_total + b.fees_total), 0) FROM bookings b
                         WHERE b.customer_id = u.id AND b.status NOT IN ('cancelled', 'no_show', 'pending')) AS total_spent,
                       (SELECT MAX(b.pickup_at) FROM bookings b WHERE b.customer_id = u.id) AS last_booking
                FROM users u
                WHERE u.role = 'customer' AND (LOWER(" . nameSql('u') . ") LIKE ? OR LOWER(u.email) LIKE ? OR u.phone LIKE ?)
                ORDER BY u.id DESC
                LIMIT 200
            ");
            $stmt->execute([$q, $q, $q]);
            jsonResponse(['customers' => $stmt->fetchAll()]);
            break;
        }

        // Owner deactivates / reactivates a customer or staff account.
        // Saved in users.is_active (+ readable users.account_status) and logged in account_status_history.
        case 'account_status': {
            $me = requireRole($pdo, ['admin']);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $uid = (int)($body['user_id'] ?? 0);
            $active = !empty($body['active']);
            if ($err = setAccountStatus($pdo, $me, $uid, $active, (string)($body['reason'] ?? ''))) {
                jsonResponse(['error' => $err], 400);
            }
            $hist = $pdo->prepare("
                SELECT h.action, h.reason, h.changed_at, " . nameSql('a') . " AS changed_by_name
                FROM account_status_history h LEFT JOIN users a ON a.id = h.changed_by
                WHERE h.user_id = ? ORDER BY h.id DESC LIMIT 1
            ");
            $hist->execute([$uid]);
            jsonResponse(['message' => $active ? 'Account reactivated.' : 'Account deactivated.', 'last' => $hist->fetch()]);
            break;
        }

        // What deleting this account would remove (shown in the Owner's confirm pop-up)
        case 'account_delete_preview': {
            requireRole($pdo, ['admin']);
            $uid = (int)($_GET['user_id'] ?? 0);
            $one = function (string $sql) use ($pdo, $uid) {
                $s = $pdo->prepare($sql);
                $s->execute([$uid]);
                return $s->fetchColumn();
            };
            jsonResponse([
                'bookings' => (int)$one("SELECT COUNT(*) FROM bookings WHERE customer_id = ?"),
                'open_bookings' => (int)$one("SELECT COUNT(*) FROM bookings WHERE customer_id = ? AND status IN ('pending', 'confirmed', 'active', 'overdue')"),
                'payments' => (int)$one("SELECT COUNT(*) FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE b.customer_id = ?"),
                'paid_total' => (float)$one("SELECT COALESCE(SUM(p.amount), 0) FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE b.customer_id = ? AND p.status = 'confirmed' AND p.purpose IN ('rental', 'fee')"),
                'feedback' => (int)$one("SELECT COUNT(*) FROM feedback WHERE customer_id = ?"),
                'handled' => (int)$one("SELECT COUNT(*) FROM bookings WHERE handled_by = ?"),
            ]);
            break;
        }

        // Owner deletes an account for good (row removed from users; see deleteAccount() in config.php)
        case 'account_delete': {
            $me = requireRole($pdo, ['admin']);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $uid = (int)($body['user_id'] ?? 0);
            $chk = $pdo->prepare("SELECT email FROM users WHERE id = ?");
            $chk->execute([$uid]);
            $email = $chk->fetchColumn();
            if ($email === false) jsonResponse(['error' => 'Account not found.'], 404);
            if (strtolower(trim((string)($body['confirm_email'] ?? ''))) !== strtolower((string)$email)) {
                jsonResponse(['error' => 'Type the account\'s email exactly to confirm.'], 400);
            }
            if ($err = deleteAccount($pdo, $me, $uid, (string)($body['reason'] ?? ''))) {
                jsonResponse(['error' => $err], 400);
            }
            jsonResponse(['message' => 'Account deleted.']);
            break;
        }

        // Deleted accounts log (who, when, by whom)
        case 'deleted_accounts': {
            requireRole($pdo, ['staff', 'admin']);
            $rows = $pdo->query("
                SELECT d.id, d.user_id, d.full_name, d.role, d.bookings_deleted, d.reason, d.deleted_at,
                       " . nameSql('a') . " AS deleted_by_name
                FROM deleted_accounts d LEFT JOIN users a ON a.id = d.deleted_by
                ORDER BY d.id DESC LIMIT 100
            ")->fetchAll();
            jsonResponse(['deleted' => $rows]);
            break;
        }

        // Deactivate / reactivate history of one account (Owner and staff can read it)
        case 'account_status_history': {
            requireRole($pdo, ['staff', 'admin']);
            $uid = (int)($_GET['user_id'] ?? 0);
            $hist = $pdo->prepare("
                SELECT h.id, h.action, h.reason, h.changed_at, " . nameSql('a') . " AS changed_by_name
                FROM account_status_history h LEFT JOIN users a ON a.id = h.changed_by
                WHERE h.user_id = ? ORDER BY h.id DESC
            ");
            $hist->execute([$uid]);
            jsonResponse(['history' => $hist->fetchAll()]);
            break;
        }

        // -----------------------------------------------------------------
        // FEEDBACK
        //   public_reviews  : anyone (no account needed) reads feedback + shop replies
        //   submit_feedback : customers with an account post feedback (see below)
        //   my_feedback     : a customer's own feedback, with replies
        //   feedback_manage : staff + owner read everything and reply; staff can hide spam
        // -----------------------------------------------------------------
        case 'public_reviews': {
            $limit = max(1, min(100, (int)($_GET['limit'] ?? 6)));
            $rows = $pdo->query("
                SELECT f.id, f.customer_id, f.rating, f.comment, f.created_at, f.updated_at, f.booking_id, f.reply, f.replied_at, " . nameSql('u') . " AS full_name
                FROM feedback f JOIN users u ON u.id = f.customer_id
                WHERE f.is_hidden = 0
                ORDER BY f.id DESC
                LIMIT {$limit}
            ")->fetchAll();
            $avg = $pdo->query("SELECT AVG(rating) AS avg_rating, COUNT(*) AS total FROM feedback WHERE is_hidden = 0")->fetch();
            $stars = [];
            foreach ($pdo->query("SELECT rating, COUNT(*) AS n FROM feedback WHERE is_hidden = 0 GROUP BY rating")->fetchAll() as $s) {
                $stars[(int)$s['rating']] = (int)$s['n'];
            }
            $viewer = currentUser($pdo);
            $viewerId = $viewer && $viewer['role'] === 'customer' ? (int)$viewer['id'] : 0;
            $reviews = array_map(function ($r) use ($viewerId) {
                return [
                    'id' => (int)$r['id'],
                    'rating' => (int)$r['rating'],
                    'comment' => $r['comment'],
                    'created_at' => $r['created_at'],
                    'name' => publicName($r['full_name']),
                    'verified_rental' => $r['booking_id'] !== null,   // rated after a finished rental
                    'reply' => $r['reply'],
                    'replied_at' => $r['replied_at'],
                    'edited' => !empty($r['updated_at']),
                    'mine' => $viewerId > 0 && (int)$r['customer_id'] === $viewerId,  // show Edit / Delete to the author
                ];
            }, $rows);
            jsonResponse([
                'reviews' => $reviews,
                'average' => $avg['total'] ? round((float)$avg['avg_rating'], 1) : null,
                'total' => (int)$avg['total'],
                'stars' => $stars,
            ]);
            break;
        }

        case 'my_feedback': {
            $me = requireRole($pdo, ['customer']);
            $stmt = $pdo->prepare("
                SELECT f.id, f.rating, f.comment, f.created_at, f.updated_at, f.reply, f.replied_at, f.is_hidden, b.booking_no
                FROM feedback f LEFT JOIN bookings b ON b.id = f.booking_id
                WHERE f.customer_id = ?
                ORDER BY f.id DESC
            ");
            $stmt->execute([$me['id']]);
            jsonResponse(['feedback' => $stmt->fetchAll()]);
            break;
        }

        // A customer edits or deletes THEIR OWN feedback
        case 'my_feedback_edit': {
            $me = requireRole($pdo, ['customer']);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $fid = (int)($body['feedback_id'] ?? 0);
            $stmt = $pdo->prepare("SELECT id, booking_id FROM feedback WHERE id = ? AND customer_id = ?");
            $stmt->execute([$fid, $me['id']]);
            $fb = $stmt->fetch();
            if (!$fb) jsonResponse(['error' => 'Feedback not found.'], 404);   // not yours, or already deleted

            $sub = $body['sub_action'] ?? '';
            if ($sub === 'delete') {
                $pdo->prepare("DELETE FROM feedback WHERE id = ? AND customer_id = ?")->execute([$fid, $me['id']]);
                jsonResponse(['message' => 'Feedback deleted.']);
            }
            if ($sub !== 'update') jsonResponse(['error' => 'Unknown action.'], 400);

            $rating = (int)($body['rating'] ?? 0);
            if ($rating < 1 || $rating > 5) jsonResponse(['error' => 'Choose a rating from 1 to 5 stars.'], 400);
            $comment = mb_substr(trim((string)($body['comment'] ?? '')), 0, 500);
            if ($fb['booking_id'] === null && mb_strlen($comment) < 5) {
                jsonResponse(['error' => 'Please write a few words about your experience.'], 400);
            }
            // Staff's reply stays; the review is marked "Edited" so staff can see it changed
            $pdo->prepare("UPDATE feedback SET rating = ?, comment = ?, updated_at = ? WHERE id = ? AND customer_id = ?")
                ->execute([$rating, $comment === '' ? null : $comment, date('Y-m-d H:i:s'), $fid, $me['id']]);
            jsonResponse(['message' => 'Feedback updated.']);
        }

        case 'feedback_manage': {
            $me = requireRole($pdo, ['staff', 'admin']);
            if ($method === 'POST') {
                $sub = $body['sub_action'] ?? '';
                $fid = (int)($body['feedback_id'] ?? 0);
                $stmt = $pdo->prepare("SELECT id, customer_id FROM feedback WHERE id = ?");
                $stmt->execute([$fid]);
                $fb = $stmt->fetch();
                if (!$fb) jsonResponse(['error' => 'Feedback not found.'], 404);

                if ($sub === 'reply') {
                    // Staff AND the Owner can reply (the owner's only write besides adding staff)
                    $reply = trim((string)($body['reply'] ?? ''));
                    if (mb_strlen($reply) > 500) jsonResponse(['error' => 'Reply is too long (500 characters max).'], 400);
                    if ($reply === '') {
                        $pdo->prepare("UPDATE feedback SET reply = NULL, replied_by = NULL, replied_at = NULL WHERE id = ?")->execute([$fid]);
                    } else {
                        $now = date('Y-m-d H:i:s');
                        $pdo->prepare("UPDATE feedback SET reply = ?, replied_by = ?, replied_at = ? WHERE id = ?")
                            ->execute([$reply, $me['id'], $now, $fid]);
                        $pdo->prepare("INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES (?, NULL, ?, ?, 0, ?)")
                            ->execute([$fb['customer_id'], 'HelmetHub replied to your feedback', mb_substr($reply, 0, 250), $now]);
                    }
                } elseif ($sub === 'hide' || $sub === 'unhide') {
                    if ($me['role'] !== 'staff') jsonResponse(['error' => 'Only staff can hide feedback.'], 403);
                    $pdo->prepare("UPDATE feedback SET is_hidden = ? WHERE id = ?")->execute([$sub === 'hide' ? 1 : 0, $fid]);
                } else {
                    jsonResponse(['error' => 'Unknown action.'], 400);
                }
            }
            $rows = $pdo->query("
                SELECT f.*, " . nameSql('u') . " AS customer_name, u.email AS customer_email, b.booking_no,
                       " . nameSql('r') . " AS replied_by_name, r.role AS replied_by_role
                FROM feedback f
                JOIN users u ON u.id = f.customer_id
                LEFT JOIN bookings b ON b.id = f.booking_id
                LEFT JOIN users r ON r.id = f.replied_by
                ORDER BY f.id DESC
            ")->fetchAll();
            jsonResponse(['feedback' => $rows]);
            break;
        }

        // The user scrolled through the current Terms & Conditions and pressed Accept
        case 'accept_terms': {
            $me = requireLogin($pdo);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            if (($body['terms_version'] ?? '') !== TERMS_VERSION) {
                jsonResponse(['error' => 'The terms were updated. Please read the latest version.', 'terms_version' => TERMS_VERSION], 409);
            }
            recordTermsAcceptance($pdo, (int)$me['id'], !empty($body['scrolled_to_end']));
            $u = $pdo->prepare("SELECT id, " . nameSql() . " AS full_name, last_name, first_name, middle_initial, suffix, gender, email, phone, role, privacy_consent_at, terms_version, terms_accepted_at, is_active, created_at FROM users WHERE id = ?");
            $u->execute([(int)$me['id']]);
            jsonResponse(['user' => $u->fetch(), 'message' => 'Thanks for accepting the terms.']);
            break;
        }

        case 'register': {
            $lastName = trim($body['last_name'] ?? '');
            $firstName = trim($body['first_name'] ?? '');
            $middleInitial = trim($body['middle_initial'] ?? '');
            $suffix = trim($body['suffix'] ?? '');
            $gender = trim($body['gender'] ?? '');
            $fullName = trim($body['full_name'] ?? ($body['name'] ?? ''));

            $email = strtolower(trim($body['email'] ?? ''));
            $phone = phPhoneOrNull($body['phone'] ?? '');
            $password = $body['password'] ?? '';

            if ($lastName !== '' || $firstName !== '') {
                if (strlen($lastName) < 1 || strlen($firstName) < 1) {
                    jsonResponse(['error' => 'Please enter both your first name and last name.'], 400);
                }
                if (!isValidPersonName($lastName) || !isValidPersonName($firstName)) {
                    jsonResponse(['error' => 'Names can only contain letters, spaces, hyphens, periods and apostrophes.'], 400);
                }
                // M.I. is optional: 1-2 letters, saved as "A."
                $middleInitial = rtrim($middleInitial, '.');
                if ($middleInitial !== '' && !preg_match('/^\p{L}{1,2}$/u', $middleInitial)) {
                    jsonResponse(['error' => 'M.I. must be 1 or 2 letters (or leave it blank).'], 400);
                }
                $middleInitial = mb_strtoupper($middleInitial);
                if ($suffix !== '' && !isValidPersonName($suffix, 15)) {
                    jsonResponse(['error' => 'Suffix can only contain letters and periods (e.g. Jr., III).'], 400);
                }
                $miFormatted = $middleInitial !== ''
                    ? rtrim($middleInitial, '.') . '.'
                    : '';
                $parts = array_filter([$firstName, $miFormatted, $lastName, $suffix], fn($v) => $v !== '');
                $fullName = implode(' ', $parts);
            } elseif (strlen($fullName) < 2) {
                jsonResponse(['error' => 'Enter your first name and last name.'], 400);
            } else {
                // only a full name was sent: store its parts (the full name is worked out from them)
                [$firstName, $middleInitial, $lastName, $suffix] = splitNameParts($fullName);
            }

            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                jsonResponse(['error' => 'Enter a valid email address.'], 400);
            }
            if ($phone === null) {
                jsonResponse(['error' => PHONE_ERROR], 400);
            }
            if ($weak = passwordProblem($password)) {
                jsonResponse(['error' => $weak], 400);
            }

            $check = $pdo->prepare("SELECT id FROM users WHERE LOWER(email) = ? OR phone = ?");
            $check->execute([$email, $phone]);
            if ($check->fetch()) {
                jsonResponse(['error' => 'An account with that email or phone number already exists.'], 400);
            }

            // Must have scrolled through and accepted the current Terms & Conditions
            if (($body['terms_version'] ?? '') !== TERMS_VERSION) {
                jsonResponse(['error' => 'Please read and accept the Terms & Conditions to create an account.', 'terms_version' => TERMS_VERSION], 400);
            }

            $hash = password_hash($password, PASSWORD_DEFAULT);
            $now = date('Y-m-d H:i:s');
            $stmt = $pdo->prepare("
                INSERT INTO users (last_name, first_name, middle_initial, suffix, gender, email, phone, password_hash, role, privacy_consent_at, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'customer', ?, 1, ?)
            ");
            $stmt->execute([
                $lastName,
                $firstName,
                $middleInitial !== '' ? $middleInitial : null,
                $suffix !== '' ? $suffix : null,
                $gender !== '' ? $gender : null,
                $email,
                $phone,
                $hash,
                $now,
                $now,
            ]);
            $id = (int)$pdo->lastInsertId();
            recordTermsAcceptance($pdo, $id, !empty($body['scrolled_to_end']));

            $stmtU = $pdo->prepare("SELECT id, " . nameSql() . " AS full_name, last_name, first_name, middle_initial, suffix, gender, email, phone, role, privacy_consent_at, terms_version, terms_accepted_at, is_active, created_at FROM users WHERE id = ?");
            $stmtU->execute([$id]);
            session_regenerate_id(true);
            $_SESSION['user_id'] = $id;            // signed in right after sign-up
            jsonResponse(['user' => $stmtU->fetch()], 201);
            break;
        }

        // -----------------------------------------------------------------
        // 3. CREATE BOOKING (Customer Checkout)
        // -----------------------------------------------------------------
        case 'create_booking': {
            $me = requireLogin($pdo);
            // Customers can only book for themselves; staff/admin may book for a walk-in customer
            $customerId = isStaffOrAdmin($me) && !empty($body['customer_id'])
                ? (int)$body['customer_id']
                : (int)$me['id'];
            $pickupRaw = $body['pickup_at'] ?? '';
            $defaultHours = min(24, max(1, (int)($body['hours'] ?? 1)));
            // array of {helmet_type_id, size, [qty], [hours]}: each helmet may have its OWN hours
            // (e.g. 1 helmet for 2 hrs + 1 helmet for a friend for 1 hr, in the same booking)
            $rawHelmetsReq = is_array($body['helmets'] ?? null) ? $body['helmets'] : [];
            $helmetsReq = [];
            foreach ($rawHelmetsReq as $hr) {
                $qty = isset($hr['qty']) ? min(10, max(1, (int)$hr['qty'])) : 1;
                if (!in_array($hr['size'] ?? 'M', ['S', 'M', 'L', 'XL'], true)) {
                    jsonResponse(['error' => 'Invalid helmet size.'], 400);
                }
                $lineHours = isset($hr['hours']) ? min(24, max(1, (int)$hr['hours'])) : $defaultHours;
                for ($qi = 0; $qi < $qty; $qi++) {
                    $helmetsReq[] = [
                        'helmet_type_id' => (int)($hr['helmet_type_id'] ?? 0),
                        'size' => $hr['size'] ?? 'M',
                        'hours' => $lineHours
                    ];
                }
            }
            // The booking runs until the LONGEST helmet is due
            $hours = $helmetsReq ? max(array_column($helmetsReq, 'hours')) : $defaultHours;
            $extrasReq = $body['extras'] ?? [];   // array of {extra_id, qty}
            $depositType = in_array($body['deposit_type'] ?? '', ['cash', 'id']) ? $body['deposit_type'] : 'cash';
            $idType = $body['id_type'] ?? null;
            $idLast4 = $body['id_last4'] ?? null;
            $paymentMethod = in_array($body['payment_method'] ?? '', ['gcash', 'cash']) ? $body['payment_method'] : 'cash';
            $gcashRef = trim($body['reference_no'] ?? '');
            $screenshot = $body['screenshot'] ?? null;
            $notes = trim($body['notes'] ?? '');

            if (!$customerId || empty($helmetsReq)) {
                jsonResponse(['error' => 'Please select at least one helmet and log in.'], 400);
            }

            // ---- Booking rules (from Shop Settings) ----
            $shop = getSettings($pdo);
            $pickupTs = $pickupRaw !== '' ? strtotime($pickupRaw) : false;
            if (!$pickupTs) {
                jsonResponse(['error' => 'Please choose a pick-up date and time.'], 400);
            }
            if ($pickupTs < time() - 5 * 60) {
                jsonResponse(['error' => 'That pick-up time has already passed. Please choose a later date or time.'], 400);
            }
            if ($pickupTs > strtotime('+60 days')) {
                jsonResponse(['error' => 'Bookings can be made up to 60 days in advance.'], 400);
            }
            $openT = $shop['open_time'] ?? '07:00';
            $closeT = $shop['close_time'] ?? '21:00';
            $pickupHm = date('H:i', $pickupTs);
            if ($pickupHm < $openT || $pickupHm >= $closeT) {
                jsonResponse(['error' => "Pick-up must be during shop hours ({$openT} – {$closeT})."], 400);
            }
            $minHours = max(1, (int)($shop['min_hours'] ?? 1));
            if (min(array_column($helmetsReq, 'hours')) < $minHours) {
                jsonResponse(['error' => "The minimum rental is {$minHours} hour(s) per helmet."], 400);
            }
            if ($paymentMethod === 'gcash' && $gcashRef === '') {
                jsonResponse(['error' => 'Enter your GCash reference number.'], 400);
            }
            if ($depositType === 'id' && !preg_match('/^\d{4}$/', (string)$idLast4)) {
                jsonResponse(['error' => 'Enter the last 4 digits of your ID.'], 400);
            }

            // Every helmet must be back before the shop closes on the pick-up day
            $closeTs = strtotime(date('Y-m-d', $pickupTs) . ' ' . $closeT . ':00');
            if ($pickupTs + ($hours * 3600) > $closeTs) {
                $maxH = (int)floor(($closeTs - $pickupTs) / 3600);
                jsonResponse(['error' => $maxH >= 1
                    ? "The return time would be after closing ({$closeT}). Choose {$maxH} hour(s) or less, or an earlier pick-up time."
                    : "That pick-up is too close to closing time ({$closeT}). Choose an earlier pick-up time."], 400);
            }

            $pickupAt = date('Y-m-d H:i:s', $pickupTs);
            $dueAt = date('Y-m-d H:i:s', $pickupTs + ($hours * 3600));

            // Group requested helmets by type + size to verify availability
            $groupedCounts = [];
            foreach ($helmetsReq as $hr) {
                $key = (int)$hr['helmet_type_id'] . '_' . $hr['size'];
                $groupedCounts[$key] = ($groupedCounts[$key] ?? 0) + 1;
            }

            foreach ($groupedCounts as $key => $needed) {
                [$tId, $sz] = explode('_', $key);
                $free = computeAvailableUnits($pdo, (int)$tId, $sz, $pickupAt, $dueAt);
                if ($free < $needed) {
                    $tNameStmt = $pdo->prepare("SELECT name FROM helmet_types WHERE id = ?");
                    $tNameStmt->execute([(int)$tId]);
                    $tName = $tNameStmt->fetchColumn() ?: "Helmet";
                    jsonResponse([
                        'error' => "Not enough {$tName} (Size {$sz}) available for the selected time window. Only {$free} left."
                    ], 409);
                }
            }

            $pdo->beginTransaction();

            // Calculate totals
            $rentalTotal = 0.0;
            $depositTotal = 0.0;
            $helmetLines = [];

            foreach ($helmetsReq as $hr) {
                $stmtT = $pdo->prepare("SELECT * FROM helmet_types WHERE id = ?");
                $stmtT->execute([(int)$hr['helmet_type_id']]);
                $tRow = $stmtT->fetch();
                if (!$tRow) {
                    $pdo->rollBack();
                    jsonResponse(['error' => 'Invalid helmet type selected.'], 400);
                }
                $rate = (float)$tRow['hourly_rate'];
                $lineTotal = $rate * $hr['hours'];   // this helmet's own hours
                $depAmt = (float)$tRow['deposit_amount'];
                $rentalTotal += $lineTotal;
                $depositTotal += $depAmt;

                $helmetLines[] = [
                    'helmet_type_id' => (int)$tRow['id'],
                    'size' => $hr['size'],
                    'hourly_rate' => $rate,
                    'hours' => $hr['hours'],
                    'line_total' => $lineTotal,
                    'deposit_amount' => $depAmt
                ];
            }

            $extrasTotal = 0.0;
            $extraLines = [];
            foreach ($extrasReq as $er) {
                $qty = (int)($er['qty'] ?? 0);
                if ($qty <= 0) continue;
                $stmtE = $pdo->prepare("SELECT * FROM extras WHERE id = ? AND is_active = 1");
                $stmtE->execute([(int)$er['extra_id']]);
                $eRow = $stmtE->fetch();
                if (!$eRow) continue;
                if ((int)$eRow['stock_qty'] < $qty) {
                    $pdo->rollBack();
                    jsonResponse(['error' => "Insufficient stock for extra: {$eRow['name']}"], 409);
                }
                $uPrice = (float)$eRow['price'];
                $lTotal = $uPrice * $qty;
                $extrasTotal += $lTotal;
                $extraLines[] = [
                    'extra_id' => (int)$eRow['id'],
                    'qty' => $qty,
                    'unit_price' => $uPrice,
                    'line_total' => $lTotal
                ];
            }

            $finalDepositTotal = ($depositType === 'cash') ? $depositTotal : 0.00;
            $paymentStatus = ($paymentMethod === 'gcash') ? 'for_verification' : 'unpaid';
            $now = date('Y-m-d H:i:s');

            // Temporary unique booking_no; replaced with HH-(1040 + id) right after insert,
            // so two customers booking at the same moment can never get the same number
            $bookingNo = 'TMP-' . bin2hex(random_bytes(6));

            $stmtIns = $pdo->prepare("
                INSERT INTO bookings (
                    booking_no, customer_id, pickup_at, hours, status,
                    rental_total, extras_total, fees_total,
                    payment_method, payment_status,
                    deposit_type, deposit_total, id_type, id_last4, deposit_status,
                    notes, created_at
                ) VALUES (?, ?, ?, ?, 'pending', ?, ?, 0.00, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            ");
            // due_at is computed by the database: (picked_up_at, else pickup_at) + hours
            $stmtIns->execute([
                $bookingNo, $customerId, $pickupAt, $hours,
                $rentalTotal, $extrasTotal,
                $paymentMethod, $paymentStatus,
                $depositType, $finalDepositTotal, $idType, $idLast4,
                $notes ?: null, $now
            ]);
            $bookingId = (int)$pdo->lastInsertId();
            $bookingNo = 'HH-' . (1040 + $bookingId);
            $pdo->prepare("UPDATE bookings SET booking_no = ? WHERE id = ?")->execute([$bookingNo, $bookingId]);

            $stmtBH = $pdo->prepare("
                INSERT INTO booking_helmets (booking_id, helmet_type_id, size, hourly_rate, hours, deposit_amount)
                VALUES (?, ?, ?, ?, ?, ?)
            ");
            foreach ($helmetLines as $hl) {   // line_total is computed by the database (hourly_rate * hours)
                $stmtBH->execute([
                    $bookingId, $hl['helmet_type_id'], $hl['size'],
                    $hl['hourly_rate'], $hl['hours'], $hl['deposit_amount']
                ]);
            }

            $stmtBE = $pdo->prepare("
                INSERT INTO booking_extras (booking_id, extra_id, qty, unit_price, returned_qty)
                VALUES (?, ?, ?, ?, 0)
            ");
            foreach ($extraLines as $el) {   // line_total is computed by the database (qty * unit_price)
                $stmtBE->execute([
                    $bookingId, $el['extra_id'], $el['qty'], $el['unit_price']
                ]);
            }

            if ($paymentMethod === 'gcash') {
                $stmtPay = $pdo->prepare("
                    INSERT INTO payments (booking_id, purpose, method, amount, reference_no, screenshot, status, created_at)
                    VALUES (?, 'rental', 'gcash', ?, ?, ?, 'for_verification', ?)
                ");
                $stmtPay->execute([
                    $bookingId, $rentalTotal + $extrasTotal, $gcashRef ?: 'GCASH-REF', $screenshot, $now
                ]);
            }

            $histNote = $paymentMethod === 'gcash'
                ? "Booking submitted with GCash reference ({$gcashRef})"
                : "Booking submitted (Pay at pick-up)";
            $stmtHist = $pdo->prepare("
                INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at)
                VALUES (?, 'pending', ?, ?, ?)
            ");
            $stmtHist->execute([$bookingId, $histNote, $customerId, $now]);

            $stmtNotif = $pdo->prepare("
                INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at)
                VALUES (?, ?, ?, ?, 0, ?)
            ");
            $stmtNotif->execute([
                $customerId, $bookingId,
                "Booking Created ({$bookingNo})",
                "Your booking {$bookingNo} for PHP " . number_format($rentalTotal + $extrasTotal, 2) . " has been received.",
                $now
            ]);

            $pdo->commit();
            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)], 201);
            break;
        }

        // -----------------------------------------------------------------
        // 4. LIST / GET BOOKINGS
        // -----------------------------------------------------------------
        case 'bookings': {
            $me = requireLogin($pdo);
            // Customers only ever see their own bookings; staff/admin see all (optionally filtered)
            $customerId = isStaffOrAdmin($me)
                ? (isset($_GET['customer_id']) ? (int)$_GET['customer_id'] : null)
                : (int)$me['id'];
            $status = $_GET['status'] ?? '';
            $search = trim($_GET['search'] ?? '');

            $sql = "SELECT id FROM bookings WHERE 1=1";
            $params = [];

            if ($customerId) {
                $sql .= " AND customer_id = ?";
                $params[] = $customerId;
            }
            if ($status) {
                $sql .= " AND status = ?";
                $params[] = $status;
            }
            if ($search) {
                $sql .= " AND (booking_no LIKE ? OR id IN (
                    SELECT bh.booking_id FROM booking_helmets bh
                    JOIN helmet_units hu ON hu.id = bh.helmet_unit_id
                    WHERE hu.code LIKE ?
                ) OR customer_id IN (
                    SELECT u.id FROM users u WHERE " . nameSql('u') . " LIKE ?
                ))";
                $params[] = "%{$search}%";
                $params[] = "%{$search}%";
                $params[] = "%{$search}%";
            }

            $sql .= " ORDER BY id DESC";
            $stmt = $pdo->prepare($sql);
            $stmt->execute($params);
            $ids = $stmt->fetchAll(PDO::FETCH_COLUMN);

            $list = [];
            foreach ($ids as $id) {
                $b = getFullBooking($pdo, (int)$id);
                if ($b) $list[] = $b;
            }
            jsonResponse(['bookings' => $list]);
            break;
        }

        case 'booking': {
            $me = requireLogin($pdo);
            $id =isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $code = trim($_GET['code'] ?? '');

            if (!$id && $code) {
                // Find by booking_no OR assigned helmet unit code
                $stmt = $pdo->prepare("SELECT id FROM bookings WHERE UPPER(booking_no) = UPPER(?)");
                $stmt->execute([$code]);
                $id = (int)$stmt->fetchColumn();

                if (!$id) {
                    $stmt2 = $pdo->prepare("
                        SELECT b.id FROM bookings b
                        JOIN booking_helmets bh ON bh.booking_id = b.id
                        JOIN helmet_units hu ON hu.id = bh.helmet_unit_id
                        WHERE UPPER(hu.code) = UPPER(?)
                        ORDER BY b.id DESC LIMIT 1
                    ");
                    $stmt2->execute([$code]);
                    $id = (int)$stmt2->fetchColumn();
                }
            }

            $booking = getFullBooking($pdo, $id);
            if (!$booking || (!isStaffOrAdmin($me) && (int)$booking['customer_id'] !== (int)$me['id'])) {
                jsonResponse(['error' => 'Booking not found.'], 404);
            }
            jsonResponse(['booking' => $booking]);
            break;
        }

        // -----------------------------------------------------------------
        // 5. CUSTOMER / STAFF BOOKING ACTIONS: CONFIRM, CANCEL, NO-SHOW, EXTEND
        // -----------------------------------------------------------------
        case 'confirm_booking': {
            $me = requireRole($pdo, ['staff']);
            $bookingId = (int)($body['booking_id'] ?? 0);
            $staffId = (int)$me['id'];
            $verifyGcash = (bool)($body['verify_gcash'] ?? true);

            $b = getFullBooking($pdo, $bookingId);
            if (!$b) jsonResponse(['error' => 'Booking not found.'], 404);

            $now = date('Y-m-d H:i:s');
            $payStatus = $b['payment_status'];
            if ($b['payment_method'] === 'gcash' && $verifyGcash) {
                $payStatus = 'paid';
                $pdo->prepare("UPDATE payments SET status = 'confirmed', handled_by = ? WHERE booking_id = ? AND purpose = 'rental'")
                    ->execute([$staffId, $bookingId]);
            }

            $pdo->prepare("UPDATE bookings SET status = 'confirmed', payment_status = ?, handled_by = ? WHERE id = ?")
                ->execute([$payStatus, $staffId, $bookingId]);

            $note = ($b['payment_method'] === 'gcash' && $verifyGcash)
                ? 'GCash verified and booking confirmed by staff'
                : 'Booking confirmed by staff';

            $pdo->prepare("INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES (?, 'confirmed', ?, ?, ?)")
                ->execute([$bookingId, $note, $staffId, $now]);

            $pdo->prepare("INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)")
                ->execute([
                    $b['customer_id'],
                    $bookingId,
                    "Booking Confirmed ({$b['booking_no']})",
                    "Your booking {$b['booking_no']} is confirmed! Present your QR code at the shop at pick-up.",
                    $now
                ]);

            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)]);
            break;
        }

        case 'cancel_booking': {
            $me = requireLogin($pdo);
            $bookingId = (int)($body['booking_id'] ?? 0);
            $userId = (int)$me['id'];
            $reason = trim($body['cancel_reason'] ?? 'Cancelled by user');
            // Only staff can mark a customer as a no-show
            $isNoShow = isStaffOrAdmin($me) && (bool)($body['is_no_show'] ?? false);

            $b = getFullBooking($pdo, $bookingId);
            if (!$b || (!isStaffOrAdmin($me) && (int)$b['customer_id'] !== $userId)) {
                jsonResponse(['error' => 'Booking not found.'], 404);
            }
            if (!in_array($b['status'], ['pending', 'confirmed'])) {
                jsonResponse(['error' => 'Only Pending or Confirmed bookings can be cancelled.'], 400);
            }
            if ($isNoShow) {
                // Shop rule: a customer is a no-show only after pick-up time + no_show_minutes (default 30)
                $noShowMins = (int)(getSettings($pdo)['no_show_minutes'] ?? 30);
                $allowedAt = strtotime($b['pickup_at']) + $noShowMins * 60;
                if (time() < $allowedAt) {
                    jsonResponse(['error' => "Too early to mark a no-show. Wait until " . date('M j, g:i A', $allowedAt) . " ({$noShowMins} mins after pick-up time)."], 400);
                }
            }

            $newStatus = $isNoShow ? 'no_show' : 'cancelled';
            $now = date('Y-m-d H:i:s');

            $pdo->prepare("UPDATE bookings SET status = ?, cancel_reason = ? WHERE id = ?")
                ->execute([$newStatus, $reason, $bookingId]);

            $pdo->prepare("INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES (?, ?, ?, ?, ?)")
                ->execute([$bookingId, $newStatus, $reason, $userId ?: null, $now]);

            $pdo->prepare("INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at) VALUES (?, ?, ?, ?, 0, ?)")
                ->execute([
                    $b['customer_id'],
                    $bookingId,
                    "Booking " . ucfirst(str_replace('_', '-', $newStatus)) . " ({$b['booking_no']})",
                    "Booking {$b['booking_no']} was marked {$newStatus}. Reason: {$reason}",
                    $now
                ]);

            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)]);
            break;
        }

        case 'extend_booking': {
            $me = requireLogin($pdo);
            $bookingId = (int)($body['booking_id'] ?? 0);
            $extraHours = min(12, max(1, (int)($body['extra_hours'] ?? 1)));
            $userId = (int)$me['id'];

            $b = getFullBooking($pdo, $bookingId);
            if (!$b || (!isStaffOrAdmin($me) && (int)$b['customer_id'] !== $userId)) {
                jsonResponse(['error' => 'Booking not found.'], 404);
            }

            if (!in_array($b['status'], ['pending', 'confirmed', 'active'])) {
                jsonResponse(['error' => 'Cannot extend a booking that is already overdue or returned.'], 400);
            }
            if (strtotime($b['due_at']) < time()) {
                jsonResponse(['error' => 'Cannot extend past the due time.'], 400);
            }

            $oldDue = $b['due_at'];
            $newDue = date('Y-m-d H:i:s', strtotime($oldDue) + ($extraHours * 3600));
            $closeT = getSettings($pdo)['close_time'] ?? '21:00';
            $closeTs = strtotime(date('Y-m-d', strtotime($b['pickup_at'])) . ' ' . $closeT . ':00');
            if (strtotime($newDue) > $closeTs) {
                jsonResponse(['error' => "Cannot extend past closing time ({$closeT}). Please return the helmet before the shop closes."], 400);
            }

            // Check availability for the extension window
            $grouped = [];
            foreach ($b['helmets'] as $bh) {
                $key = $bh['helmet_type_id'] . '_' . $bh['size'];
                $grouped[$key] = ($grouped[$key] ?? 0) + 1;
            }
            foreach ($grouped as $key => $needed) {
                [$tId, $sz] = explode('_', $key);
                $free = computeAvailableUnits($pdo, (int)$tId, $sz, $oldDue, $newDue, $bookingId);
                if ($free < $needed) {
                    jsonResponse(['error' => "Helmet size {$sz} is already booked by another customer during the extra hours."], 409);
                }
            }

            $addedRental = 0.0;
            foreach ($b['helmets'] as $bh) {
                $addLine = (float)$bh['hourly_rate'] * $extraHours;
                $addedRental += $addLine;
                // line_total follows automatically (computed column)
                $pdo->prepare("UPDATE booking_helmets SET hours = hours + ? WHERE id = ?")
                    ->execute([$extraHours, $bh['id']]);
            }

            $newHours = (int)$b['hours'] + $extraHours;
            $newRentalTotal = (float)$b['rental_total'] + $addedRental;
            $now = date('Y-m-d H:i:s');

            // due_at moves by itself (computed from hours)
            $pdo->prepare("UPDATE bookings SET hours = ?, rental_total = ? WHERE id = ?")
                ->execute([$newHours, $newRentalTotal, $bookingId]);

            $pdo->prepare("INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at) VALUES (?, ?, ?, ?, ?)")
                ->execute([
                    $bookingId,
                    $b['status'],
                    "Extended by +{$extraHours} hr(s); new due time: " . date('M j, g:i A', strtotime($newDue)),
                    $userId ?: $b['customer_id'],
                    $now
                ]);

            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)]);
            break;
        }

        // -----------------------------------------------------------------
        // 6. STAFF PICK-UP (CHECK OUT) WORKFLOW
        // -----------------------------------------------------------------
        case 'pickup_booking': {
            $me = requireRole($pdo, ['staff']);
            $bookingId = (int)($body['booking_id'] ?? 0);
            $staffId = (int)$me['id'];
            $depositType = in_array($body['deposit_type'] ?? '', ['cash', 'id']) ? $body['deposit_type'] : 'cash';
            $idType = trim($body['id_type'] ?? 'PhilSys National ID');
            $idLast4 = substr(preg_replace('/\D/', '', $body['id_last4'] ?? ''), -4);
            $collectRentalCash = (bool)($body['collect_rental_cash'] ?? false);
            $assignments = $body['assignments'] ?? []; // array of {booking_helmet_id, helmet_unit_id, notes, photo}

            $b = getFullBooking($pdo, $bookingId);
            if (!$b) jsonResponse(['error' => 'Booking not found.'], 404);
            if (!in_array($b['status'], ['pending', 'confirmed'])) {
                jsonResponse(['error' => 'Booking cannot be picked up from current status: ' . $b['status']], 400);
            }

            $pdo->beginTransaction();
            $now = date('Y-m-d H:i:s');
            $hours = (int)$b['hours'];
            $dueAt = date('Y-m-d H:i:s', time() + ($hours * 3600));

            // 1. Assign each physical helmet unit & record pickup inspection
            foreach ($b['helmets'] as $bh) {
                $bhId = (int)$bh['id'];
                $assignedUnitId = null;
                $inspNotes = 'No damage at pick-up';
                $inspPhoto = null;

                foreach ($assignments as $asgn) {
                    if ((int)($asgn['booking_helmet_id'] ?? 0) === $bhId) {
                        $assignedUnitId = (int)($asgn['helmet_unit_id'] ?? 0);
                        if (!empty($asgn['notes'])) $inspNotes = $asgn['notes'];
                        if (!empty($asgn['photo'])) $inspPhoto = $asgn['photo'];
                        break;
                    }
                }

                // Auto-pick an available unit of matching type & size if none explicitly passed
                if (!$assignedUnitId) {
                    $stmtAuto = $pdo->prepare("
                        SELECT id FROM helmet_units
                        WHERE helmet_type_id = ? AND size = ? AND status = 'available'
                        ORDER BY id ASC LIMIT 1
                    ");
                    $stmtAuto->execute([$bh['helmet_type_id'], $bh['size']]);
                    $assignedUnitId = (int)$stmtAuto->fetchColumn();
                }

                if (!$assignedUnitId) {
                    $pdo->rollBack();
                    jsonResponse(['error' => "No available physical helmet unit found for {$bh['type_name']} ({$bh['size']})."], 409);
                }

                $pdo->prepare("UPDATE booking_helmets SET helmet_unit_id = ? WHERE id = ?")
                    ->execute([$assignedUnitId, $bhId]);

                $pdo->prepare("UPDATE helmet_units SET status = 'rented' WHERE id = ?")
                    ->execute([$assignedUnitId]);

                $pdo->prepare("
                    INSERT INTO inspections (booking_helmet_id, stage, result, notes, photo, inspected_by, inspected_at)
                    VALUES (?, 'pickup', 'ok', ?, ?, ?, ?)
                ")->execute([$bhId, $inspNotes, $inspPhoto, $staffId, $now]);
            }

            // 2. Deduct stock for extras handed over
            foreach ($b['extras'] as $be) {
                $pdo->prepare("UPDATE extras SET stock_qty = CASE WHEN stock_qty > ? THEN stock_qty - ? ELSE 0 END WHERE id = ?")
                    ->execute([$be['qty'], $be['qty'], $be['extra_id']]);
            }

            // 3. Handle Deposit & Rental Payment
            $calcCashDeposit = 0.0;
            foreach ($b['helmets'] as $bh) {
                $calcCashDeposit += (float)$bh['deposit_amount'];
            }
            $depositTotal = ($depositType === 'cash') ? $calcCashDeposit : 0.00;

            if ($depositType === 'cash' && $depositTotal > 0) {
                $pdo->prepare("
                    INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by, created_at)
                    VALUES (?, 'deposit_in', 'cash', ?, 'confirmed', ?, ?)
                ")->execute([$bookingId, $depositTotal, $staffId, $now]);
            }

            if ($b['payment_status'] !== 'paid') {
                if ($b['payment_method'] === 'gcash') {
                    $pdo->prepare("UPDATE payments SET status = 'confirmed', handled_by = ? WHERE booking_id = ? AND purpose = 'rental'")
                        ->execute([$staffId, $bookingId]);
                } else {
                    $pdo->prepare("
                        INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by, created_at)
                        VALUES (?, 'rental', 'cash', ?, 'confirmed', ?, ?)
                    ")->execute([$bookingId, (float)$b['rental_total'] + (float)$b['extras_total'], $staffId, $now]);
                }
            }

            $pdo->prepare("
                UPDATE bookings
                SET status = 'active',
                    picked_up_at = ?,              -- due_at follows: picked_up_at + hours (computed)
                    payment_status = 'paid',
                    deposit_type = ?,
                    deposit_total = ?,
                    id_type = ?,
                    id_last4 = ?,
                    deposit_status = 'held',
                    handled_by = ?
                WHERE id = ?
            ")->execute([
                $now, $depositType, $depositTotal,
                $idType ?: null, $idLast4 ?: null,
                $staffId, $bookingId
            ]);

            $depDesc = ($depositType === 'cash')
                ? "Cash deposit PHP " . number_format($depositTotal, 2) . " received"
                : "Held ID: {$idType} (ending {$idLast4})";

            $pdo->prepare("
                INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at)
                VALUES (?, 'active', ?, ?, ?)
            ")->execute([$bookingId, "Rental started ({$depDesc})", $staffId, $now]);

            $pdo->prepare("
                INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at)
                VALUES (?, ?, ?, ?, 0, ?)
            ")->execute([
                $b['customer_id'],
                $bookingId,
                "Rental Started ({$b['booking_no']})",
                "Enjoy your ride! Your helmets are due back at " . date('g:i A', strtotime($dueAt)) . ".",
                $now
            ]);

            $pdo->commit();
            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)]);
            break;
        }

        // -----------------------------------------------------------------
        // 7. STAFF RETURN & INSPECTION + AUTOMATIC FEE SETTLEMENT
        // -----------------------------------------------------------------
        case 'return_booking': {
            $me = requireRole($pdo, ['staff']);
            $bookingId = (int)($body['booking_id'] ?? 0);
            $staffId = (int)$me['id'];
            $helmetResults = $body['helmet_results'] ?? []; // array of {booking_helmet_id, condition: 'ok'|'scratch'|'broken_visor'|'lost', notes}
            $extraReturns = $body['extra_returns'] ?? [];   // array of {booking_extra_id, lost_or_damaged_qty}

            $b = getFullBooking($pdo, $bookingId);
            if (!$b) jsonResponse(['error' => 'Booking not found.'], 404);
            if (!in_array($b['status'], ['active', 'overdue', 'returned'])) {
                jsonResponse(['error' => 'Booking must be Active or Overdue to process a return.'], 400);
            }

            $pdo->beginTransaction();
            $returnedTs = time();   // always the real time: a return cannot be back-dated to dodge late fees
            $returnedAt = date('Y-m-d H:i:s', $returnedTs);

            // Clear any existing return charges if re-running
            deleteBookingCharges($pdo, $bookingId);

            $settings = getSettings($pdo);
            $graceMins = (int)($settings['grace_minutes'] ?? 15);
            $lateRate = (float)($settings['late_fee_per_hour'] ?? 50);

            // Late minutes are counted per helmet from its own due time (each helmet can have its own hours)
            $late = lateBreakdown($b, $returnedTs, $graceMins, $lateRate);
            $minsLate = $late['max_minutes_late'];
            $totalLateHours = $late['total_late_hours'];

            $totalFees = 0.0;

            // 1. Late Return Fee (PHP 50 per hour late per helmet after 15-min grace)
            if ($totalLateHours > 0) {
                $lateFeeAmount = $totalLateHours * $lateRate;
                $totalFees += $lateFeeAmount;
                $parts = [];
                foreach ($b['helmets'] as $i => $bh) {
                    $ln = $late['lines'][$i];
                    if ($ln['late_hours'] > 0) {
                        $label = trim(($bh['type_name'] ?? 'Helmet') . ' ' . ($bh['unit_code'] ?? $bh['size']));
                        $parts[] = "{$label}: {$ln['minutes_late']} mins late -> {$ln['late_hours']} hr" . ($ln['late_fee_capped'] ? ' (capped at lost fee)' : '');
                    }
                }
                $pdo->prepare("
                    INSERT INTO charges (booking_id, charge_type, qty, amount, note, created_by, created_at)
                    VALUES (?, 'late', ?, ?, ?, ?, ?)
                ")->execute([
                    $bookingId,
                    $totalLateHours,
                    $lateFeeAmount,
                    mb_substr("Late return (" . implode('; ', $parts) . ") × PHP {$lateRate}/hr", 0, 255),
                    $staffId,
                    $returnedAt
                ]);
            }

            // Damage lookup
            $dmgMap = [];
            foreach ($pdo->query("SELECT * FROM damage_types")->fetchAll() as $dt) {
                $dmgMap[$dt['code']] = $dt;
            }

            // 2. Inspect each helmet & update unit status (Sanitizing / Maintenance / Lost)
            foreach ($b['helmets'] as $bh) {
                $bhId = (int)$bh['id'];
                $unitId = (int)$bh['helmet_unit_id'];
                $cond = 'ok';
                $notes = 'Returned in good condition';

                foreach ($helmetResults as $hr) {
                    if ((int)($hr['booking_helmet_id'] ?? 0) === $bhId) {
                        $cond = $hr['condition'] ?? 'ok';
                        if (!empty($hr['notes'])) $notes = $hr['notes'];
                        break;
                    }
                }

                $inspResult = 'ok';
                $nextUnitStatus = 'sanitizing';

                if ($cond === 'scratch' || $cond === 'broken_visor') {
                    $inspResult = 'damaged';
                    $nextUnitStatus = ($cond === 'broken_visor') ? 'maintenance' : 'sanitizing';
                    $dt = $dmgMap[$cond] ?? null;
                    $feeAmt = $dt ? (float)$dt['fee'] : ($cond === 'broken_visor' ? 200.00 : 50.00);
                    $totalFees += $feeAmt;

                    $pdo->prepare("
                        INSERT INTO charges (booking_helmet_id, charge_type, damage_type_id, qty, amount, note, created_by, created_at)
                        VALUES (?, 'damage', ?, 1, ?, ?, ?, ?)
                    ")->execute([
                        $bhId, $dt ? $dt['id'] : null, $feeAmt,
                        "{$dt['name']} on {$bh['type_name']} ({$bh['unit_code']})",
                        $staffId, $returnedAt
                    ]);
                } elseif ($cond === 'lost') {
                    $inspResult = 'lost';
                    $nextUnitStatus = 'lost';
                    $lostFee = (float)$bh['lost_fee'];
                    $totalFees += $lostFee;

                    $pdo->prepare("
                        INSERT INTO charges (booking_helmet_id, charge_type, qty, amount, note, created_by, created_at)
                        VALUES (?, 'lost_helmet', 1, ?, ?, ?, ?)
                    ")->execute([
                        $bhId, $lostFee,
                        "Lost {$bh['type_name']} helmet ({$bh['unit_code']})",
                        $staffId, $returnedAt
                    ]);
                }

                $pdo->prepare("
                    INSERT INTO inspections (booking_helmet_id, stage, result, notes, inspected_by, inspected_at)
                    VALUES (?, 'return', ?, ?, ?, ?)
                ")->execute([$bhId, $inspResult, $notes, $staffId, $returnedAt]);

                if ($unitId) {
                    $pdo->prepare("UPDATE helmet_units SET status = ? WHERE id = ?")
                        ->execute([$nextUnitStatus, $unitId]);
                }
            }

            // 3. Check returnable extras
            foreach ($b['extras'] as $be) {
                $beId = (int)$be['id'];
                $lostQty = 0;
                foreach ($extraReturns as $er) {
                    if ((int)($er['booking_extra_id'] ?? 0) === $beId) {
                        $lostQty = max(0, min((int)$be['qty'], (int)($er['lost_or_damaged_qty'] ?? 0)));
                        break;
                    }
                }
                $returnedGoodQty = max(0, (int)$be['qty'] - $lostQty);
                $pdo->prepare("UPDATE booking_extras SET returned_qty = ? WHERE id = ?")
                    ->execute([$returnedGoodQty, $beId]);

                if ((int)$be['is_returnable'] === 1 && $returnedGoodQty > 0) {
                    $pdo->prepare("UPDATE extras SET stock_qty = stock_qty + ? WHERE id = ?")
                        ->execute([$returnedGoodQty, $be['extra_id']]);
                }

                if ((int)$be['is_returnable'] === 1 && $lostQty > 0) {
                    $extraFee = $lostQty * (float)$be['lost_damage_fee'];
                    $totalFees += $extraFee;
                    $pdo->prepare("
                        INSERT INTO charges (booking_extra_id, charge_type, qty, amount, note, created_by, created_at)
                        VALUES (?, 'extra_lost_damaged', ?, ?, ?, ?, ?)
                    ")->execute([
                        $beId, $lostQty, $extraFee,
                        "Lost/damaged extra: {$be['extra_name']} (×{$lostQty})",
                        $staffId, $returnedAt
                    ]);
                }
            }

            // 4. Deposit settlement formula: deposit_refund = cash_deposit - (late + damage + lost fees)
            $cashDeposit = (float)$b['deposit_total'];
            $depositRefund = 0.0;
            $depositStatus = 'settled';

            if ($b['deposit_type'] === 'cash') {
                $depositRefund = max(0.0, $cashDeposit - $totalFees);
                $balanceToPay = max(0.0, $totalFees - $cashDeposit);

                if ($depositRefund > 0) {
                    $pdo->prepare("
                        INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by, created_at)
                        VALUES (?, 'deposit_refund', 'cash', ?, 'confirmed', ?, ?)
                    ")->execute([$bookingId, $depositRefund, $staffId, $returnedAt]);
                }
                if ($balanceToPay > 0) {
                    $pdo->prepare("
                        INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by, created_at)
                        VALUES (?, 'fee', 'cash', ?, 'confirmed', ?, ?)
                    ")->execute([$bookingId, $balanceToPay, $staffId, $returnedAt]);
                }
                $depositStatus = 'settled';
            } else {
                // Held ID deposit
                $depositRefund = 0.0;
                if ($totalFees > 0) {
                    $pdo->prepare("
                        INSERT INTO payments (booking_id, purpose, method, amount, status, handled_by, created_at)
                        VALUES (?, 'fee', 'cash', ?, 'confirmed', ?, ?)
                    ")->execute([$bookingId, $totalFees, $staffId, $returnedAt]);
                }
                $depositStatus = 'id_returned';
            }

            $pdo->prepare("
                UPDATE bookings
                SET status = 'completed',
                    returned_at = ?,
                    fees_total = ?,
                    deposit_status = ?,
                    deposit_refund = ?,
                    handled_by = ?
                WHERE id = ?
            ")->execute([$returnedAt, $totalFees, $depositStatus, $depositRefund, $staffId, $bookingId]);

            // Record both Returned (inspected) and Completed in status timeline per PDF workflow diagram
            $pdo->prepare("
                INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at)
                VALUES (?, 'returned', ?, ?, ?)
            ")->execute([
                $bookingId,
                "Helmets returned & inspected (Charges: PHP " . number_format($totalFees, 2) . ")",
                $staffId,
                $returnedAt
            ]);

            $settleNote = ($b['deposit_type'] === 'cash')
                ? "Deposit settled (Refund: PHP " . number_format($depositRefund, 2) . "). Helmets sent to Sanitizing."
                : "Fees settled & Held ID returned. Helmets sent to Sanitizing.";

            $pdo->prepare("
                INSERT INTO booking_status_history (booking_id, status, note, changed_by, created_at)
                VALUES (?, 'completed', ?, ?, ?)
            ")->execute([$bookingId, $settleNote, $staffId, $returnedAt]);

            $pdo->prepare("
                INSERT INTO notifications (user_id, booking_id, title, message, is_read, created_at)
                VALUES (?, ?, ?, ?, 0, ?)
            ")->execute([
                $b['customer_id'],
                $bookingId,
                "Rental Completed ({$b['booking_no']})",
                "Thank you for riding with HelmetHub! Please rate your experience.",
                $returnedAt
            ]);

            $pdo->commit();
            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)]);
            break;
        }

        // -----------------------------------------------------------------
        // 8. CUSTOMER FEEDBACK & NOTIFICATIONS
        // -----------------------------------------------------------------
        case 'submit_feedback': {
            // Only customers with an account can post feedback (visitors can only read it)
            $me = requireRole($pdo, ['customer']);
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);
            $bookingId = (int)($body['booking_id'] ?? 0);
            $customerId = (int)$me['id'];
            $rating = (int)($body['rating'] ?? 0);
            if ($rating < 1 || $rating > 5) jsonResponse(['error' => 'Choose a rating from 1 to 5 stars.'], 400);
            $comment = mb_substr(trim($body['comment'] ?? ''), 0, 500);

            if (!$bookingId) {
                // General feedback (no rental needed)
                if (mb_strlen($comment) < 5) jsonResponse(['error' => 'Please write a few words about your experience.'], 400);
                $recent = $pdo->prepare("SELECT COUNT(*) FROM feedback WHERE customer_id = ? AND booking_id IS NULL AND created_at >= ?");
                $recent->execute([$customerId, date('Y-m-d H:i:s', time() - 86400)]);
                if ((int)$recent->fetchColumn() >= 3) {
                    jsonResponse(['error' => 'You can post up to 3 feedback a day. Thank you!'], 429);
                }
                $pdo->prepare("INSERT INTO feedback (booking_id, customer_id, rating, comment, created_at) VALUES (NULL, ?, ?, ?, ?)")
                    ->execute([$customerId, $rating, $comment, date('Y-m-d H:i:s')]);
                jsonResponse(['message' => 'Thank you for your feedback!'], 201);
            }

            $b = getFullBooking($pdo, $bookingId);
            if (!$b || (int)$b['customer_id'] !== $customerId) {
                jsonResponse(['error' => 'Booking not found.'], 404);
            }
            if ($b['status'] !== 'completed') {
                jsonResponse(['error' => 'You can rate a rental after it is completed.'], 400);
            }
            if ($b['feedback']) {
                jsonResponse(['error' => 'You already rated this rental.'], 400);
            }

            $now = date('Y-m-d H:i:s');
            $pdo->prepare("
                INSERT INTO feedback (booking_id, customer_id, rating, comment, created_at)
                VALUES (?, ?, ?, ?, ?)
            ")->execute([$bookingId, $customerId, $rating, $comment, $now]);

            jsonResponse(['booking' => getFullBooking($pdo, $bookingId)]);
            break;
        }

        case 'notifications': {
            $me = requireLogin($pdo);
            $userId = (int)$me['id'];   // you can only read / mark your own notifications
            if ($method === 'POST') {
                $notifId = (int)($body['notification_id'] ?? 0);
                if ($notifId) {
                    $pdo->prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?")->execute([$notifId, $userId]);
                } else {
                    $pdo->prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?")->execute([$userId]);
                }
            }
            $stmt = $pdo->prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30");
            $stmt->execute([$userId]);
            jsonResponse(['notifications' => $stmt->fetchAll()]);
            break;
        }

        // -----------------------------------------------------------------
        // 9. INVENTORY MANAGEMENT (HELMET UNITS, SANITIZING, EXTRAS)
        // -----------------------------------------------------------------
        case 'units': {
            requireRole($pdo, ['staff', 'admin']);
            if ($method === 'POST') {
                $subAction = $body['sub_action'] ?? 'create';
                if ($subAction === 'update_status') {
                    $unitId = (int)($body['unit_id'] ?? 0);
                    $status = $body['status'] ?? 'available';
                    if (!in_array($status, ['available', 'rented', 'sanitizing', 'maintenance', 'lost', 'retired'], true)) {
                        jsonResponse(['error' => 'Invalid helmet status.'], 400);
                    }
                    $notes = $body['notes'] ?? null;
                    $pdo->prepare("UPDATE helmet_units SET status = ?, notes = COALESCE(?, notes) WHERE id = ?")
                        ->execute([$status, $notes, $unitId]);
                } elseif ($subAction === 'create') {
                    $code = strtoupper(trim($body['code'] ?? ''));
                    $typeId = (int)($body['helmet_type_id'] ?? 1);
                    $brand = trim($body['brand'] ?? 'LS2');
                    $size = $body['size'] ?? 'M';
                    $color = trim($body['color'] ?? 'Black');
                    $notes = trim($body['notes'] ?? '');

                    if (!$code) jsonResponse(['error' => 'Helmet QR code is required.'], 400);
                    if (!in_array($size, ['S', 'M', 'L', 'XL'], true)) jsonResponse(['error' => 'Invalid helmet size.'], 400);
                    $dup = $pdo->prepare("SELECT id FROM helmet_units WHERE code = ?");
                    $dup->execute([$code]);
                    if ($dup->fetch()) jsonResponse(['error' => "A helmet with code {$code} already exists."], 409);
                    $pdo->prepare("
                        INSERT INTO helmet_units (code, helmet_type_id, brand, size, color, status, notes, created_at)
                        VALUES (?, ?, ?, ?, ?, 'available', ?, ?)
                    ")->execute([$code, $typeId, $brand, $size, $color, $notes ?: null, date('Y-m-d H:i:s')]);
                }
            }

            $units = $pdo->query("
                SELECT hu.*, ht.name AS type_name, ht.hourly_rate,
                       (SELECT MAX(b.picked_up_at) FROM booking_helmets bh JOIN bookings b ON b.id = bh.booking_id WHERE bh.helmet_unit_id = hu.id) AS last_rented
                FROM helmet_units hu
                JOIN helmet_types ht ON ht.id = hu.helmet_type_id
                ORDER BY hu.helmet_type_id ASC, hu.code ASC
            ")->fetchAll();

            jsonResponse(['units' => $units]);
            break;
        }

        case 'extras_manage': {
            $me = requireRole($pdo, ['staff', 'admin']);
            if ($method === 'POST') {
                $extraId = (int)($body['extra_id'] ?? 0);
                $stockQty = max(0, (int)($body['stock_qty'] ?? 0));
                $price = isset($body['price']) ? (float)$body['price'] : null;
                $lostFee = isset($body['lost_damage_fee']) ? (float)$body['lost_damage_fee'] : null;

                if ($price !== null || $lostFee !== null) {
                    // prices and fees: Owner only (stock stays as it is)
                    if ($me['role'] !== 'admin') jsonResponse(['error' => 'Only the Owner can change prices and fees.'], 403);
                    if ($price === null || $lostFee === null) jsonResponse(['error' => 'Send both the price and the lost/damage fee.'], 400);
                    if ($price < 0 || $lostFee < 0) jsonResponse(['error' => 'Prices cannot be negative.'], 400);
                    $pdo->prepare("UPDATE extras SET price = ?, lost_damage_fee = ? WHERE id = ?")
                        ->execute([$price, $lostFee, $extraId]);
                } else {
                    if ($me['role'] !== 'staff') jsonResponse(['error' => 'Staff update extras stock.'], 403);
                    $pdo->prepare("UPDATE extras SET stock_qty = ? WHERE id = ?")
                        ->execute([$stockQty, $extraId]);
                }
            }
            $extras = $pdo->query("SELECT * FROM extras ORDER BY id ASC")->fetchAll();
            jsonResponse(['extras' => $extras]);
            break;
        }

        // -----------------------------------------------------------------
        // 10. PRICES & FEES (Owner only), STAFF ACCOUNTS, SETTINGS, REPORTS
        // -----------------------------------------------------------------
        case 'pricing_manage': {
            requireRole($pdo, ['admin']);   // only the Owner changes prices and fees; Staff can only view them
            if ($method !== 'POST') jsonResponse(['error' => 'Use POST.'], 405);

            if (!empty($body['helmet_types'])) {
                $stmtHT = $pdo->prepare("UPDATE helmet_types SET hourly_rate = ?, deposit_amount = ?, lost_fee = ? WHERE id = ?");
                foreach ($body['helmet_types'] as $ht) {
                    if ((float)$ht['hourly_rate'] < 0 || (float)$ht['deposit_amount'] < 0 || (float)$ht['lost_fee'] < 0) {
                        jsonResponse(['error' => 'Prices cannot be negative.'], 400);
                    }
                    $stmtHT->execute([(float)$ht['hourly_rate'], (float)$ht['deposit_amount'], (float)$ht['lost_fee'], (int)$ht['id']]);
                }
            }

            if (!empty($body['damage_types'])) {
                $stmtDT = $pdo->prepare("UPDATE damage_types SET fee = ? WHERE id = ?");
                foreach ($body['damage_types'] as $dt) {
                    if ((float)$dt['fee'] < 0) jsonResponse(['error' => 'Damage fees cannot be negative.'], 400);
                    $stmtDT->execute([(float)$dt['fee'], (int)$dt['id']]);
                }
            }

            jsonResponse(['message' => 'Prices and fees updated successfully.']);
            break;
        }

        case 'staff_manage': {
            $me = requireRole($pdo, ['staff', 'admin']);   // both can view the list; only the Owner adds staff
            if ($method === 'POST') {
                if ($me['role'] !== 'admin') {
                    jsonResponse(['error' => 'Only the Owner can add staff accounts.'], 403);
                }
                $sub = $body['sub_action'] ?? 'create';
                if ($sub === 'toggle_active') {
                    $uid = (int)($body['user_id'] ?? 0);
                    $active = (bool)($body['is_active'] ?? 0);
                    if ($err = setAccountStatus($pdo, $me, $uid, $active, (string)($body['reason'] ?? ''))) {
                        jsonResponse(['error' => $err], 400);
                    }
                } else {
                    $name = trim($body['full_name'] ?? '');
                    $email = strtolower(trim($body['email'] ?? ''));
                    $phone = phPhoneOrNull($body['phone'] ?? '');
                    $pass = $body['password'] ?? '';
                    $uRole = 'staff';   // staff accounts have exactly one role: staff

                    if (strlen($name) < 2 || !isValidPersonName($name, 150)) jsonResponse(['error' => 'Enter the staff member\'s full name (letters only).'], 400);
                    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) jsonResponse(['error' => 'Enter a valid email address.'], 400);
                    if ($phone === null) jsonResponse(['error' => PHONE_ERROR], 400);
                    if ($weak = passwordProblem($pass)) jsonResponse(['error' => $weak], 400);
                    $dup = $pdo->prepare("SELECT id FROM users WHERE LOWER(email) = ? OR phone = ?");
                    $dup->execute([$email, $phone]);
                    if ($dup->fetch()) jsonResponse(['error' => 'An account with that email or phone already exists.'], 409);

                    $hash = password_hash($pass, PASSWORD_DEFAULT);
                    $now = date('Y-m-d H:i:s');
                    [$first, $mi, $last, $suffix] = splitNameParts($name);
                    $pdo->prepare("
                        INSERT INTO users (first_name, middle_initial, last_name, suffix, email, phone, password_hash, role, privacy_consent_at, is_active, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                    ")->execute([$first, $mi !== '' ? $mi : null, $last, $suffix !== '' ? $suffix : null, $email, $phone, $hash, $uRole, $now, $now]);
                }
            }

            $staff = $pdo->query("
                SELECT u.id, " . nameSql('u') . " AS full_name, u.email, u.phone, u.role, u.is_active, u.account_status, u.status_changed_at, u.status_reason,
                       (SELECT " . nameSql('a') . " FROM users a WHERE a.id = u.status_changed_by) AS status_changed_by_name, u.created_at
                FROM users u WHERE u.role = 'staff' ORDER BY u.id ASC
            ")->fetchAll();
            jsonResponse(['staff' => $staff]);
            break;
        }

        case 'settings_manage': {
            $me = requireRole($pdo, ['staff', 'admin']);
            if ($method === 'POST') {
                $allowedKeys = ['late_fee_per_hour', 'grace_minutes', 'min_hours', 'no_show_minutes', 'open_time', 'close_time', 'gcash_number',
                                'shop_address', 'shop_phone', 'shop_facebook'];
                foreach (['shop_address', 'shop_phone', 'gcash_number'] as $k) {
                    if (array_key_exists($k, $body['settings'] ?? []) && trim((string)$body['settings'][$k]) === '') {
                        jsonResponse(['error' => 'Shop address, phone and GCash number cannot be empty.'], 400);
                    }
                }
                $updates = is_array($body['settings'] ?? null) ? $body['settings'] : [];
                // The late fee is a fee: only the Owner changes it. The Owner changes nothing else here.
                $feeKeys = ['late_fee_per_hour'];
                $current0 = getSettings($pdo);
                foreach ($updates as $k => $v) {
                    $changed = trim((string)$v) !== trim((string)($current0[$k] ?? ''));
                    if (!$changed) continue;
                    $isFee = in_array($k, $feeKeys, true);
                    if ($isFee && $me['role'] !== 'admin') jsonResponse(['error' => 'Only the Owner can change the late fee.'], 403);
                    if (!$isFee && $me['role'] !== 'staff') jsonResponse(['error' => 'Staff change the shop settings; the Owner only changes the late fee.'], 403);
                }
                $updates = array_filter($updates, fn($k) => in_array($k, $feeKeys, true) === ($me['role'] === 'admin'), ARRAY_FILTER_USE_KEY);
                // Validate before saving
                $limits = ['late_fee_per_hour' => [0, 10000], 'grace_minutes' => [0, 240], 'min_hours' => [1, 24], 'no_show_minutes' => [0, 600]];
                foreach ($limits as $k => [$lo, $hi]) {
                    if (array_key_exists($k, $updates)) {
                        $v = trim((string)$updates[$k]);
                        if (!is_numeric($v) || (float)$v < $lo || (float)$v > $hi) {
                            jsonResponse(['error' => "Invalid value for {$k}: enter a number from {$lo} to {$hi}."], 400);
                        }
                    }
                }
                $current = getSettings($pdo);
                foreach (['open_time', 'close_time'] as $k) {
                    if (array_key_exists($k, $updates) && !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', trim((string)$updates[$k]))) {
                        jsonResponse(['error' => 'Shop hours must look like 07:00 or 21:00 (24-hour time).'], 400);
                    }
                }
                $openT = trim((string)($updates['open_time'] ?? $current['open_time'] ?? '07:00'));
                $closeT = trim((string)($updates['close_time'] ?? $current['close_time'] ?? '21:00'));
                if ($openT >= $closeT) {
                    jsonResponse(['error' => 'Opening time must be before closing time.'], 400);
                }
                $stmt = $pdo->prepare("REPLACE INTO settings (setting_key, setting_value) VALUES (?, ?)");
                foreach ($updates as $k => $v) {
                    if (!in_array($k, $allowedKeys, true)) continue;   // ignore unknown keys
                    $stmt->execute([$k, mb_substr(trim((string)$v), 0, 255)]);
                }
            }
            jsonResponse(['settings' => getSettings($pdo)]);
            break;
        }

        case 'dashboard_stats': {
            requireRole($pdo, ['staff', 'admin']);
            $todayPrefix = date('Y-m-d');

            $stmtToday = $pdo->prepare("SELECT COUNT(*) FROM bookings WHERE status IN ('pending', 'confirmed') AND pickup_at >= ? AND pickup_at < ?");
            $stmtToday->execute([$todayPrefix . ' 00:00:00', date('Y-m-d', strtotime('+1 day')) . ' 00:00:00']);
            $pickupsToday = (int)$stmtToday->fetchColumn();
            $activeRentals = (int)$pdo->query("SELECT COUNT(*) FROM bookings WHERE status = 'active'")->fetchColumn();
            $overdueCount = (int)$pdo->query("SELECT COUNT(*) FROM bookings WHERE status = 'overdue'")->fetchColumn();
            $availHelmets = (int)$pdo->query("SELECT COUNT(*) FROM helmet_units WHERE status = 'available'")->fetchColumn();
            $sanitizingHelmets = (int)$pdo->query("SELECT COUNT(*) FROM helmet_units WHERE status = 'sanitizing'")->fetchColumn();

            $salesToday = (float)$pdo->query("
                SELECT COALESCE(SUM(amount), 0) FROM payments
                WHERE purpose IN ('rental', 'fee') AND status = 'confirmed'
            ")->fetchColumn();

            $depositsHeld = (float)$pdo->query("
                SELECT COALESCE(SUM(deposit_total), 0) FROM bookings
                WHERE deposit_status = 'held' AND deposit_type = 'cash'
            ")->fetchColumn();

            $chargesBreakdown = $pdo->query("
                SELECT charge_type, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
                FROM charges
                GROUP BY charge_type
            ")->fetchAll();

            $feedbackList = $pdo->query("
                SELECT f.*, " . nameSql('u') . " AS customer_name, b.booking_no
                FROM feedback f
                JOIN users u ON u.id = f.customer_id
                JOIN bookings b ON b.id = f.booking_id
                ORDER BY f.id DESC LIMIT 10
            ")->fetchAll();

            jsonResponse([
                'stats' => [
                    'pickups_today' => $pickupsToday,
                    'active_rentals' => $activeRentals,
                    'overdue_count' => $overdueCount,
                    'available_helmets' => $availHelmets,
                    'sanitizing_helmets' => $sanitizingHelmets,
                    'sales_today' => $salesToday,
                    'deposits_held' => $depositsHeld
                ],
                'charges_breakdown' => $chargesBreakdown,
                'feedback' => $feedbackList
            ]);
            break;
        }

        default:
            jsonResponse([
                'name' => 'HelmetHub PHP REST API',
                'status' => 'running',
                'database' => $pdo->getAttribute(PDO::ATTR_DRIVER_NAME),
                'schema' => 'rental_helmet',
                'endpoints' => ['catalog', 'login', 'logout', 'me', 'register', 'bookings', 'booking', 'create_booking', 'pickup_booking', 'return_booking', 'units', 'dashboard_stats']
            ]);
    }
} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    // Full details go to the PHP server log (terminal); the browser only gets a safe message
    error_log('[HelmetHub API] ' . $action . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    jsonResponse(['error' => 'Something went wrong on the server. Please try again.'], 500);
}
