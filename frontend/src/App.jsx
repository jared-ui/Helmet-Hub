import React, { useState, useEffect } from 'react';
import { Shield, LogOut, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { apiRequest } from './api';
import CustomerPortal from './components/CustomerPortal';
import StaffAdminPortal from './components/StaffAdminPortal';
import { QRCodeSVG, StatusBadge, formatPHP, formatDateTime } from './components/QRCodeSVG';
import LegalModal from './components/LegalModal';
import { printReceipt } from './components/receipt';
import FeedbackModal from './components/FeedbackModal';
import ThemeToggle from './components/ThemeToggle';
import PasswordInput from './components/PasswordInput';
import TermsGate from './components/TermsGate';
import { PHONE_HINT, cleanPhone, phoneProblem, passwordProblem, cleanName, cleanMiddleInitial } from './validators';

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
  const [authPassword2, setAuthPassword2] = useState('');
  const [authError, setAuthError] = useState('');
  const [authPending, setAuthPending] = useState(false);

  // Customer Account page bookings
  const [customerBookings, setCustomerBookings] = useState([]);

  // Shop settings (address, phone, fees) for the Terms / Privacy text and receipts
  const [shopSettings, setShopSettings] = useState({});
  const [legalDoc, setLegalDoc] = useState(null); // null | "terms" | "privacy" | "account"
  const [agreeSignup, setAgreeSignup] = useState(false);
  // Scroll-to-accept Terms & Conditions
  const [termsVersion, setTermsVersion] = useState(null); // current version from the server
  const [showSignupTerms, setShowSignupTerms] = useState(false);
  const [termsBusy, setTermsBusy] = useState(false);

  // Forgot password (reset code from staff)
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetPass, setResetPass] = useState("");
  const [resetPass2, setResetPass2] = useState("");

  // Account page: edit profile / change password
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({ full_name: "", email: "", phone: "" });
  const [pwForm, setPwForm] = useState({ current: "", next: "", confirm: "" });
  const [showPwForm, setShowPwForm] = useState(false);

  useEffect(() => {
    apiRequest("catalog")
      .then((c) => {
        setShopSettings(c.settings || {});
        setTermsVersion(c.terms_version || null);
      })
      .catch(() => {});
  }, []);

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
  // Signed-in account deactivated by the Owner -> sign out at once and say why
  const kickedOut = (message) => {
    saveSessionUser(null);
    setRoute('login');
    setAuthError(message || 'This account has been deactivated.');
    showToast(message || 'This account has been deactivated.', 'error');
  };
  useEffect(() => {
    const onDeactivated = (e) => kickedOut(e.detail);
    window.addEventListener('helmethub-deactivated', onDeactivated);
    return () => window.removeEventListener('helmethub-deactivated', onDeactivated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // While signed in, re-check the account every 20 seconds and when the tab is opened again
  useEffect(() => {
    if (!user) return undefined;
    const check = () =>
      apiRequest('me')
        .then((res) => {
          if (res.deactivated) kickedOut('This account has been deactivated. Please contact HelmetHub staff for help.');
          else if (res.deleted) kickedOut('This account no longer exists. Please create a new account or contact HelmetHub staff.');
        })
        .catch(() => {});
    const timer = setInterval(check, 20000);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    apiRequest('me')
      .then((res) => {
        const serverUser = res.user || null;
        if (res.deactivated || res.deleted) {
          kickedOut(
            res.deactivated
              ? 'This account has been deactivated. Please contact HelmetHub staff for help.'
              : 'This account no longer exists. Please create a new account or contact HelmetHub staff.'
          );
          return;
        }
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

  const [myFeedback, setMyFeedback] = useState([]);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [editingFeedback, setEditingFeedback] = useState(null); // feedback being edited (null = writing new)
  const deleteMyFeedback = async (f) => {
    if (!window.confirm('Delete this feedback? It will be removed from the website, together with any reply from the shop.')) return;
    try {
      await apiRequest('my_feedback_edit', { method: 'POST', body: { sub_action: 'delete', feedback_id: f.id } });
      showToast('Feedback deleted.', 'success');
      loadMyFeedback();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
  const loadMyFeedback = () =>
    apiRequest('my_feedback')
      .then((r) => setMyFeedback(r.feedback || []))
      .catch(() => {});

  useEffect(() => {
    if (user && user.role === 'customer' && route === 'account') {
      apiRequest('bookings')
        .then((res) => setCustomerBookings(res.bookings || []))
        .catch(() => {});
      loadMyFeedback();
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
        const signupProblem =
          phoneProblem(authPhone) ||
          passwordProblem(authPassword) ||
          (authPassword !== authPassword2 ? 'Passwords do not match.' : '');
        if (signupProblem) {
          setAuthError(signupProblem);
          setAuthPending(false);
          return;
        }
        if (!agreeSignup) {
          setAuthError('Please read and accept the Terms & Conditions first.');
          setShowSignupTerms(true);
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
            terms_version: termsVersion,
            scrolled_to_end: agreeSignup,
          },
        });
        const newUser = res.user;
        saveSessionUser(newUser);
        setAuthLastName('');
        setAuthFirstName('');
        setAuthMiddleInitial('');
        setAuthSuffix('');
        setAuthGender('');
        setAuthPhone('');
        setAuthPassword('');
        setAuthPassword2('');
        setRoute('account');
        showToast(`Account created! Welcome to HelmetHub, ${newUser.full_name}.`, 'success');
      }
    } catch (err) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setAuthPending(false);
    }
  };

  // Forgot password: email + 6-digit code from staff + new password
  const handleResetPassword = async (e) => {
    e.preventDefault();
    setAuthError('');
    const weak = passwordProblem(resetPass);
    if (weak) return setAuthError(weak);
    if (resetPass !== resetPass2) return setAuthError('The two new passwords do not match.');
    setAuthPending(true);
    try {
      await apiRequest('reset_password', {
        method: 'POST',
        body: { email: resetEmail.trim(), code: resetCode.trim(), new_password: resetPass },
      });
      setAuthEmail(resetEmail.trim());
      setResetCode('');
      setResetPass('');
      setResetPass2('');
      setRoute('login');
      showToast('Password reset! Sign in with your new password.', 'success');
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthPending(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const bad = phoneProblem(profileForm.phone);
    if (bad) return showToast(bad, 'error');
    try {
      const res = await apiRequest('update_profile', { method: 'POST', body: profileForm });
      saveSessionUser({ ...user, ...res.user });
      setEditingProfile(false);
      showToast('Profile updated.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    const weak = passwordProblem(pwForm.next);
    if (weak) return showToast(weak, 'error');
    if (pwForm.next !== pwForm.confirm) return showToast('The two new passwords do not match.', 'error');
    try {
      await apiRequest('change_password', {
        method: 'POST',
        body: { current_password: pwForm.current, new_password: pwForm.next },
      });
      setPwForm({ current: '', next: '', confirm: '' });
      setShowPwForm(false);
      showToast('Password changed.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  // =====================================================================
  // 1. LOGIN & SIGNUP FULL-PAGE SCREEN (Exact Figma Make (Copy) (2).make UI)
  // =====================================================================
  // Pop-up message (toast), shown on every page: sign-in, account, staff console and the shop
  // Signed-in customer or staff who has not accepted the current terms yet (the Owner writes them)
  const mustAcceptTerms =
    Boolean(user && termsVersion && user.role !== 'admin' && user.terms_version !== termsVersion);
  const acceptUpdatedTerms = async () => {
    setTermsBusy(true);
    try {
      const res = await apiRequest('accept_terms', {
        method: 'POST',
        body: { terms_version: termsVersion, scrolled_to_end: true },
      });
      saveSessionUser({ ...user, ...res.user });
      showToast('Thanks! You accepted the updated Terms & Conditions.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setTermsBusy(false);
    }
  };
  const termsGateView = (
    <>
      <TermsGate
        open={showSignupTerms}
        mode="signup"
        version={termsVersion}
        settings={shopSettings}
        onAccept={() => {
          setAgreeSignup(true);
          setShowSignupTerms(false);
          setAuthError('');
        }}
        onDecline={() => {
          setAgreeSignup(false);
          setShowSignupTerms(false);
        }}
      />
      <TermsGate
        open={mustAcceptTerms && !showSignupTerms}
        mode="update"
        version={termsVersion}
        settings={shopSettings}
        busy={termsBusy}
        onAccept={acceptUpdatedTerms}
        onDecline={handleLogout}
      />
    </>
  );

  const toastView = toast && (
    <div
      role="status"
      className="fixed top-20 right-4 z-[70] max-w-md bg-[#151614] text-white border-l-4 border-[#ff6b16] px-4 py-3 rounded-2xl shadow-2xl flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
        {toast.type === 'error' ? (
          <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 text-[#ff6b16] shrink-0" />
        )}
        <span>{toast.message}</span>
      </div>
      <button onClick={() => setToast(null)} className="text-white/50 hover:text-white" aria-label="Close message">
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  if (route === 'login' || route === 'signup') {
    const isSignup = route === 'signup';
    return (
      <main className="auth-shell">
        {toastView}{termsGateView}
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
                      onChange={(e) => setAuthLastName(cleanName(e.target.value))}
                      maxLength={60}
                      autoComplete="family-name"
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
                      onChange={(e) => setAuthFirstName(cleanName(e.target.value))}
                      maxLength={60}
                      autoComplete="given-name"
                      placeholder="Juan"
                      className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-4">
                    <label className="block">
                      <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                        M.I. <span className="font-semibold normal-case text-white/35">(Optional)</span>
                      </span>
                      <input
                        type="text"
                        maxLength={2}
                        value={authMiddleInitial}
                        onChange={(e) => setAuthMiddleInitial(cleanMiddleInitial(e.target.value))}
                        placeholder="A"
                        autoComplete="additional-name"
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
                        onChange={(e) => setAuthSuffix(cleanName(e.target.value))}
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
                      Mobile number
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      maxLength={11}
                      pattern="09[0-9]{9}"
                      title="${PHONE_HINT}"
                      autoComplete="tel-national"
                      value={authPhone}
                      onChange={(e) => setAuthPhone(cleanPhone(e.target.value))}
                      placeholder="09171234567"
                      className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20 font-mono tracking-wider"
                    />
                    <span className={`mt-1.5 block text-xs ${authPhone.length === 11 && !phoneProblem(authPhone) ? 'text-emerald-400' : 'text-white/45'}`}>
                      {authPhone.length === 11 && !phoneProblem(authPhone) ? '✓ Valid mobile number' : `${PHONE_HINT} · ${authPhone.length}/11`}
                    </span>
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
                <PasswordInput
                  key={isSignup ? 'signup-pw' : 'login-pw'}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder={isSignup ? 'Create a password' : 'Enter your password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  showHint={isSignup}
                  className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                />
              </label>

              {isSignup && (
                <label className="block">
                  <span className="mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60">
                    Confirm password
                  </span>
                  <PasswordInput
                    value={authPassword2}
                    onChange={(e) => setAuthPassword2(e.target.value)}
                    placeholder="Type it again"
                    autoComplete="new-password"
                    className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
                  />
                  {authPassword2 && (
                    <span className={`mt-1.5 block text-xs ${authPassword2 === authPassword ? 'text-emerald-400' : 'text-[#ff995f]'}`}>
                      {authPassword2 === authPassword ? '✓ Passwords match' : 'Passwords do not match yet'}
                    </span>
                  )}
                </label>
              )}

              {!isSignup && (
                <div className="-mt-2 text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setResetEmail(authEmail);
                      setRoute('forgot');
                    }}
                    className="text-xs font-bold text-[#ff7a2b] hover:text-[#ff995f]"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {isSignup && (
                <div
                  className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 text-xs leading-5 ${
                    agreeSignup ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-100' : 'border-white/15 bg-white/5 text-white/65'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border text-[11px] font-black ${
                      agreeSignup ? 'border-emerald-400 bg-emerald-500 text-white' : 'border-white/30'
                    }`}
                  >
                    {agreeSignup ? '✓' : ''}
                  </span>
                  <span className="flex-1">
                    {agreeSignup ? (
                      <>
                        You read and accepted the <b>Terms &amp; Conditions</b> (Rental Terms, Privacy Notice and Account
                        Policy).{' '}
                        <button type="button" onClick={() => setShowSignupTerms(true)} className="font-bold text-[#ff7a2b] underline">
                          Read again
                        </button>
                      </>
                    ) : (
                      <>
                        To create an account, read and accept our Terms &amp; Conditions.
                        <button
                          type="button"
                          onClick={() => setShowSignupTerms(true)}
                          className="mt-2 block w-full rounded-lg border border-[#ff7a2b]/60 px-3 py-2 text-center text-[13px] font-extrabold text-[#ff7a2b] transition hover:bg-[#ff7a2b] hover:text-white"
                        >
                          Read &amp; accept the Terms &amp; Conditions
                        </button>
                      </>
                    )}
                  </span>
                </div>
              )}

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
                  setAuthPassword('');
                  setAuthPassword2('');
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
        <LegalModal doc={legalDoc} settings={shopSettings} onClose={() => setLegalDoc(null)} />
      </main>
    );
  }

  // =====================================================================
  // 1b. FORGOT PASSWORD (no email needed: staff give a one-time reset code)
  // =====================================================================
  if (route === 'forgot') {
    const inputCls =
      'w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3.5 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20';
    const labelCls = 'mb-2 block text-xs font-extrabold uppercase tracking-[0.1em] text-white/60';
    return (
      <main className="auth-shell">
        {toastView}{termsGateView}
        <div className="auth-grid" aria-hidden="true" />
        <div className="relative z-10 w-full max-w-md">
          <button
            type="button"
            onClick={() => {
              setAuthError('');
              setRoute('login');
            }}
            className="mb-8 inline-flex items-center gap-2 text-sm font-bold text-white/65 transition hover:text-white"
          >
            <span aria-hidden="true">←</span> Back to sign in
          </button>

          <div className="rounded-3xl border border-white/10 bg-white/[0.07] p-6 shadow-2xl backdrop-blur-xl sm:p-9">
            <p className="eyebrow">Forgot password</p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-white">Reset your password</h1>

            <ol className="mt-5 space-y-2 rounded-2xl border border-white/10 bg-black/20 p-4 text-sm text-white/70">
              <li>
                <b className="text-white">1.</b> Visit the shop{shopSettings.shop_phone ? ` or call ${shopSettings.shop_phone}` : ''} and
                show a valid ID.
              </li>
              <li>
                <b className="text-white">2.</b> Staff will give you a <b className="text-white">6-digit reset code</b> (valid for 30 minutes).
              </li>
              <li>
                <b className="text-white">3.</b> Enter your email, the code and a new password below.
              </li>
            </ol>

            <form onSubmit={handleResetPassword} className="mt-6 space-y-4">
              <label className="block">
                <span className={labelCls}>Email</span>
                <input type="email" required value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} placeholder="you@example.com" className={inputCls} />
              </label>
              <label className="block">
                <span className={labelCls}>Reset code from staff</span>
                <input
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit code"
                  className={`${inputCls} font-mono tracking-[0.3em]`}
                />
              </label>
              <label className="block">
                <span className={labelCls}>New password</span>
                <PasswordInput value={resetPass} onChange={(e) => setResetPass(e.target.value)} placeholder="Create a new password" autoComplete="new-password" showHint className={inputCls} />
              </label>
              <label className="block">
                <span className={labelCls}>Confirm new password</span>
                <PasswordInput value={resetPass2} onChange={(e) => setResetPass2(e.target.value)} placeholder="Type it again" autoComplete="new-password" className={inputCls} />
              </label>
              {authError && (
                <p className="rounded-xl border border-red-300/20 bg-red-400/10 px-4 py-3 text-sm text-red-100" role="alert">
                  {authError}
                </p>
              )}
              <button
                type="submit"
                disabled={authPending}
                className="flex w-full items-center justify-center rounded-xl bg-[#ff6b16] py-4 text-sm font-extrabold uppercase tracking-[0.08em] text-white transition hover:bg-[#e95608] disabled:cursor-wait disabled:opacity-65"
              >
                {authPending ? 'Please wait…' : 'Reset password'}
              </button>
            </form>
          </div>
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
    const openStatuses = ['pending', 'confirmed', 'active', 'overdue'];
    const activeRentalsCount = customerBookings.filter((b) => openStatuses.includes(b.status)).length;
    const completedCount = customerBookings.filter((b) => b.status === 'completed').length;
    const totalSpent = customerBookings
      .filter((b) => !['cancelled', 'no_show'].includes(b.status))
      .reduce((s, b) => s + Number(b.rental_total || 0) + Number(b.extras_total || 0) + Number(b.fees_total || 0), 0);
    const nextBooking = customerBookings
      .filter((b) => openStatuses.includes(b.status))
      .sort((a, b) => String(a.pickup_at).localeCompare(String(b.pickup_at)))[0];
    const hrs = (n) => `${n} ${Number(n) === 1 ? 'hr' : 'hrs'}`;

    return (
      <main className="min-h-screen bg-[#f4f3ef] px-5 py-8 text-[#171815] sm:py-12 lg:px-10">
        <LegalModal doc={legalDoc} settings={shopSettings} onClose={() => setLegalDoc(null)} />
        <FeedbackModal
          open={showFeedbackModal}
          editing={editingFeedback}
          onClose={() => {
            setShowFeedbackModal(false);
            setEditingFeedback(null);
          }}
          onSubmitted={loadMyFeedback}
          onNotify={showToast}
        />
        {toastView}{termsGateView}
        <div className="mx-auto max-w-6xl space-y-8">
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
              <ThemeToggle className="border-black/15 hover:border-[#ff6b16]" />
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

          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            {/* LEFT: welcome + bookings */}
            <div className="space-y-6">
              <section className="overflow-hidden rounded-3xl bg-[#1b1d1a] text-white shadow-[0_28px_80px_rgba(20,21,19,0.16)]">
                <div className="p-6 sm:p-10">
                  <p className="eyebrow">Your customer account</p>
                  <h1 className="mt-2 text-4xl font-extrabold tracking-[-0.055em] sm:text-5xl">
                    Ready to ride, {user.full_name.split(' ')[0]}.
                  </h1>
                  <p className="mt-3 text-sm text-white/50">
                    {user.email} · {user.phone}
                  </p>

                  {nextBooking ? (
                    <div className="mt-7 flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/5 p-5 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <span className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#ff8a49]">
                          Your next ride
                        </span>
                        <div className="mt-1 flex items-center gap-2">
                          <strong className="text-2xl">{nextBooking.booking_no}</strong>
                          <StatusBadge status={nextBooking.status} />
                        </div>
                        <p className="mt-1 text-sm text-white/60">
                          Pick-up {formatDateTime(nextBooking.pickup_at)} · due {formatDateTime(nextBooking.due_at)}
                        </p>
                        <p className="mt-1 text-xs text-white/45">Show this QR code at the shop counter.</p>
                      </div>
                      <div className="self-start rounded-xl bg-white p-2 sm:self-auto">
                        <QRCodeSVG value={nextBooking.booking_no} size={92} />
                      </div>
                    </div>
                  ) : (
                    <div className="mt-7 rounded-2xl border border-dashed border-white/15 p-5 text-sm text-white/55">
                      No upcoming rides. Reserve a helmet and your QR pass will show up here.
                    </div>
                  )}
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
              <section className="space-y-4">
                <h2 className="text-2xl font-extrabold">Your Bookings ({customerBookings.length})</h2>
                {customerBookings.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-black/15 bg-white p-8 text-center text-sm text-black/50">
                    You have no bookings yet.{' '}
                    <button onClick={() => setRoute('home')} className="font-bold text-[#ff6b16] hover:underline">
                      Rent your first helmet →
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {customerBookings.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-start justify-between gap-4 rounded-2xl border border-black/8 bg-white p-5 shadow-sm"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <strong className="text-lg font-extrabold">{b.booking_no}</strong>
                            <StatusBadge status={b.status} />
                          </div>
                          <p className="text-xs text-black/55">
                            Pick-up: {formatDateTime(b.pickup_at)}
                            <br />
                            Due: {formatDateTime(b.due_at)}
                          </p>
                          <p className="text-xs font-semibold text-black/75">
                            {b.helmets?.map((h) => `${h.type_name} (${h.size}, ${hrs(h.hours)})`).join(', ')}
                          </p>
                          <p className="text-sm font-extrabold text-[#ff6b16]">
                            Total: {formatPHP(Number(b.rental_total) + Number(b.extras_total))}
                            {Number(b.fees_total) > 0 && (
                              <span className="ml-1 text-xs font-bold text-red-600">+ {formatPHP(b.fees_total)} fees</span>
                            )}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-center">
                          <QRCodeSVG value={b.booking_no} size={72} />
                          <span className="mt-1 font-mono text-[10px] font-bold">{b.booking_no}</span>
                          <button
                            type="button"
                            onClick={() => printReceipt(b, shopSettings)}
                            className="mt-2 rounded-full border border-black/15 px-2.5 py-1 text-[11px] font-bold hover:border-[#ff6b16] hover:text-[#ff6b16]"
                          >
                            Receipt
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* MY FEEDBACK (with replies from staff / owner) */}
              <section>
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-2xl font-extrabold">My Feedback ({myFeedback.length})</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFeedback(null);
                      setShowFeedbackModal(true);
                    }}
                    className="rounded-full bg-[#ff6b16] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#e95608]"
                  >
                    ✎ Write feedback
                  </button>
                </div>
                {myFeedback.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-black/20 bg-white p-6 text-center text-sm text-black/50">
                    You haven&apos;t written any feedback yet. Tell us how we did!
                  </div>
                ) : (
                  <div className="space-y-3">
                    {myFeedback.map((f) => (
                      <div key={f.id} className="rounded-2xl border border-black/8 bg-white p-4 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-base tracking-wider text-[#ff6b16]">
                            {'★'.repeat(f.rating)}
                            <span className="text-black/15">{'★'.repeat(5 - f.rating)}</span>
                          </span>
                          <span className="text-xs text-black/45">
                            {f.booking_no ? `Rental ${f.booking_no} · ` : ''}
                            {formatDateTime(f.created_at)}
                            {f.updated_at && <span title={`Edited ${formatDateTime(f.updated_at)}`}> · Edited</span>}
                            {Number(f.is_hidden) === 1 && <b className="ml-2 text-red-600">Hidden by staff</b>}
                          </span>
                        </div>
                        {f.comment && <p className="mt-2 text-sm text-black/70">“{f.comment}”</p>}
                        {f.reply ? (
                          <div className="mt-3 rounded-xl border-l-4 border-[#ff6b16] bg-[#fff4eb] px-3 py-2">
                            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#ff6b16]">
                              Reply from HelmetHub · {formatDateTime(f.replied_at)}
                            </div>
                            <p className="mt-1 text-sm text-black/70">{f.reply}</p>
                          </div>
                        ) : (
                          <p className="mt-2 text-xs text-black/40">Waiting for a reply from the shop.</p>
                        )}
                        <div className="mt-3 flex gap-2 border-t border-black/8 pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFeedback(f);
                              setShowFeedbackModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-black/15 px-3.5 py-1.5 text-xs font-bold transition hover:border-[#ff6b16] hover:text-[#e95608]"
                          >
                            ✎ Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMyFeedback(f)}
                            className="inline-flex items-center gap-1.5 rounded-full border border-black/15 px-3.5 py-1.5 text-xs font-bold text-red-600 transition hover:border-red-300 hover:bg-red-50"
                          >
                            🗑 Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* RIGHT: stats + rules + profile */}
            <aside className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Upcoming & active', value: activeRentalsCount },
                  { label: 'Completed rides', value: completedCount },
                  { label: 'Total bookings', value: customerBookings.length },
                  { label: 'Total spent', value: formatPHP(totalSpent) },
                ].map((s) => (
                  <div key={s.label} className="rounded-2xl border border-black/8 bg-white p-4 shadow-sm">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-black/40">{s.label}</span>
                    <strong className="mt-2 block text-2xl font-extrabold">{s.value}</strong>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-black/8 bg-white p-5 shadow-sm">
                <h3 className="text-sm font-extrabold uppercase tracking-[0.1em]">Rental rules</h3>
                <ul className="mt-3 space-y-2.5 text-sm text-black/65">
                  <li>⏱ 15-minute grace period, then ₱50 per hour late, per helmet.</li>
                  <li>🪖 Each helmet can have its own hours (e.g. 1 hr for a friend).</li>
                  <li>💵 Cash deposit or a valid ID is held until you return.</li>
                  <li>🧼 Every helmet is sanitized before the next rider.</li>
                  <li>❌ Free cancellation while your booking is pending or confirmed.</li>
                </ul>
              </div>

              <div className="rounded-2xl border border-black/8 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold uppercase tracking-[0.1em]">Profile</h3>
                  {!editingProfile && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileForm({ full_name: user.full_name || '', email: user.email || '', phone: user.phone || '' });
                        setEditingProfile(true);
                      }}
                      className="text-xs font-bold text-[#ff6b16] hover:underline"
                    >
                      Edit
                    </button>
                  )}
                </div>
                {editingProfile ? (
                  <form onSubmit={handleSaveProfile} className="mt-3 space-y-2.5">
                    {[
                      { k: 'full_name', label: 'Full name', type: 'text' },
                      { k: 'email', label: 'Email', type: 'email' },
                      { k: 'phone', label: 'Mobile number', type: 'tel' },
                    ].map((f) => (
                      <label key={f.k} className="block">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-black/45">{f.label}</span>
                        <input
                          type={f.type}
                          required
                          value={profileForm[f.k]}
                          onChange={(e) => {
                            const v = e.target.value;
                            setProfileForm({ ...profileForm, [f.k]: f.k === 'phone' ? cleanPhone(v) : f.k === 'full_name' ? cleanName(v) : v });
                          }}
                          {...(f.k === 'phone' ? { inputMode: 'numeric', maxLength: 11, pattern: '09[0-9]{9}', title: PHONE_HINT, placeholder: '09171234567' } : {})}
                          className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#ff6b16]"
                        />
                        {f.k === 'phone' && <span className="mt-1 block text-[11px] text-black/45">{PHONE_HINT}</span>}
                      </label>
                    ))}
                    <div className="flex gap-2 pt-1">
                      <button type="submit" className="flex-1 rounded-lg bg-[#ff6b16] py-2 text-sm font-extrabold text-white hover:bg-[#e95608]">
                        Save
                      </button>
                      <button type="button" onClick={() => setEditingProfile(false)} className="flex-1 rounded-lg border border-black/15 py-2 text-sm font-bold">
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-black/45">Name</dt><dd className="text-right font-semibold">{user.full_name}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-black/45">Email</dt><dd className="truncate text-right font-semibold">{user.email}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-black/45">Phone</dt><dd className="text-right font-semibold">{user.phone}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-black/45">Status</dt><dd className="flex items-center gap-1.5 font-semibold text-emerald-700"><span className="size-2 rounded-full bg-emerald-500" /> Active</dd></div>
                  </dl>
                )}

                <div className="mt-4 border-t border-black/8 pt-3">
                  {!showPwForm ? (
                    <button type="button" onClick={() => setShowPwForm(true)} className="text-xs font-bold text-[#ff6b16] hover:underline">
                      Change password
                    </button>
                  ) : (
                    <form onSubmit={handleChangePassword} className="space-y-2.5">
                      {[
                        { k: 'current', label: 'Current password', ac: 'current-password' },
                        { k: 'next', label: 'New password', ac: 'new-password', hint: true },
                        { k: 'confirm', label: 'Confirm new password', ac: 'new-password' },
                      ].map((f) => (
                        <label key={f.k} className="block">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-black/45">{f.label}</span>
                          <div className="mt-1">
                            <PasswordInput
                              autoComplete={f.ac}
                              value={pwForm[f.k]}
                              onChange={(e) => setPwForm({ ...pwForm, [f.k]: e.target.value })}
                              placeholder=""
                              showHint={!!f.hint}
                              hintClassName="text-black/45"
                              okClassName="text-emerald-700"
                              missingClassName="text-[#e95608]"
                              eyeClassName="text-black/40 hover:text-black"
                              className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm outline-none focus:border-[#ff6b16]"
                            />
                          </div>
                        </label>
                      ))}
                      <div className="flex gap-2 pt-1">
                        <button type="submit" className="flex-1 rounded-lg bg-[#1b1d1a] py-2 text-sm font-extrabold text-white hover:bg-[#ff6b16]">
                          Update password
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPwForm(false);
                            setPwForm({ current: '', next: '', confirm: '' });
                          }}
                          className="flex-1 rounded-lg border border-black/15 py-2 text-sm font-bold"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>

              <p className="text-center text-xs text-black/45">
                <button type="button" onClick={() => setLegalDoc('terms')} className="font-semibold hover:text-[#ff6b16]">Rental Terms</button>
                {' · '}
                <button type="button" onClick={() => setLegalDoc('privacy')} className="font-semibold hover:text-[#ff6b16]">Privacy Notice</button>
                {' · '}
                <button type="button" onClick={() => setLegalDoc('account')} className="font-semibold hover:text-[#ff6b16]">Account Policy</button>
              </p>
            </aside>
          </div>
        </div>
      </main>
    );
  }

  // =====================================================================
  // 3. STAFF OR ADMIN PANEL (Strictly separated from Customer Website)
  // =====================================================================
  if (route === 'staff' && user && (user.role === 'admin' || user.role === 'staff')) {
    return (
      <div className="hh-staff min-h-screen flex flex-col bg-[#f4f3ef] text-[#171815]">
        <header className="hh-topbar h-16 bg-[#151614] text-white sticky top-0 z-40 px-4 md:px-6 flex items-center justify-between shadow-md no-print">
          <div className="flex items-center space-x-3">
            <span className="grid size-8 place-items-center rounded-full bg-[#ff6b16]">
              <Shield className="w-4 h-4 text-white" />
            </span>
            <span className="font-heading font-extrabold text-lg tracking-tight text-white">
              HELMET<span className="text-[#ff6b16]">HUB</span>
            </span>
            <span className="hidden sm:inline-block whitespace-nowrap rounded-full bg-[#ff6b16]/20 border border-[#ff6b16]/40 px-3 py-0.5 text-xs font-extrabold uppercase text-[#ff8a49]">
              {user.role === 'admin' ? 'Owner Console (View Only)' : 'Staff Console'}
            </span>
          </div>

          <div className="flex items-center space-x-3">
            <span className="hidden sm:inline text-xs text-white/70">
              Signed in as <strong>{user.email}</strong>
            </span>
            <ThemeToggle className="border-white/20 text-white hover:bg-white/10" />
            <button
              onClick={handleLogout}
              className="whitespace-nowrap text-xs font-bold bg-white/10 hover:bg-red-600 text-white px-4 py-2 rounded-full border border-white/20 flex items-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {toastView}{termsGateView}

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
      {toastView}{termsGateView}

      <CustomerPortal
        user={user?.role === 'customer' ? user : null}
        onNotify={showToast}
        onNavigate={(target) => setRoute(target)}
        onLogout={handleLogout}
      />
    </div>
  );
}
