import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, authMissingIsAllowed, isAuthConfigured, verifySession } from '@/lib/auth';

// Routes reachable without a session.
const PUBLIC = ['/login', '/api/auth/login', '/api/auth/logout'];

// Heavy endpoints (start Chrome / use the PageSpeed quota): max requests per session per minute (per server instance).
const HEAVY = ['/api/audit', '/api/pagespeed', '/api/discover', '/api/qa'];
const HEAVY_PER_MIN = 120; // well above normal use (bulk runs send a few per minute)
const hits = new Map<string, { n: number; reset: number }>();

function tooMany(key: string): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + 60_000 });
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    return false;
  }
  return ++h.n > HEAVY_PER_MIN;
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith('/api/');

  // Missing login settings: locked on any deployed server (fail closed); open only for local development.
  if (!isAuthConfigured()) {
    if (authMissingIsAllowed()) return NextResponse.next();
    return isApi
      ? NextResponse.json({ error: 'Login is not configured on the server.' }, { status: 503 })
      : new NextResponse('This tool is locked: login is not configured on the server (AUTH_USER, AUTH_PASS, AUTH_SECRET).', { status: 503 });
  }

  // Cross-site request protection: a POST must come from this same site.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin');
    if (origin && origin !== req.nextUrl.origin && new URL(origin).host !== req.headers.get('host')) {
      return NextResponse.json({ error: 'Cross-site request blocked.' }, { status: 403 });
    }
  }

  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (await verifySession(token)) {
    if (HEAVY.some((p) => pathname.startsWith(p)) && tooMany(token!.slice(-16))) {
      return NextResponse.json({ error: 'Too many requests at once. Please wait a minute and try again.' }, { status: 429 });
    }
    return NextResponse.next();
  }

  // Block API calls directly; send page requests to the login screen.
  if (isApi) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  // Run on everything except Next internals and static asset files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|brand/|snow\\.js$|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|txt|xml|woff|woff2)).*)'],
};
