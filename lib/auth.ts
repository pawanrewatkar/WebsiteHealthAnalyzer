// Single-user login. Credentials and signing secret come from environment variables
// (AUTH_USER, AUTH_PASS, AUTH_SECRET) so no secret is ever committed. Uses the Web Crypto
// API so it runs in both the Edge middleware and Node route handlers.

export const SESSION_COOKIE = 'wha_session';

const enc = new TextEncoder();

export function authConfig() {
  return {
    user: (process.env.AUTH_USER || '').trim(),
    pass: process.env.AUTH_PASS || '',
    secret: (process.env.AUTH_SECRET || '').trim(),
  };
}

/** Login is only enforced once all three env vars are set (avoids locking out an unconfigured deploy). */
export function isAuthConfigured(): boolean {
  const { user, pass, secret } = authConfig();
  return !!user && !!pass && !!secret;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Opaque session value only the server can produce. Stored in an HttpOnly cookie. */
export async function sessionToken(): Promise<string> {
  const { user, secret } = authConfig();
  return hmac(secret, `session:${user}`);
}

export function verifyCredentials(email: string, password: string): boolean {
  const { user, pass } = authConfig();
  return isAuthConfigured() && email.trim() === user && password === pass;
}
