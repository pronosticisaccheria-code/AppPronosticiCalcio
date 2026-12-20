/**
 * The only client of the Apps Script API (INIT §4).
 * POST text/plain with a JSON body (no CORS preflight). Stores the session token the backend hands out
 * ("remember this device", THINKING D-21) and retries once on network errors and BUSY.
 */
const SESSION_KEY = 'psa.session';

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const session = {
  get: () => localStorage.getItem(SESSION_KEY),
  set: (token) => localStorage.setItem(SESSION_KEY, token),
  clear: () => localStorage.removeItem(SESSION_KEY),
};

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const post = async (body) => {
  const response = await fetch(window.APP_CONFIG.SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
  });
  return response.json();
};

/** Calls an action with an explicit token (Google ID token on first login, otherwise the stored session). */
export const call = async (action, payload = {}, token = session.get()) => {
  if (!token) throw new ApiError('INVALID_TOKEN', 'Accesso richiesto');
  for (let attempt = 0; ; attempt += 1) {
    let json;
    try {
      json = await post({ action, token, payload });
    } catch (e) {
      if (attempt === 0) { await sleep(800); continue; }
      throw new ApiError('NETWORK', 'Connessione assente o server non raggiungibile');
    }
    if (json.session) session.set(json.session);
    if (json.ok) return json.data;
    const { code, message } = json.error || {};
    if (code === 'BUSY' && attempt === 0) { await sleep(1200); continue; }
    if (code === 'INVALID_TOKEN' || code === 'NOT_AUTHORIZED') session.clear();
    throw new ApiError(code || 'INTERNAL', message || 'Errore');
  }
};
