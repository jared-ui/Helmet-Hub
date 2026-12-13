import React from 'react';

// Terms of Rental and Privacy Notice for one helmet rental shop.
// Written in plain language; numbers come from the live Shop Settings when available.
export const LEGAL_TITLES = {
  terms: 'Rental Terms',
  privacy: 'Privacy Notice',
  account: 'Account Policy',
};

export function TermsBody({ s }) {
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
      <li>
        <b>Your account.</b> Unpaid fees, an unreturned helmet or repeated no-shows can get your account
        deactivated. See the Account Policy for the full rules.
      </li>
    </ol>
  );
}

export function PrivacyBody({ s }) {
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
        <b>How long we keep it:</b> while your account exists, so your receipts and the shop&apos;s sales
        records stay correct. If your account is deactivated, your records are kept. If your account is
        deleted, your profile, bookings, payments and reviews are removed for good; only a short log
        (name, role and date of deletion) is kept so the shop knows the account was closed.
      </p>
      <p>
        <b>Your rights:</b> you can view and update your profile in your account at any time, and you can
        ask us to correct or delete your information by visiting the shop
        {s.shop_phone ? ` or calling ${s.shop_phone}` : ''}.
      </p>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[13px] font-extrabold uppercase tracking-[0.08em] text-[#171815]">{title}</h3>
      {children}
    </section>
  );
}

export function AccountBody({ s }) {
  const noShow = s.no_show_minutes || 30;
  const where = `by visiting the shop${s.shop_phone ? ` or calling ${s.shop_phone}` : ''}`;
  return (
    <div className="space-y-5">
      <p>
        This policy explains how HelmetHub accounts are created, protected, deactivated and deleted. It
        applies to customer and staff accounts.
      </p>

      <Section title="1. Creating an account">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>One account per person, using your real name.</li>
          <li>Your email and your 11-digit mobile number (09XXXXXXXXX) can only be used by one account.</li>
          <li>You must agree to the Rental Terms, the Privacy Notice and this policy when you sign up.</li>
        </ul>
      </Section>

      <Section title="2. Keeping your account safe">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Passwords need at least 8 characters with an uppercase letter, a lowercase letter, a number and a
            symbol. Do not share your password.
          </li>
          <li>After 5 wrong passwords in a row, sign-in is locked for 15 minutes.</li>
          <li>
            Forgot your password? Staff give you a one-time reset code after checking a valid ID at the shop.
          </li>
        </ul>
      </Section>

      <Section title="3. Deactivation (account blocked)">
        <p>The shop owner may deactivate an account for any of these reasons:</p>
        <ul className="mt-1.5 list-disc space-y-1.5 pl-5">
          <li>a helmet or extra that was not returned, or fees that were not paid;</li>
          <li>repeated no-shows (not arriving within {noShow} minutes of the pick-up time);</li>
          <li>fake or someone else&apos;s information;</li>
          <li>rude, offensive or abusive behavior, including in reviews;</li>
          <li>for staff: leaving the shop or misusing the staff console.</li>
        </ul>
        <p className="mt-2">
          <b>What happens:</b> you are signed out right away and cannot sign in. Your bookings, payments and
          reviews are <b>kept</b>. The reason, the date and who made the change are recorded. A customer with a
          helmet still out is not deactivated until the helmet is returned.
        </p>
        <p className="mt-2">
          <b>Getting it back:</b> contact the shop {where}. Once the issue is settled, the owner reactivates the
          account and you sign in with your old password.
        </p>
      </Section>

      <Section title="4. Deleting an account (removed for good)">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            You can ask for your account to be deleted {where}. Bring a valid ID so we know it is really you.
          </li>
          <li>The owner may also delete fake, duplicate or test accounts.</li>
          <li>
            An account cannot be deleted while it has a booking that is pending, confirmed or still out. Please
            return the helmets and settle any fees first.
          </li>
          <li>
            Deleting removes your profile, bookings, payments, reviews and notifications <b>for good</b>. It
            cannot be undone. If you only want to stop using HelmetHub for a while, ask for deactivation instead.
          </li>
          <li>
            A short log of the deletion (name, role, date and who deleted it) is kept for the shop&apos;s
            records.
          </li>
          <li>
            When a staff account is deleted, the bookings and payments that person handled are kept; they simply
            no longer show who handled them.
          </li>
        </ul>
      </Section>

      <Section title="5. Who decides">
        <p>
          Only the shop owner can deactivate, reactivate or delete accounts. The owner account itself cannot be
          deactivated or deleted. Staff can view an account&apos;s status history but cannot change it.
        </p>
      </Section>
    </div>
  );
}

export default function LegalModal({ doc, settings = {}, onClose }) {
  if (!doc) return null;
  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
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
          {doc === 'terms' ? (
            <TermsBody s={settings} />
          ) : doc === 'account' ? (
            <AccountBody s={settings} />
          ) : (
            <PrivacyBody s={settings} />
          )}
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
