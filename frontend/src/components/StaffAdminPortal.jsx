import PasswordInput from './PasswordInput';
import LegalModal from './LegalModal';
import { PHONE_HINT, cleanPhone, phoneProblem, passwordProblem, cleanName } from '../validators';
import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard, CalendarCheck, LogOut, LogIn, ShieldCheck, Package,
  DollarSign, Users, Settings, BarChart3, Search, QrCode, CheckCircle2,
  AlertTriangle, Printer, Sparkles, RefreshCw, Plus, Camera, Check, Lock, Eye, UserCog, KeyRound, MessageSquare,
  UserX, UserCheck, History, X, ArrowLeft, Trash2
} from 'lucide-react';

// Active / Deactivated pill with who, when and why (from users.account_status + status_* columns)
function AccountStatusCell({ person }) {
  const active = Number(person.is_active) === 1;
  return (
    <div>
      {active ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700">
          <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> Deactivated
        </span>
      )}
      {person.status_changed_at && (
        <div className="mt-1 max-w-[220px] text-[11px] leading-snug text-gray-500">
          {active ? 'Reactivated' : 'Deactivated'} {formatDateTime(person.status_changed_at).split(',')[0]}
          {person.status_changed_by_name ? ` by ${person.status_changed_by_name}` : ''}
          {!active && person.status_reason ? <span className="block italic">"{person.status_reason}"</span> : null}
        </div>
      )}
    </div>
  );
}
import { apiRequest } from '../api';
import { QRCodeSVG, StatusBadge, formatPHP, formatDateTime } from './QRCodeSVG';

export default function StaffAdminPortal({ user, onNotify }) {
  const [section, setSection] = useState('dashboard'); // 'dashboard'|'bookings'|'pickup'|'return'|'helmets'|'extras'|'pricing'|'staff'|'settings'|'reports'
  const [bookings, setBookings] = useState([]); // filtered list (Bookings page search / status chips)
  const [allBookings, setAllBookings] = useState([]); // every booking (dashboard, pick-up, return, reports)
  const [units, setUnits] = useState([]);
  const [catalog, setCatalog] = useState({ helmet_types: [], extras: [], damage_types: [], settings: {} });
  const [statsData, setStatsData] = useState({ stats: {}, charges_breakdown: [], feedback: [] });
  const [staffList, setStaffList] = useState([]);
  const [searchCode, setSearchCode] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Selected booking for Pick-up or Return screen
  const [selectedBooking, setSelectedBooking] = useState(null);

  // Pick-up form state (5-step checklist from PDF page 11)
  const [puDepositType, setPuDepositType] = useState('cash');
  const [puIdType, setPuIdType] = useState('PhilSys National ID');
  const [puIdLast4, setPuIdLast4] = useState('');
  const [puAssignments, setPuAssignments] = useState({}); // { [booking_helmet_id]: { helmet_unit_id, notes } }
  const [puExtrasChecked, setPuExtrasChecked] = useState(true);
  const [scanningForHelmetId, setScanningForHelmetId] = useState(null);

  // Return & Fee Calculator state (PDF page 11 Screen 7)
  const [retMinutesOverride, setRetMinutesOverride] = useState(0);
  const [retUseCustomLate, setRetUseCustomLate] = useState(false);
  const [retHelmetConds, setRetHelmetConds] = useState({}); // { [booking_helmet_id]: 'ok'|'scratch'|'broken_visor'|'lost' }
  const [retExtraLost, setRetExtraLost] = useState({}); // { [booking_extra_id]: qty }

  // Inventory filters & New Unit modal
  const [unitFilterType, setUnitFilterType] = useState('');
  const [unitFilterSize, setUnitFilterSize] = useState('');
  const [unitFilterStatus, setUnitFilterStatus] = useState('');
  const [unitShowCount, setUnitShowCount] = useState(50); // render 50 rows at a time
  const [newUnitCode, setNewUnitCode] = useState('');
  const [newUnitType, setNewUnitType] = useState(1);
  const [newUnitBrand, setNewUnitBrand] = useState('LS2');
  const [newUnitSize, setNewUnitSize] = useState('M');
  const [newUnitColor, setNewUnitColor] = useState('Matte Black');
  const [printLabelUnit, setPrintLabelUnit] = useState(null);

  // Admin forms
  const [editHelmetTypes, setEditHelmetTypes] = useState([]);
  const [editDamageTypes, setEditDamageTypes] = useState([]);
  const [editSettings, setEditSettings] = useState({});
  const [reportRange, setReportRange] = useState('all'); // today | week | month | all
  // Customers page (find a customer, give a password reset code after checking their ID)
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [resetResult, setResetResult] = useState(null); // { name, code, expires_at }
  // Feedback page: staff + owner read and reply; staff can hide spam
  const [feedbackList, setFeedbackList] = useState([]);
  const [feedbackFilter, setFeedbackFilter] = useState('all'); // all | unreplied | replied | hidden
  const [replyDrafts, setReplyDrafts] = useState({}); // { [feedback_id]: text }
  const [editingReply, setEditingReply] = useState(null);
  const [newStaff, setNewStaff] = useState({ full_name: '', email: '', phone: '', password: '' });
  // Owner: deactivate / reactivate an account (pop-up asks for the reason)
  const [statusTarget, setStatusTarget] = useState(null); // { person, kind: 'customer' | 'staff' }
  const [statusReason, setStatusReason] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusHistory, setStatusHistory] = useState(null); // { person, rows }
  const [customerStatusFilter, setCustomerStatusFilter] = useState('all'); // all | active | deactivated
  // Owner: delete an account for good (pop-up shows what goes with it, asks to type the email)
  const [deleteTarget, setDeleteTarget] = useState(null); // { person, kind, preview }
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deletedLog, setDeletedLog] = useState(null); // rows of deleted_accounts
  const [showPolicy, setShowPolicy] = useState(false); // Account Policy pop-up
  const policyLink = (section) => (
    <button type="button" onClick={() => setShowPolicy(true)} className="font-bold text-[#FF6B00] underline">
      Account Policy {section}
    </button>
  );

  // Owner (admin) = sees every record; manages accounts (add staff, deactivate / reactivate customers and staff).
  // Staff = does the shop work (bookings, pick-up, returns, helmets, prices, settings).
  const isOwner = user?.role === 'admin';
  const canEdit = user?.role === 'staff';
  const canEditPrices = isOwner; // only the Owner changes prices and fees; Staff can only view them

  const loadAll = async () => {
    try {
      const filtered = Boolean(searchCode || statusFilter);
      const [aData, uData, cData, sData, fData] = await Promise.all([
        apiRequest('bookings'),
        apiRequest('units'),
        apiRequest('catalog'),
        apiRequest('dashboard_stats'),
        filtered ? apiRequest('bookings', { params: { search: searchCode, status: statusFilter } }) : null,
      ]);
      setAllBookings(aData.bookings || []);
      setBookings((filtered ? fData.bookings : aData.bookings) || []);
      setUnits(uData.units || []);
      setCatalog(cData);
      setEditHelmetTypes(cData.helmet_types || []);
      setEditDamageTypes(cData.damage_types || []);
      setEditSettings(cData.settings || {});
      setStatsData(sData);

      const stData = await apiRequest('staff_manage');
      setStaffList(stData.staff || []);
      const cuData = await apiRequest('customers');
      setCustomers(cuData.customers || []);
      const fbData = await apiRequest('feedback_manage');
      setFeedbackList(fbData.feedback || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadAll();
  }, [user, searchCode, statusFilter]);

  // Select a booking and initialize Pick-up or Return form state
  const openBookingForPickup = (b) => {
    setSelectedBooking(b);
    setPuDepositType(b.deposit_type || 'cash');
    setPuIdType(b.id_type || 'PhilSys National ID');
    setPuIdLast4(b.id_last4 || '');

    // Auto-pair available units per requested helmet type & size
    const usedUnitIds = new Set();
    const initAssign = {};
    (b.helmets || []).forEach((bh) => {
      const candidate = units.find(
        (u) =>
          Number(u.helmet_type_id) === Number(bh.helmet_type_id) &&
          u.size === bh.size &&
          u.status === 'available' &&
          !usedUnitIds.has(u.id)
      );
      if (candidate) usedUnitIds.add(candidate.id);
      initAssign[bh.id] = {
        helmet_unit_id: bh.helmet_unit_id || candidate?.id || '',
        notes: 'No damage (clean visor & shell)',
      };
    });
    setPuAssignments(initAssign);
    setSection('pickup');
  };

  const openBookingForReturn = (b) => {
    setSelectedBooking(b);
    const conds = {};
    (b.helmets || []).forEach((bh) => {
      conds[bh.id] = 'ok';
    });
    setRetHelmetConds(conds);
    setRetExtraLost({});
    setRetUseCustomLate(false);
    // minutes late measured from the booking's due time (= the longest helmet's due time)
    const longest = (b.helmets || []).find((h) => Number(h.hours) === Number(b.hours));
    setRetMinutesOverride(longest?.minutes_late ?? b.computed?.minutes_late ?? 0);
    setSection('return');
  };

  // Scan / Quick Search handler
  const handleQuickLookup = async (e) => {
    e.preventDefault();
    if (!searchCode.trim()) return;
    try {
      const res = await apiRequest('booking', { params: { code: searchCode.trim() } });
      const b = res.booking;
      if (isOwner) {
        // Owner only looks: show the booking in the list instead of opening Pick-up / Return
        setSelectedBooking(b);
        setSection('bookings');
      } else if (['pending', 'confirmed'].includes(b.status)) {
        openBookingForPickup(b);
      } else if (['active', 'overdue'].includes(b.status)) {
        openBookingForReturn(b);
      } else {
        setSelectedBooking(b);
        setSection('bookings');
      }
      onNotify(`Loaded booking ${b.booking_no} (${b.customer_name})`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Confirm / Verify GCash
  const handleConfirmBooking = async (b) => {
    try {
      const res = await apiRequest('confirm_booking', {
        method: 'POST',
        body: { booking_id: b.id, staff_id: user.id, verify_gcash: true },
      });
      loadAll();
      if (selectedBooking?.id === b.id) setSelectedBooking(res.booking);
      onNotify(`Booking ${b.booking_no} confirmed & GCash verified!`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Mark No-show (30 mins after pick-up time)
  const handleMarkNoShow = async (b) => {
    try {
      await apiRequest('cancel_booking', {
        method: 'POST',
        body: {
          booking_id: b.id,
          user_id: user.id,
          is_no_show: true,
          cancel_reason: 'Marked No-Show by staff (30+ mins past pick-up time)',
        },
      });
      loadAll();
      onNotify(`Booking ${b.booking_no} marked as No-Show.`, 'info');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Complete Staff Pick-up (Start Rental)
  const handleStartRental = async () => {
    if (!selectedBooking) return;
    try {
      const assignmentsPayload = Object.entries(puAssignments).map(([bhId, val]) => ({
        booking_helmet_id: Number(bhId),
        helmet_unit_id: Number(val.helmet_unit_id),
        notes: val.notes,
      }));
      const res = await apiRequest('pickup_booking', {
        method: 'POST',
        body: {
          booking_id: selectedBooking.id,
          staff_id: user.id,
          deposit_type: puDepositType,
          id_type: puDepositType === 'id' ? puIdType : null,
          id_last4: puDepositType === 'id' ? puIdLast4 : null,
          assignments: assignmentsPayload,
        },
      });
      setSelectedBooking(res.booking);
      await loadAll();
      onNotify(`Rental started for ${res.booking.booking_no}! Status is now ACTIVE.`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Complete Staff Return & Inspection + Deposit Settlement
  const handleCompleteReturn = async () => {
    if (!selectedBooking) return;
    try {
      // Return time = now (the server records the real time)
      let returnedAtStr = null;
      if (retUseCustomLate) {
        const dueMs = new Date(selectedBooking.due_at.replace(' ', 'T')).getTime();
        const simDate = new Date(dueMs + Number(retMinutesOverride) * 60 * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        returnedAtStr = `${simDate.getFullYear()}-${pad(simDate.getMonth() + 1)}-${pad(simDate.getDate())} ${pad(
          simDate.getHours()
        )}:${pad(simDate.getMinutes())}:00`;
      }

      const helmetResults = (selectedBooking.helmets || []).map((bh) => ({
        booking_helmet_id: bh.id,
        condition: retHelmetConds[bh.id] || 'ok',
      }));

      const extraReturns = (selectedBooking.extras || []).map((be) => ({
        booking_extra_id: be.id,
        lost_or_damaged_qty: Number(retExtraLost[be.id] || 0),
      }));

      const res = await apiRequest('return_booking', {
        method: 'POST',
        body: {
          booking_id: selectedBooking.id,
          staff_id: user.id,
          returned_at: returnedAtStr,
          helmet_results: helmetResults,
          extra_returns: extraReturns,
        },
      });
      setSelectedBooking(res.booking);
      await loadAll();
      onNotify(
        `Return completed for ${res.booking.booking_no}! Deposit settled & helmets sent to Sanitizing.`,
        'success'
      );
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Update helmet unit status (Mark Sanitized -> Available, Maintenance, etc.)
  const handleUnitStatus = async (unitId, newStatus) => {
    try {
      await apiRequest('units', {
        method: 'POST',
        body: { sub_action: 'update_status', unit_id: unitId, status: newStatus },
      });
      await loadAll();
      onNotify(`Helmet unit marked as ${newStatus.toUpperCase()}!`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleAddHelmetUnit = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('units', {
        method: 'POST',
        body: {
          sub_action: 'create',
          code: newUnitCode,
          helmet_type_id: Number(newUnitType),
          brand: newUnitBrand,
          size: newUnitSize,
          color: newUnitColor,
        },
      });
      setNewUnitCode('');
      await loadAll();
      onNotify(`Added new helmet unit ${newUnitCode}!`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Live Return Fee Calculator values (matches PDF Page 3 & Page 11 Screen 7)
  const computeLiveReturnCalc = () => {
    if (!selectedBooking) return null;
    const grace = Number(catalog.settings?.grace_minutes || 15);
    const lateRate = Number(catalog.settings?.late_fee_per_hour || 50);
    // Each helmet can have its own hours, so each one has its own due time.
    // A helmet with fewer hours is due (booking hours - its hours) earlier, so it is that much more late.
    const helmetsArr = selectedBooking.helmets || [];
    const helmetCount = helmetsArr.length;
    const bookingHours = Number(selectedBooking.hours || 0);
    const perHelmetLate = helmetsArr.map((bh) => {
      const mins = retUseCustomLate
        ? Math.max(0, Number(retMinutesOverride) + (bookingHours - Number(bh.hours || bookingHours)) * 60)
        : Number(bh.minutes_late ?? selectedBooking.computed?.minutes_late ?? 0);
      let hrs = mins <= grace ? 0 : Math.ceil(mins / 60);
      // Same cap as the server: late fee never above this helmet's lost-helmet fee
      const lostFee = Number(bh.lost_fee || 0);
      const capped = lateRate > 0 && lostFee > 0 && hrs > Math.floor(lostFee / lateRate);
      if (capped) hrs = Math.floor(lostFee / lateRate);
      return { bh, mins, hrs, capped };
    });
    const minsLate = perHelmetLate.reduce((m, x) => Math.max(m, x.mins), 0);
    const lateHours = perHelmetLate.reduce((m, x) => Math.max(m, x.hrs), 0);
    const totalLateHours = perHelmetLate.reduce((s, x) => s + x.hrs, 0);
    const lateFeeTotal = totalLateHours * lateRate;

    let damageFeeTotal = 0;
    let lostHelmetTotal = 0;
    const itemLines = [];

    const lateHelmets = perHelmetLate.filter((x) => x.hrs > 0);
    const allSameLate = lateHelmets.length === helmetCount && lateHelmets.every((x) => x.hrs === lateHelmets[0]?.hrs);
    if (lateFeeTotal > 0 && allSameLate) {
      itemLines.push({
        label: `Late fee (${helmetCount} helmet${helmetCount > 1 ? 's' : ''} × ${lateHours} hr × PHP ${lateRate})`,
        amount: lateFeeTotal,
      });
    } else {
      lateHelmets.forEach(({ bh, mins, hrs, capped }) => {
        itemLines.push({
          label: `Late fee ${bh.type_name} (${bh.unit_code || bh.size}, ${bh.hours} hr rental): ${mins} min → ${hrs} hr × PHP ${lateRate}${capped ? ' (capped at lost-helmet fee)' : ''}`,
          amount: hrs * lateRate,
        });
      });
    }

    (selectedBooking.helmets || []).forEach((bh) => {
      const c = retHelmetConds[bh.id] || 'ok';
      if (c === 'scratch') {
        damageFeeTotal += 50;
        itemLines.push({ label: `Scratch on ${bh.type_name} (${bh.unit_code || bh.size})`, amount: 50 });
      } else if (c === 'broken_visor') {
        damageFeeTotal += 200;
        itemLines.push({ label: `Broken visor on ${bh.type_name} (${bh.unit_code || bh.size})`, amount: 200 });
      } else if (c === 'lost') {
        const lf = Number(bh.lost_fee || bh.deposit_amount || 1000);
        lostHelmetTotal += lf;
        itemLines.push({ label: `Lost ${bh.type_name} (${bh.unit_code || bh.size})`, amount: lf });
      }
    });

    let extraFeesTotal = 0;
    (selectedBooking.extras || []).forEach((be) => {
      if (Number(be.is_returnable) === 1) {
        const lQty = Number(retExtraLost[be.id] || 0);
        if (lQty > 0) {
          const fee = lQty * Number(be.lost_damage_fee || 100);
          extraFeesTotal += fee;
          itemLines.push({ label: `Lost/damaged ${be.extra_name} (×${lQty})`, amount: fee });
        }
      }
    });

    const totalCharges = lateFeeTotal + damageFeeTotal + lostHelmetTotal + extraFeesTotal;
    const cashDeposit = selectedBooking.deposit_type === 'cash' ? Number(selectedBooking.deposit_total || 0) : 0;
    const depositRefund = Math.max(0, cashDeposit - totalCharges);
    const balanceToPay = Math.max(0, totalCharges - cashDeposit);

    return {
      minsLate,
      lateHours,
      helmetCount,
      lateFeeTotal,
      damageFeeTotal,
      lostHelmetTotal,
      extraFeesTotal,
      totalCharges,
      cashDeposit,
      depositRefund,
      balanceToPay,
      itemLines,
    };
  };

  const liveCalc = computeLiveReturnCalc();

  // Use ALL bookings here, so a filter on the Bookings page never empties the dashboard
  const upcomingPickups = allBookings.filter((b) => ['pending', 'confirmed'].includes(b.status));
  const activeList = allBookings.filter((b) => b.status === 'active');
  const overdueList = allBookings.filter((b) => b.status === 'overdue');
  const returnable = allBookings.filter((b) => ['active', 'overdue'].includes(b.status));

  // ---- Report numbers (computed from every booking) ----
  const money = (b) => Number(b.rental_total || 0) + Number(b.extras_total || 0) + Number(b.fees_total || 0);
  const makeReport = (list) => {
    const paid = list.filter((b) => !['cancelled', 'no_show', 'pending'].includes(b.status));
    return {
      revenue: paid.reduce((s, b) => s + money(b), 0),
      rentalRevenue: paid.reduce((s, b) => s + Number(b.rental_total || 0), 0),
      extrasRevenue: paid.reduce((s, b) => s + Number(b.extras_total || 0), 0),
      feesRevenue: paid.reduce((s, b) => s + Number(b.fees_total || 0), 0),
      completed: list.filter((b) => b.status === 'completed').length,
      byStatus: ['pending', 'confirmed', 'active', 'overdue', 'completed', 'cancelled', 'no_show'].map((st) => ({
        status: st,
        count: list.filter((b) => b.status === st).length,
      })),
      byType: (catalog.helmet_types || []).map((ht) => {
        const lines = paid.flatMap((b) => (b.helmets || []).filter((h) => Number(h.helmet_type_id) === Number(ht.id)));
        return {
          name: ht.name,
          rentals: lines.length,
          hours: lines.reduce((s, h) => s + Number(h.hours || 0), 0),
          revenue: lines.reduce((s, h) => s + Number(h.line_total || 0), 0),
        };
      }),
      bySize: ['S', 'M', 'L', 'XL'].map((sz) => ({
        size: sz,
        count: paid.reduce((s, b) => s + (b.helmets || []).filter((h) => h.size === sz).length, 0),
      })),
    };
  };
  const report = makeReport(allBookings); // dashboard: all time

  // Reports page: date range (by pick-up date) + CSV export for Excel
  const inRange = (b) => {
    if (reportRange === 'all') return true;
    const d = new Date(String(b.pickup_at).replace(' ', 'T'));
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (reportRange === 'week') start.setDate(start.getDate() - 6);
    if (reportRange === 'month') start.setDate(1);
    return d >= start;
  };
  const reportList = allBookings.filter(inRange);
  const rReport = makeReport(reportList);
  const exportCsv = () => {
    const cols = ['booking_no', 'customer_name', 'status', 'pickup_at', 'due_at', 'returned_at', 'payment_method',
      'rental_total', 'extras_total', 'fees_total', 'deposit_type', 'deposit_total', 'deposit_refund'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [cols.join(','), ...reportList.map((b) => cols.map((c) => q(b[c])).join(','))];
    const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `helmethub-bookings-${reportRange}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const recentBookings = [...allBookings].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 6);

  // Clickable booking cards for the Pick-up and Return screens (fills the empty screen)
  const BookingPickList = ({ list, onPick, emptyText, actionLabel }) =>
    list.length === 0 ? (
      <div className="bg-white rounded-card p-10 text-center border border-dashed border-gray-300">
        <p className="text-gray-500 text-sm">{emptyText}</p>
      </div>
    ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {list.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onPick(b)}
            className="text-left bg-white rounded-card border border-gray-200 p-4 shadow-sm hover:border-[#FF6B00] hover:shadow-md transition space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-heading font-extrabold text-lg text-[#1F2328]">{b.booking_no}</span>
              <StatusBadge status={b.status} />
            </div>
            <div className="text-sm font-semibold text-gray-800">{b.customer_name}</div>
            <div className="text-xs text-gray-500">
              Pick-up {formatDateTime(b.pickup_at)} · Due {formatDateTime(b.due_at)}
            </div>
            <div className="text-xs text-gray-700">
              {(b.helmets || []).map((h) => `${h.type_name} ${h.size} (${h.hours}h)`).join(', ')}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-gray-100">
              <span className="text-xs font-bold text-[#FF6B00]">
                {formatPHP(Number(b.rental_total) + Number(b.extras_total))}
              </span>
              <span className="text-xs font-bold text-[#1F2328]">{actionLabel} →</span>
            </div>
          </button>
        ))}
      </div>
    );

  const unrepliedCount = feedbackList.filter((f) => !f.reply && Number(f.is_hidden) === 0).length;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'bookings', label: 'Bookings', icon: CalendarCheck },
    { id: 'pickup', label: 'Pick-up (Check Out)', icon: LogOut, staffWork: true },
    { id: 'return', label: 'Return & Fees', icon: LogIn, staffWork: true },
    { id: 'helmets', label: 'Helmets & QR', icon: ShieldCheck },
    { id: 'extras', label: 'Extras Stock', icon: Package },
    { id: 'pricing', label: 'Fees & Prices', icon: DollarSign },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'feedback', label: 'Feedback', icon: MessageSquare },
    { id: 'staff', label: 'Staff Accounts', icon: UserCog },
    { id: 'settings', label: 'Shop Settings', icon: Settings },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
  ].filter((item) => !(isOwner && item.staffWork)); // the owner has no counter work to do

  const saveAccountStatus = async (e) => {
    e.preventDefault();
    if (!statusTarget) return;
    const { person } = statusTarget;
    const activate = Number(person.is_active) !== 1;
    if (!activate && statusReason.trim().length < 3) return onNotify('Give a short reason for deactivating this account.', 'error');
    setStatusBusy(true);
    try {
      await apiRequest('account_status', {
        method: 'POST',
        body: { user_id: person.id, active: activate, reason: statusReason.trim() },
      });
      onNotify(`${person.full_name} was ${activate ? 'reactivated and can sign in again' : 'deactivated and can no longer sign in'}.`, 'success');
      setStatusTarget(null);
      setStatusReason('');
      loadAll();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setStatusBusy(false);
    }
  };
  const openStatusHistory = async (person) => {
    try {
      const r = await apiRequest('account_status_history', { params: { user_id: person.id } });
      setStatusHistory({ person, rows: r.history || [] });
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };
  const openDelete = async (person, kind) => {
    try {
      const preview = await apiRequest('account_delete_preview', { params: { user_id: person.id } });
      setDeleteEmail('');
      setDeleteReason('');
      setDeleteTarget({ person, kind, preview });
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };
  const confirmDelete = async (e) => {
    e.preventDefault();
    if (!deleteTarget) return;
    const { person } = deleteTarget;
    setDeleteBusy(true);
    try {
      await apiRequest('account_delete', {
        method: 'POST',
        body: { user_id: person.id, confirm_email: deleteEmail, reason: deleteReason.trim() },
      });
      onNotify(`${person.full_name}'s account was deleted.`, 'success');
      setDeleteTarget(null);
      loadAll();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setDeleteBusy(false);
    }
  };
  const openDeletedLog = async () => {
    try {
      const r = await apiRequest('deleted_accounts');
      setDeletedLog(r.deleted || []);
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };
  const accountActions = (person, kind) => (
    <div className="flex flex-nowrap justify-end gap-2 whitespace-nowrap">
      <button
        type="button"
        onClick={() => openStatusHistory(person)}
        title="Status history"
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-bold text-gray-600 hover:border-[#FF6B00] hover:text-[#FF6B00]"
      >
        <History className="w-3.5 h-3.5" /> History
      </button>
      {isOwner &&
        (Number(person.is_active) === 1 ? (
          <button
            type="button"
            onClick={() => { setStatusReason(''); setStatusTarget({ person, kind }); }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100"
          >
            <UserX className="w-3.5 h-3.5" /> Deactivate
          </button>
        ) : (
          <button
            type="button"
            onClick={() => { setStatusReason(''); setStatusTarget({ person, kind }); }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
          >
            <UserCheck className="w-3.5 h-3.5" /> Reactivate
          </button>
        ))}
      {isOwner && (
        <button
          type="button"
          onClick={() => openDelete(person, kind)}
          title="Delete account for good"
          aria-label={`Delete ${person.full_name}`}
          className="inline-flex items-center px-2 py-1.5 rounded-lg border border-gray-300 text-gray-500 hover:border-red-400 hover:bg-red-50 hover:text-red-700"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col md:flex-row">
      {statusTarget && (() => {
        const p = statusTarget.person;
        const activate = Number(p.is_active) !== 1;
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => !statusBusy && setStatusTarget(null)}>
            <form onSubmit={saveAccountStatus} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${activate ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
                  {activate ? <UserCheck className="w-5 h-5" /> : <UserX className="w-5 h-5" />}
                </div>
                <button type="button" onClick={() => setStatusTarget(null)} className="text-gray-400 hover:text-gray-700" aria-label="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <h3 className="mt-4 font-heading text-xl font-extrabold text-[#1F2328]">
                {activate ? 'Reactivate' : 'Deactivate'} {statusTarget.kind === 'staff' ? 'staff' : 'customer'} account?
              </h3>
              <p className="mt-1 text-sm text-gray-600">
                <b>{p.full_name}</b> · {p.email}
              </p>
              <p className="mt-3 rounded-xl bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">
                {activate
                  ? 'They can sign in again with their old password. Their bookings and feedback were kept.'
                  : 'They are signed out right away and cannot sign in until you reactivate them. Their bookings, payments and feedback are kept.'}{' '}
                See {policyLink('§3')} for valid reasons.
              </p>
              <label className="mt-4 block text-xs font-bold uppercase text-gray-500">
                Reason {activate ? '(optional)' : '(required)'}
              </label>
              <textarea
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value.slice(0, 255))}
                rows={3}
                autoFocus
                required={!activate}
                minLength={activate ? 0 : 3}
                placeholder={activate ? 'e.g. Settled the unpaid late fee' : 'e.g. Did not return helmet HH-U012 / repeated no-shows'}
                className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-[#FF6B00]"
              />
              <div className="mt-1 text-right text-[11px] text-gray-400">{statusReason.length}/255</div>
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setStatusTarget(null)} className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-bold">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={statusBusy}
                  className={`rounded-xl px-4 py-2 text-sm font-bold text-white disabled:opacity-60 ${activate ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'}`}
                >
                  {statusBusy ? 'Saving…' : activate ? 'Reactivate account' : 'Deactivate account'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
      {showPolicy && (
        <div className="relative z-[70]">
          <LegalModal doc="account" settings={catalog.settings || {}} onClose={() => setShowPolicy(false)} />
        </div>
      )}
      {deleteTarget && (() => {
        const { person: p, kind, preview: pv } = deleteTarget;
        const blocked = pv.open_bookings > 0;
        const matches = deleteEmail.trim().toLowerCase() === String(p.email).toLowerCase();
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => !deleteBusy && setDeleteTarget(null)}>
            <form onSubmit={confirmDelete} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600">
                  <Trash2 className="w-5 h-5" />
                </div>
                <button type="button" onClick={() => setDeleteTarget(null)} className="text-gray-400 hover:text-gray-700" aria-label="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <h3 className="mt-4 font-heading text-xl font-extrabold text-[#1F2328]">Delete this {kind === 'staff' ? 'staff' : 'customer'} account for good?</h3>
              <p className="mt-1 text-sm text-gray-600">
                <b>{p.full_name}</b> · {p.email}
              </p>

              {blocked ? (
                <p className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  This customer has {pv.open_bookings} booking{pv.open_bookings > 1 ? 's' : ''} that {pv.open_bookings > 1 ? 'are' : 'is'} not finished yet.
                  Finish or cancel {pv.open_bookings > 1 ? 'them' : 'it'} first, or deactivate the account instead.
                </p>
              ) : (
                <>
                  <div className="mt-4 rounded-xl bg-gray-50 p-3 text-xs leading-relaxed text-gray-700">
                    {kind === 'staff' ? (
                      <>
                        The account is removed from the database. The <b>{pv.handled}</b> booking{pv.handled === 1 ? '' : 's'} this staff member handled
                        stay in the records, with "handled by" left empty.
                      </>
                    ) : (
                      <>
                        Also deleted: <b>{pv.bookings}</b> booking{pv.bookings === 1 ? '' : 's'}, <b>{pv.payments}</b> payment{pv.payments === 1 ? '' : 's'}
                        {pv.paid_total > 0 ? <> (<b>PHP {Number(pv.paid_total).toLocaleString()}</b> leaves the sales reports)</> : null}
                        {' '}and <b>{pv.feedback}</b> review{pv.feedback === 1 ? '' : 's'}.
                      </>
                    )}
                    <span className="mt-2 block text-gray-500">
                      This cannot be undone. To keep the history, deactivate the account instead. See {policyLink('§4')}.
                    </span>
                  </div>
                  <label className="mt-4 block text-xs font-bold uppercase text-gray-500">Reason (optional)</label>
                  <input
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value.slice(0, 255))}
                    placeholder="e.g. Customer asked to remove their account"
                    className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-red-400"
                  />
                  <label className="mt-3 block text-xs font-bold uppercase text-gray-500">
                    Type <span className="normal-case text-red-600">{p.email}</span> to confirm
                  </label>
                  <input
                    value={deleteEmail}
                    onChange={(e) => setDeleteEmail(e.target.value)}
                    autoFocus
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:border-red-400"
                  />
                </>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-bold">
                  Cancel
                </button>
                {!blocked && (
                  <button
                    type="submit"
                    disabled={deleteBusy || !matches}
                    className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40"
                  >
                    {deleteBusy ? 'Deleting…' : 'Delete account'}
                  </button>
                )}
              </div>
            </form>
          </div>
        );
      })()}
      {deletedLog && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setDeletedLog(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-[#FF6B00]">deleted_accounts table</div>
                <h3 className="font-heading text-xl font-extrabold text-[#1F2328]">Deleted accounts</h3>
              </div>
              <button type="button" onClick={() => setDeletedLog(null)} className="text-gray-400 hover:text-gray-700" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            {deletedLog.length === 0 ? (
              <p className="mt-4 text-sm text-gray-500">No accounts have been deleted.</p>
            ) : (
              <ul className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto">
                {deletedLog.map((d) => (
                  <li key={d.id} className="rounded-xl border border-gray-200 p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-[#1F2328]">{d.full_name}</b>
                      <span className="text-[11px] font-bold uppercase text-gray-500">{d.role} · was id {d.user_id}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-gray-500">
                      {formatDateTime(d.deleted_at)} · {d.deleted_by_name ? `by ${d.deleted_by_name}` : 'deleted directly in the database'}
                      {Number(d.bookings_deleted) > 0 ? ` · ${d.bookings_deleted} booking(s) removed` : ''}
                    </div>
                    {d.reason && <div className="mt-0.5 text-xs italic text-gray-600">"{d.reason}"</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      {statusHistory && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setStatusHistory(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-[#FF6B00]">Account status history</div>
                <h3 className="font-heading text-xl font-extrabold text-[#1F2328]">{statusHistory.person.full_name}</h3>
              </div>
              <button type="button" onClick={() => setStatusHistory(null)} className="text-gray-400 hover:text-gray-700" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            {statusHistory.rows.length === 0 ? (
              <p className="mt-4 text-sm text-gray-500">Never deactivated. Active since {formatDateTime(statusHistory.person.created_at).split(',')[0]}.</p>
            ) : (
              <ol className="mt-4 space-y-3">
                {statusHistory.rows.map((h) => (
                  <li key={h.id} className="flex gap-3">
                    <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${h.action === 'deactivated' ? 'bg-red-500' : 'bg-emerald-500'}`} />
                    <div className="text-sm">
                      <div className="font-bold capitalize text-[#1F2328]">{h.action}</div>
                      <div className="text-xs text-gray-500">
                        {formatDateTime(h.changed_at)}{h.changed_by_name ? ` · by ${h.changed_by_name}` : ''}
                      </div>
                      {h.reason && <div className="mt-0.5 text-xs italic text-gray-600">"{h.reason}"</div>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
      {/* Left Sidebar (Desktop 1440x900 layout from Figma Prompt 5) */}
      <aside className="hh-sidebar w-full md:w-64 bg-[#1F2328] text-white shrink-0 no-print">
        <div className="p-4 border-b border-gray-800 flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wider text-gray-400 font-semibold">Shop Console</div>
            <div className="font-heading font-bold text-sm text-white flex items-center gap-1.5 mt-0.5">
              {user?.full_name}
              <span className="bg-[#FF6B00] text-white text-[10px] px-2 py-0.5 rounded uppercase">
                {isOwner ? 'owner' : user?.role}
              </span>
            </div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex md:flex-col overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  // opening a page from the menu starts on its list, not on a booking left open elsewhere
                  if (item.id !== section) setSelectedBooking(null);
                  setSection(item.id);
                }}
                className={`hh-side-link ${active ? 'is-active' : ''} w-full flex items-center justify-between px-3.5 py-2.5 rounded-card text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
                  active
                    ? 'bg-[#FF6B00] text-white shadow-sm'
                    : 'text-gray-300 hover:bg-gray-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'feedback' && unrepliedCount > 0 && (
                  <span className="ml-2 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{unrepliedCount}</span>
                )}
              </button>
            );
          })}
        </nav>

      </aside>

      {/* Main Content Workspace */}
      <main className="hh-main flex-1 min-w-0 p-4 md:p-6 space-y-6 overflow-y-auto">
        {/* Top Search / QR Scan Bar */}
        <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3 no-print">
          <form onSubmit={handleQuickLookup} className="flex-1 w-full flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={searchCode}
                onChange={(e) => setSearchCode(e.target.value)}
                placeholder="Scan or type booking / helmet QR code (e.g. HH-1042, HH-1040, FF-L-01)..."
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-card text-sm focus:outline-none focus:border-[#FF6B00]"
              />
            </div>
            <button
              type="submit"
              className="bg-[#1F2328] hover:bg-gray-800 text-white font-heading font-bold text-xs px-4 py-2.5 rounded-card flex items-center gap-1.5 shrink-0"
            >
              <QrCode className="w-4 h-4 text-[#FF6B00]" />
              Scan / Open
            </button>
          </form>

        </div>

        {isOwner && (
          <div className="bg-blue-50 border border-blue-200 text-blue-900 rounded-card px-4 py-3 text-sm flex items-center gap-2 no-print">
            <Eye className="w-4 h-4 shrink-0" />
            <span>
              <b>Owner view-only mode.</b> You can see all records: bookings, helmets, sales, prices, staff and reports, add new staff accounts, deactivate or reactivate customer and staff accounts, and change prices and fees (Fees & Prices page and the late fee in Shop Settings).
              Staff handle all the work at the counter.
            </span>
          </div>
        )}

        {/* =============================================================== */}
        {/* 1. STAFF DASHBOARD (Figma Prompt 5) */}
        {/* =============================================================== */}
        {section === 'dashboard' && (
          <div className="space-y-6">
            {/* 5 Stat Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                <div className="text-xs text-gray-500 font-semibold">Pick-ups Today</div>
                <div className="font-heading font-extrabold text-2xl text-[#1F2328] mt-1">
                  {statsData.stats?.pickups_today ?? upcomingPickups.length}
                </div>
                <div className="text-[11px] text-blue-600 mt-1">Pending & Confirmed</div>
              </div>

              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                <div className="text-xs text-gray-500 font-semibold">Active Rentals</div>
                <div className="font-heading font-extrabold text-2xl text-[#2E7D32] mt-1">
                  {statsData.stats?.active_rentals ?? activeList.length}
                </div>
                <div className="text-[11px] text-emerald-600 mt-1">Currently on road</div>
              </div>

              <div className="bg-[#FF6B00] text-white rounded-card p-4 shadow-sm">
                <div className="text-xs uppercase tracking-wider opacity-90 font-semibold">Overdue</div>
                <div className="font-heading font-extrabold text-2xl mt-1">
                  {statsData.stats?.overdue_count ?? overdueList.length}
                </div>
                <div className="text-[11px] opacity-90 mt-1">&gt;15m past due time</div>
              </div>

              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                <div className="text-xs text-gray-500 font-semibold">Available Helmets</div>
                <div className="font-heading font-extrabold text-2xl text-[#1F2328] mt-1">
                  {statsData.stats?.available_helmets ?? 0}
                </div>
                <div className="text-[11px] text-amber-600 mt-1">
                  {statsData.stats?.sanitizing_helmets ?? 0} in Sanitizing
                </div>
              </div>

              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm col-span-2 sm:col-span-1">
                <div className="text-xs text-gray-500 font-semibold">Verified Sales</div>
                <div className="font-heading font-extrabold text-2xl text-[#FF6B00] mt-1">
                  {formatPHP(statsData.stats?.sales_today ?? 0)}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">
                  Deposits held: {formatPHP(statsData.stats?.deposits_held ?? 0)}
                </div>
              </div>
            </div>

            {/* Helmet Availability Strip by Type and Size */}
            <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-heading font-bold text-sm text-[#1F2328]">
                  Live Helmet Availability Strip (by Type & Size)
                </h3>
                <button
                  onClick={() => setSection('helmets')}
                  className="text-xs text-[#FF6B00] font-semibold hover:underline"
                >
                  {canEdit ? 'Manage Inventory & Sanitizing →' : 'View All Helmets →'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {catalog.helmet_types.map((ht) => (
                  <div key={ht.id} className="bg-gray-50 rounded-lg p-3 border border-gray-200">
                    <div className="flex justify-between items-center mb-2">
                      <span className="font-heading font-bold text-sm text-[#1F2328]">{ht.name}</span>
                      <span className="text-xs font-semibold text-[#FF6B00]">{formatPHP(ht.hourly_rate)}/hr</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      {['S', 'M', 'L', 'XL'].map((sz) => {
                        const free = ht.availability?.[sz] ?? 0;
                        return (
                          <div
                            key={sz}
                            className={`rounded py-1 px-1 text-xs border ${
                              free > 0
                                ? 'bg-white border-gray-200 text-[#1F2328]'
                                : 'bg-red-50 border-red-200 text-[#D32F2F]'
                            }`}
                          >
                            <div className="font-bold">{sz}</div>
                            <div className="text-[10px]">{free} free</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 3 Columns of Booking Cards: Upcoming Pick-ups, Active, Overdue */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* Column 1: Upcoming Pick-ups */}
              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                  <h3 className="font-heading font-bold text-sm text-[#1F2328]">
                    Upcoming Pick-ups ({upcomingPickups.length})
                  </h3>
                  <span className="text-[11px] text-blue-600 font-semibold">Verify & Check Out</span>
                </div>

                {upcomingPickups.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">No pending pick-ups.</p>
                ) : (
                  upcomingPickups.map((b) => (
                    <div key={b.id} className="border border-gray-200 rounded-card p-3.5 space-y-2 hover:border-[#FF6B00] transition">
                      <div className="flex items-center justify-between">
                        <span className="font-heading font-extrabold text-base text-[#1F2328]">{b.booking_no}</span>
                        <StatusBadge status={b.status} />
                      </div>
                      <div className="text-xs font-semibold text-gray-800">{b.customer_name}</div>
                      <div className="text-[11px] text-gray-500">
                        Pick-up: {formatDateTime(b.pickup_at)} · {b.hours} hrs
                      </div>
                      <div className="text-xs text-gray-700">
                        {b.helmets?.map((h) => `${h.type_name} (${h.size})`).join(', ')}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                        <span className="font-heading font-bold text-xs text-[#FF6B00]">
                          {formatPHP(Number(b.rental_total) + Number(b.extras_total))} ({b.payment_method.toUpperCase()})
                        </span>
                        {canEdit && (
                        <div className="flex items-center gap-1.5">
                          {b.status === 'pending' && (
                            <button
                              onClick={() => handleConfirmBooking(b)}
                              className="bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold px-2.5 py-1 rounded"
                            >
                              Verify & Confirm
                            </button>
                          )}
                          <button
                            onClick={() => openBookingForPickup(b)}
                            className="bg-[#FF6B00] hover:bg-orange-600 text-white text-[11px] font-bold px-2.5 py-1 rounded"
                          >
                            Pick-up →
                          </button>
                        </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Column 2: Active Rentals */}
              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                  <h3 className="font-heading font-bold text-sm text-[#1F2328]">
                    Active Rentals ({activeList.length})
                  </h3>
                  <span className="text-[11px] text-emerald-600 font-semibold">Out with Customer</span>
                </div>

                {activeList.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">No active rentals right now.</p>
                ) : (
                  activeList.map((b) => (
                    <div key={b.id} className="border border-gray-200 rounded-card p-3.5 space-y-2 hover:border-emerald-500 transition">
                      <div className="flex items-center justify-between">
                        <span className="font-heading font-extrabold text-base text-[#1F2328]">{b.booking_no}</span>
                        <StatusBadge status={b.status} />
                      </div>
                      <div className="text-xs font-semibold text-gray-800">{b.customer_name}</div>
                      <div className="text-[11px] text-emerald-700 font-semibold">
                        Due back: {formatDateTime(b.due_at)}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {b.helmets?.map((h) => (
                          <span
                            key={h.id}
                            className="text-[10px] font-mono bg-gray-900 text-[#FF6B00] px-2 py-0.5 rounded font-bold"
                          >
                            {h.unit_code || `${h.type_name} ${h.size}`}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                        <span className="text-[11px] text-gray-500">
                          Deposit: {b.deposit_type === 'cash' ? formatPHP(b.deposit_total) : `ID (${b.id_last4})`}
                        </span>
                        {canEdit && (
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => openBookingForReturn(b)}
                            className="bg-[#1F2328] hover:bg-gray-800 text-white text-[11px] font-bold px-2.5 py-1 rounded"
                          >
                            Return & Inspect →
                          </button>
                        </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Column 3: Overdue Rentals */}
              <div className="bg-white rounded-card border-2 border-[#FF6B00] p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-orange-100 pb-2">
                  <h3 className="font-heading font-bold text-sm text-[#FF6B00] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Overdue ({overdueList.length})
                  </h3>
                  <span className="text-[11px] text-[#D32F2F] font-semibold">Accruing PHP 50/hr/helmet</span>
                </div>

                {overdueList.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">No overdue rentals.</p>
                ) : (
                  overdueList.map((b) => (
                    <div key={b.id} className="bg-orange-50/60 border border-orange-200 rounded-card p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-heading font-extrabold text-base text-[#1F2328]">{b.booking_no}</span>
                        <StatusBadge status={b.status} />
                      </div>
                      <div className="text-xs font-semibold text-gray-800">
                        {b.customer_name} · {b.customer_phone}
                      </div>
                      <div className="text-[11px] text-[#D32F2F] font-bold">
                        Due: {formatDateTime(b.due_at)} ({b.computed?.minutes_late} mins late · {b.computed?.late_hours} hr charged)
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-orange-200">
                        <span className="text-xs font-bold text-[#D32F2F]">
                          Est. Late Fee: {formatPHP(b.computed?.estimated_late_fee)}
                        </span>
                        {canEdit && (
                        <button
                          onClick={() => openBookingForReturn(b)}
                          className="bg-[#FF6B00] hover:bg-orange-600 text-white text-[11px] font-bold px-3 py-1 rounded"
                        >
                          Process Return →
                        </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Recent bookings + revenue by helmet type (fills the lower dashboard) */}
            <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-5">
              <div className="bg-white rounded-card border border-gray-200 shadow-sm overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                  <h3 className="font-heading font-bold text-sm text-[#1F2328]">Recent Bookings</h3>
                  <button onClick={() => setSection('bookings')} className="text-xs text-[#FF6B00] font-semibold hover:underline">
                    View all bookings →
                  </button>
                </div>
                {recentBookings.length === 0 ? (
                  <p className="text-xs text-gray-400 py-8 text-center">No bookings yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-xs">
                      <thead>
                        <tr className="bg-gray-50 text-gray-500 uppercase font-heading">
                          <th className="py-2 px-4">Booking</th>
                          <th className="py-2 px-4">Customer</th>
                          <th className="py-2 px-4 hidden md:table-cell">Helmets</th>
                          <th className="py-2 px-4">Total</th>
                          <th className="py-2 px-4">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {recentBookings.map((b) => (
                          <tr key={b.id} className="hover:bg-gray-50">
                            <td className="py-2.5 px-4 font-mono font-bold text-[#1F2328]">{b.booking_no}</td>
                            <td className="py-2.5 px-4 font-semibold">{b.customer_name}</td>
                            <td className="py-2.5 px-4 hidden md:table-cell text-gray-600">
                              {(b.helmets || []).map((h) => `${h.type_name} ${h.size} (${h.hours}h)`).join(', ')}
                            </td>
                            <td className="py-2.5 px-4 font-semibold">{formatPHP(money(b))}</td>
                            <td className="py-2.5 px-4"><StatusBadge status={b.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm space-y-3">
                <h3 className="font-heading font-bold text-sm text-[#1F2328]">Rental Revenue by Helmet Type</h3>
                {report.byType.map((t) => {
                  const max = Math.max(1, ...report.byType.map((x) => x.revenue));
                  return (
                    <div key={t.name}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold text-gray-700">{t.name} · {t.rentals} rentals</span>
                        <span className="font-bold text-[#1F2328]">{formatPHP(t.revenue)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full bg-[#FF6B00]" style={{ width: `${(t.revenue / max) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100 text-xs">
                  <div className="bg-gray-50 rounded-lg p-2.5">
                    <div className="text-gray-500">Completed rentals</div>
                    <div className="font-heading font-extrabold text-lg text-[#1F2328]">{report.completed}</div>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2.5">
                    <div className="text-gray-500">Fees collected</div>
                    <div className="font-heading font-extrabold text-lg text-[#D32F2F]">{formatPHP(report.feesRevenue)}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* 2. STAFF PICK-UP SCREEN (5-Step Check-out from Figma Prompt 6) */}
        {/* =============================================================== */}
        {section === 'pickup' && (
          <div className="space-y-6 max-w-6xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">
                  Pick-up (Check Out) Screen
                </h2>
                <p className="text-xs text-gray-500">
                  Verify customer ID or cash deposit, confirm payment, scan each helmet QR to assign unit, and start rental.
                </p>
              </div>
              <div className="flex gap-2">
                {upcomingPickups.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => openBookingForPickup(b)}
                    className={`px-3 py-1.5 rounded-card text-xs font-bold border ${
                      selectedBooking?.id === b.id
                        ? 'bg-[#1F2328] text-white border-[#1F2328]'
                        : 'bg-white text-gray-700 border-gray-300'
                    }`}
                  >
                    {b.booking_no} · {b.customer_name}
                  </button>
                ))}
              </div>
            </div>

            {!selectedBooking ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-500">
                  Choose a booking to check out, or scan the customer's booking QR code in the bar above.
                </p>
                <BookingPickList
                  list={upcomingPickups}
                  onPick={openBookingForPickup}
                  emptyText="No bookings waiting for pick-up right now."
                  actionLabel="Start pick-up"
                />
              </div>
            ) : (
              <div className="bg-white rounded-card border border-gray-200 p-6 shadow-sm space-y-6">
                <button
                  type="button"
                  onClick={() => setSelectedBooking(null)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-xs font-bold text-gray-700 hover:border-[#FF6B00] hover:text-[#FF6B00] no-print"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to all pick-ups
                </button>
                <div className="flex flex-wrap items-center justify-between border-b border-gray-200 pb-4 gap-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-heading font-extrabold text-2xl text-[#1F2328]">
                        Pick-up · {selectedBooking.booking_no} · {selectedBooking.customer_name}
                      </span>
                      <StatusBadge status={selectedBooking.status} />
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                      Phone: {selectedBooking.customer_phone} · Duration: {selectedBooking.hours} hrs · Scheduled:{' '}
                      {formatDateTime(selectedBooking.pickup_at)}
                    </div>
                  </div>
                  <QRCodeSVG value={selectedBooking.booking_no} size={72} />
                </div>

                {/* STEP 1 & 2: Verify Customer ID & Record Deposit */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="bg-gray-50 rounded-card p-4 border border-gray-200 space-y-3">
                    <div className="font-heading font-bold text-sm text-[#1F2328]">
                      Step 1 & 2: Deposit & Customer ID Verification
                    </div>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setPuDepositType('cash')}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold border ${
                          puDepositType === 'cash'
                            ? 'bg-[#1F2328] text-white border-[#1F2328]'
                            : 'bg-white text-gray-700 border-gray-300'
                        }`}
                      >
                        Cash Deposit (
                        {formatPHP(
                          (selectedBooking.helmets || []).reduce((s, h) => s + Number(h.deposit_amount), 0)
                        )}
                        )
                      </button>
                      <button
                        type="button"
                        onClick={() => setPuDepositType('id')}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold border ${
                          puDepositType === 'id'
                            ? 'bg-[#1F2328] text-white border-[#1F2328]'
                            : 'bg-white text-gray-700 border-gray-300'
                        }`}
                      >
                        Hold Valid ID (PHP 0 Cash)
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                          ID Type Checked
                        </label>
                        <select
                          value={puIdType}
                          onChange={(e) => setPuIdType(e.target.value)}
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        >
                          <option>PhilSys National ID</option>
                          <option>LTO Driver&apos;s License</option>
                          <option>Passport</option>
                          <option>UMID / SSS ID</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                          Last 4 Digits
                        </label>
                        <input
                          type="text"
                          maxLength={4}
                          value={puIdLast4}
                          onChange={(e) => setPuIdLast4(e.target.value.replace(/\D/g, ''))}
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* STEP 3: Rental Payment Status */}
                  <div className="bg-gray-50 rounded-card p-4 border border-gray-200 space-y-3">
                    <div className="font-heading font-bold text-sm text-[#1F2328]">
                      Step 3: Rental Payment ({formatPHP(Number(selectedBooking.rental_total) + Number(selectedBooking.extras_total))})
                    </div>
                    {selectedBooking.payment_method === 'gcash' ? (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 space-y-1">
                        <div className="font-bold flex items-center gap-1.5 text-[#2E7D32]">
                          <CheckCircle2 className="w-4 h-4" />
                          GCash Payment ({selectedBooking.payment_status.toUpperCase()})
                        </div>
                        <div>
                          Reference No:{' '}
                          <span className="font-mono font-bold">
                            {selectedBooking.payments?.[0]?.reference_no || 'GC-VERIFIED'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-1">
                        <div className="font-bold">Collect Cash at Pick-up</div>
                        <div>
                          Collect{' '}
                          <strong>
                            {formatPHP(Number(selectedBooking.rental_total) + Number(selectedBooking.extras_total))}
                          </strong>{' '}
                          rental fee in cash now.
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* STEP 4: Assign Physical Helmet Units via QR Scan + Pre-Rental Inspection */}
                <div className="space-y-3">
                  <div className="font-heading font-bold text-sm text-[#1F2328]">
                    Step 4: Assign Physical Helmets (Scan QR Label & Record Pick-up Inspection)
                  </div>
                  <div className="space-y-3">
                    {(selectedBooking.helmets || []).map((bh, idx) => {
                      const matchingUnits = units.filter(
                        (u) =>
                          Number(u.helmet_type_id) === Number(bh.helmet_type_id) &&
                          u.size === bh.size &&
                          (u.status === 'available' || Number(u.id) === Number(bh.helmet_unit_id))
                      );
                      const currentUnitId = puAssignments[bh.id]?.helmet_unit_id || '';
                      const assignedUnitObj = units.find((u) => Number(u.id) === Number(currentUnitId));

                      return (
                        <div
                          key={bh.id}
                          className="border border-gray-200 rounded-card p-4 bg-white flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="bg-[#1F2328] text-white text-xs font-bold px-2 py-0.5 rounded">
                                Helmet #{idx + 1}
                              </span>
                              <span className="font-heading font-bold text-base text-[#1F2328]">
                                {bh.type_name} · Size {bh.size} · {bh.hours} {Number(bh.hours) === 1 ? 'hr' : 'hrs'}
                              </span>
                              <span className="text-xs text-gray-500">
                                (Deposit {formatPHP(bh.deposit_amount)})
                              </span>
                            </div>
                            <label className="flex items-center gap-2 text-xs text-emerald-700 font-semibold pt-1">
                              <input type="checkbox" defaultChecked className="accent-[#2E7D32]" />
                              Condition OK — No damage at pick-up inspection
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                            <select
                              value={currentUnitId}
                              onChange={(e) =>
                                setPuAssignments({
                                  ...puAssignments,
                                  [bh.id]: { ...puAssignments[bh.id], helmet_unit_id: e.target.value },
                                })
                              }
                              className="border border-gray-300 rounded-card px-3 py-2 text-xs font-mono font-bold bg-gray-50"
                            >
                              <option value="">-- Select QR Unit --</option>
                              {matchingUnits.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.code} ({u.brand} · {u.color})
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() => {
                                setScanningForHelmetId(scanningForHelmetId === bh.id ? null : bh.id);
                                if (matchingUnits[0]) {
                                  setPuAssignments({
                                    ...puAssignments,
                                    [bh.id]: { ...puAssignments[bh.id], helmet_unit_id: matchingUnits[0].id },
                                  });
                                  onNotify(`QR Scanned: Assigned unit ${matchingUnits[0].code}`, 'success');
                                }
                              }}
                              className="bg-[#1F2328] hover:bg-gray-800 text-white text-xs font-bold px-3 py-2 rounded-card flex items-center gap-1.5"
                            >
                              <Camera className="w-3.5 h-3.5 text-[#FF6B00]" />
                              Scan QR
                            </button>

                            {assignedUnitObj && (
                              <span className="bg-orange-50 text-[#FF6B00] border border-orange-200 font-mono font-bold text-xs px-2.5 py-1.5 rounded-lg">
                                Assigned: {assignedUnitObj.code}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* STEP 5: Extras Handed Over Checklist & Start Rental Button */}
                <div className="bg-gray-50 rounded-card p-4 border border-gray-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <div className="font-heading font-bold text-sm text-[#1F2328]">
                      Step 5: Extras Handed Over Checklist
                    </div>
                    {selectedBooking.extras?.length === 0 ? (
                      <div className="text-xs text-gray-500">No extras requested on this booking.</div>
                    ) : (
                      <div className="flex flex-wrap gap-3 mt-1.5">
                        {selectedBooking.extras?.map((be) => (
                          <label key={be.id} className="flex items-center gap-1.5 text-xs font-semibold text-gray-800">
                            <input
                              type="checkbox"
                              checked={puExtrasChecked}
                              onChange={(e) => setPuExtrasChecked(e.target.checked)}
                              className="accent-[#FF6B00]"
                            />
                            {be.extra_name} × {be.qty}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  {['pending', 'confirmed'].includes(selectedBooking.status) ? (
                    <button
                      type="button"
                      onClick={handleStartRental}
                      className="w-full sm:w-auto bg-[#FF6B00] hover:bg-orange-600 text-white font-heading font-extrabold px-6 py-3.5 rounded-card text-sm shadow-md transition"
                    >
                      Start Rental (Due {new Date(Date.now() + selectedBooking.hours * 3600000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openBookingForReturn(selectedBooking)}
                      className="w-full sm:w-auto bg-[#2E7D32] hover:bg-emerald-700 text-white font-heading font-bold px-6 py-3 rounded-card text-sm"
                    >
                      Rental Active — Proceed to Return Screen →
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* 3. STAFF RETURN & FEES SCREEN */}
        {/* =============================================================== */}
        {section === 'return' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">
                  Return, Inspection & Fee Calculator
                </h2>
                <p className="text-xs text-gray-500">
                  Inspect returned helmets & returnable extras, compute automatic late/damage/lost fees, settle deposit, and send to Sanitizing.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {bookings
                  .filter((b) => ['active', 'overdue'].includes(b.status))
                  .map((b) => (
                    <button
                      key={b.id}
                      onClick={() => openBookingForReturn(b)}
                      className={`px-3 py-1.5 rounded-card text-xs font-bold border ${
                        selectedBooking?.id === b.id
                          ? 'bg-[#1F2328] text-white border-[#1F2328]'
                          : 'bg-white text-gray-700 border-gray-300'
                      }`}
                    >
                      {b.booking_no} · {b.customer_name}
                    </button>
                  ))}
              </div>
            </div>

            {!selectedBooking ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-500">
                  Choose a rental that is out with a customer to inspect the helmets and settle the deposit.
                </p>
                <BookingPickList
                  list={returnable}
                  onPick={(b) => openBookingForReturn(b)}
                  emptyText="No active or overdue rentals to return right now."
                  actionLabel="Inspect & return"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left 2 Columns: Helmet Inspection & Returnable Extras */}
                <div className="lg:col-span-2 space-y-5">
                  <button
                    type="button"
                    onClick={() => setSelectedBooking(null)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-xs font-bold text-gray-700 hover:border-[#FF6B00] hover:text-[#FF6B00] no-print"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to all returns
                  </button>
                  {/* Return header: booking, due time and late status */}
                  <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-heading font-extrabold text-xl text-[#1F2328]">
                          Return · {selectedBooking.booking_no} ({selectedBooking.customer_name})
                        </span>
                        <div className="text-xs text-gray-500 mt-0.5">
                          Due: {formatDateTime(selectedBooking.due_at)} · Deposit:{' '}
                          {selectedBooking.deposit_type === 'cash'
                            ? `Cash ${formatPHP(selectedBooking.deposit_total)}`
                            : `Held ID (${selectedBooking.id_type} · ${selectedBooking.id_last4})`}
                        </div>
                      </div>

                      {liveCalc?.lateHours > 0 ? (
                        <span className="bg-orange-100 text-[#FF6B00] border border-orange-300 px-3 py-1 rounded-full text-xs font-bold">
                          {liveCalc.minsLate} min late → {liveCalc.lateHours} hr charged
                        </span>
                      ) : (
                        <span className="bg-emerald-100 text-[#2E7D32] border border-emerald-300 px-3 py-1 rounded-full text-xs font-bold">
                          Within 15-min grace period (PHP 0 late fee)
                        </span>
                      )}
                    </div>

                  </div>

                  {/* Inspect Each Helmet: OK / Scratch (PHP 50) / Broken visor (PHP 200) / Lost */}
                  <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-4">
                    <h3 className="font-heading font-bold text-base text-[#1F2328]">
                      1. Helmet Return Inspection
                    </h3>
                    <div className="space-y-3">
                      {(selectedBooking.helmets || []).map((bh) => {
                        const cond = retHelmetConds[bh.id] || 'ok';
                        const options = [
                          { id: 'ok', label: 'OK (No Damage)', fee: 'PHP 0', color: 'bg-[#2E7D32] text-white' },
                          { id: 'scratch', label: 'Scratch', fee: 'PHP 50', color: 'bg-[#F9A825] text-gray-900' },
                          {
                            id: 'broken_visor',
                            label: 'Broken Visor',
                            fee: 'PHP 200',
                            color: 'bg-[#FF6B00] text-white',
                          },
                          {
                            id: 'lost',
                            label: 'Lost Helmet',
                            fee: formatPHP(bh.lost_fee || bh.deposit_amount),
                            color: 'bg-[#D32F2F] text-white',
                          },
                        ];

                        return (
                          <div key={bh.id} className="border border-gray-200 rounded-card p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="font-heading font-bold text-base text-[#1F2328]">
                                  {bh.type_name} (Size {bh.size}) · {bh.hours} {Number(bh.hours) === 1 ? 'hr' : 'hrs'}
                                </span>
                                <span className="ml-2 font-mono text-xs font-bold bg-gray-900 text-[#FF6B00] px-2 py-0.5 rounded">
                                  {bh.unit_code || 'Assigned at Pick-up'}
                                </span>
                                {bh.due_at && (
                                  <span className="ml-2 text-xs text-gray-500">due {formatDateTime(bh.due_at)}</span>
                                )}
                              </div>
                              <span className="text-xs text-gray-500">
                                Lost fee: {formatPHP(bh.lost_fee || bh.deposit_amount)}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {options.map((opt) => {
                                const active = cond === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setRetHelmetConds({ ...retHelmetConds, [bh.id]: opt.id })}
                                    className={`py-2 px-2 rounded-lg text-xs font-bold border transition ${
                                      active
                                        ? `${opt.color} border-transparent shadow-sm`
                                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                    }`}
                                  >
                                    <div>{opt.label}</div>
                                    <div className="text-[10px] opacity-90">{opt.fee}</div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Returnable Extras Checklist */}
                  <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-3">
                    <h3 className="font-heading font-bold text-base text-[#1F2328]">
                      2. Returnable Extras Checklist (Lost / Damaged = PHP 100 each)
                    </h3>
                    {selectedBooking.extras?.length === 0 ? (
                      <p className="text-xs text-gray-500">No extras on this booking.</p>
                    ) : (
                      <div className="divide-y divide-gray-100">
                        {selectedBooking.extras?.map((be) => {
                          const isRet = Number(be.is_returnable) === 1;
                          const lostBroken = Number(retExtraLost[be.id] || 0) > 0;
                          return (
                            <div key={be.id} className="py-2.5 flex items-center justify-between text-sm">
                              <div>
                                <span className="font-semibold text-[#1F2328]">
                                  {be.extra_name} × {be.qty}
                                </span>
                                <span className="text-xs text-gray-500 ml-2">
                                  ({isRet ? 'Must be returned & checked' : 'Kept by customer for hygiene'})
                                </span>
                              </div>
                              {isRet ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRetExtraLost({
                                      ...retExtraLost,
                                      [be.id]: lostBroken ? 0 : be.qty,
                                    })
                                  }
                                  className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                                    lostBroken
                                      ? 'bg-[#D32F2F] text-white border-[#D32F2F]'
                                      : 'bg-emerald-50 text-[#2E7D32] border-emerald-200'
                                  }`}
                                >
                                  {lostBroken ? 'Lost / Damaged (+PHP 100)' : 'Returned OK (PHP 0)'}
                                </button>
                              ) : (
                                <span className="text-xs text-gray-400">Customer keeps</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Panel: Live Fee Calculator & Deposit Settlement (PDF Page 3 & Page 11) */}
                <div className="bg-[#1F2328] text-white rounded-card p-5 shadow-lg flex flex-col justify-between space-y-5 h-fit">
                  <div className="space-y-4">
                    <div className="border-b border-gray-700 pb-3">
                      <div className="text-xs uppercase tracking-wider text-[#FF6B00] font-bold">
                        Automatic Fee Calculator
                      </div>
                      <h3 className="font-heading font-extrabold text-xl">Deposit Settlement</h3>
                    </div>

                    {/* Itemized Charges */}
                    <div className="space-y-2 text-xs">
                      <div className="text-gray-400 font-semibold uppercase">Itemized Return Charges</div>
                      {liveCalc?.itemLines.length === 0 ? (
                        <div className="text-emerald-400 py-2">No late, damage, or lost fees! (PHP 0)</div>
                      ) : (
                        liveCalc?.itemLines.map((line, i) => (
                          <div key={i} className="flex justify-between items-center py-1 border-b border-gray-800">
                            <span className="text-gray-200">{line.label}</span>
                            <span className="font-mono font-bold text-[#FF6B00]">{formatPHP(line.amount)}</span>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Totals & Formula */}
                    <div className="bg-gray-800/90 rounded-card p-4 space-y-2.5 border border-gray-700 text-sm">
                      <div className="flex justify-between">
                        <span className="text-gray-300">Total Charges:</span>
                        <span className="font-heading font-bold text-white">
                          {formatPHP(liveCalc?.totalCharges)}
                        </span>
                      </div>

                      {selectedBooking.deposit_type === 'cash' ? (
                        <>
                          <div className="flex justify-between">
                            <span className="text-gray-300">Cash Deposit Held:</span>
                            <span className="font-heading font-bold text-white">
                              {formatPHP(liveCalc?.cashDeposit)}
                            </span>
                          </div>
                          <div className="border-t border-gray-700 pt-2 flex justify-between items-center">
                            <span className="font-heading font-bold text-emerald-400">Deposit Refund:</span>
                            <span className="font-heading font-extrabold text-xl text-emerald-400">
                              {formatPHP(liveCalc?.depositRefund)}
                            </span>
                          </div>
                          {liveCalc?.balanceToPay > 0 && (
                            <div className="border-t border-gray-700 pt-2 flex justify-between items-center text-red-400">
                              <span className="font-heading font-bold">Balance to Pay:</span>
                              <span className="font-heading font-extrabold text-lg">
                                {formatPHP(liveCalc?.balanceToPay)}
                              </span>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="border-t border-gray-700 pt-2 space-y-1">
                          <div className="text-xs text-amber-300 font-semibold">
                            Held ID: {selectedBooking.id_type} ({selectedBooking.id_last4})
                          </div>
                          <div className="text-xs text-gray-300">
                            Collect <strong>{formatPHP(liveCalc?.totalCharges)}</strong> in fees, then return held ID to customer.
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {['pending', 'confirmed'].includes(selectedBooking.status) && (
                      <div className="text-[11px] text-amber-300 bg-gray-800 p-2.5 rounded">
                        Note: This booking hasn&apos;t been checked out yet. Click Pick-up first to start rental, or we can start & return it.
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleCompleteReturn}
                      disabled={!['active', 'overdue', 'returned'].includes(selectedBooking.status)}
                      className={`w-full py-3.5 rounded-card font-heading font-extrabold text-sm shadow-md transition ${
                        ['active', 'overdue', 'returned'].includes(selectedBooking.status)
                          ? 'bg-[#FF6B00] hover:bg-orange-600 text-white'
                          : 'bg-gray-700 text-gray-400 cursor-not-allowed'
                      }`}
                    >
                      Settle Deposit & Send Helmets to Sanitizing
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* 4. HELMETS INVENTORY & QR LABELS (Figma Prompt 8) */}
        {/* =============================================================== */}
        {section === 'helmets' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">
                  Helmet Units Inventory & QR Labels
                </h2>
                <p className="text-xs text-gray-500">
                  Every returned helmet goes to Sanitizing before becoming Available again. Damaged helmets go to Maintenance.
                </p>
              </div>
            </div>

            {/* Status Count Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              {['available', 'rented', 'sanitizing', 'maintenance', 'lost', 'retired'].map((st) => {
                const cnt = units.filter((u) => u.status === st).length;
                return (
                  <button
                    key={st}
                    onClick={() => setUnitFilterStatus(unitFilterStatus === st ? '' : st)}
                    className={`p-3 rounded-card border text-left transition ${
                      unitFilterStatus === st
                        ? 'border-[#FF6B00] bg-orange-50'
                        : 'bg-white border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <StatusBadge status={st} />
                    <div className="font-heading font-extrabold text-xl text-[#1F2328] mt-1.5">{cnt}</div>
                  </button>
                );
              })}
            </div>

            {/* Filters + Add Helmet Form */}
            <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={unitFilterType}
                  onChange={(e) => setUnitFilterType(e.target.value)}
                  className="border border-gray-300 rounded-card px-3 py-1.5 text-xs"
                >
                  <option value="">All Types</option>
                  {catalog.helmet_types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  value={unitFilterSize}
                  onChange={(e) => setUnitFilterSize(e.target.value)}
                  className="border border-gray-300 rounded-card px-3 py-1.5 text-xs"
                >
                  <option value="">All Sizes</option>
                  {['S', 'M', 'L', 'XL'].map((s) => (
                    <option key={s} value={s}>
                      Size {s}
                    </option>
                  ))}
                </select>
                <select
                  value={unitFilterStatus}
                  onChange={(e) => setUnitFilterStatus(e.target.value)}
                  className="border border-gray-300 rounded-card px-3 py-1.5 text-xs"
                >
                  <option value="">All Statuses</option>
                  {['available', 'rented', 'sanitizing', 'maintenance', 'lost', 'retired'].map((s) => (
                    <option key={s} value={s}>
                      {s.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              {canEdit && (
                <form onSubmit={handleAddHelmetUnit} className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="QR Code (e.g. FF-M-04)"
                    value={newUnitCode}
                    onChange={(e) => setNewUnitCode(e.target.value)}
                    className="border border-gray-300 rounded-card px-2.5 py-1.5 text-xs font-mono"
                  />
                  <select
                    value={newUnitType}
                    onChange={(e) => setNewUnitType(e.target.value)}
                    className="border border-gray-300 rounded-card px-2.5 py-1.5 text-xs"
                  >
                    {catalog.helmet_types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newUnitSize}
                    onChange={(e) => setNewUnitSize(e.target.value)}
                    className="border border-gray-300 rounded-card px-2.5 py-1.5 text-xs"
                  >
                    {['S', 'M', 'L', 'XL'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Brand"
                    value={newUnitBrand}
                    onChange={(e) => setNewUnitBrand(e.target.value)}
                    className="w-20 border border-gray-300 rounded-card px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="bg-[#FF6B00] hover:bg-orange-600 text-white font-heading font-bold text-xs px-3.5 py-1.5 rounded-card flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Helmet
                  </button>
                </form>
              )}
            </div>

            {/* Printable QR Label Modal */}
            {printLabelUnit && (
              <div className="bg-white border-2 border-[#1F2328] rounded-card p-6 shadow-lg flex items-center justify-between max-w-md">
                <div className="flex items-center gap-4">
                  <QRCodeSVG value={printLabelUnit.code} size={96} />
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF6B00]">
                      HelmetHub Official QR Label
                    </div>
                    <div className="font-mono font-extrabold text-2xl text-[#1F2328]">
                      {printLabelUnit.code}
                    </div>
                    <div className="text-xs text-gray-600">
                      {printLabelUnit.type_name} · Size {printLabelUnit.size} · {printLabelUnit.brand}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-2 no-print">
                  <button
                    onClick={() => window.print()}
                    className="bg-[#1F2328] text-white text-xs font-bold px-3 py-1.5 rounded flex items-center gap-1"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                  <button
                    onClick={() => setPrintLabelUnit(null)}
                    className="text-xs text-gray-500 hover:text-gray-800"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {/* Units Table */}
            <div className="bg-white rounded-card border border-gray-200 shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-heading text-xs uppercase">
                    <th className="py-3 px-4">QR</th>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Brand & Color</th>
                    <th className="py-3 px-4">Size</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Last Rented</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {units
                    .filter((u) => (!unitFilterType || String(u.helmet_type_id) === String(unitFilterType)))
                    .filter((u) => (!unitFilterSize || u.size === unitFilterSize))
                    .filter((u) => (!unitFilterStatus || u.status === unitFilterStatus))
                    .slice(0, unitShowCount)
                    .map((u) => (
                      <tr key={u.id} className="hover:bg-gray-50/80">
                        <td className="py-2.5 px-4">
                          <QRCodeSVG value={u.code} size={38} />
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold text-[#1F2328]">{u.code}</td>
                        <td className="py-2.5 px-4 font-semibold">{u.type_name}</td>
                        <td className="py-2.5 px-4 text-gray-600">
                          {u.brand} · {u.color}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="font-heading font-bold bg-gray-100 px-2 py-0.5 rounded">
                            {u.size}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusBadge status={u.status} />
                        </td>
                        <td className="py-2.5 px-4 text-xs text-gray-500">
                          {u.last_rented ? formatDateTime(u.last_rented) : 'Never'}
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                          {canEdit && u.status === 'sanitizing' && (
                            <button
                              onClick={() => handleUnitStatus(u.id, 'available')}
                              className="bg-[#2E7D32] hover:bg-emerald-700 text-white text-xs font-bold px-2.5 py-1 rounded"
                            >
                              ✓ Mark Sanitized
                            </button>
                          )}
                          {canEdit && u.status === 'maintenance' && (
                            <button
                              onClick={() => handleUnitStatus(u.id, 'available')}
                              className="bg-[#2E7D32] hover:bg-emerald-700 text-white text-xs font-bold px-2.5 py-1 rounded"
                            >
                              ✓ Repaired (Available)
                            </button>
                          )}
                          {canEdit && u.status === 'available' && (
                            <>
                              <button
                                onClick={() => handleUnitStatus(u.id, 'sanitizing')}
                                className="bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-semibold px-2 py-1 rounded"
                              >
                                Sanitizing
                              </button>
                              <button
                                onClick={() => handleUnitStatus(u.id, 'maintenance')}
                                className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold px-2 py-1 rounded"
                              >
                                Maintenance
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => setPrintLabelUnit(u)}
                            className="border border-gray-300 hover:border-[#1F2328] text-gray-700 text-xs font-semibold px-2 py-1 rounded inline-flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3" /> QR Label
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {(() => {
                const matching = units
                  .filter((u) => (!unitFilterType || String(u.helmet_type_id) === String(unitFilterType)))
                  .filter((u) => (!unitFilterSize || u.size === unitFilterSize))
                  .filter((u) => (!unitFilterStatus || u.status === unitFilterStatus)).length;
                return (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-100 text-xs text-gray-500">
                    <span>
                      Showing {Math.min(unitShowCount, matching)} of {matching} helmets
                      {matching !== units.length && ` (${units.length} in total)`}
                    </span>
                    {matching > unitShowCount && (
                      <button
                        onClick={() => setUnitShowCount(unitShowCount + 50)}
                        className="border border-gray-300 hover:border-[#1F2328] text-gray-700 font-semibold px-3 py-1 rounded"
                      >
                        Show 50 more
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* 5. ALL BOOKINGS LIST & TIMELINE */}
        {/* =============================================================== */}
        {section === 'bookings' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">All Bookings</h2>
              <div className="flex flex-wrap gap-1.5">
                {['', 'pending', 'confirmed', 'active', 'overdue', 'completed', 'cancelled', 'no_show'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                      statusFilter === st
                        ? 'bg-[#1F2328] text-white border-[#1F2328]'
                        : 'bg-white text-gray-600 border-gray-300'
                    }`}
                  >
                    {st ? st.toUpperCase() : 'ALL'}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-card border border-gray-200 shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-heading text-xs uppercase">
                    <th className="py-3 px-4">Booking No</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Helmets & Units</th>
                    <th className="py-3 px-4">Window</th>
                    <th className="py-3 px-4">Rental + Extras</th>
                    <th className="py-3 px-4">Deposit</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-mono font-bold text-[#1F2328]">{b.booking_no}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#1F2328]">{b.customer_name}</div>
                        <div className="text-xs text-gray-500">{b.customer_phone}</div>
                      </td>
                      <td className="py-3 px-4">
                        {b.helmets?.map((h) => (
                          <div key={h.id} className="text-xs">
                            {h.type_name} ({h.size}){' '}
                            {h.unit_code && (
                              <span className="font-mono font-bold text-[#FF6B00]">[{h.unit_code}]</span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div>Pick-up: {formatDateTime(b.pickup_at)}</div>
                        <div className="text-gray-500">Due: {formatDateTime(b.due_at)} ({b.hours}h)</div>
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        {formatPHP(Number(b.rental_total) + Number(b.extras_total))}
                        <div className="text-[10px] text-gray-500 uppercase">
                          {b.payment_method} · {b.payment_status}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {b.deposit_type === 'cash' ? (
                          <span>Cash {formatPHP(b.deposit_total)}</span>
                        ) : (
                          <span>ID ({b.id_last4})</span>
                        )}
                        {b.deposit_refund !== null && (
                          <div className="text-emerald-700 font-bold">Refund: {formatPHP(b.deposit_refund)}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge status={b.status} />
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {isOwner && <span className="text-xs text-gray-400">View only</span>}
                        {canEdit && b.status === 'pending' && (
                          <button
                            onClick={() => handleConfirmBooking(b)}
                            className="bg-blue-600 text-white text-xs font-bold px-2.5 py-1 rounded"
                          >
                            Confirm
                          </button>
                        )}
                        {canEdit && ['pending', 'confirmed'].includes(b.status) && (
                          <>
                            <button
                              onClick={() => openBookingForPickup(b)}
                              className="bg-[#FF6B00] text-white text-xs font-bold px-2.5 py-1 rounded"
                            >
                              Pick-up
                            </button>
                            <button
                              onClick={() => handleMarkNoShow(b)}
                              className="bg-gray-200 text-gray-700 text-xs font-semibold px-2 py-1 rounded"
                            >
                              No-Show
                            </button>
                          </>
                        )}
                        {canEdit && ['active', 'overdue'].includes(b.status) && (
                          <button
                            onClick={() => openBookingForReturn(b)}
                            className="bg-[#1F2328] text-white text-xs font-bold px-2.5 py-1 rounded"
                          >
                            Return
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* 6. EXTRAS STOCK MANAGEMENT */}
        {/* =============================================================== */}
        {section === 'extras' && (
          <div className="space-y-4">
            <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">Extras Inventory & Stock</h2>
            {(() => {
              const ex = catalog.extras || [];
              const low = ex.filter((e) => Number(e.stock_qty) <= 15);
              const sold = allBookings
                .filter((b) => !['cancelled', 'no_show'].includes(b.status))
                .reduce((s, b) => s + (b.extras || []).reduce((t, e) => t + Number(e.qty || 0), 0), 0);
              return (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                    <div className="text-xs text-gray-500 font-semibold">Items in stock</div>
                    <div className="font-heading font-extrabold text-2xl text-[#1F2328] mt-1">
                      {ex.reduce((s, e) => s + Number(e.stock_qty || 0), 0)}
                    </div>
                    <div className="text-[11px] text-gray-500 mt-1">{ex.length} kinds of extras</div>
                  </div>
                  <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                    <div className="text-xs text-gray-500 font-semibold">Extras rented / sold</div>
                    <div className="font-heading font-extrabold text-2xl text-[#FF6B00] mt-1">{sold}</div>
                    <div className="text-[11px] text-gray-500 mt-1">across all bookings</div>
                  </div>
                  <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                    <div className="text-xs text-gray-500 font-semibold">Customer keeps (hygiene)</div>
                    <div className="font-heading font-extrabold text-2xl text-[#1F2328] mt-1">
                      {ex.filter((e) => !Number(e.is_returnable)).length}
                    </div>
                    <div className="text-[11px] text-gray-500 mt-1">
                      {ex.filter((e) => Number(e.is_returnable)).length} are returned & checked
                    </div>
                  </div>
                  <div className={`rounded-card border p-4 shadow-sm ${low.length ? 'bg-orange-50 border-orange-200' : 'bg-white border-gray-200'}`}>
                    <div className="text-xs text-gray-500 font-semibold">Low stock (15 or less)</div>
                    <div className={`font-heading font-extrabold text-2xl mt-1 ${low.length ? 'text-[#D32F2F]' : 'text-[#2E7D32]'}`}>
                      {low.length}
                    </div>
                    <div className="text-[11px] text-gray-500 mt-1 truncate">
                      {low.length ? low.map((e) => e.name).join(', ') : 'All extras well stocked'}
                    </div>
                  </div>
                </div>
              );
            })()}
            <div className="bg-white rounded-card border border-gray-200 shadow-sm overflow-x-auto">
              <table className="w-full min-w-[640px] text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-heading text-xs uppercase">
                    <th className="py-3 px-4">Extra Item</th>
                    <th className="py-3 px-4">Price / Booking</th>
                    <th className="py-3 px-4">Lost / Damage Fee</th>
                    <th className="py-3 px-4">Return Policy</th>
                    <th className="py-3 px-4">Stock Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {catalog.extras.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-3 px-4 font-bold text-[#1F2328]">{ex.name}</td>
                      <td className="py-3 px-4">{formatPHP(ex.price)}</td>
                      <td className="py-3 px-4">{formatPHP(ex.lost_damage_fee)}</td>
                      <td className="py-3 px-4 text-xs">
                        {ex.is_returnable ? (
                          <span className="text-blue-700 font-semibold">Returned & Checked</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Customer Keeps (Hygiene)</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            defaultValue={ex.stock_qty}
                            disabled={!canEdit}
                            onBlur={async (e) => {
                              if (!canEdit || Number(e.target.value) === Number(ex.stock_qty)) return;
                              try {
                                await apiRequest('extras_manage', {
                                  method: 'POST',
                                  body: { extra_id: ex.id, stock_qty: Number(e.target.value) },
                                });
                                loadAll();
                                onNotify(`Updated ${ex.name} stock quantity.`, 'success');
                              } catch (err) {
                                onNotify(err.message, 'error');
                              }
                            }}
                            className="w-20 border border-gray-300 rounded px-2 py-1 text-sm font-mono disabled:bg-gray-100"
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* 7. OWNER ONLY: FEES & PRICES (Enforces Role Guard from Checklist) */}
        {/* =============================================================== */}
        {section === 'pricing' && (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">
                  Helmet Rates, Deposits & Damage Fees
                </h2>
                <p className="text-xs text-gray-500">
                  Only the Owner changes prices and fees. Staff can view them only.
                </p>
              </div>
              {!isOwner && (
                <span className="bg-blue-100 text-blue-800 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" /> View Only (Staff)
                </span>
              )}
            </div>

            <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-4">
              <h3 className="font-heading font-bold text-base text-[#1F2328]">Helmet Types & Hourly Rates</h3>
              <div className="space-y-3">
                {editHelmetTypes.map((ht, idx) => (
                  <div key={ht.id} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center border-b border-gray-100 pb-3">
                    <div className="font-heading font-bold text-sm text-[#1F2328]">{ht.name}</div>
                    <div>
                      <label className="block text-[10px] text-gray-500 uppercase">Rate / Hour (PHP)</label>
                      <input
                        type="number"
                        disabled={!canEditPrices}
                        value={ht.hourly_rate}
                        onChange={(e) => {
                          const next = [...editHelmetTypes];
                          next[idx].hourly_rate = e.target.value;
                          setEditHelmetTypes(next);
                        }}
                        className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm disabled:bg-gray-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-gray-500 uppercase">Cash Deposit (PHP)</label>
                      <input
                        type="number"
                        disabled={!canEditPrices}
                        value={ht.deposit_amount}
                        onChange={(e) => {
                          const next = [...editHelmetTypes];
                          next[idx].deposit_amount = e.target.value;
                          setEditHelmetTypes(next);
                        }}
                        className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm disabled:bg-gray-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-gray-500 uppercase">Lost Helmet Fee (PHP)</label>
                      <input
                        type="number"
                        disabled={!canEditPrices}
                        value={ht.lost_fee}
                        onChange={(e) => {
                          const next = [...editHelmetTypes];
                          next[idx].lost_fee = e.target.value;
                          setEditHelmetTypes(next);
                        }}
                        className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-sm disabled:bg-gray-100"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <h3 className="font-heading font-bold text-base text-[#1F2328] pt-2">Damage Fee Schedule</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {editDamageTypes.map((dt, idx) => (
                  <div key={dt.id} className="flex items-center justify-between bg-gray-50 p-3 rounded-lg border border-gray-200">
                    <span className="font-semibold text-sm">{dt.name}</span>
                    <input
                      type="number"
                      disabled={!canEditPrices}
                      value={dt.fee}
                      onChange={(e) => {
                        const next = [...editDamageTypes];
                        next[idx].fee = e.target.value;
                        setEditDamageTypes(next);
                      }}
                      className="w-28 border border-gray-300 rounded px-2.5 py-1 text-sm disabled:bg-gray-100"
                    />
                  </div>
                ))}
              </div>

              {canEditPrices && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiRequest('pricing_manage', {
                      method: 'POST',
                      body: {
                        helmet_types: editHelmetTypes,
                        damage_types: editDamageTypes,
                      },
                    });
                    loadAll();
                    onNotify('Prices and damage fees saved!', 'success');
                  } catch (err) {
                    onNotify(err.message, 'error');
                  }
                }}
                className="bg-[#FF6B00] hover:bg-orange-600 text-white font-heading font-bold text-xs px-5 py-2.5 rounded-card"
              >
                Save Prices & Fees
              </button>
              )}
            </div>
          </div>

          {/* Price preview: what a customer pays */}
          <aside className="space-y-4">
            <div className="bg-[#1F2328] text-white rounded-card p-5 shadow-sm">
              <h3 className="font-heading font-bold text-base">Customer Price Preview</h3>
              <p className="text-[11px] text-gray-400 mt-0.5">Rental per helmet for common durations</p>
              <table className="w-full text-xs mt-3">
                <thead>
                  <tr className="text-gray-400 text-left">
                    <th className="py-1">Type</th>
                    <th className="py-1 text-right">1 hr</th>
                    <th className="py-1 text-right">3 hrs</th>
                    <th className="py-1 text-right">8 hrs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {editHelmetTypes.map((ht) => (
                    <tr key={ht.id}>
                      <td className="py-2 font-semibold">{ht.name}</td>
                      {[1, 3, 8].map((h) => (
                        <td key={h} className="py-2 text-right font-bold text-[#FF6B00]">
                          {formatPHP(Number(ht.hourly_rate || 0) * h)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm text-xs text-gray-600 space-y-2">
              <h3 className="font-heading font-bold text-sm text-[#1F2328]">How fees are charged</h3>
              <p><b>Late:</b> {formatPHP(catalog.settings?.late_fee_per_hour || 50)} per hour per helmet, after a {catalog.settings?.grace_minutes || 15}-minute grace period. Each helmet is checked against its own due time. A helmet's late fee never goes above its lost-helmet fee.</p>
              <p><b>Damage:</b> taken from the cash deposit at return (scratch, broken visor).</p>
              <p><b>Lost helmet:</b> the lost-helmet fee above is charged, and the unit is marked lost.</p>
              <p><b>Deposit:</b> cash deposit minus charges is refunded at return; an ID deposit is handed back.</p>
            </div>
          </aside>
          </div>
        )}

        {/* =============================================================== */}
        {/* 8. STAFF ACCOUNTS (one role only: Staff. Only the Owner adds staff) */}
        {/* =============================================================== */}
        {section === 'feedback' && (() => {
          const visible = feedbackList.filter((f) => Number(f.is_hidden) === 0);
          const avg = visible.length ? visible.reduce((s, f) => s + Number(f.rating), 0) / visible.length : 0;
          const shown = feedbackList.filter((f) => {
            if (feedbackFilter === 'unreplied') return !f.reply && Number(f.is_hidden) === 0;
            if (feedbackFilter === 'replied') return Boolean(f.reply);
            if (feedbackFilter === 'hidden') return Number(f.is_hidden) === 1;
            return true;
          });
          const act = async (body, okMsg) => {
            try {
              const r = await apiRequest('feedback_manage', { method: 'POST', body });
              setFeedbackList(r.feedback || []);
              onNotify(okMsg, 'success');
              return true;
            } catch (err) {
              onNotify(err.message, 'error');
              return false;
            }
          };
          const sendReply = async (f) => {
            const text = (replyDrafts[f.id] ?? '').trim();
            if (!text) return onNotify('Write a reply first.', 'error');
            if (await act({ sub_action: 'reply', feedback_id: f.id, reply: text }, 'Reply posted. The customer was notified.')) {
              setEditingReply(null);
              setReplyDrafts({ ...replyDrafts, [f.id]: '' });
            }
          };
          return (
            <div className="space-y-6">
              <div>
                <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">Customer Feedback</h2>
                <p className="text-xs text-gray-500">
                  Feedback from customers with accounts. Replies are shown publicly on the website under the feedback.
                  {canEdit ? ' Hide spam or offensive posts.' : ' As the Owner you can read and reply.'}
                </p>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Average rating', value: visible.length ? `${avg.toFixed(1)} ★` : '—', color: 'text-[#FF6B00]' },
                  { label: 'Total feedback', value: feedbackList.length, color: 'text-[#1F2328]' },
                  { label: 'Needs a reply', value: unrepliedCount, color: unrepliedCount ? 'text-[#D32F2F]' : 'text-[#1F2328]' },
                  { label: 'Hidden from website', value: feedbackList.length - visible.length, color: 'text-[#1F2328]' },
                ].map((k) => (
                  <div key={k.label} className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                    <div className="text-xs text-gray-500 font-semibold">{k.label}</div>
                    <div className={`font-heading font-extrabold text-2xl mt-1 ${k.color}`}>{k.value}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  ['all', `All (${feedbackList.length})`],
                  ['unreplied', `Needs reply (${unrepliedCount})`],
                  ['replied', `Replied (${feedbackList.filter((f) => f.reply).length})`],
                  ['hidden', `Hidden (${feedbackList.length - visible.length})`],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFeedbackFilter(k)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${
                      feedbackFilter === k ? 'bg-[#1F2328] text-white border-[#1F2328]' : 'bg-white text-gray-600 border-gray-300 hover:border-[#FF6B00]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {shown.length === 0 ? (
                <div className="bg-white rounded-card p-10 text-center border border-dashed border-gray-300 text-sm text-gray-500">
                  No feedback here.
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {shown.map((f) => {
                    const hidden = Number(f.is_hidden) === 1;
                    const editing = editingReply === f.id || (!f.reply && !hidden);
                    return (
                      <div
                        key={f.id}
                        className={`bg-white rounded-card border p-4 shadow-sm space-y-3 ${hidden ? 'border-dashed border-gray-300 opacity-70' : 'border-gray-200'}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-[#FF6B00] tracking-wider">
                              {'★'.repeat(Number(f.rating))}
                              <span className="text-gray-200">{'★'.repeat(5 - Number(f.rating))}</span>
                            </div>
                            <div className="text-sm font-semibold text-[#1F2328] mt-0.5">{f.customer_name}</div>
                            <div className="text-[11px] text-gray-500">
                              {f.customer_email} · {f.booking_no ? `Rental ${f.booking_no}` : 'General feedback'} · {formatDateTime(f.created_at)}
                              {f.updated_at && (
                                <span className="ml-1 font-semibold text-amber-700" title={`Edited ${formatDateTime(f.updated_at)}`}>
                                  · Edited by customer{f.reply && f.replied_at && f.updated_at > f.replied_at ? ' after your reply' : ''}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            {hidden && <span className="text-[10px] font-bold uppercase bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full">Hidden</span>}
                            {!f.reply && !hidden && <span className="text-[10px] font-bold uppercase bg-red-50 text-red-600 px-2 py-0.5 rounded-full">Needs reply</span>}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() =>
                                  act(
                                    { sub_action: hidden ? 'unhide' : 'hide', feedback_id: f.id },
                                    hidden ? 'Feedback is shown on the website again.' : 'Feedback hidden from the website.'
                                  )
                                }
                                className="text-[11px] font-bold text-gray-500 hover:text-[#FF6B00]"
                              >
                                {hidden ? 'Show on website' : 'Hide from website'}
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2">{f.comment ? `“${f.comment}”` : 'No comment.'}</p>

                        {f.reply && editingReply !== f.id && (
                          <div className="border-l-4 border-[#FF6B00] bg-[#FFF4EB] rounded-r-lg px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold uppercase text-[#FF6B00]">
                                Reply by {f.replied_by_name || 'HelmetHub'} {f.replied_by_role === 'admin' ? '(Owner)' : '(Staff)'} · {formatDateTime(f.replied_at)}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyDrafts({ ...replyDrafts, [f.id]: f.reply });
                                  setEditingReply(f.id);
                                }}
                                className="text-[11px] font-bold text-gray-500 hover:text-[#FF6B00]"
                              >
                                Edit
                              </button>
                            </div>
                            <p className="text-sm text-gray-700 mt-1">{f.reply}</p>
                          </div>
                        )}

                        {editing && (
                          <div className="space-y-2">
                            <textarea
                              rows={2}
                              value={replyDrafts[f.id] ?? ''}
                              onChange={(e) => setReplyDrafts({ ...replyDrafts, [f.id]: e.target.value.slice(0, 500) })}
                              placeholder={`Reply to ${String(f.customer_name || '').split(' ')[0]}… (shown publicly)`}
                              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#FF6B00] resize-none"
                            />
                            <div className="flex items-center justify-end gap-2">
                              {f.reply && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      act({ sub_action: 'reply', feedback_id: f.id, reply: '' }, 'Reply removed.').then(
                                        (ok) => ok && setEditingReply(null)
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50"
                                  >
                                    Delete reply
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingReply(null)}
                                    className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-bold"
                                  >
                                    Cancel
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => sendReply(f)}
                                className="px-4 py-1.5 rounded-lg bg-[#FF6B00] text-white text-xs font-bold hover:bg-[#e05e00]"
                              >
                                {f.reply ? 'Save reply' : 'Post reply'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {section === 'customers' && (() => {
          const q = customerSearch.trim().toLowerCase();
          const shown = customers.filter(
            (c) =>
              (customerStatusFilter === 'all' || (customerStatusFilter === 'active') === (Number(c.is_active) === 1)) &&
              (!q || [c.full_name, c.email, c.phone].some((v) => String(v || '').toLowerCase().includes(q)))
          );
          const giveResetCode = async (c) => {
            if (!window.confirm(`Did you check a valid ID for ${c.full_name}? A one-time reset code will be created.`)) return;
            try {
              const r = await apiRequest('reset_code', { method: 'POST', body: { user_id: c.id } });
              setResetResult({ name: c.full_name, email: c.email, code: r.code, expires_at: r.expires_at });
            } catch (err) {
              onNotify(err.message, 'error');
            }
          };
          return (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">Customers</h2>
                  <p className="text-xs text-gray-500">
                    Find a customer and see their rentals.{canEdit && ' Forgot password? Check their ID, then give a reset code.'}
                    {isOwner && ' As Owner you can deactivate an account (it can no longer sign in) and reactivate it later.'}
                  </p>
                </div>
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search name, email or phone"
                    className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:border-[#FF6B00]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Registered customers', value: customers.length },
                  { label: 'With at least 1 booking', value: customers.filter((c) => Number(c.bookings_count) > 0).length },
                  { label: 'Deactivated accounts', value: customers.filter((c) => Number(c.is_active) !== 1).length },
                  { label: 'Locked (wrong passwords)', value: customers.filter((c) => c.locked_until && new Date(String(c.locked_until).replace(' ', 'T')) > new Date()).length },
                ].map((k) => (
                  <div key={k.label} className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                    <div className="text-xs text-gray-500 font-semibold">{k.label}</div>
                    <div className="font-heading font-extrabold text-2xl mt-1 text-[#1F2328]">{k.value}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  ['all', `All (${customers.length})`],
                  ['active', `Active (${customers.filter((c) => Number(c.is_active) === 1).length})`],
                  ['deactivated', `Deactivated (${customers.filter((c) => Number(c.is_active) !== 1).length})`],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCustomerStatusFilter(key)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${customerStatusFilter === key ? 'bg-[#1F2328] text-white border-[#1F2328]' : 'bg-white text-gray-600 border-gray-300 hover:border-[#FF6B00]'}`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={openDeletedLog}
                  className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold border border-gray-300 bg-white text-gray-600 hover:border-[#FF6B00]"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Deleted accounts
                </button>
              </div>

              {resetResult && (
                <div className="bg-[#FFF4EB] border border-[#FF6B00]/40 rounded-card p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-bold uppercase text-[#FF6B00]">Reset code for {resetResult.name}</div>
                    <div className="font-mono font-extrabold text-4xl tracking-[0.3em] text-[#1F2328] mt-1">{resetResult.code}</div>
                    <div className="text-xs text-gray-600 mt-1">
                      Tell the customer this code. They tap <b>Forgot password?</b> on sign-in and enter {resetResult.email}, the code and a new password.
                      Works once, until {formatDateTime(resetResult.expires_at)}.
                    </div>
                  </div>
                  <button type="button" onClick={() => setResetResult(null)} className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-bold">
                    Done
                  </button>
                </div>
              )}

              <div className="bg-white rounded-card border border-gray-200 shadow-sm overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="text-left px-4 py-3">Customer</th>
                      <th className="text-left px-4 py-3">Phone</th>
                      <th className="text-right px-4 py-3">Bookings</th>
                      <th className="text-right px-4 py-3">Total spent</th>
                      <th className="text-left px-4 py-3">Last booking</th>
                      <th className="text-left px-4 py-3">Joined</th>
                      <th className="text-left px-4 py-3">Status</th>
                      {canEdit && <th className="text-right px-4 py-3">Password</th>}
                      <th className="text-right px-4 py-3">Account</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-gray-500">No customers found.</td>
                      </tr>
                    )}
                    {shown.map((c) => (
                      <tr key={c.id} className={`hover:bg-gray-50 ${Number(c.is_active) !== 1 ? 'bg-red-50/40' : ''}`}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#1F2328]">{c.full_name}</div>
                          <div className="text-xs text-gray-500">{c.email}</div>
                        </td>
                        <td className="px-4 py-3 text-gray-700">{c.phone}</td>
                        <td className="px-4 py-3 text-right font-semibold">{c.bookings_count}</td>
                        <td className="px-4 py-3 text-right font-semibold text-[#FF6B00]">{formatPHP(c.total_spent)}</td>
                        <td className="px-4 py-3 text-gray-600">{c.last_booking ? formatDateTime(c.last_booking) : '—'}</td>
                        <td className="px-4 py-3 text-gray-600">{formatDateTime(c.created_at).split(',')[0]}</td>
                        <td className="px-4 py-3"><AccountStatusCell person={c} /></td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => giveResetCode(c)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-bold hover:border-[#FF6B00] hover:text-[#FF6B00]"
                            >
                              <KeyRound className="w-3.5 h-3.5" /> Reset code
                            </button>
                          </td>
                        )}
                        <td className="px-4 py-3 text-right">{accountActions(c, 'customer')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {section === 'staff' && (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="space-y-6">
            <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">Staff Accounts</h2>
            <>
                {isOwner && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const bad = phoneProblem(newStaff.phone) || passwordProblem(newStaff.password);
                    if (bad) return onNotify(bad, 'error');
                    try {
                      await apiRequest('staff_manage', {
                        method: 'POST',
                        body: newStaff,
                      });
                      setNewStaff({ full_name: '', email: '', phone: '', password: '' });
                      loadAll();
                      onNotify('Staff account created!', 'success');
                    } catch (err) {
                      onNotify(err.message, 'error');
                    }
                  }}
                  className="bg-white rounded-card border border-gray-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={newStaff.full_name}
                      onChange={(e) => setNewStaff({ ...newStaff, full_name: cleanName(e.target.value) })}
                      className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={newStaff.email}
                      onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                      className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Mobile number</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      maxLength={11}
                      pattern="09[0-9]{9}"
                      title={PHONE_HINT}
                      placeholder="09171234567"
                      value={newStaff.phone}
                      onChange={(e) => setNewStaff({ ...newStaff, phone: cleanPhone(e.target.value) })}
                      className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Password</label>
                    <PasswordInput
                      autoComplete="new-password"
                      value={newStaff.password}
                      onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                      placeholder=""
                      eyeClassName="text-gray-400 hover:text-gray-700"
                      className="w-full border border-gray-300 rounded px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Role</label>
                    <div className="w-full border border-gray-200 bg-gray-100 rounded px-2.5 py-1.5 text-xs font-bold text-[#FF6B00]">
                      STAFF
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="bg-[#FF6B00] text-white font-heading font-bold text-xs py-2 px-4 rounded-card"
                  >
                    + Add Staff
                  </button>
                </form>
                )}

                <div className="bg-white rounded-card border border-gray-200 shadow-sm overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600 font-heading">
                        <th className="py-3 px-4">Name</th>
                        <th className="py-3 px-4">Email</th>
                        <th className="py-3 px-4">Phone</th>
                        <th className="py-3 px-4">Role</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Account</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {staffList.map((st) => (
                        <tr key={st.id}>
                          <td className="py-3 px-4 font-bold">{st.full_name}</td>
                          <td className="py-3 px-4 text-gray-600">{st.email}</td>
                          <td className="py-3 px-4">{st.phone}</td>
                          <td className="py-3 px-4 uppercase font-bold text-xs text-[#FF6B00]">Staff</td>
                          <td className="py-3 px-4">
                            <AccountStatusCell person={st} />
                          </td>
                          <td className="py-3 px-4">{accountActions(st, 'staff')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
            </>
          </div>

          <aside className="space-y-4 xl:pt-12">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                <div className="text-xs text-gray-500 font-semibold">Staff accounts</div>
                <div className="font-heading font-extrabold text-2xl text-[#1F2328] mt-1">{staffList.length}</div>
              </div>
              <div className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                <div className="text-xs text-gray-500 font-semibold">Active</div>
                <div className="font-heading font-extrabold text-2xl text-[#2E7D32] mt-1">
                  {staffList.filter((s) => Number(s.is_active) === 1).length}
                </div>
              </div>
            </div>
            <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm text-xs text-gray-600 space-y-2.5">
              <h3 className="font-heading font-bold text-sm text-[#1F2328]">Who does what</h3>
              <p><b className="text-[#FF6B00]">Owner</b> – views every record (bookings, sales, helmets, reports) and adds new staff accounts, and is the only one who changes prices and fees.</p>
              <p><b className="text-[#FF6B00]">Staff</b> – one role for everyone at the counter: confirm bookings, pick-up, returns & fees, helmets, extras stock and shop settings. Staff cannot change prices or fees.</p>
              <p className="text-gray-400">New staff sign in with their email and the password set here (at least 8 characters).</p>
            </div>
          </aside>
          </div>
        )}

        {/* =============================================================== */}
        {/* 9. SHOP SETTINGS */}
        {/* =============================================================== */}
        {section === 'settings' && (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
          <div className="space-y-4">
            <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">Shop Rules & Settings</h2>
            <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-4">
              {[
                { key: 'late_fee_per_hour', label: 'Late Return Fee per Helmet per Hour (PHP)', fee: true },
                { key: 'grace_minutes', label: 'Grace Period After Due Time (Minutes)' },
                { key: 'min_hours', label: 'Minimum Booking Hours' },
                { key: 'no_show_minutes', label: 'No-Show Cancellation Threshold (Minutes)' },
                { key: 'open_time', label: 'Shop Opening Time' },
                { key: 'close_time', label: 'Shop Closing Time' },
                { key: 'gcash_number', label: 'Shop Official GCash Number' },
                { key: 'shop_address', label: 'Shop Address (shown on website & map)', wide: true },
                { key: 'shop_phone', label: 'Shop Phone Number' },
                { key: 'shop_facebook', label: 'Facebook Page (optional)', wide: true },
              ].map((item) => (
                <div key={item.key} className="flex items-center justify-between border-b border-gray-100 pb-3">
                  <label className="text-sm font-semibold text-gray-700">{item.label}{item.fee && <span className="ml-2 text-[10px] font-bold text-blue-700">Owner only</span>}</label>
                  <input
                    type="text"
                    disabled={item.fee ? !canEditPrices : !canEdit}
                    value={editSettings[item.key] || ''}
                    onChange={(e) => setEditSettings({ ...editSettings, [item.key]: e.target.value })}
                    className={`${item.wide ? 'w-72' : 'w-44'} border border-gray-300 rounded px-3 py-1.5 text-sm ${item.wide ? '' : 'font-mono'} disabled:bg-gray-100`}
                  />
                </div>
              ))}
              {(canEdit || canEditPrices) && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest('settings_manage', {
                        method: 'POST',
                        body: { settings: editSettings },
                      });
                      loadAll();
                      onNotify(isOwner ? 'Late fee updated!' : 'Shop settings updated!', 'success');
                    } catch (err) {
                      onNotify(err.message, 'error');
                    }
                  }}
                  className="bg-[#FF6B00] text-white font-heading font-bold text-xs px-5 py-2.5 rounded-card"
                >
                  Save Settings
                </button>
              )}
            </div>
          </div>

          {/* Live preview of how the rules apply */}
          <aside className="space-y-4 xl:pt-12">
            {(() => {
              const fee = Number(editSettings.late_fee_per_hour || 0);
              const grace = Number(editSettings.grace_minutes || 0);
              const ex = [10, 50, 90].map((m) => ({ m, hrs: m <= grace ? 0 : Math.ceil(m / 60) }));
              return (
                <div className="bg-[#1F2328] text-white rounded-card p-5 shadow-sm">
                  <h3 className="font-heading font-bold text-base">Late Fee Preview</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">1 helmet returned late, with the values on the left</p>
                  <div className="mt-3 divide-y divide-white/10 text-sm">
                    {ex.map(({ m, hrs }) => (
                      <div key={m} className="flex justify-between py-2">
                        <span>{m} minutes late</span>
                        <span className={`font-bold ${hrs ? 'text-[#FF6B00]' : 'text-emerald-400'}`}>
                          {hrs ? `${hrs} hr → ${formatPHP(hrs * fee)}` : 'Free (grace)'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
            <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm text-xs text-gray-600 space-y-2">
              <h3 className="font-heading font-bold text-sm text-[#1F2328]">Where these rules are used</h3>
              <p><b>Shop hours:</b> customers can only pick a pick-up time from {editSettings.open_time || '07:00'} to {editSettings.close_time || '21:00'}.</p>
              <p><b>Minimum hours:</b> every helmet must be rented for at least {editSettings.min_hours || 1} hour(s).</p>
              <p><b>No-show:</b> a booking not picked up {editSettings.no_show_minutes || 30} minutes after its pick-up time is marked No-Show automatically (an unconfirmed one is cancelled) and its helmets are released.</p>
              <p><b>GCash number:</b> shown to customers who pay by GCash.</p>
            </div>
          </aside>
          </div>
        )}

        {/* =============================================================== */}
        {/* 10. REPORTS & CUSTOMER RATINGS */}
        {/* =============================================================== */}
        {section === 'reports' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-heading font-extrabold text-2xl text-[#1F2328]">
              Financial, Fee & Rating Reports
            </h2>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  ['today', 'Today'],
                  ['week', 'Last 7 days'],
                  ['month', 'This month'],
                  ['all', 'All time'],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setReportRange(k)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${reportRange === k ? 'bg-[#1F2328] text-white border-[#1F2328]' : 'bg-white text-gray-600 border-gray-300 hover:border-[#FF6B00]'}`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={exportCsv}
                  className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#FF6B00] text-white hover:bg-[#e05e00]"
                >
                  Export CSV ({reportList.length})
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 rounded-full text-xs font-bold border border-gray-300 bg-white text-gray-600 hover:border-[#FF6B00] no-print"
                >
                  Print
                </button>
              </div>
            </div>

            {/* KPI cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Total Revenue', value: formatPHP(rReport.revenue), note: 'rentals + extras + fees', color: 'text-[#FF6B00]' },
                { label: 'Helmet Rentals', value: formatPHP(rReport.rentalRevenue), note: `${rReport.byType.reduce((s, t) => s + t.hours, 0)} helmet-hours rented`, color: 'text-[#1F2328]' },
                { label: 'Extras Sold', value: formatPHP(rReport.extrasRevenue), note: 'balaclava, gloves, etc.', color: 'text-[#1F2328]' },
                { label: 'Late / Damage Fees', value: formatPHP(rReport.feesRevenue), note: `${rReport.completed} completed rentals`, color: 'text-[#D32F2F]' },
              ].map((k) => (
                <div key={k.label} className="bg-white rounded-card border border-gray-200 p-4 shadow-sm">
                  <div className="text-xs text-gray-500 font-semibold">{k.label}</div>
                  <div className={`font-heading font-extrabold text-2xl mt-1 ${k.color}`}>{k.value}</div>
                  <div className="text-[11px] text-gray-500 mt-1">{k.note}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Bookings by status */}
              <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-3">
                <h3 className="font-heading font-bold text-base text-[#1F2328]">Bookings by Status</h3>
                {rReport.byStatus.map((s) => {
                  const max = Math.max(1, ...rReport.byStatus.map((x) => x.count));
                  return (
                    <div key={s.status} className="flex items-center gap-3 text-xs">
                      <span className="w-20 uppercase font-semibold text-gray-600">{s.status.replace('_', '-')}</span>
                      <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full bg-[#1F2328]" style={{ width: `${(s.count / max) * 100}%` }} />
                      </div>
                      <span className="w-6 text-right font-bold">{s.count}</span>
                    </div>
                  );
                })}
              </div>

              {/* Revenue by helmet type */}
              <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-3">
                <h3 className="font-heading font-bold text-base text-[#1F2328]">Revenue by Helmet Type</h3>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-gray-500 uppercase text-left">
                      <th className="py-1">Type</th>
                      <th className="py-1 text-right">Rentals</th>
                      <th className="py-1 text-right">Hours</th>
                      <th className="py-1 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rReport.byType.map((t) => (
                      <tr key={t.name}>
                        <td className="py-2 font-semibold">{t.name}</td>
                        <td className="py-2 text-right">{t.rentals}</td>
                        <td className="py-2 text-right">{t.hours}</td>
                        <td className="py-2 text-right font-bold text-[#FF6B00]">{formatPHP(t.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Most rented sizes */}
              <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-3">
                <h3 className="font-heading font-bold text-base text-[#1F2328]">Most Rented Sizes</h3>
                <div className="grid grid-cols-4 gap-2 items-end h-32">
                  {rReport.bySize.map((s) => {
                    const max = Math.max(1, ...rReport.bySize.map((x) => x.count));
                    return (
                      <div key={s.size} className="flex flex-col items-center justify-end h-full gap-1">
                        <span className="text-xs font-bold">{s.count}</span>
                        <div className="w-full rounded-t bg-[#FF6B00]" style={{ height: `${Math.max(4, (s.count / max) * 90)}%` }} />
                        <span className="text-xs font-heading font-bold text-gray-600">{s.size}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-3">
                <h3 className="font-heading font-bold text-base text-[#1F2328]">Itemized Charges Breakdown <span className="text-xs font-semibold text-gray-400">(all time)</span></h3>
                {statsData.charges_breakdown?.length === 0 ? (
                  <p className="text-xs text-gray-500">No late or damage charges recorded yet.</p>
                ) : (
                  <div className="divide-y divide-gray-100 text-sm">
                    {statsData.charges_breakdown?.map((c, i) => (
                      <div key={i} className="py-2 flex justify-between">
                        <span className="uppercase font-semibold text-gray-700">
                          {c.charge_type} ({c.count}x)
                        </span>
                        <span className="font-bold text-[#FF6B00]">{formatPHP(c.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-card border border-gray-200 p-5 shadow-sm space-y-3">
                <h3 className="font-heading font-bold text-base text-[#1F2328]">Recent Customer Ratings</h3>
                {statsData.feedback?.length === 0 ? (
                  <p className="text-xs text-gray-500">No customer ratings submitted yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {statsData.feedback?.map((f) => (
                      <div key={f.id} className="bg-gray-50 p-3 rounded-lg border border-gray-200 text-xs">
                        <div className="flex justify-between font-bold text-[#1F2328]">
                          <span>
                            {f.customer_name} ({f.booking_no})
                          </span>
                          <span className="text-[#F9A825]">{'★'.repeat(Number(f.rating))}</span>
                        </div>
                        <p className="text-gray-600 mt-1">{f.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
