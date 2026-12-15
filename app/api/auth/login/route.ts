import { NextResponse } from 'next/server';
import { SESSION_COOKIE, isAuthConfigured, sessionToken, verifyCredentials } from '@/lib/auth';

export async function POST(req: Request) {
  if (!isAuthConfigured()) return NextResponse.json({ error: 'Login is not configured on the server.' }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  const email = String(body?.email ?? '');
  const password = String(body?.password ?? '');
  if (!verifyCredentials(email, password)) {
    return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await sessionToken(), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
  return res;
}
