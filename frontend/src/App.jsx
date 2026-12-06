import React, { useState, useEffect } from 'react';
import { Shield, LogOut, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { apiRequest } from './api';
import CustomerPortal from './components/CustomerPortal';
import StaffAdminPortal from './components/StaffAdminPortal';
import { QRCodeSVG, StatusBadge, formatPHP, formatDateTime } from './components/QRCodeSVG';

export default function App() {
  // Visitors start signed out so customers sign in or create an account, and staff/admin sign in with their credentials
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('helmethub_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Page routes: 'home' | 'login' | 'signup' | 'account' | 'staff'
  const [route, setRoute] = useState(() => {
    try {
      const saved = localStorage.getItem('helmethub_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.role === 'admin' || parsed.role === 'staff') return 'staff';
      }
    } catch {}
    return 'home';
  });

  const [toast, setToast] = useState(null);

  // Auth form state matching Website Design Creation (Copy) (2).make
  const [authLastName, setAuthLastName] = useState('');
  const [authFirstName, setAuthFirstName] = useState('');
  const [authMiddleInitial, setAuthMiddleInitial] = useState('');
  const [authSuffix, setAuthSuffix] = useState('');
  const [authGender, setAuthGender] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authPending, setAuthPending] = useState(false);

  // Customer Account page bookings
  const [customerBookings, setCustomerBookings] = useState([]);

  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const saveSessionUser = (u) => {
    setUser(u);
    if (u) {
      localStorage.setItem('helmethub_user', JSON.stringify(u));
    } else {
      localStorage.removeItem('helmethub_user');
    }
  };

  // On page load, ask the server who is really signed in (the PHP session is the source of truth;
  // localStorage is only a display cache and is replaced/cleared by this check)
  useEffect(() => {
    apiRequest('me')
      .then((res) => {
        const serverUser = res.user || null;
        saveSessionUser(serverUser);
        if (!serverUser) {
          setRoute((r) => (r === 'staff' || r === 'account' ? 'home' : r));
        } else if (serverUser.role === 'customer') {
          setRoute((r) => (r === 'staff' ? 'account' : r));
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user && user.role === 'customer' && route === 'account') {
      apiRequest('bookings')
        .then((res) => setCustomerBookings(res.bookings || []))
        .catch(() => {});
    }
  }, [user, route]);

  const handleLogout = async () => {
    try {
      await apiRequest('logout', { method: 'POST' });
    } catch {}
    saveSessionUser(null);
    setRoute('home');
    showToast('Signed out of HelmetHub.', 'info');
  };

  const handleAuthSubmit = async (e, mode) => {
    e.preventDefault();
    setAuthError('');
    setAuthPending(true);

    try {
      if (mode === 'login') {
        const res = await apiRequest('login', {
          method: 'POST',
          body: { email: authEmail.trim(), password: authPassword },
        });
        const loggedUser = res.user;
        saveSessionUser(loggedUser);
        setAuthPassword('');

        // Separate routing by role: Admin & Staff go to Staff/Admin Console; Customers go to Customer Account / Website
        if (loggedUser.role === 'admin' || loggedUser.role === 'staff') {
          setRoute('staff');
          showToast(
            `Signed in as ${loggedUser.full_name} (${loggedUser.role.toUpperCase()} Panel)`,
            'success'
          );
        } else {
          setRoute('account');
          showToast(`Welcome back, ${loggedUser.full_name}!`, 'success');
        }
      } else {
        if (!authLastName.trim() || !authFirstName.trim()) {
          setAuthError('Please enter both your last name and first name.');
          setAuthPending(false);
          return;
        }
        if (!authGender) {
          setAuthError('Please select your gender.');
          setAuthPending(false);
          return;
        }
        const res = await apiRequest('register', {
          method: 'POST',
          body: {
            last_name: authLastName.trim(),
            first_name: authFirstName.trim(),
            middle_initial: authMiddleInitial.trim(),
            suffix: authSuffix.trim(),
            gender: authGender,
            email: authEmail.trim(),
            phone: authPhone.trim(),
            password: authPassword,
          },
        });
        const newUser = res.user;
        saveSessionUser(newUser);
        setAuthLastName('');
        setAuthFirstName('');
        setAuthMiddleInitial('');
        setAuthSuffix('');
        setAuthGender('');
        setAuthPassword('');
        setRoute('account');
        showToast(`Account created! Welcome to HelmetHub, ${newUser.full_name}.`, 'success');
      }
    } catch (err) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setAuthPending(false);
    }
  };

  // =====================================================================
  // 1. LOGIN & SIGNUP FULL-PAGE SCREEN (Exact Figma Make (Copy) (2).make UI)
  // =====================================================================
  if (route === 'login' || route === 'signup') {
    const isSignup = route === 'signup';
    return (
      <main className="auth-shell">
        <div className="auth-grid" aria-hidden="true" />
        <div className="relative z-10 w-full max-w-md">
          <button
            type="button"
            onClick={() => {
              setAuthError('');
              setRoute('home');
            }}
            className="mb-8 inline-flex items-center gap-2 text-sm font-bold text-white/65 transition hover:text-white"
          >
            <span aria-hidden="true">←</span> Back to HelmetHub
          </button>

          <div className="rounded-3xl border border-white/10 bg-white/[0.07] p-6 shadow-2xl backdrop-blur-xl sm:p-9">
            <div className="mb-8">
              <p className="eyebrow">
                {isSignup ? 'Customer account' : 'HelmetHub Sign In'}
              </p>
              <h1 className="mt-2 text-4xl font-extrabold tracking-[-0.055em] text-white">
                {isSignup ? 'Ride with us.' : 'Welcome back.'}
              </h1>
              <p className="mt-3 text-sm leading-6 text-white/55">
                {isSignup
                  ? 'Create your customer account to book helmets, view your QR pass, and track rentals.'
                  : 'Sign in with your customer account, or use your Staff / Admin credentials.'}
              </p>
            </div>

            <form
              onSubmit={(e) => handleAuthSubmit(e, isSignup ? 'signup' : 'login')}
              className="space-y-5"
            >
              {isSignup && (
                <>
                  <label className="block">
                    <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                      Last Name
                    </span>
                    <input
                      type="text"
                      required
                      value={authLastName}
                      onChange={(e) => setAuthLastName(e.target.value)}
                      placeholder="Dela Cruz"
                      className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                      First Name
                    </span>
                    <input
                      type="text"
                      required
                      value={authFirstName}
                      onChange={(e) => setAuthFirstName(e.target.value)}
                      placeholder="Juan"
                      className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-4">
                    <label className="block">
                      <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                        M.I.
                      </span>
                      <input
                        type="text"
                        maxLength={5}
                        value={authMiddleInitial}
                        onChange={(e) => setAuthMiddleInitial(e.target.value)}
                        placeholder="A."
                        className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                      />
                    </label>

                    <label className="block">
                      <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                        Suffix <span className="font-semibold normal-case text-white/35">(Optional)</span>
                      </span>
                      <input
                        type="text"
                        maxLength={15}
                        value={authSuffix}
                        onChange={(e) => setAuthSuffix(e.target.value)}
                        placeholder="Jr., Sr., III"
                        className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                      Gender
                    </span>
                    <select
                      required
                      value={authGender}
                      onChange={(e) => setAuthGender(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                    >
                      <option value="" className="bg-[#181b20] text-white/60">
                        Select gender
                      </option>
                      <option value="Male" className="bg-[#181b20] text-white">
                        Male
                      </option>
                      <option value="Female" className="bg-[#181b20] text-white">
                        Female
                      </option>
                      <option value="Other" className="bg-[#181b20] text-white">
                        Other
                      </option>
                      <option value="Prefer not to say" className="bg-[#181b20] text-white">
                        Prefer not to say
                      </option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                      Mobile phone
                    </span>
                    <input
                      type="text"
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      placeholder="0917xxxxxxx"
                      className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                    />
                  </label>
                </>
              )}

              <label className="block">
                <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                  Email address
                </span>
                <input
                  type="email"
                  required
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={isSignup ? 8 : undefined}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder={isSignup ? 'Create a password (min 8 characters)' : 'Enter your password'}
                  className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                />
              </label>

              {authError && (
                <p
                  className="rounded-xl border border-red-300/20 bg-red-400/10 px-4 py-3 text-sm text-red-100"
                  role="alert"
                >
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authPending}
                className="flex w-full items-center justify-center rounded-xl bg-[#ff6b16] py-4 text-sm font-extrabold uppercase tracking-[0.08em] text-white transition hover:bg-[#e95608] disabled:cursor-wait disabled:opacity-65"
              >
                {authPending
                  ? 'Please wait…'
                  : isSignup
                  ? 'Create account'
                  : 'Sign in'}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-white/55">
              {isSignup ? 'Already have an account?' : 'New customer at HelmetHub?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setRoute(isSignup ? 'login' : 'signup');
                }}
                className="font-bold text-[#ff7a2b] hover:text-[#ff995f]"
              >
                {isSignup ? 'Sign in' : 'Create one'}
              </button>
            </p>
          </div>

          <p className="mt-6 text-center text-xs leading-5 text-white/35">
            Customer accounts are separate from HelmetHub Staff & Admin accounts.
          </p>
        </div>
      </main>
    );
  }

  // =====================================================================
  // 2. PROTECTED CUSTOMER ACCOUNT PAGE (Exact Figma Make /account design + Live Bookings)
  // =====================================================================
  if (route === 'account') {
    if (!user) {
      setRoute('login');
      return null;
    }
    const activeRentalsCount = customerBookings.filter((b) =>
      ['pending', 'confirmed', 'active', 'overdue'].includes(b.status)
    ).length;

    return (
      <main className="min-h-screen bg-[#f4f3ef] px-5 py-8 text-[#171815] sm:py-14">
        <div className="mx-auto max-w-3xl space-y-8">
          <div className="flex items-center justify-between">
            <button
              onClick={() => setRoute('home')}
              className="flex items-center gap-2.5"
              aria-label="HelmetHub home"
            >
              <span className="grid size-9 place-items-center rounded-full bg-[#ff6b16] text-white">
                <span className="text-lg font-black">H</span>
              </span>
              <span className="font-extrabold tracking-[-0.04em]">
                HELMET<span className="text-[#ff6b16]">HUB</span>
              </span>
            </button>

            <div className="flex items-center gap-2.5">
              <button
                onClick={() => setRoute('home')}
                className="rounded-full border border-black/15 px-4 py-2.5 text-sm font-bold transition hover:border-[#ff6b16]"
              >
                ← Back to Shop
              </button>
              <button
                onClick={handleLogout}
                className="rounded-full border border-black/15 px-4 py-2.5 text-sm font-bold transition hover:border-[#ff6b16] hover:text-[#e95608]"
              >
                Sign out
              </button>
            </div>
          </div>

          <section className="overflow-hidden rounded-3xl bg-[#1b1d1a] text-white shadow-[0_28px_80px_rgba(20,21,19,0.16)]">
            <div className="border-b border-white/10 p-6 sm:p-10">
              <p className="eyebrow">Your customer account</p>
              <h1 className="mt-2 text-4xl font-extrabold tracking-[-0.055em] sm:text-5xl">
                Ready to ride, {user.full_name.split(' ')[0]}.
              </h1>
              <p className="mt-3 text-sm text-white/50">
                {user.email} · {user.phone}
              </p>
            </div>
            <div className="grid gap-4 p-6 sm:grid-cols-2 sm:p-10">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-white/35">
                  Active rentals
                </span>
                <strong className="mt-6 block text-3xl">{activeRentalsCount}</strong>
                <p className="mt-1 text-sm text-white/45">
                  {activeRentalsCount === 0
                    ? 'No active rentals right now.'
                    : 'Show your QR code below at the shop counter.'}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <span className="text-xs font-extrabold uppercase tracking-[0.12em] text-white/35">
                  Account status
                </span>
                <strong className="mt-6 flex items-center gap-2 text-lg">
                  <span className="size-2.5 rounded-full bg-emerald-400" /> Active Customer
                </strong>
                <p className="mt-2 text-sm text-white/45">Your profile is ready for bookings.</p>
              </div>
            </div>
            <div className="bg-[#ff6b16] p-6 sm:flex sm:items-center sm:justify-between sm:p-8">
              <div>
                <strong className="text-xl">Find your next helmet</strong>
                <p className="mt-1 text-sm text-white/75">Choose a fit and reserve in minutes.</p>
              </div>
              <button
                onClick={() => setRoute('home')}
                className="mt-5 inline-flex rounded-full bg-white px-5 py-3 text-sm font-extrabold text-[#20211f] sm:mt-0"
              >
                Browse helmets
              </button>
            </div>
          </section>

          {/* Customer's Bookings List on Account Page */}
          {customerBookings.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-2xl font-extrabold">Your Bookings ({customerBookings.length})</h2>
              <div className="space-y-3">
                {customerBookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm border border-black/8"
                  >
                    <div className="space-y-1 text-center sm:text-left">
                      <div className="flex items-center justify-center sm:justify-start gap-2">
                        <strong className="text-lg font-extrabold">{b.booking_no}</strong>
                        <StatusBadge status={b.status} />
                      </div>
                      <p className="text-xs text-black/55">
                        Pick-up: {formatDateTime(b.pickup_at)} · Due: {formatDateTime(b.due_at)} ({b.hours} hrs)
                      </p>
                      <p className="text-xs font-semibold text-black/75">
                        {b.helmets?.map((h) => `${h.type_name} (${h.size})`).join(', ')}
                      </p>
                      <p className="text-sm font-extrabold text-[#ff6b16]">
                        Total: {formatPHP(Number(b.rental_total) + Number(b.extras_total))}
                      </p>
                    </div>
                    <div className="flex flex-col items-center">
                      <QRCodeSVG value={b.booking_no} size={84} />
                      <span className="mt-1 font-mono text-[11px] font-bold">{b.booking_no}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    );
  }

  // =====================================================================
  // 3. STAFF OR ADMIN PANEL (Strictly separated from Customer Website)
  // =====================================================================
  if (route === 'staff' && user && (user.role === 'admin' || user.role === 'staff')) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f4f3ef] text-[#171815]">
        <header className="h-16 bg-[#151614] text-white sticky top-0 z-40 px-4 md:px-6 flex items-center justify-between shadow-md no-print">
          <div className="flex items-center space-x-3">
            <span className="grid size-8 place-items-center rounded-full bg-[#ff6b16]">
              <Shield className="w-4 h-4 text-white" />
            </span>
            <span className="font-heading font-extrabold text-lg tracking-tight text-white">
              HELMET<span className="text-[#ff6b16]">HUB</span>
            </span>
            <span className="rounded-full bg-[#ff6b16]/20 border border-[#ff6b16]/40 px-3 py-0.5 text-xs font-extrabold uppercase text-[#ff8a49]">
              {user.role === 'admin' ? 'Owner Console (View Only)' : 'Staff Console'}
            </span>
          </div>

          <div className="flex items-center space-x-3">
            <span className="hidden sm:inline text-xs text-white/70">
              Signed in as <strong>{user.email}</strong>
            </span>
            <button
              onClick={handleLogout}
              className="text-xs font-bold bg-white/10 hover:bg-red-600 text-white px-4 py-2 rounded-full border border-white/20 flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {toast && (
          <div className="fixed top-20 right-4 z-50 max-w-md bg-[#151614] text-white border-l-4 border-[#ff6b16] px-4 py-3 rounded-2xl shadow-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
              {toast.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#ff6b16] shrink-0" />
              )}
              <span>{toast.message}</span>
            </div>
            <button onClick={() => setToast(null)} className="text-white/50 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex-1">
          <StaffAdminPortal user={user} onNotify={showToast} />
        </div>
      </div>
    );
  }

  // =====================================================================
  // 4. PUBLIC / CUSTOMER WEBSITE (Default 'home')
  // =====================================================================
  return (
    <div className="min-h-screen flex flex-col bg-[#f4f3ef] text-[#171815]">
      {toast && (
        <div className="fixed top-20 right-4 z-50 max-w-md bg-[#151614] text-white border-l-4 border-[#ff6b16] px-4 py-3 rounded-2xl shadow-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#ff6b16] shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button onClick={() => setToast(null)} className="text-white/50 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <CustomerPortal
        user={user?.role === 'customer' ? user : null}
        onNotify={showToast}
        onNavigate={(target) => setRoute(target)}
        onLogout={handleLogout}
      />
    </div>
  );
}
