import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';

// "Write feedback" pop-up for signed-in customers (visitors without an account can only read feedback).
// Pass `editing` (one of the customer's own feedback: { id, rating, comment, booking_no }) to edit it instead.
export default function FeedbackModal({ open, onClose, onSubmitted, onNotify, editing = null }) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // Fill the form with the feedback being edited (or clear it for new feedback)
  useEffect(() => {
    if (!open) return;
    setRating(editing ? Number(editing.rating) : 0);
    setComment(editing?.comment || '');
    setHover(0);
    setError('');
  }, [open, editing]);

  if (!open) return null;
  const isEdit = !!editing;
  const commentOptional = isEdit && (!!editing.booking_no || !!editing.verified_rental); // a rental rating may have no comment

  const labels = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  const shown = hover || rating;

  const close = () => {
    setError('');
    onClose();
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!rating) return setError('Tap a star to rate us.');
    if (!commentOptional && comment.trim().length < 5) return setError('Please write a few words about your experience.');
    setSending(true);
    try {
      if (isEdit) {
        await apiRequest('my_feedback_edit', {
          method: 'POST',
          body: { sub_action: 'update', feedback_id: editing.id, rating, comment: comment.trim() },
        });
      } else {
        await apiRequest('submit_feedback', { method: 'POST', body: { rating, comment: comment.trim() } });
      }
      setRating(0);
      setComment('');
      onNotify?.(isEdit ? 'Your feedback was updated.' : 'Thank you for your feedback!', 'success');
      onSubmitted?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={close}>
      <form
        onSubmit={submit}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-white p-6 text-[#171815] shadow-2xl sm:p-8"
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit feedback' : 'Write feedback'}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#ff6b16]">
              {isEdit ? `Edit your feedback${editing.booking_no ? ` · Rental ${editing.booking_no}` : ''}` : 'Your feedback'}
            </p>
            <h2 className="text-2xl font-extrabold tracking-tight">{isEdit ? 'Change your review' : 'How was HelmetHub?'}</h2>
          </div>
          <button
            type="button"
            onClick={close}
            className="grid size-9 place-items-center rounded-full border border-black/15 text-lg hover:bg-black/5"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="mt-5 flex items-center gap-1" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setRating(n)}
              onMouseEnter={() => setHover(n)}
              className={`text-4xl leading-none transition ${n <= shown ? 'text-[#ff6b16]' : 'text-black/15'}`}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
            >
              ★
            </button>
          ))}
          <span className="ml-3 text-sm font-bold text-black/55">{labels[shown]}</span>
        </div>

        <label className="mt-5 block">
          <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-black/50">Tell us more</span>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value.slice(0, 500))}
            rows={4}
            placeholder="What did you like? What can we improve?"
            className="mt-2 w-full resize-none rounded-xl border border-black/15 px-4 py-3 text-sm outline-none focus:border-[#ff6b16] focus:ring-2 focus:ring-[#ff6b16]/20"
          />
          <span className="block text-right text-[11px] text-black/40">{comment.length}/500</span>
        </label>

        <p className="text-xs text-black/45">
          {isEdit
            ? 'Your review will show as "Edited". You can edit or delete it anytime from My Account.'
            : 'Your feedback is public on our website as your first name and last initial. Staff may reply to it.'}
        </p>

        {error && (
          <p className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={sending}
          className="mt-5 w-full rounded-xl bg-[#ff6b16] py-3.5 text-sm font-extrabold uppercase tracking-[0.08em] text-white hover:bg-[#e95608] disabled:opacity-60"
        >
          {sending ? 'Saving…' : isEdit ? 'Save changes' : 'Post feedback'}
        </button>
      </form>
    </div>
  );
}
