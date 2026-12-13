import React, { useState, useEffect, useMemo } from 'react';
import ThemeToggle from './ThemeToggle';
import { Menu as MenuIcon, X as CloseIcon } from 'lucide-react';

// Homepage sections in the top nav, footer and phone menu (in page order).
// The safety banner belongs to "How it works" (it repeats step 3), add-ons belong to "Rent a helmet".
const NAV_SECTIONS = [
  { id: 'fleet', label: 'Rent a helmet' },
  { id: 'how-it-works', label: 'How it works', alsoCovers: ['safety'] },
  { id: 'reviews', label: 'Reviews' },
  { id: 'faq', label: 'FAQ' },
  { id: 'location', label: 'Location' },
];
import { apiRequest } from '../api';
import { QRCodeSVG, StatusBadge, formatPHP, formatDateTime } from './QRCodeSVG';
import LegalModal from './LegalModal';
import { printReceipt } from './receipt';
import FeedbackModal from './FeedbackModal';

// "07:00" -> "7:00 AM"
const fmt12 = (t = '00:00') => {
  const [h, m] = String(t).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function Icon({ name, size = 20 }) {
  const paths = {
    arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
    bag: (
      <>
        <path d="M6 8h12l1 12H5L6 8Z" />
        <path d="M9 8a3 3 0 0 1 6 0" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7" />
        <path d="M10 19a2 2 0 0 0 4 0" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    helmet: (
      <>
        <path d="M4 15v-3a8 8 0 0 1 16 0v4h-8l-2-4H4" />
        <path d="M4 15h6l2 5H7a3 3 0 0 1-3-3v-2Z" />
      </>
    ),
    minus: <path d="M5 12h14" />,
    plus: <path d="M12 5v14M5 12h14" />,
    close: <path d="M18 6 6 18M6 6l12 12" />,
    shield: (
      <>
        <path d="M12 3 4.5 6v5c0 4.8 3.1 8.2 7.5 10 4.4-1.8 7.5-5.2 7.5-10V6L12 3Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    spark: <path d="m12 3 1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5L12 3Z" />,
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M5 21a7 7 0 0 1 14 0" />
      </>
    ),
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.helmet}
    </svg>
  );
}

const HELMET_META = {
  'Full-face': {
    key: 'full',
    note: 'Maximum coverage',
    image:
      'https://images.unsplash.com/photo-1590506995460-d0d9892b54da?auto=format&fit=crop&w=900&q=85',
  },
  'Half-face': {
    key: 'half',
    note: 'Lightweight comfort',
    image:
      'https://images.unsplash.com/photo-1611004061856-ccc3cbe944b2?auto=format&fit=crop&w=900&q=85',
  },
  'Open-face': {
    key: 'open',
    note: 'Easy city riding',
    image:
      'https://images.unsplash.com/photo-1623038868323-7d39ec58eefe?auto=format&fit=crop&w=900&q=85',
  },
};

const EXTRA_DESCRIPTIONS = {
  Balaclava: 'Fresh & yours to keep',
  Hairnet: 'Hygienic single-use',
  Gloves: 'Grip and protection',
  Raincoat: 'Ready for wet rides',
  Liner: 'Cushioned inner comfort',
  'Phone holder': 'Secure handlebar mount',
};

const pad2 = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// Next full hour from now, inside shop hours (07:00-21:00 by default)
function defaultPickup(openH = 7, closeH = 21) {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  if (d.getHours() >= closeH) {
    d.setDate(d.getDate() + 1);
    d.setHours(openH);
  } else if (d.getHours() < openH) {
    d.setHours(openH);
  }
  return { date: toDateStr(d), time: `${pad2(d.getHours())}:00` };
}

export default function CustomerPortal({
  user,
  onNotify,
  onNavigate,
  onLogout,
}) {
  // Default pick-up = the next full hour today (or tomorrow 07:00 if the shop is already closed)
  const [date, setDate] = useState(() => defaultPickup().date);
  const [time, setTime] = useState(() => defaultPickup().time);
  const [sizes, setSizes] = useState({ 1: 'M', 2: 'L', 3: 'M' });
  const [cardQuantities, setCardQuantities] = useState({ 1: 1, 2: 1, 3: 1 });
  // Each helmet has its OWN duration (e.g. 2 hrs for the rider, 1 hr for a friend)
  const [cardHours, setCardHours] = useState({ 1: 3, 2: 3, 3: 3 });

  // Cart state: each line = { helmet_type_id, name, size, rate, deposit, qty, hours }
  const [cartHelmets, setCartHelmets] = useState([]);
  const sameLine = (h, typeId, size, hrs) =>
    h.helmet_type_id === typeId && h.size === size && h.hours === hrs;

  // Availability is checked for the whole booking window = the longest duration chosen
  const windowHours = useMemo(
    () => Math.max(1, ...Object.values(cardHours), ...cartHelmets.map((h) => h.hours)),
    [cardHours, cartHelmets]
  );
  // e.g. "2 hrs" or "2 & 1 hrs" when helmets have different durations
  const cartHoursLabel = useMemo(() => {
    const list = [...new Set(cartHelmets.map((h) => h.hours))].sort((a, b) => b - a);
    return list.length ? `${list.join(' & ')} ${list.length === 1 && list[0] === 1 ? 'hr' : 'hrs'}` : '';
  }, [cartHelmets]);
  const [selectedExtraIds, setSelectedExtraIds] = useState([]);

  // Modals / Drawers
  const [showCart, setShowCart] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState('summary'); // 'summary' | 'payment'
  const [showBookingsModal, setShowBookingsModal] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  // Top nav stays pinned; it turns solid once the page scrolls past the top
  const [navSolid, setNavSolid] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Which homepage section is on screen (highlighted in the nav)
  const [activeSection, setActiveSection] = useState('');
  useEffect(() => {
    // The active section is the one under a line 40% down the screen
    const ids = NAV_SECTIONS.flatMap((s) => [s.id, ...(s.alsoCovers || [])].map((id) => [id, s.id]));
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.4;
      let current = '';
      for (const [id, navId] of ids) {
        const r = document.getElementById(id)?.getBoundingClientRect();
        if (r && r.top <= line && r.bottom > line) current = navId;
      }
      setActiveSection(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  const goToSection = (id) => {
    setMobileMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };
  useEffect(() => {
    const onScroll = () => setNavSolid(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const [showSizeGuide, setShowSizeGuide] = useState(false);

  // Checkout fields (PDF rules)
  const [depositType, setDepositType] = useState('cash'); // 'cash' | 'id'
  const [idType, setIdType] = useState('PhilSys National ID');
  const [idLast4, setIdLast4] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('gcash'); // 'gcash' | 'cash'
  const [gcashRef, setGcashRef] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false); // customer must tick it themselves
  const [legalDoc, setLegalDoc] = useState(null); // null | 'terms' | 'privacy' | 'account'
  const [reviews, setReviews] = useState({ reviews: [], average: null, total: 0 });
  const [openFaq, setOpenFaq] = useState(0);

  // Live PHP Backend state
  const [catalog, setCatalog] = useState({
    helmet_types: [],
    extras: [],
    damage_types: [],
    settings: {},
  });
  const [myBookings, setMyBookings] = useState([]);
  const [activeBooking, setActiveBooking] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [ratingVal, setRatingVal] = useState(5);
  const [ratingComment, setRatingComment] = useState('');

  const pickupAtStr = `${date} ${time}:00`;
  const todayStr = toDateStr(new Date());

  // Same rules the server checks: not in the past, and during shop hours
  const pickupProblem = useMemo(() => {
    const openT = catalog.settings?.open_time || '07:00';
    const closeT = catalog.settings?.close_time || '21:00';
    const when = new Date(`${date}T${time}:00`);
    if (!date || !time || Number.isNaN(when.getTime())) return 'Choose a pick-up date and time.';
    if (when.getTime() < Date.now() - 5 * 60 * 1000) return 'That pick-up time has already passed.';
    if (time < openT || time >= closeT) return `Pick-up must be during shop hours (${openT} – ${closeT}).`;
    return '';
  }, [date, time, catalog.settings]);

  // Same rule the server checks: every helmet must be back before the shop closes that day
  const returnProblemFor = (hrs) => {
    const closeT = catalog.settings?.close_time || '21:00';
    const when = new Date(`${date}T${time}:00`);
    const close = new Date(`${date}T${closeT}:00`);
    if (Number.isNaN(when.getTime()) || Number.isNaN(close.getTime())) return '';
    const due = new Date(when.getTime() + hrs * 3600 * 1000);
    if (due <= close) return '';
    const maxH = Math.floor((close - when) / 3600000);
    return maxH >= 1
      ? `Return would be after closing (${fmt12(closeT)}). Choose ${maxH} ${maxH === 1 ? 'hr' : 'hrs'} or less, or an earlier pick-up time.`
      : `Too close to closing time (${fmt12(closeT)}). Choose an earlier pick-up time.`;
  };
  const cartReturnProblem = returnProblemFor(Math.max(1, ...cartHelmets.map((h) => h.hours)));

  const loadCatalog = async () => {
    try {
      const data = await apiRequest('catalog', {
        params: { pickup_at: pickupAtStr, hours: windowHours },
      });
      setCatalog(data);
    } catch (err) {
      console.error(err);
    }
  };

  const loadMyBookings = async () => {
    if (!user) {
      setMyBookings([]);
      setActiveBooking(null);
      return;
    }
    try {
      const data = await apiRequest('bookings');
      const list = data.bookings || [];
      setMyBookings(list);
      if (activeBooking) {
        const refreshed = list.find((b) => b.id === activeBooking.id);
        if (refreshed) setActiveBooking(refreshed);
      } else if (list[0]) {
        setActiveBooking(list[0]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const loadNotifications = async () => {
    if (!user) {
      setNotifications([]);
      return;
    }
    try {
      const data = await apiRequest('notifications');
      setNotifications(data.notifications || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, [date, time, windowHours]);

  useEffect(() => {
    loadMyBookings();
    loadNotifications();
  }, [user]);

  // Homepage "What riders say" (real ratings customers left after returning)
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [editingReview, setEditingReview] = useState(null); // the signed-in customer's own review being edited
  const deleteMyReview = async (r) => {
    if (!window.confirm('Delete your review? It will be removed from the website, together with any reply from the shop.')) return;
    try {
      await apiRequest('my_feedback_edit', { method: 'POST', body: { sub_action: 'delete', feedback_id: r.id } });
      onNotify?.('Your review was deleted.', 'success');
      loadReviews();
    } catch (err) {
      onNotify?.(err.message, 'error');
    }
  };
  const [showAllReviews, setShowAllReviews] = useState(false);
  const loadReviews = (all = showAllReviews) =>
    apiRequest('public_reviews', { params: { limit: all ? 100 : 6 } })
      .then((r) => setReviews(r))
      .catch(() => {});
  useEffect(() => {
    loadReviews();
  }, []);

  // Only customers with an account can write feedback; visitors are sent to sign in
  const openFeedback = () => {
    if (user) return setShowFeedbackModal(true);
    onNotify('Please sign in or create an account to leave feedback.', 'info');
    onNavigate('login');
  };

  const helmetsList = useMemo(() => {
    if (catalog.helmet_types.length > 0) {
      return catalog.helmet_types.map((ht) => {
        const meta = HELMET_META[ht.name] || HELMET_META['Full-face'];
        return {
          id: ht.id,
          name: ht.name,
          note: meta.note,
          rate: Number(ht.hourly_rate),
          deposit: Number(ht.deposit_amount),
          image: meta.image,
          availability: ht.availability || { S: 1, M: 2, L: 1, XL: 1 },
        };
      });
    }
    return [
      {
        id: 1,
        name: 'Full-face',
        note: 'Maximum coverage',
        rate: 50,
        deposit: 500,
        image: HELMET_META['Full-face'].image,
        availability: { S: 1, M: 3, L: 1, XL: 1 },
      },
      {
        id: 2,
        name: 'Half-face',
        note: 'Lightweight comfort',
        rate: 40,
        deposit: 300,
        image: HELMET_META['Half-face'].image,
        availability: { S: 1, M: 1, L: 2, XL: 0 },
      },
      {
        id: 3,
        name: 'Open-face',
        note: 'Easy city riding',
        rate: 30,
        deposit: 200,
        image: HELMET_META['Open-face'].image,
        availability: { S: 1, M: 1, L: 1, XL: 1 },
      },
    ];
  }, [catalog.helmet_types]);

  // Total helmets free for the chosen pick-up window (shown in the hero panel)
  const heroAvailableTotal = useMemo(
    () =>
      helmetsList.reduce(
        (sum, h) => sum + Object.values(h.availability || {}).reduce((s, n) => s + Number(n || 0), 0),
        0
      ),
    [helmetsList]
  );

  const extrasList = useMemo(() => {
    if (catalog.extras.length > 0) {
      return catalog.extras;
    }
    return [
      { id: 1, name: 'Balaclava', price: 10, is_returnable: 0 },
      { id: 2, name: 'Hairnet', price: 10, is_returnable: 0 },
      { id: 6, name: 'Gloves', price: 10, is_returnable: 1 },
      { id: 4, name: 'Raincoat', price: 10, is_returnable: 1 },
      { id: 3, name: 'Liner', price: 10, is_returnable: 1 },
      { id: 5, name: 'Phone holder', price: 10, is_returnable: 1 },
    ];
  }, [catalog.extras]);

  // How many of this type + size are already in the cart (all durations together)
  const cartCountFor = (typeId, size) =>
    cartHelmets
      .filter((h) => h.helmet_type_id === typeId && h.size === size)
      .reduce((s, h) => s + (h.qty || 1), 0);

  const hrsText = (n) => `${n} ${n === 1 ? 'hr' : 'hrs'}`;

  const addHelmetToCart = (helmetObj, size, qtyToAdd = 1, hrs = 3) => {
    const selectedSize = size || sizes[helmetObj.id] || 'M';
    const lateReturn = returnProblemFor(hrs);
    if (lateReturn) {
      onNotify(lateReturn, 'error');
      return;
    }
    const maxAvail = helmetObj.availability?.[selectedSize] ?? 0;
    if (maxAvail <= 0) {
      onNotify(`${helmetObj.name} (${selectedSize}) is fully booked for this time slot.`, 'error');
      return;
    }
    if (cartCountFor(helmetObj.id, selectedSize) + qtyToAdd > maxAvail) {
      onNotify(
        `Cannot add more. Only ${maxAvail} units available for ${helmetObj.name} (${selectedSize}).`,
        'error'
      );
      return;
    }

    // Same helmet, size AND duration -> just raise the quantity; a different duration is its own line
    const existingIdx = cartHelmets.findIndex((h) => sameLine(h, helmetObj.id, selectedSize, hrs));
    if (existingIdx >= 0) {
      const newQty = cartHelmets[existingIdx].qty + qtyToAdd;
      setCartHelmets(cartHelmets.map((h, i) => (i === existingIdx ? { ...h, qty: newQty } : h)));
      onNotify(`Updated ${helmetObj.name} (${selectedSize}, ${hrsText(hrs)}) to ${newQty} in cart.`, 'success');
    } else {
      setCartHelmets([
        ...cartHelmets,
        {
          helmet_type_id: helmetObj.id,
          name: helmetObj.name,
          size: selectedSize,
          rate: helmetObj.rate,
          deposit: helmetObj.deposit,
          qty: qtyToAdd,
          hours: hrs,
        },
      ]);
      onNotify(`Added ${qtyToAdd}× ${helmetObj.name} (${selectedSize}) for ${hrsText(hrs)} to cart.`, 'success');
    }
  };

  const updateCartItemQty = (helmetTypeId, size, hrs, delta) => {
    const existing = cartHelmets.find((h) => sameLine(h, helmetTypeId, size, hrs));
    if (!existing) return;

    if (delta < 0 && existing.qty <= 1) {
      removeCartItem(helmetTypeId, size, hrs);
      return;
    }

    if (delta > 0) {
      const helmetMeta = helmetsList.find((h) => h.id === helmetTypeId);
      const maxAvail = helmetMeta?.availability?.[size] ?? 99;
      if (cartCountFor(helmetTypeId, size) + delta > maxAvail) {
        onNotify(`Cannot add more. Only ${maxAvail} units available for ${existing.name} (${size}).`, 'error');
        return;
      }
    }

    setCartHelmets(
      cartHelmets.map((h) => (sameLine(h, helmetTypeId, size, hrs) ? { ...h, qty: h.qty + delta } : h))
    );
  };

  // Change the duration of one cart line (merges with a line that already has that duration)
  const updateCartItemHours = (helmetTypeId, size, hrs, delta) => {
    const newHrs = Math.min(24, Math.max(1, hrs + delta));
    if (newHrs === hrs) return;
    const line = cartHelmets.find((h) => sameLine(h, helmetTypeId, size, hrs));
    if (!line) return;
    const target = cartHelmets.find((h) => sameLine(h, helmetTypeId, size, newHrs));
    if (target) {
      setCartHelmets(
        cartHelmets
          .filter((h) => !sameLine(h, helmetTypeId, size, hrs))
          .map((h) => (sameLine(h, helmetTypeId, size, newHrs) ? { ...h, qty: h.qty + line.qty } : h))
      );
    } else {
      setCartHelmets(
        cartHelmets.map((h) => (sameLine(h, helmetTypeId, size, hrs) ? { ...h, hours: newHrs } : h))
      );
    }
  };

  const removeCartItem = (helmetTypeId, size, hrs) => {
    setCartHelmets(cartHelmets.filter((h) => !sameLine(h, helmetTypeId, size, hrs)));
    onNotify('Helmet removed from cart.', 'info');
  };

  const toggleExtra = (extraId) => {
    setSelectedExtraIds((curr) =>
      curr.includes(extraId) ? curr.filter((id) => id !== extraId) : [...curr, extraId]
    );
  };


  const helmetCount = useMemo(
    () => cartHelmets.reduce((sum, h) => sum + (h.qty || 1), 0),
    [cartHelmets]
  );

  const total = useMemo(() => {
    // each helmet line uses its own hours
    const hSum = cartHelmets.reduce((sum, h) => sum + h.rate * h.hours * (h.qty || 1), 0);
    const eSum = selectedExtraIds.reduce(
      (sum, id) => sum + Number(extrasList.find((e) => e.id === id)?.price ?? 10),
      0
    );
    return hSum + eSum;
  }, [cartHelmets, selectedExtraIds, extrasList]);

  const depositTotal = useMemo(
    () => cartHelmets.reduce((sum, h) => sum + h.deposit * (h.qty || 1), 0),
    [cartHelmets]
  );

  const scrollToFleet = () =>
    document.getElementById('fleet')?.scrollIntoView({ behavior: 'smooth' });

  const handleProceedToCheckout = () => {
    if (!user) {
      setShowCart(false);
      onNotify('Please sign in or create a customer account to complete your booking.', 'info');
      onNavigate?.('login');
      return;
    }
    if (pickupProblem || cartReturnProblem) {
      onNotify(`${pickupProblem || cartReturnProblem} Change the date, time or hours on a helmet card.`, 'error');
      return;
    }
    setCheckoutStep('payment');
  };

  const handleCreateBooking = async () => {
    if (!user) {
      setShowCart(false);
      onNavigate?.('login');
      return;
    }
    if (cartHelmets.length === 0) {
      onNotify('Please select at least one helmet.', 'error');
      return;
    }
    if (!agreeTerms) {
      onNotify('Please agree to the rental terms.', 'error');
      return;
    }
    if (pickupProblem || cartReturnProblem) {
      onNotify(pickupProblem || cartReturnProblem, 'error');
      return;
    }
    if (paymentMethod === 'gcash' && !gcashRef.trim()) {
      onNotify('Enter your GCash reference number.', 'error');
      return;
    }
    if (depositType === 'id' && !/^\d{4}$/.test(idLast4)) {
      onNotify('Enter the last 4 digits of your ID.', 'error');
      return;
    }
    try {
      const flatHelmets = [];
      cartHelmets.forEach((h) => {
        const q = h.qty || 1;
        for (let i = 0; i < q; i++) {
          flatHelmets.push({
            helmet_type_id: h.helmet_type_id,
            size: h.size,
            hours: h.hours, // each helmet's own duration
          });
        }
      });

      const res = await apiRequest('create_booking', {
        method: 'POST',
        body: {
          customer_id: user.id,
          pickup_at: pickupAtStr,
          hours: windowHours,
          helmets: flatHelmets,
          extras: selectedExtraIds.map((id) => ({ extra_id: id, qty: 1 })),
          deposit_type: depositType,
          id_type: depositType === 'id' ? idType : null,
          id_last4: depositType === 'id' ? idLast4 : null,
          payment_method: paymentMethod,
          reference_no: paymentMethod === 'gcash' ? gcashRef : null,
        },
      });
      setCartHelmets([]);
      setSelectedExtraIds([]);
      setShowCart(false);
      setCheckoutStep('summary');
      await loadMyBookings();
      await loadNotifications();
      await loadCatalog();
      setActiveBooking(res.booking);
      setShowBookingsModal(true);
      onNotify(`Booking ${res.booking.booking_no} created! Show your QR code at the shop.`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleExtendBooking = async (bookingId) => {
    try {
      const res = await apiRequest('extend_booking', {
        method: 'POST',
        body: { booking_id: bookingId, extra_hours: 1, user_id: user?.id },
      });
      setActiveBooking(res.booking);
      loadMyBookings();
      onNotify('Extended booking by +1 hour!', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleCancelBooking = async (bookingId) => {
    try {
      const res = await apiRequest('cancel_booking', {
        method: 'POST',
        body: {
          booking_id: bookingId,
          user_id: user?.id,
          cancel_reason: 'Cancelled by customer online',
        },
      });
      setActiveBooking(res.booking);
      loadMyBookings();
      loadCatalog();
      onNotify(`Booking ${res.booking.booking_no} cancelled.`, 'info');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleSubmitFeedback = async (bookingId) => {
    try {
      const res = await apiRequest('submit_feedback', {
        method: 'POST',
        body: {
          booking_id: bookingId,
          customer_id: user?.id,
          rating: ratingVal,
          comment: ratingComment,
        },
      });
      setActiveBooking(res.booking);
      loadMyBookings();
      onNotify('Thank you for rating your ride!', 'success');
      loadReviews();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const unreadNotifs = notifications.filter((n) => Number(n.is_read) === 0).length;

  return (
    <div className="min-h-screen bg-[#f4f3ef] text-[#171815]">
      <header
        className={`fixed inset-x-0 top-0 z-40 border-b text-white transition-colors duration-300 ${
          navSolid || mobileMenuOpen
            ? 'hh-nav-solid border-white/10 bg-[#151614]/95 shadow-lg backdrop-blur-md'
            : 'border-white/15 bg-transparent'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:h-20 sm:px-5 lg:px-10">
          <button
            className="flex items-center gap-2.5"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="HelmetHub home"
          >
            <span className="grid size-8 place-items-center rounded-full bg-[#ff6b16] sm:size-9">
              <Icon name="helmet" size={21} />
            </span>
            <span className="text-lg font-extrabold tracking-[-0.04em] sm:text-xl">
              HELMET<span className="text-[#ff6b16]">HUB</span>
            </span>
          </button>

          <nav
            className="hidden items-center gap-5 text-sm font-semibold lg:flex xl:gap-7"
            aria-label="Main navigation"
          >
            {NAV_SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  goToSection(s.id);
                }}
                aria-current={activeSection === s.id ? 'location' : undefined}
                className={`relative whitespace-nowrap py-1 transition hover:text-[#ff8a49] ${
                  activeSection === s.id
                    ? 'text-[#ff8a49] after:absolute after:inset-x-0 after:-bottom-1 after:h-0.5 after:rounded-full after:bg-[#ff6b16]'
                    : ''
                }`}
              >
                {s.label}
              </a>
            ))}
            {user && (
              <button
                onClick={() => {
                  loadMyBookings();
                  setShowBookingsModal(true);
                }}
                className="flex items-center gap-1.5 transition hover:text-[#ff8a49]"
              >
                My Bookings
                {myBookings.length > 0 && (
                  <span className="rounded-full bg-[#ff6b16] px-2 py-0.5 text-[11px] font-extrabold text-white">
                    {myBookings.length}
                  </span>
                )}
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              className="grid size-10 place-items-center rounded-full border border-white/25 transition hover:bg-white/10 lg:hidden"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <CloseIcon className="h-[18px] w-[18px]" /> : <MenuIcon className="h-[18px] w-[18px]" />}
            </button>
            <ThemeToggle className="border-white/25 text-white hover:bg-white/10" />
            <button
              onClick={() => {
                if (!user) {
                  onNavigate?.('login');
                  return;
                }
                setShowNotifModal(true);
                apiRequest('notifications', {
                  method: 'POST',
                  params: { user_id: user.id },
                }).then(loadNotifications);
              }}
              className="relative grid size-10 place-items-center rounded-full border border-white/25 transition hover:bg-white/10"
              aria-label="Notifications"
            >
              <Icon name="bell" size={19} />
              {unreadNotifs > 0 && (
                <span className="absolute -right-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-[#ff6b16] text-[10px] font-extrabold text-white">
                  {unreadNotifs}
                </span>
              )}
            </button>

            {user ? (
              <button
                onClick={() => onNavigate?.('account')}
                className="hidden items-center gap-2 rounded-full border border-white/25 px-4 py-2.5 text-sm font-bold transition hover:bg-white/10 sm:flex"
              >
                <Icon name="user" size={18} />
                {user.full_name.split(' ')[0]}
              </button>
            ) : (
              <button
                onClick={() => onNavigate?.('login')}
                className="hidden items-center gap-2 rounded-full border border-white/25 px-4 py-2.5 text-sm font-bold transition hover:bg-white/10 sm:flex"
              >
                <Icon name="user" size={18} /> Sign in
              </button>
            )}
          </div>
        </div>

        {/* PHONE MENU: every homepage section (the desktop nav is hidden on phones) */}
        {mobileMenuOpen && (
          <nav
            className="border-t border-white/10 bg-[#151614]/98 px-4 pb-5 pt-2 backdrop-blur-md lg:hidden"
            aria-label="Phone menu"
          >
            {NAV_SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  goToSection(s.id);
                }}
                className={`flex items-center justify-between rounded-xl px-4 py-3.5 text-base font-bold transition hover:bg-white/10 ${
                  activeSection === s.id ? 'bg-white/10 text-[#ff8a49]' : 'text-white'
                }`}
              >
                {s.label}
                <Icon name="arrow" size={16} />
              </a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    loadMyBookings();
                    setShowBookingsModal(true);
                  }}
                  className="rounded-xl border border-white/20 px-4 py-3 text-sm font-bold"
                >
                  My Bookings ({myBookings.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate?.(user ? 'account' : 'login');
                }}
                className={`rounded-xl bg-[#ff6b16] px-4 py-3 text-sm font-extrabold text-white ${user ? '' : 'col-span-2'}`}
              >
                {user ? 'My account' : 'Sign in'}
              </button>
            </div>
          </nav>
        )}
      </header>

      <main>
        {/* HERO SECTION */}
        <section className="relative min-h-[610px] overflow-hidden bg-[#151614] text-white sm:min-h-[720px] lg:min-h-[780px]">
          <img
            src="https://images.unsplash.com/photo-1774705557685-a29c7ef2363b?auto=format&fit=crop&w=1800&q=88"
            alt="Motorcyclist wearing a helmet on a night ride"
            className="absolute inset-0 h-full w-full object-cover object-[62%_center] opacity-70 sm:object-center"
          />
          <div className="hero-overlay absolute inset-0" />
          <div className="relative mx-auto flex min-h-[610px] max-w-[1440px] flex-col justify-center gap-10 px-5 pb-16 pt-28 sm:min-h-[720px] sm:pt-32 lg:min-h-[780px] lg:flex-row lg:items-center lg:justify-between lg:gap-12 lg:px-10 lg:pb-24">
            <div className="max-w-3xl">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/20 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.14em] backdrop-blur-md sm:mb-6 sm:text-xs">
                <span className="size-2 rounded-full bg-[#ff6b16]" /> Ride ready in minutes
              </div>
              <h1 className="max-w-[760px] text-[3.15rem] font-extrabold uppercase leading-[0.9] tracking-[-0.065em] min-[380px]:text-[3.5rem] sm:text-7xl lg:text-[6.4rem]">
                Your ride.
                <br />
                <span className="text-[#ff6b16]">Your safety.</span>
              </h1>
              <p className="mt-5 max-w-[330px] text-sm leading-6 text-white/75 sm:mt-7 sm:max-w-xl sm:text-lg sm:leading-7">
                Clean, certified helmets by the hour. Reserve online, pick up nearby, and ride with
                total confidence.
              </p>
              <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-3 text-[11px] font-semibold text-white/85 sm:mt-8 sm:flex sm:gap-6 sm:text-sm">
                <span className="flex items-center gap-2">
                  <Icon name="check" size={17} /> Sanitized every ride
                </span>
                <span className="flex items-center gap-2">
                  <Icon name="check" size={17} /> From ₱50/hour
                </span>
                <span className="flex items-center gap-2">
                  <Icon name="check" size={17} /> Easy ID deposit
                </span>
              </div>
            </div>

            {/* FIND HELMETS PANEL (right side of the hero): live rates + availability */}
            <aside className="w-full max-w-[400px] shrink-0 rounded-3xl border border-white/15 bg-black/40 p-5 shadow-[0_30px_80px_rgba(0,0,0,0.35)] backdrop-blur-xl sm:p-6">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-white/55">
                  Available now
                </span>
                <span className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                  <span className="size-2 animate-pulse rounded-full bg-emerald-400" /> Live
                </span>
              </div>
              <div className="mt-2 flex items-end gap-2">
                <strong className="text-5xl font-extrabold tracking-tight">
                  {heroAvailableTotal.toLocaleString()}
                </strong>
                <span className="pb-1.5 text-sm text-white/60">helmets ready to rent</span>
              </div>

              <div className="mt-5 divide-y divide-white/10 border-y border-white/10">
                {helmetsList.map((h) => {
                  const free = Object.values(h.availability || {}).reduce((s, n) => s + Number(n || 0), 0);
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={scrollToFleet}
                      className="flex w-full items-center justify-between py-3 text-left transition hover:text-[#ff8a49]"
                    >
                      <span>
                        <span className="block text-sm font-extrabold">{h.name}</span>
                        <span className="block text-[11px] text-white/50">{free} available · S to XL</span>
                      </span>
                      <span className="text-right">
                        <strong className="text-lg">₱{h.rate}</strong>
                        <span className="text-xs text-white/50"> /hr</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                onClick={scrollToFleet}
                className="mt-5 flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-[#ff6b16] px-6 text-sm font-extrabold uppercase tracking-[0.08em] text-white shadow-[0_18px_40px_rgba(255,107,22,0.35)] transition hover:bg-[#e95608] sm:text-base"
              >
                Find helmets <Icon name="arrow" size={18} />
              </button>
              <p className="mt-3 text-center text-[11px] text-white/45">
                Pick your date, time, size and hours on each helmet card.
              </p>
            </aside>
          </div>
        </section>

        {/* FLEET SECTION */}
        <section
          id="fleet"
          className="mx-auto max-w-[1440px] scroll-mt-20 px-4 pb-20 pt-14 sm:px-5 sm:pb-24 sm:pt-20 lg:px-10 lg:pt-24"
        >
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">Choose your coverage</p>
              <h2 className="section-title">Built for every ride.</h2>
            </div>
            <div className="flex flex-col items-start gap-3 md:items-end">
              <p className="max-w-md text-sm leading-6 text-black/55 md:text-right">
                Premium protection for quick city runs, passenger rides, and longer journeys. Every
                helmet is inspected and sanitized.
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-4 sm:mt-10 sm:gap-5 lg:grid-cols-3">
            {helmetsList.map((helmet, index) => {
              const selectedSize = sizes[helmet.id] || 'M';
              const selectedAvail = helmet.availability?.[selectedSize] ?? 0;
              const cardQty = Math.max(1, Math.min(selectedAvail || 1, cardQuantities[helmet.id] || 1));
              const cardHrs = cardHours[helmet.id] || 3; // this card's own duration
              const inCartForThisType = cartHelmets.filter((h) => h.helmet_type_id === helmet.id);
              const inCartThisSize = inCartForThisType.find((h) => h.size === selectedSize && h.hours === cardHrs);
              const totalInCartForType = inCartForThisType.reduce((s, h) => s + (h.qty || 1), 0);

              return (
                <article
                  key={helmet.id}
                  className="group overflow-hidden rounded-2xl bg-white transition duration-300 hover:-translate-y-1 hover:shadow-[0_22px_55px_rgba(26,27,24,0.12)] flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-56 overflow-hidden bg-[#deddd8] sm:h-64">
                      <img
                        src={helmet.image}
                        alt={`${helmet.name} motorcycle helmet`}
                        className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                      <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.12em]">
                        0{index + 1}
                      </span>
                      {totalInCartForType > 0 && (
                        <span className="absolute right-4 top-4 rounded-full bg-[#ff6b16] text-white px-3 py-1.5 text-[11px] font-extrabold tracking-wide shadow-md">
                          {totalInCartForType} in cart
                        </span>
                      )}
                      <div className="absolute bottom-4 left-5 text-white">
                        <p className="text-xs font-semibold text-white/70">{helmet.note}</p>
                        <h3 className="text-3xl font-extrabold tracking-[-0.04em]">{helmet.name}</h3>
                      </div>
                    </div>
                    <div className="p-4 sm:p-5">
                      <div className="flex items-end justify-between border-b border-black/8 pb-4">
                        <div>
                          <strong className="text-2xl tracking-tight">₱{helmet.rate}</strong>
                          <span className="text-sm text-black/45"> / hour</span>
                        </div>
                        <span className="text-xs font-medium text-black/45">
                          ₱{helmet.deposit.toLocaleString()} deposit
                        </span>
                      </div>

                      {/* PICK-UP DATE & TIME are shared by the booking; DURATION is per helmet */}
                      <div className="pt-4 sm:pt-5">
                        <div className="mb-2.5 text-xs font-bold uppercase tracking-[0.1em]">Pick-up &amp; duration</div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="rounded-xl border border-black/12 px-3 py-2 transition focus-within:border-[#ff6b16]">
                            <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-black/45">
                              <Icon name="calendar" size={13} /> Date
                            </span>
                            <input
                              type="date"
                              value={date}
                              min={todayStr}
                              onChange={(event) => setDate(event.target.value)}
                              className="mt-0.5 w-full bg-transparent text-sm font-bold text-[#171815] outline-none"
                            />
                          </label>
                          <label className="rounded-xl border border-black/12 px-3 py-2 transition focus-within:border-[#ff6b16]">
                            <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-black/45">
                              <Icon name="clock" size={13} /> Time
                            </span>
                            <input
                              type="time"
                              value={time}
                              onChange={(event) => setTime(event.target.value)}
                              className="mt-0.5 w-full bg-transparent text-sm font-bold text-[#171815] outline-none"
                            />
                          </label>
                        </div>
                        {(pickupProblem || returnProblemFor(cardHrs)) && (
                          <p className="mt-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-600">{pickupProblem || returnProblemFor(cardHrs)}</p>
                        )}
                        <div className="mt-2 flex items-center justify-between rounded-xl border border-black/5 bg-[#f7f6f2] p-2.5 px-3.5">
                          <div>
                            <span className="block text-[11px] font-extrabold uppercase tracking-wider text-black/60">
                              Duration
                            </span>
                            <span className="block text-[10px] text-black/40">
                              ₱{(helmet.rate * cardHrs).toLocaleString()} per helmet for {hrsText(cardHrs)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={cardHrs <= 1}
                              onClick={() => setCardHours((p) => ({ ...p, [helmet.id]: Math.max(1, cardHrs - 1) }))}
                              className="size-8 rounded-lg bg-white border border-black/15 flex items-center justify-center font-bold text-base text-black disabled:opacity-30 hover:bg-[#ff6b16] hover:text-white transition shadow-xs"
                              aria-label="Decrease hours"
                            >
                              -
                            </button>
                            <span className="min-w-10 text-center font-extrabold text-sm text-[#171815]">
                              {cardHrs} <span className="font-medium text-black/45">hrs</span>
                            </span>
                            <button
                              type="button"
                              disabled={cardHrs >= 24}
                              onClick={() => setCardHours((p) => ({ ...p, [helmet.id]: Math.min(24, cardHrs + 1) }))}
                              className="size-8 rounded-lg bg-white border border-black/15 flex items-center justify-center font-bold text-base text-black disabled:opacity-30 hover:bg-[#ff6b16] hover:text-white transition shadow-xs"
                              aria-label="Increase hours"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* CHOOSE SIZE */}
                      <div className="pt-4 pb-3 sm:pt-5 sm:pb-3">
                        <div className="mb-2.5 flex justify-between text-xs font-bold uppercase tracking-[0.1em]">
                          <span>Choose size</span>
                          <button
                            type="button"
                            onClick={() => setShowSizeGuide(true)}
                            className="normal-case tracking-normal text-black/40 underline hover:text-[#ff6b16]"
                          >
                            Size guide
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-2">
                          {Object.entries(helmet.availability).map(([size, count]) => (
                            <button
                              key={size}
                              type="button"
                              disabled={count === 0}
                              onClick={() => {
                                setSizes((current) => ({ ...current, [helmet.id]: size }));
                                setCardQuantities((prev) => ({
                                  ...prev,
                                  [helmet.id]: Math.min(count || 1, prev[helmet.id] || 1),
                                }));
                              }}
                              className={`size-chip ${selectedSize === size ? 'size-chip-active' : ''}`}
                            >
                              <span>{size}</span>
                              <small>{count === 0 ? 'Full' : `${count} left`}</small>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* QUANTITY PICKER FOR CHOSEN SIZE */}
                      <div className="mb-4 rounded-xl bg-[#f7f6f2] p-2.5 px-3.5 border border-black/5">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="block text-[11px] font-extrabold uppercase tracking-wider text-black/60">
                              Quantity (Size {selectedSize}):
                            </span>
                            <span className="block text-[10px] text-black/40">
                              {selectedAvail > 0 ? `${selectedAvail} available for this slot` : 'Fully booked'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={selectedAvail === 0 || cardQty <= 1}
                              onClick={() =>
                                setCardQuantities((prev) => ({
                                  ...prev,
                                  [helmet.id]: Math.max(1, cardQty - 1),
                                }))
                              }
                              className="size-8 rounded-lg bg-white border border-black/15 flex items-center justify-center font-bold text-base text-black disabled:opacity-30 hover:bg-[#ff6b16] hover:text-white transition shadow-xs"
                              aria-label="Decrease quantity"
                            >
                              -
                            </button>
                            <span className="w-6 text-center font-extrabold text-sm text-[#171815]">
                              {selectedAvail === 0 ? 0 : cardQty}
                            </span>
                            <button
                              type="button"
                              disabled={selectedAvail === 0 || cardQty >= selectedAvail}
                              onClick={() =>
                                setCardQuantities((prev) => ({
                                  ...prev,
                                  [helmet.id]: Math.min(selectedAvail, cardQty + 1),
                                }))
                              }
                              className="size-8 rounded-lg bg-white border border-black/15 flex items-center justify-center font-bold text-base text-black disabled:opacity-30 hover:bg-[#ff6b16] hover:text-white transition shadow-xs"
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* IN-CART BREAKDOWN FOR THIS HELMET TYPE */}
                      {inCartForThisType.length > 0 && (
                        <div className="mb-4 rounded-xl bg-[#eef7ef] border border-[#27722e]/15 p-2.5 px-3 text-xs text-[#206326]">
                          <div className="flex items-center justify-between font-bold mb-1.5 pb-1 border-b border-[#27722e]/10">
                            <span>In Cart: {totalInCartForType} {totalInCartForType === 1 ? 'helmet' : 'helmets'}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setCheckoutStep('summary');
                                setShowCart(true);
                              }}
                              className="text-[11px] underline font-extrabold hover:text-[#171815]"
                            >
                              View Cart →
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            {inCartForThisType.map((item) => (
                              <div key={`${item.size}_${item.hours}`} className="flex items-center justify-between text-xs">
                                <span>
                                  Size <strong>{item.size}</strong> · {hrsText(item.hours)}: {item.qty} {item.qty === 1 ? 'unit' : 'units'} (₱{(item.rate * item.hours * item.qty).toLocaleString()})
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => updateCartItemQty(helmet.id, item.size, item.hours, -1)}
                                    className="size-5 rounded bg-white text-black font-bold flex items-center justify-center border border-black/10 hover:bg-red-50 hover:text-red-600 shadow-xs"
                                    title="Decrease quantity"
                                  >
                                    -
                                  </button>
                                  <span className="w-4 text-center font-extrabold text-xs">{item.qty}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateCartItemQty(helmet.id, item.size, item.hours, 1)}
                                    className="size-5 rounded bg-white text-black font-bold flex items-center justify-center border border-black/10 hover:bg-[#ff6b16] hover:text-white shadow-xs"
                                    title="Increase quantity"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* ADD BUTTON */}
                      <button
                        type="button"
                        disabled={selectedAvail === 0}
                        onClick={() => addHelmetToCart(helmet, selectedSize, cardQty, cardHrs)}
                        className={`flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-extrabold transition shadow-xs ${
                          selectedAvail === 0
                            ? 'bg-black/10 text-black/35 cursor-not-allowed'
                            : inCartThisSize
                            ? 'bg-[#1c1e1b] text-white hover:bg-[#ff6b16]'
                            : 'bg-[#ff6b16] text-white hover:bg-[#e95608]'
                        }`}
                      >
                        <Icon name="plus" size={18} />
                        {selectedAvail === 0
                          ? `Size ${selectedSize} Sold Out`
                          : inCartThisSize
                          ? `Add ${cardQty} more ${helmet.name} (${selectedSize}) · ${hrsText(cardHrs)}`
                          : `Add ${cardQty} ${helmet.name} (${selectedSize}) · ${hrsText(cardHrs)}`}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* DARK EXTRAS SHOWCASE */}
          <div className="mt-14 grid overflow-hidden rounded-2xl bg-[#1b1d1a] text-white sm:mt-20 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="relative min-h-52 overflow-hidden sm:min-h-80">
              <img
                src="https://images.unsplash.com/photo-1636012564241-38e6256ba1d4?auto=format&fit=crop&w=1100&q=85"
                alt="Motorcyclist riding through a forest"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#1b1d1a]/80" />
            </div>
            <div className="flex flex-col justify-center p-5 sm:p-12 lg:p-16">
              <p className="eyebrow text-[#ff7a2b]">Add what you need</p>
              <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.05em] sm:text-5xl">
                Small extras.
                <br />
                Better rides.
              </h2>
              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                {extrasList.map((ex) => {
                  const selected = selectedExtraIds.includes(ex.id);
                  const desc =
                    EXTRA_DESCRIPTIONS[ex.name] ||
                    (ex.is_returnable ? 'Returned after ride' : 'Yours to keep');
                  return (
                    <button
                      key={ex.id}
                      onClick={() => toggleExtra(ex.id)}
                      className={`flex items-center gap-3 rounded-xl border p-4 text-left transition ${
                        selected
                          ? 'border-[#ff6b16] bg-[#ff6b16]/12'
                          : 'border-white/12 bg-white/5 hover:border-white/30'
                      }`}
                    >
                      <span
                        className={`grid size-9 shrink-0 place-items-center rounded-lg ${
                          selected ? 'bg-[#ff6b16]' : 'bg-white/10'
                        }`}
                      >
                        <Icon name={selected ? 'check' : 'spark'} size={17} />
                      </span>
                      <span className="flex-1">
                        <strong className="block text-sm">{ex.name}</strong>
                        <small className="text-white/45">{desc}</small>
                      </span>
                      <strong className="text-sm">₱{Number(ex.price ?? 10)}</strong>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS SECTION */}
        <section id="how-it-works" className="border-y border-black/8 bg-white py-18 sm:py-24">
          <div className="mx-auto max-w-[1200px] px-5">
            <div className="text-center">
              <p className="eyebrow">Simple by design</p>
              <h2 className="section-title">Book. Pick up. Ride.</h2>
            </div>
            <div className="mt-14 grid gap-10 md:grid-cols-3">
              {[
                [
                  '01',
                  'Reserve online',
                  'Choose your helmet, size, and rental time. Live availability means no guesswork.',
                ],
                [
                  '02',
                  'Pick up nearby',
                  'Show your booking, leave a cash or valid ID deposit, and get fitted in minutes.',
                ],
                [
                  '03',
                  'Ride protected',
                  'Return on time and we’ll inspect, sanitize, and make it ready for the next rider.',
                ],
              ].map(([number, title, copy]) => (
                <div key={number} className="relative border-t border-black/15 pt-6">
                  <span className="absolute right-0 top-5 text-xs font-extrabold text-[#ff6b16]">
                    {number}
                  </span>
                  <div className="mb-5 grid size-12 place-items-center rounded-full bg-[#f0eee8] text-[#ff6b16]">
                    <Icon
                      name={number === '01' ? 'calendar' : number === '02' ? 'bag' : 'shield'}
                      size={22}
                    />
                  </div>
                  <h3 className="text-xl font-extrabold">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-black/50">{copy}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SAFETY BANNER */}
        <section id="safety" className="bg-[#ff6b16] py-12 text-white">
          <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-5 md:flex-row md:items-center">
            <div className="flex items-center gap-4">
              <span className="grid size-14 place-items-center rounded-full bg-white/15">
                <Icon name="shield" size={27} />
              </span>
              <div>
                <h2 className="text-2xl font-extrabold">Clean gear. Clear standards.</h2>
                <p className="mt-1 text-sm text-white/75">
                  Every return is inspected and fully sanitized before the next ride.
                </p>
              </div>
            </div>
            <button
              onClick={scrollToFleet}
              className="rounded-full bg-white px-6 py-3 text-sm font-extrabold text-[#20211f] transition hover:bg-[#20211f] hover:text-white"
            >
              Choose your helmet
            </button>
          </div>
        </section>

        {/* FEEDBACK: everyone can read it; only customers with an account can write it; staff/owner replies show here */}
        <section id="reviews" className="bg-[#f4f3ef] py-16 sm:py-20">
          <div className="mx-auto max-w-[1200px] px-5">
            <div className="flex flex-col items-start justify-between gap-5 lg:flex-row lg:items-end">
              <div>
                <p className="eyebrow">Customer feedback</p>
                <h2 className="section-title">What riders say</h2>
                <p className="mt-2 text-sm text-black/55">
                  Real feedback from HelmetHub customers, with replies from our team.
                </p>
              </div>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-stretch">
                {reviews.total > 0 && (
                  <div className="flex items-center gap-4 rounded-2xl bg-white px-5 py-3 shadow-sm">
                    <div className="text-center">
                      <div className="text-3xl font-extrabold leading-none">{reviews.average}</div>
                      <div className="mt-1 text-sm text-[#ff6b16]">{'★'.repeat(Math.round(reviews.average || 0))}</div>
                      <div className="text-[11px] text-black/45">{reviews.total} feedback</div>
                    </div>
                    <div className="space-y-0.5">
                      {[5, 4, 3, 2, 1].map((n) => {
                        const c = reviews.stars?.[n] || 0;
                        return (
                          <div key={n} className="flex items-center gap-2 text-[11px] text-black/50">
                            <span className="w-3">{n}</span>
                            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-black/8">
                              <span className="block h-full rounded-full bg-[#ff6b16]" style={{ width: `${(c / reviews.total) * 100}%` }} />
                            </span>
                            <span className="w-4 text-right">{c}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={openFeedback}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-[#ff6b16] px-6 py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#e95608]"
                >
                  ✎ {user ? 'Write feedback' : 'Sign in to write feedback'}
                </button>
              </div>
            </div>

            {reviews.reviews.length === 0 ? (
              <div className="mt-8 rounded-2xl border border-dashed border-black/20 bg-white p-10 text-center text-sm text-black/50">
                No feedback yet. Be the first to tell us about your ride!
              </div>
            ) : (
              <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {reviews.reviews.map((r) => (
                  <figure
                    key={r.id}
                    className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm ${r.mine ? 'border-[#ff6b16]/40 ring-1 ring-[#ff6b16]/20' : 'border-black/8'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-lg tracking-wider text-[#ff6b16]" aria-label={`${r.rating} out of 5 stars`}>
                        {'★'.repeat(r.rating)}
                        <span className="text-black/15">{'★'.repeat(5 - r.rating)}</span>
                      </div>
                      {r.verified_rental && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          ✓ Rented with us
                        </span>
                      )}
                    </div>
                    <blockquote className="mt-2 flex-1 text-sm leading-6 text-black/70">
                      {r.comment ? `“${r.comment}”` : 'Rated without a comment.'}
                    </blockquote>
                    <figcaption className="mt-3 text-xs font-bold text-black/50">
                      {r.mine ? 'You' : r.name} · {formatDateTime(r.created_at).split(',')[0]}
                      {r.edited && <span className="font-semibold text-black/40"> · Edited</span>}
                    </figcaption>
                    {r.mine && (
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReview({ id: r.id, rating: r.rating, comment: r.comment, verified_rental: r.verified_rental });
                            setShowFeedbackModal(true);
                          }}
                          className="rounded-full border border-black/15 px-3 py-1 text-[11px] font-bold transition hover:border-[#ff6b16] hover:text-[#e95608]"
                        >
                          ✎ Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMyReview(r)}
                          className="rounded-full border border-black/15 px-3 py-1 text-[11px] font-bold text-red-600 transition hover:border-red-300 hover:bg-red-50"
                        >
                          🗑 Delete
                        </button>
                      </div>
                    )}
                    {r.reply && (
                      <div className="mt-3 rounded-xl border-l-4 border-[#ff6b16] bg-[#fff4eb] px-3 py-2.5">
                        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#ff6b16]">
                          Reply from HelmetHub
                        </div>
                        <p className="mt-1 text-sm leading-5 text-black/70">{r.reply}</p>
                      </div>
                    )}
                  </figure>
                ))}
              </div>
            )}

            {reviews.total > 6 && (
              <div className="mt-6 text-center">
                <button
                  type="button"
                  onClick={() => {
                    const next = !showAllReviews;
                    setShowAllReviews(next);
                    loadReviews(next);
                  }}
                  className="rounded-full border border-black/20 bg-white px-6 py-2.5 text-sm font-bold hover:border-[#ff6b16] hover:text-[#ff6b16]"
                >
                  {showAllReviews ? 'Show less' : `Show all feedback (${reviews.total})`}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-black/8 bg-white py-16 sm:py-20">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 lg:grid-cols-[1fr_1.6fr]">
            <div>
              <p className="eyebrow">Questions</p>
              <h2 className="section-title">Frequently asked</h2>
              <p className="mt-3 text-sm leading-6 text-black/55">
                Can&apos;t find your answer? Call us at{' '}
                <b className="text-black/80">{catalog.settings?.shop_phone || '0917 000 0000'}</b> or visit the shop.
              </p>
              <div className="mt-4 flex gap-3 text-sm font-bold">
                <button type="button" onClick={() => setLegalDoc('terms')} className="text-[#ff6b16] hover:underline">
                  Rental Terms
                </button>
                <button type="button" onClick={() => setLegalDoc('privacy')} className="text-[#ff6b16] hover:underline">
                  Privacy Notice
                </button>
                <button type="button" onClick={() => setLegalDoc('account')} className="text-[#ff6b16] hover:underline">
                  Account Policy
                </button>
              </div>
            </div>
            <div className="divide-y divide-black/8 rounded-2xl border border-black/8">
              {[
                {
                  q: 'What do I need to bring at pick-up?',
                  a: `Your booking QR code (in your account) and the deposit: cash for each helmet, or one valid government ID that we keep until you return.`,
                },
                {
                  q: 'Can I rent helmets for different hours?',
                  a: 'Yes. Each helmet in your cart has its own hours, so you can rent one for 2 hours and another for your friend for 1 hour. Each helmet is due at its own time.',
                },
                {
                  q: 'What if I return late?',
                  a: `You have a ${catalog.settings?.grace_minutes || 15}-minute grace period. After that, it is ₱${catalog.settings?.late_fee_per_hour || 50} per hour for each late helmet. You can also extend from your account before the due time.`,
                },
                {
                  q: 'How do I pay?',
                  a: `By GCash (send to ${catalog.settings?.gcash_number || '09170000000'} and enter the reference number) or cash at the counter. Staff confirm your payment before pick-up.`,
                },
                {
                  q: 'Are the helmets clean?',
                  a: 'Every helmet is inspected and sanitized after each return. Balaclavas and hairnets are new and yours to keep.',
                },
                {
                  q: 'Can I cancel my booking?',
                  a: `Yes, for free from your account before pick-up. If you don't arrive within ${catalog.settings?.no_show_minutes || 30} minutes of your pick-up time, the booking may be marked as a no-show.`,
                },
                {
                  q: 'I forgot my password. What do I do?',
                  a: 'Visit the shop or call us and show a valid ID. Staff will give you a one-time 6-digit code, then tap "Forgot password?" on the sign-in page.',
                },
              ].map((item, i) => (
                <div key={i}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === i ? -1 : i)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-bold hover:bg-black/[0.02]"
                    aria-expanded={openFaq === i}
                  >
                    {item.q}
                    <span className="text-lg text-[#ff6b16]">{openFaq === i ? '−' : '+'}</span>
                  </button>
                  {openFaq === i && <p className="px-5 pb-4 text-sm leading-6 text-black/60">{item.a}</p>}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* LOCATION & CONTACT */}
        <section id="location" className="bg-[#1b1d1a] py-16 text-white sm:py-20">
          <div className="mx-auto grid max-w-[1200px] items-stretch gap-8 px-5 lg:grid-cols-[1fr_1.4fr]">
            <div className="flex flex-col justify-center">
              <p className="eyebrow">Visit the shop</p>
              <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Pick up here.</h2>
              <dl className="mt-6 space-y-4 text-sm">
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-white/45">Address</dt>
                  <dd className="mt-1 text-base font-semibold">{catalog.settings?.shop_address || 'Normal Road, Baliwasan, Zamboanga City'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-white/45">Open daily</dt>
                  <dd className="mt-1 text-base font-semibold">
                    {fmt12(catalog.settings?.open_time || '07:00')} – {fmt12(catalog.settings?.close_time || '21:00')}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wider text-white/45">Call or text</dt>
                  <dd className="mt-1 text-base font-semibold">
                    <a href={`tel:${(catalog.settings?.shop_phone || '').replace(/\s/g, '')}`} className="hover:text-[#ff6b16]">
                      {catalog.settings?.shop_phone || '0917 000 0000'}
                    </a>
                  </dd>
                </div>
                {catalog.settings?.shop_facebook && (
                  <div>
                    <dt className="text-xs font-bold uppercase tracking-wider text-white/45">Facebook</dt>
                    <dd className="mt-1 text-base font-semibold">{catalog.settings.shop_facebook}</dd>
                  </div>
                )}
              </dl>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(catalog.settings?.shop_address || 'Zamboanga City')}`}
                target="_blank"
                rel="noreferrer"
                className="mt-7 inline-flex w-fit items-center gap-2 rounded-full bg-[#ff6b16] px-6 py-3 text-sm font-extrabold hover:bg-[#e95608]"
              >
                Get directions →
              </a>
            </div>
            <div className="min-h-[280px] overflow-hidden rounded-3xl border border-white/10">
              <iframe
                title="HelmetHub location map"
                src={`https://maps.google.com/maps?q=${encodeURIComponent(catalog.settings?.shop_address || 'Zamboanga City')}&z=15&output=embed`}
                className="h-full min-h-[280px] w-full grayscale-[30%]"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          </div>
        </section>
      </main>
      <LegalModal doc={legalDoc} settings={catalog.settings || {}} onClose={() => setLegalDoc(null)} />
      <FeedbackModal
        open={showFeedbackModal}
        editing={editingReview}
        onClose={() => {
          setShowFeedbackModal(false);
          setEditingReview(null);
        }}
        onSubmitted={() => loadReviews()}
        onNotify={onNotify}
      />

      {/* FOOTER */}
      <footer className="bg-[#151614] px-5 pb-28 pt-10 text-white md:py-10">
        <div className="mx-auto flex max-w-[1200px] flex-col items-center justify-between gap-5 border-b border-white/10 pb-8 sm:flex-row">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-full bg-[#ff6b16]">
              <Icon name="helmet" size={18} />
            </span>
            <span className="font-extrabold tracking-tight">
              HELMET<span className="text-[#ff6b16]">HUB</span>
            </span>
          </div>
          <p className="text-xs text-white/40">
            Open daily · {fmt12(catalog.settings?.open_time || '07:00')} – {fmt12(catalog.settings?.close_time || '21:00')} · Safe rides start here.
          </p>
        </div>
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-center gap-x-6 gap-y-2 pt-6 text-xs text-white/45 sm:justify-between">
          <span>© {new Date().getFullYear()} HelmetHub · {catalog.settings?.shop_address || 'Zamboanga City'}</span>
          <span className="flex flex-wrap justify-center gap-x-5 gap-y-2">
            {NAV_SECTIONS.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="hover:text-white">
                {s.label}
              </a>
            ))}
            <button type="button" onClick={() => setLegalDoc('terms')} className="hover:text-white">Rental Terms</button>
            <button type="button" onClick={() => setLegalDoc('privacy')} className="hover:text-white">Privacy</button>
            <button type="button" onClick={() => setLegalDoc('account')} className="hover:text-white">Account Policy</button>
          </span>
        </div>
      </footer>

      {/* FLOATING BOTTOM CART BAR */}
      {helmetCount > 0 && (
        <div className="fixed inset-x-3 bottom-[78px] z-40 mx-auto max-w-[700px] rounded-2xl border border-white/10 bg-[#1b1d1a]/95 p-2.5 text-white shadow-2xl backdrop-blur-xl md:bottom-5">
          <div className="flex items-center gap-3">
            <div className="hidden size-11 place-items-center rounded-xl bg-white/8 sm:grid">
              <Icon name="bag" size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <strong className="block text-sm">
                {helmetCount} {helmetCount === 1 ? 'helmet' : 'helmets'} · {cartHoursLabel}
              </strong>
              <span className="block truncate text-xs text-white/45">
                {selectedExtraIds.length
                  ? `+ ${selectedExtraIds.length} extras`
                  : 'Add extras for a better ride'}
              </span>
            </div>
            <strong className="text-base sm:text-lg">₱{total.toLocaleString()}</strong>
            <button
              onClick={() => {
                setCheckoutStep('summary');
                setShowCart(true);
              }}
              className="flex items-center gap-1 rounded-xl bg-[#ff6b16] px-3 py-3 text-xs font-extrabold hover:bg-[#e95608] sm:gap-2 sm:px-4 sm:text-sm"
            >
              Continue <Icon name="arrow" size={17} />
            </button>
          </div>
        </div>
      )}

      {/* MOBILE BOTTOM NAV */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid h-[68px] grid-cols-3 border-t border-black/8 bg-white/95 px-5 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(0,0,0,0.06)] backdrop-blur-xl md:hidden"
        aria-label="Mobile navigation"
      >
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="mobile-nav-item text-[#ff6b16]"
        >
          <Icon name="helmet" size={20} />
          <span>Home</span>
        </button>
        <button
          onClick={() => {
            if (user) {
              loadMyBookings();
              setShowBookingsModal(true);
            } else {
              scrollToFleet();
            }
          }}
          className="mobile-nav-item"
        >
          <Icon name="bag" size={20} />
          <span>{user ? `Bookings (${myBookings.length})` : 'Book'}</span>
        </button>
        <button
          onClick={() => onNavigate?.(user ? 'account' : 'login')}
          className="mobile-nav-item"
        >
          <Icon name="user" size={20} />
          <span>{user ? user.full_name.split(' ')[0] : 'Profile'}</span>
        </button>
      </nav>

      {/* CHECKOUT DRAWER / MODAL */}
      {showCart && (
        <div
          className="fixed inset-0 z-50 grid place-items-end bg-black/55 p-0 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm sm:place-items-center sm:p-5 overflow-y-auto"
          onMouseDown={() => setShowCart(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl sm:p-8 max-h-[92vh] overflow-y-auto"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">
                  {checkoutStep === 'summary' ? 'Your selection' : 'Step 2 · Deposit & Payment'}
                </p>
                <h2 className="text-3xl font-extrabold tracking-tight">
                  {checkoutStep === 'summary' ? 'Ready to book?' : 'Checkout'}
                </h2>
              </div>
              <button onClick={() => setShowCart(false)} className="stepper-button">
                <Icon name="close" size={16} />
              </button>
            </div>

            {checkoutStep === 'summary' ? (
              <>
                <div className="mt-6 space-y-3 border-y border-black/10 py-5">
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-black/50 mb-1">
                    <span>Selected Helmets ({helmetCount})</span>
                    {cartHelmets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCartHelmets([])}
                        className="text-red-500 hover:underline normal-case font-semibold"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  {cartHelmets.length === 0 ? (
                    <p className="text-center py-6 text-sm text-black/40">No helmets in your cart yet. Choose a helmet above to start.</p>
                  ) : (
                    cartHelmets.map((item) => {
                      const lineRate = item.rate * item.hours * (item.qty || 1);
                      const lineDeposit = item.deposit * (item.qty || 1);
                      return (
                        <div
                          key={`${item.helmet_type_id}_${item.size}_${item.hours}`}
                          className="rounded-2xl border border-black/8 bg-[#faf9f5] p-3.5 sm:p-4 transition"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="font-extrabold text-sm sm:text-base text-[#171815]">
                                  {item.name}
                                </h4>
                                <span className="rounded-full bg-black/8 px-2.5 py-0.5 text-[10px] font-extrabold uppercase">
                                  Size {item.size}
                                </span>
                              </div>
                              <p className="text-xs text-black/55 mt-1">
                                ₱{item.rate}/hr × {hrsText(item.hours)} × {item.qty} {item.qty === 1 ? 'unit' : 'units'}
                              </p>
                              <p className="text-[11px] text-black/45 mt-0.5">
                                Deposit: ₱{lineDeposit.toLocaleString()} (₱{item.deposit.toLocaleString()} ea)
                              </p>
                            </div>
                            <div className="text-right">
                              <strong className="text-base font-extrabold text-[#171815]">
                                ₱{lineRate.toLocaleString()}
                              </strong>
                              <button
                                type="button"
                                onClick={() => removeCartItem(item.helmet_type_id, item.size, item.hours)}
                                className="block text-[11px] text-red-600 hover:underline font-bold mt-1.5 ml-auto"
                              >
                                Remove
                              </button>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-between border-t border-black/6 pt-2.5">
                            <span className="text-xs font-bold text-black/65">
                              Quantity:
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateCartItemQty(item.helmet_type_id, item.size, item.hours, -1)}
                                className="size-7 rounded-lg border border-black/15 bg-white flex items-center justify-center font-bold text-sm hover:bg-gray-100 transition shadow-xs"
                                aria-label="Decrease quantity"
                              >
                                -
                              </button>
                              <span className="w-6 text-center font-extrabold text-sm">
                                {item.qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateCartItemQty(item.helmet_type_id, item.size, item.hours, 1)}
                                className="size-7 rounded-lg border border-black/15 bg-white flex items-center justify-center font-bold text-sm hover:bg-[#ff6b16] hover:text-white transition shadow-xs"
                                aria-label="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          {/* Each helmet line has its own duration (e.g. 1 hr for a friend) */}
                          <div className="mt-2 flex items-center justify-between">
                            <span className="text-xs font-bold text-black/65">Hours:</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={item.hours <= 1}
                                onClick={() => updateCartItemHours(item.helmet_type_id, item.size, item.hours, -1)}
                                className="size-7 rounded-lg border border-black/15 bg-white flex items-center justify-center font-bold text-sm hover:bg-gray-100 disabled:opacity-30 transition shadow-xs"
                                aria-label="Decrease hours"
                              >
                                -
                              </button>
                              <span className="w-12 text-center font-extrabold text-sm">{hrsText(item.hours)}</span>
                              <button
                                type="button"
                                disabled={item.hours >= 24}
                                onClick={() => updateCartItemHours(item.helmet_type_id, item.size, item.hours, 1)}
                                className="size-7 rounded-lg border border-black/15 bg-white flex items-center justify-center font-bold text-sm hover:bg-[#ff6b16] hover:text-white disabled:opacity-30 transition shadow-xs"
                                aria-label="Increase hours"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {selectedExtraIds.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-black/50 block">Selected Extras</span>
                      {selectedExtraIds.map((id) => {
                        const ex = extrasList.find((e) => e.id === id);
                        if (!ex) return null;
                        return (
                          <div key={id} className="flex justify-between items-center text-sm text-black/65 bg-black/4 rounded-xl px-3 py-2">
                            <span>{ex.name}</span>
                            <div className="flex items-center gap-2">
                              <strong>₱{Number(ex.price ?? 10)}</strong>
                              <button
                                type="button"
                                onClick={() => toggleExtra(id)}
                                className="text-xs text-red-500 font-bold hover:underline"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between py-5">
                  <div>
                    <span className="font-bold block">Rental total</span>
                    <span className="text-xs text-black/45">
                      Pick-up: {date} at {time} ({cartHoursLabel})
                    </span>
                  </div>
                  <strong className="text-2xl">₱{total.toLocaleString()}</strong>
                </div>
                <button
                  onClick={handleProceedToCheckout}
                  className="w-full rounded-xl bg-[#ff6b16] py-4 text-sm font-extrabold uppercase tracking-[0.08em] text-white hover:bg-[#e95608]"
                >
                  {user ? 'Proceed to checkout' : 'Sign in to checkout'}
                </button>
                <p className="mt-4 text-center text-xs text-black/40">
                  Deposit is collected separately at pick-up. Free cancellation while pending.
                </p>
              </>
            ) : (
              <div className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-black/55 mb-2">
                    1. Deposit Choice (At Pick-up)
                  </label>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setDepositType('cash')}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        depositType === 'cash'
                          ? 'border-[#ff6b16] bg-[#fff4ed]'
                          : 'border-black/12 bg-white'
                      }`}
                    >
                      <strong className="block text-xs font-extrabold">
                        Cash deposit ₱{depositTotal.toLocaleString()}
                      </strong>
                      <span className="text-[11px] text-black/55">
                        Refundable upon return minus any fees
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDepositType('id')}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        depositType === 'id'
                          ? 'border-[#ff6b16] bg-[#fff4ed]'
                          : 'border-black/12 bg-white'
                      }`}
                    >
                      <strong className="block text-xs font-extrabold">Leave a valid ID</strong>
                      <span className="text-[11px] text-black/55">
                        PhilSys National ID preferred (₱0 cash)
                      </span>
                    </button>
                  </div>

                  {depositType === 'id' && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <select
                        value={idType}
                        onChange={(e) => setIdType(e.target.value)}
                        className="rounded-xl border border-black/15 px-3 py-2 text-xs font-semibold"
                      >
                        <option>PhilSys National ID</option>
                        <option>LTO Driver&apos;s License</option>
                        <option>Passport</option>
                        <option>UMID / Postal ID</option>
                      </select>
                      <input
                        type="text"
                        maxLength={4}
                        placeholder="Last 4 digits (e.g. 4829)"
                        value={idLast4}
                        onChange={(e) => setIdLast4(e.target.value.replace(/\D/g, ''))}
                        className="rounded-xl border border-black/15 px-3 py-2 text-xs font-mono font-bold"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-black/55 mb-2">
                    2. Payment Method (₱{total.toLocaleString()})
                  </label>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('gcash')}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        paymentMethod === 'gcash'
                          ? 'border-[#ff6b16] bg-[#fff4ed]'
                          : 'border-black/12 bg-white'
                      }`}
                    >
                      <strong className="block text-xs font-extrabold">GCash now</strong>
                      <span className="text-[11px] text-black/55">
                        Send to {catalog.settings?.gcash_number || '09170000000'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cash')}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        paymentMethod === 'cash'
                          ? 'border-[#ff6b16] bg-[#fff4ed]'
                          : 'border-black/12 bg-white'
                      }`}
                    >
                      <strong className="block text-xs font-extrabold">Pay at pick-up</strong>
                      <span className="text-[11px] text-black/55">Pay cash at the shop counter</span>
                    </button>
                  </div>

                  {paymentMethod === 'gcash' && (
                    <div className="mt-2.5">
                      <label className="block text-[11px] font-bold text-black/60 mb-1">
                        GCash Reference Number
                      </label>
                      <input
                        type="text"
                        value={gcashRef}
                        onChange={(e) => setGcashRef(e.target.value)}
                        placeholder="Enter GCash Ref No."
                        className="w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-xs font-mono font-bold"
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-[#f4f3ef] p-3.5 text-[11px] text-black/65 space-y-1">
                  <div>
                    • <strong>Late return:</strong> ₱50/hr per helmet after 15-minute grace period.
                  </div>
                  <div>
                    • <strong>Damage fees:</strong> Scratch ₱50 · Broken visor ₱200 · Lost extra ₱100.
                  </div>
                  <label className="flex items-center gap-2 pt-1.5 font-bold text-[#171815] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreeTerms}
                      onChange={(e) => setAgreeTerms(e.target.checked)}
                      className="accent-[#ff6b16]"
                    />
                    <span>
                      I agree to the{' '}
                      <button type="button" onClick={(e) => { e.preventDefault(); setLegalDoc('terms'); }} className="text-[#ff6b16] underline">
                        Rental Terms
                      </button>{' '}
                      &amp; fee schedule
                    </span>
                  </label>
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setCheckoutStep('summary')}
                    className="rounded-xl border border-black/15 px-4 py-3.5 text-xs font-extrabold uppercase"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateBooking}
                    className="flex-1 rounded-xl bg-[#ff6b16] py-3.5 text-xs font-extrabold uppercase tracking-[0.08em] text-white hover:bg-[#e95608]"
                  >
                    Confirm booking · ₱{total.toLocaleString()}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MY BOOKINGS & QR TIMELINE MODAL */}
      {showBookingsModal && (
        <div
          className="fixed inset-0 z-50 grid place-items-end bg-black/60 p-0 sm:place-items-center sm:p-5 overflow-y-auto"
          onMouseDown={() => setShowBookingsModal(false)}
        >
          <div
            className="w-full max-w-2xl rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl sm:p-8 max-h-[92vh] overflow-y-auto"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-4">
              <div>
                <p className="eyebrow">Customer Portal</p>
                <h2 className="text-2xl font-extrabold">My Bookings & QR Pass</h2>
              </div>
              <button onClick={() => setShowBookingsModal(false)} className="stepper-button">
                <Icon name="close" size={16} />
              </button>
            </div>

            {myBookings.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm text-black/55 mb-4">No bookings found for your account yet.</p>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                <div className="flex flex-wrap gap-2">
                  {myBookings.map((b) => (
                    <button
                      key={b.id}
                      onClick={() => setActiveBooking(b)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                        activeBooking?.id === b.id
                          ? 'bg-[#171815] text-white'
                          : 'bg-[#f4f3ef] text-black/60 hover:text-black'
                      }`}
                    >
                      {b.booking_no} · {b.status.toUpperCase()}
                    </button>
                  ))}
                </div>

                {activeBooking && (
                  <div className="space-y-5">
                    {activeBooking.status === 'overdue' && (
                      <div className="rounded-2xl bg-[#ff6b16] p-4 text-white">
                        <strong className="block text-sm">
                          Overdue! ({activeBooking.computed?.minutes_late} mins past due time)
                        </strong>
                        <span className="text-xs text-white/85">
                          Accrued late fee: {formatPHP(activeBooking.computed?.estimated_late_fee)} (₱{catalog.settings?.late_fee_per_hour || 50}/hr per helmet after {catalog.settings?.grace_minutes || 15}-min grace, never more than the lost-helmet fee)
                        </span>
                      </div>
                    )}

                    <div className="flex flex-col items-center justify-between gap-5 rounded-2xl bg-[#f4f3ef] p-5 sm:flex-row">
                      <div className="space-y-2 text-center sm:text-left">
                        <div className="flex items-center justify-center gap-2 sm:justify-start">
                          <span className="text-2xl font-extrabold">{activeBooking.booking_no}</span>
                          <StatusBadge status={activeBooking.status} />
                        </div>
                        <p className="text-xs text-black/55">
                          Pick-up: <strong>{formatDateTime(activeBooking.pickup_at)}</strong> · Due:{' '}
                          <strong>{formatDateTime(activeBooking.due_at)}</strong> ({activeBooking.hours}h)
                        </p>
                        <div className="text-xs font-semibold">
                          Total Paid/Due:{' '}
                          <span className="text-[#ff6b16] font-extrabold">
                            {formatPHP(
                              Number(activeBooking.rental_total) + Number(activeBooking.extras_total)
                            )}
                          </span>{' '}
                          ({activeBooking.payment_method.toUpperCase()})
                        </div>

                        <div className="flex flex-wrap justify-center gap-2 pt-2 sm:justify-start">
                          {['pending', 'confirmed', 'active'].includes(activeBooking.status) && (
                            <button
                              onClick={() => handleExtendBooking(activeBooking.id)}
                              className="rounded-xl bg-[#171815] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#ff6b16]"
                            >
                              + Extend 1 hr
                            </button>
                          )}
                          {['pending', 'confirmed'].includes(activeBooking.status) && (
                            <button
                              onClick={() => handleCancelBooking(activeBooking.id)}
                              className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-extrabold text-red-700"
                            >
                              Cancel Booking
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col items-center rounded-2xl bg-white p-3 shadow-sm">
                        <QRCodeSVG value={activeBooking.booking_no} size={128} />
                        <span className="mt-1.5 font-mono text-xs font-extrabold">
                          {activeBooking.booking_no}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-black/10 p-4 space-y-2 text-xs">
                      <div className="font-extrabold uppercase tracking-wider text-black/45">
                        Booked Helmets & Extras
                      </div>
                      {activeBooking.helmets?.map((bh) => (
                        <div key={bh.id} className="flex justify-between py-1 border-b border-black/5">
                          <span>
                            <strong>{bh.type_name}</strong> · Size {bh.size} · {bh.hours} {Number(bh.hours) === 1 ? 'hr' : 'hrs'}
                            {bh.due_at && <span className="text-black/45"> (due {formatDateTime(bh.due_at)})</span>}{' '}
                            {bh.unit_code && (
                              <span className="ml-1 rounded bg-[#171815] px-1.5 py-0.5 font-mono text-[10px] text-[#ff6b16]">
                                QR: {bh.unit_code}
                              </span>
                            )}
                          </span>
                          <strong>{formatPHP(bh.line_total)}</strong>
                        </div>
                      ))}
                      {activeBooking.extras?.map((be) => (
                        <div key={be.id} className="flex justify-between py-1 text-black/65">
                          <span>
                            Extra: {be.extra_name} × {be.qty}
                          </span>
                          <strong>{formatPHP(be.line_total)}</strong>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => printReceipt(activeBooking, catalog.settings || {})}
                      className="w-full rounded-xl border border-black/15 py-2.5 text-xs font-extrabold uppercase tracking-wider hover:border-[#ff6b16] hover:text-[#ff6b16]"
                    >
                      Print / save receipt
                    </button>

                    {(activeBooking.status === 'completed' || activeBooking.charges?.length > 0) && (
                      <div className="rounded-2xl bg-[#e7f2e8] p-4 text-xs space-y-1.5">
                        <div className="font-extrabold text-[#27722e] uppercase">
                          Return Settlement Summary
                        </div>
                        {activeBooking.charges?.map((c) => (
                          <div key={c.id} className="flex justify-between text-red-700">
                            <span>{c.note}</span>
                            <strong>-{formatPHP(c.amount)}</strong>
                          </div>
                        ))}
                        <div className="flex justify-between border-t border-black/10 pt-2 text-sm font-extrabold text-[#27722e]">
                          <span>Deposit Refund</span>
                          <span>
                            {activeBooking.deposit_type === 'cash'
                              ? formatPHP(activeBooking.deposit_refund)
                              : 'Held ID Returned'}
                          </span>
                        </div>
                      </div>
                    )}

                    {activeBooking.status === 'completed' && !activeBooking.feedback && (
                      <div className="rounded-2xl border border-black/10 p-4 space-y-2.5">
                        <div className="text-xs font-extrabold uppercase">Rate Your Ride (1–5 Stars)</div>
                        <div className="flex gap-2">
                          {[1, 2, 3, 4, 5].map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setRatingVal(st)}
                              className={`text-xl ${
                                st <= ratingVal ? 'text-[#ff6b16]' : 'text-black/20'
                              }`}
                            >
                              ★
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={ratingComment}
                          onChange={(e) => setRatingComment(e.target.value)}
                          placeholder="Leave a quick comment..."
                          className="w-full rounded-xl border border-black/15 px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleSubmitFeedback(activeBooking.id)}
                          className="rounded-xl bg-[#ff6b16] px-4 py-2 text-xs font-extrabold text-white"
                        >
                          Submit Rating
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="text-xs font-extrabold uppercase tracking-wider text-black/45">
                        Booking Status Timeline
                      </div>
                      <div className="space-y-2.5 border-l-2 border-[#ff6b16] pl-4 ml-2">
                        {activeBooking.history?.map((h) => (
                          <div key={h.id} className="text-xs">
                            <div className="flex items-center gap-2">
                              <StatusBadge status={h.status} />
                              <span className="text-[11px] text-black/45">
                                {formatDateTime(h.created_at)}
                              </span>
                            </div>
                            <p className="text-black/70 mt-0.5">{h.note}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* NOTIFICATIONS MODAL */}
      {showNotifModal && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-5 backdrop-blur-sm"
          onMouseDown={() => setShowNotifModal(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <h3 className="text-lg font-extrabold">Notifications</h3>
              <button onClick={() => setShowNotifModal(false)} className="stepper-button">
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="py-6 text-center text-xs text-black/45">No notifications yet.</p>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="rounded-xl bg-[#f4f3ef] p-3.5 text-xs">
                    <strong className="block text-sm">{n.title}</strong>
                    <p className="mt-0.5 text-black/65">{n.message}</p>
                    <span className="mt-1 block text-[10px] text-black/40">
                      {formatDateTime(n.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SIZE GUIDE MODAL */}
      {showSizeGuide && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-5 backdrop-blur-sm"
          onMouseDown={() => setShowSizeGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <h3 className="text-lg font-extrabold">Helmet Size Guide</h3>
              <button onClick={() => setShowSizeGuide(false)} className="stepper-button">
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-black/8">
                <strong>Small (S)</strong>
                <span>55 – 56 cm head circumference</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-black/8">
                <strong>Medium (M)</strong>
                <span>57 – 58 cm head circumference</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-black/8">
                <strong>Large (L)</strong>
                <span>59 – 60 cm head circumference</span>
              </div>
              <div className="flex justify-between py-1.5">
                <strong>Extra Large (XL)</strong>
                <span>61 – 62 cm head circumference</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
