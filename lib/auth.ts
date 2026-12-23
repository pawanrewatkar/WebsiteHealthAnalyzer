// Single-user login. Credentials and signing secret come from environment variables
// (AUTH_USER, AUTH_PASS, AUTH_SECRET) so no secret is ever committed. Uses the Web Crypto
// API so it runs in both the proxy and Node route handlers.

export const SESSION_COOKIE = 'wha_session';
/** A session is valid for 7 days, then the user must log in again. */
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

const enc = new TextEncoder();

export function authConfig() {
  return {
    user: (process.env.AUTH_USER || '').trim(),
    pass: process.env.AUTH_PASS || '',
    secret: (process.env.AUTH_SECRET || '').trim(),
  };
}

/** Login is only enforced once all three env vars are set. */
export function isAuthConfigured(): boolean {
  const { user, pass, secret } = authConfig();
  return !!user && !!pass && !!secret;
}

/** Local development only may run without login; a deployed app with missing auth settings is locked (fail closed). */
export function authMissingIsAllowed(): boolean {
  return process.env.NODE_ENV === 'development' && !process.env.VERCEL;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time string comparison (no early exit), so timing doesn't reveal how much matched. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// The signature also covers the password, so changing AUTH_PASS (or AUTH_SECRET) logs out every old session.
const signed = async (issued: string) => {
  const { user, pass, secret } = authConfig();
  return hmac(secret, `session:${user}:${await hmac(secret, `pass:${pass}`)}:${issued}`);
};

/** New session value "<issued time>.<signature>" that only the server can produce. Stored in an HttpOnly cookie. */
export async function sessionToken(): Promise<string> {
  const issued = String(Math.floor(Date.now() / 1000));
  return `${issued}.${await signed(issued)}`;
}

/** Valid = correct signature and not older than SESSION_MAX_AGE. */
export async function verifySession(token: string | undefined): Promise<boolean> {
  if (!token || !isAuthConfigured()) return false;
  const [issued, sig] = token.split('.');
  const age = Math.floor(Date.now() / 1000) - Number(issued);
  if (!/^\d+$/.test(issued || '') || !sig || age < 0 || age > SESSION_MAX_AGE) return false;
  return safeEqual(sig, await signed(issued));
}

export function verifyCredentials(email: string, password: string): boolean {
  const { user, pass } = authConfig();
  // Evaluate both comparisons every time (no short-circuit timing difference).
  const okUser = safeEqual(email.trim().toLowerCase(), user.toLowerCase());
  const okPass = safeEqual(password, pass);
  return isAuthConfigured() && okUser && okPass;
}
