// =====================================================================
// HelmetHub API Client (communicates with PHP backend /api.php)
// Who you are is decided by the server-side PHP session cookie, not by
// anything this file sends, so roles cannot be faked from the browser.
// =====================================================================

const API_BASE = import.meta.env.VITE_API_URL || '/api.php';

export async function apiRequest(action, { method = 'GET', params = {}, body = null } = {}) {
  const urlParams = new URLSearchParams({ action, ...params });
  const url = `${API_BASE}?${urlParams.toString()}`;

  const options = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include', // send the HttpOnly session cookie
  };

  if (body && method !== 'GET') {
    options.body = JSON.stringify(body);
  }

  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // The Owner deactivated this account while it was signed in: tell the app to sign it out
    if ((data.deactivated || data.deleted) && action !== 'login') {
      window.dispatchEvent(new CustomEvent('helmethub-deactivated', { detail: data.error }));
    }
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
