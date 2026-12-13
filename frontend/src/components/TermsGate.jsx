import React, { useEffect, useRef, useState } from 'react';
import { TermsBody, PrivacyBody, AccountBody } from './LegalModal';

// Scroll-to-accept Terms & Conditions ("clickwrap").
// Shows the Rental Terms, Privacy Notice and Account Policy as one document.
// Accept stays locked until the reader has scrolled to the very end.
//   mode 'signup' : before creating an account (Decline just closes)
//   mode 'update' : a signed-in user must accept a new version (Decline signs them out)
const PARTS = [
  { id: 'tc-terms', label: 'Rental Terms', Body: TermsBody },
  { id: 'tc-privacy', label: 'Privacy Notice', Body: PrivacyBody },
  { id: 'tc-account', label: 'Account Policy', Body: AccountBody },
];

function versionLabel(v) {
  const d = v ? new Date(`${v}T00:00:00`) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })
    : v;
}

export default function TermsGate({ open, mode = 'signup', version, settings = {}, busy = false, onAccept, onDecline }) {
  const boxRef = useRef(null);
  const [progress, setProgress] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [section, setSection] = useState(PARTS[0].id);

  const measure = () => {
    const el = boxRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const pct = max <= 0 ? 100 : Math.min(100, Math.round((el.scrollTop / max) * 100));
    setProgress(pct);
    if (max <= 0 || el.scrollTop >= max - 24) setReachedEnd(true);
    // which part is on screen
    let current = PARTS[0].id;
    for (const p of PARTS) {
      const node = el.querySelector(`#${p.id}`);
      if (node && node.offsetTop - el.offsetTop <= el.scrollTop + 80) current = p.id;
    }
    setSection(current);
  };

  useEffect(() => {
    if (!open) return undefined;
    setReachedEnd(false);
    setProgress(0);
    if (boxRef.current) boxRef.current.scrollTop = 0;
    const t = setTimeout(measure, 50);
    const onKey = (e) => e.key === 'Escape' && mode === 'signup' && onDecline?.();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const jump = (id) => {
    const el = boxRef.current;
    const node = el?.querySelector(`#${id}`);
    if (el && node) el.scrollTo({ top: node.offsetTop - el.offsetTop - 8, behavior: 'smooth' });
  };
  const toEnd = () => {
    const el = boxRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tc-title"
        className="hh-terms flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white text-[#171815] shadow-2xl"
      >
        {/* Header */}
        <div className="border-b border-black/10 px-6 pb-4 pt-6 sm:px-8">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#ff6b16]">
            {mode === 'update' ? 'We updated our terms' : 'Before you create your account'}
          </p>
          <h2 id="tc-title" className="mt-1 text-2xl font-extrabold tracking-tight">Terms &amp; Conditions</h2>
          <p className="mt-1 text-xs text-black/50">
            Version {version} · Last updated {versionLabel(version)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {PARTS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => jump(p.id)}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                  section === p.id
                    ? 'border-[#ff6b16] bg-[#ff6b16] text-white'
                    : 'border-black/15 text-black/60 hover:border-[#ff6b16] hover:text-[#ff6b16]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {/* Reading progress */}
        <div className="h-1 w-full bg-black/5" aria-hidden="true">
          <div className="h-full bg-[#ff6b16] transition-[width] duration-150" style={{ width: `${progress}%` }} />
        </div>

        {/* The document */}
        <div ref={boxRef} onScroll={measure} tabIndex={0} className="flex-1 overflow-y-auto px-6 py-6 text-sm leading-6 text-black/70 outline-none sm:px-8">
          {PARTS.map(({ id, label, Body }, i) => (
            <section key={id} id={id} className={i > 0 ? 'mt-8 border-t border-black/10 pt-8' : ''}>
              <h3 className="mb-3 text-lg font-extrabold text-[#171815]">
                Part {i + 1}. {label}
              </h3>
              <Body s={settings} />
            </section>
          ))}
          <section className="mt-8 rounded-2xl border border-[#ff6b16]/30 bg-[#fff4eb] p-4 text-[13px] text-black/75">
            <b className="text-[#171815]">Agreement.</b> By pressing <b>Accept</b>, you confirm that you have read and
            agree to the Rental Terms, Privacy Notice and Account Policy (version {version}). The date and time of your
            acceptance are saved with your account.
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-3 border-t border-black/10 bg-black/[0.02] px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="text-xs text-black/55" aria-live="polite">
            {reachedEnd ? (
              <span className="font-bold text-emerald-700">✓ You reached the end. You can accept now.</span>
            ) : (
              <button type="button" onClick={toEnd} className="font-semibold hover:text-[#ff6b16]">
                Scroll to the end to unlock Accept ↓ <span className="text-black/35">({progress}% read)</span>
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onDecline}
              disabled={busy}
              className="flex-1 rounded-xl border border-black/15 px-4 py-2.5 text-sm font-bold hover:bg-black/5 sm:flex-none"
            >
              {mode === 'update' ? 'Decline & sign out' : 'Decline'}
            </button>
            <button
              type="button"
              onClick={() => onAccept?.({ scrolledToEnd: true })}
              disabled={!reachedEnd || busy}
              title={reachedEnd ? '' : 'Scroll to the end first'}
              className="flex-1 rounded-xl bg-[#ff6b16] px-5 py-2.5 text-sm font-extrabold text-white transition hover:bg-[#e95608] disabled:cursor-not-allowed disabled:bg-black/15 disabled:text-black/40 sm:flex-none"
            >
              {busy ? 'Saving…' : 'Accept'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
