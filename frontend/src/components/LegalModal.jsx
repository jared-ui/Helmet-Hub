import React from 'react';

// Terms of Rental and Privacy Notice for one helmet rental shop.
// Written in plain language; numbers come from the live Shop Settings when available.
export const LEGAL_TITLES = {
  terms: 'Rental Terms',
  privacy: 'Privacy Notice',
};

function TermsBody({ s }) {
  const late = s.late_fee_per_hour || 50;
  const grace = s.grace_minutes || 15;
  const noShow = s.no_show_minutes || 30;
  return (
    <ol className="list-decimal space-y-3 pl-5">
      <li>
        <b>Booking.</b> You choose the helmet type, size and hours for each helmet. Your booking is
        confirmed once staff verify your payment (GCash reference or cash at the counter).
      </li>
      <li>
        <b>Pick-up.</b> Show your booking QR code and leave a deposit: the cash deposit for each helmet,
        or a valid government ID that we keep until you return. Staff check each helmet with you
        before you leave.
      </li>
      <li>
        <b>No-show.</b> If you do not arrive within {noShow} minutes after your pick-up time, the booking
        is automatically marked a no-show and the helmets are released.
      </li>
      <li>
        <b>Return &amp; late fee.</b> Each helmet must be returned by its own due time. After a {grace}-minute
        grace period, a late fee of ₱{late} per hour (or part of an hour) is charged for each late helmet. A helmet's late fee never goes above its lost-helmet fee.
      </li>
      <li>
        <b>Damage &amp; loss.</b> Helmets are inspected at return. Scratches, a broken visor, or a lost
        helmet or extra are charged using the fees shown in the shop and taken from your cash deposit.
        Any amount above the deposit must be paid at the counter.
      </li>
      <li>
        <b>Hygiene.</b> Balaclavas and hairnets are yours to keep. All helmets are sanitized after every
        rental.
      </li>
      <li>
        <b>Cancellation.</b> You can cancel for free while the booking is pending or confirmed (before
        pick-up). Payments for cancelled bookings are refunded at the counter.
      </li>
      <li>
        <b>Safety.</b> Wear the helmet properly with the strap fastened. Do not lend the helmet to anyone
        outside your booking.
      </li>
    </ol>
  );
}

function PrivacyBody({ s }) {
  return (
    <div className="space-y-3">
      <p>
        HelmetHub follows the <b>Data Privacy Act of 2012 (Republic Act No. 10173)</b>. This notice
        explains what we collect and why.
      </p>
      <p>
        <b>What we collect:</b> your name, email, mobile number, gender, your bookings and payments, the
        GCash reference number you enter, and, if you leave an ID as deposit, the ID type and its last 4
        digits only. We never store a full ID number or a photo of your ID.
      </p>
      <p>
        <b>Why:</b> to manage your bookings, contact you about your rental, compute fees and refunds, and
        keep the shop&apos;s financial records.
      </p>
      <p>
        <b>Who can see it:</b> only HelmetHub staff and the shop owner. We do not sell or share your
        information with anyone else, unless the law requires it.
      </p>
      <p>
        <b>Security:</b> passwords are stored encrypted (bcrypt) and never in plain text. Sign-in is
        locked for 15 minutes after 5 wrong passwords.
      </p>
      <p>
        <b>Your rights:</b> you can view and update your profile in your account at any time, and you can
        ask us to correct or delete your information by visiting the shop
        {s.shop_phone ? ` or calling ${s.shop_phone}` : ''}.
      </p>
    </div>
  );
}

export default function LegalModal({ doc, settings = {}, onClose }) {
  if (!doc) return null;
  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 text-[#171815] shadow-2xl sm:p-8"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={LEGAL_TITLES[doc]}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#ff6b16]">HelmetHub</p>
            <h2 className="text-2xl font-extrabold tracking-tight">{LEGAL_TITLES[doc]}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-9 place-items-center rounded-full border border-black/15 text-lg hover:bg-black/5"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="text-sm leading-6 text-black/70">
          {doc === 'terms' ? <TermsBody s={settings} /> : <PrivacyBody s={settings} />}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-xl bg-[#ff6b16] py-3 text-sm font-extrabold text-white hover:bg-[#e95608]"
        >
          I understand
        </button>
      </div>
    </div>
  );
}
