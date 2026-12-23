import { NextResponse } from 'next/server';
import { SESSION_COOKIE, SESSION_MAX_AGE, isAuthConfigured, sessionToken, verifyCredentials } from '@/lib/auth';

// Brute-force protection: max 5 wrong attempts per IP per 15 minutes (per server instance), plus a delay on every failure.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const fails = new Map<string, { n: number; until: number }>();

const clientIp = (req: Request) => (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';

export async function POST(req: Request) {
  if (!isAuthConfigured()) return NextResponse.json({ error: 'Login is not configured on the server.' }, { status: 503 });
  const ip = clientIp(req);
  const now = Date.now();
  const rec = fails.get(ip);
  if (rec && rec.until > now && rec.n >= MAX_FAILS) {
    const mins = Math.ceil((rec.until - now) / 60000);
    return NextResponse.json({ error: `Too many failed attempts. Try again in ${mins} minute(s).` }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const email = String(body?.email ?? '').slice(0, 200);
  const password = String(body?.password ?? '').slice(0, 200);
  if (!verifyCredentials(email, password)) {
    const cur = rec && rec.until > now ? rec : { n: 0, until: now + WINDOW_MS };
    cur.n++;
    fails.set(ip, cur);
    if (fails.size > 5000) for (const [k, v] of fails) if (v.until < now) fails.delete(k);
    await new Promise((r) => setTimeout(r, 800)); // slows down guessing
    return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
  }
  fails.delete(ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await sessionToken(), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
