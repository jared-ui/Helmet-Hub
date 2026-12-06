// Printable official receipt for a booking (opens a print window; customer can "Save as PDF").
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (s) => {
  if (!s) return '—';
  const d = new Date(String(s).replace(' ', 'T'));
  return Number.isNaN(d.getTime())
    ? esc(s)
    : d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export function printReceipt(b, settings = {}) {
  if (!b) return;
  const helmets = (b.helmets || [])
    .map(
      (h) => `<tr><td>${esc(h.type_name)} · Size ${esc(h.size)}${h.unit_code ? ` <small>[${esc(h.unit_code)}]</small>` : ''}
        <br><small>${peso(h.hourly_rate)}/hr × ${esc(h.hours)} hr${Number(h.hours) === 1 ? '' : 's'}</small></td>
        <td class="r">${peso(h.line_total)}</td></tr>`
    )
    .join('');
  const extras = (b.extras || [])
    .map(
      (e) => `<tr><td>${esc(e.extra_name || e.name)} × ${esc(e.qty)}</td><td class="r">${peso(e.line_total)}</td></tr>`
    )
    .join('');
  const charges = (b.charges || [])
    .map(
      (c) => `<tr><td>${esc(String(c.charge_type).toUpperCase())}${c.note ? `<br><small>${esc(c.note)}</small>` : ''}</td>
        <td class="r">${peso(c.amount)}</td></tr>`
    )
    .join('');
  const cashDeposit = b.deposit_type === 'cash';
  const subtotal = Number(b.rental_total || 0) + Number(b.extras_total || 0);
  const settled = b.deposit_refund !== null && b.deposit_refund !== undefined;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Receipt ${esc(b.booking_no)}</title>
  <style>
    body{font-family:Arial,Helvetica,sans-serif;color:#171815;max-width:420px;margin:24px auto;padding:0 16px;font-size:13px}
    h1{font-size:22px;margin:0}.o{color:#ff6b16}.muted{color:#666}small{color:#666}
    table{width:100%;border-collapse:collapse;margin:6px 0}td{padding:6px 0;border-bottom:1px dashed #ddd;vertical-align:top}
    .r{text-align:right;white-space:nowrap}.tot td{font-weight:bold;font-size:15px;border-bottom:none}
    h3{font-size:12px;text-transform:uppercase;letter-spacing:.08em;margin:16px 0 2px;color:#444}
    .box{border:1px solid #ddd;border-radius:8px;padding:10px;margin-top:10px}
    .btn{margin-top:18px;width:100%;padding:12px;background:#ff6b16;color:#fff;border:0;border-radius:8px;font-weight:bold;cursor:pointer}
    @media print{.btn{display:none}body{margin:0 auto}}
  </style></head><body>
  <h1>HELMET<span class="o">HUB</span></h1>
  <div class="muted">${esc(settings.shop_address || '')}${settings.shop_phone ? ` · ${esc(settings.shop_phone)}` : ''}</div>
  <h3>Official Receipt</h3>
  <table>
    <tr><td>Booking No.</td><td class="r"><b>${esc(b.booking_no)}</b></td></tr>
    <tr><td>Customer</td><td class="r">${esc(b.customer_name)}${b.customer_phone ? `<br><small>${esc(b.customer_phone)}</small>` : ''}</td></tr>
    <tr><td>Status</td><td class="r">${esc(String(b.status).replace('_', '-').toUpperCase())}</td></tr>
    <tr><td>Pick-up</td><td class="r">${when(b.picked_up_at || b.pickup_at)}</td></tr>
    <tr><td>Due</td><td class="r">${when(b.due_at)}</td></tr>
    ${b.returned_at ? `<tr><td>Returned</td><td class="r">${when(b.returned_at)}</td></tr>` : ''}
  </table>
  <h3>Helmets</h3><table>${helmets}</table>
  ${extras ? `<h3>Extras</h3><table>${extras}</table>` : ''}
  <table><tr class="tot"><td>Rental + extras</td><td class="r">${peso(subtotal)}</td></tr></table>
  <div class="muted">Paid by ${esc(String(b.payment_method || '').toUpperCase())} · ${esc(String(b.payment_status || '').replace('_', ' '))}</div>
  ${charges ? `<h3>Fees at return</h3><table>${charges}<tr class="tot"><td>Total fees</td><td class="r">${peso(b.fees_total)}</td></tr></table>` : ''}
  <div class="box">
    <b>Deposit:</b> ${cashDeposit ? `Cash ${peso(b.deposit_total)}` : `ID held (${esc(b.id_type || 'ID')} ending ${esc(b.id_last4 || '----')})`}
    ${settled ? `<br><b>Refunded to customer:</b> ${cashDeposit ? peso(b.deposit_refund) : 'ID returned'}` : ''}
  </div>
  <p class="muted" style="margin-top:14px">Printed ${when(new Date().toISOString())}. Thank you for riding safely with HelmetHub!</p>
  <button class="btn" onclick="window.print()">Print / Save as PDF</button>
  </body></html>`;

  const w = window.open('', '_blank', 'width=520,height=760');
  if (!w) {
    alert('Please allow pop-ups to print the receipt.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
