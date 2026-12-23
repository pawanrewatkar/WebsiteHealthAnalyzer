import 'server-only';
import fs from 'node:fs';
import { lookup } from 'node:dns/promises';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { isPrivateHost, isPrivateIp } from '@/lib/urls';

/** Vercel/AWS: serverless Chromium. Locally: CHROME_PATH or an installed Chrome/Edge. */
export async function launchBrowser(): Promise<Browser> {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const sparticuz = (await import('@sparticuz/chromium')).default;
    return chromium.launch({ executablePath: await sparticuz.executablePath(), args: sparticuz.args, headless: true });
  }
  const path = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].find((p) => p && fs.existsSync(p));
  if (!path) throw new Error('No Chrome or Edge browser found on this computer. Set CHROME_PATH in .env.local.');
  return chromium.launch({ executablePath: path, headless: true });
}

const dnsCache = new Map<string, { ok: boolean; at: number }>();

/** True if the host name is public: checks the literal name AND where DNS really points (blocks names like 127.0.0.1.nip.io). */
async function hostIsPublic(hostname: string): Promise<boolean> {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isPrivateHost(h)) return false;
  const hit = dnsCache.get(h);
  if (hit && Date.now() - hit.at < 60_000) return hit.ok;
  let ok = true;
  try {
    const addrs = await lookup(h, { all: true });
    ok = addrs.length > 0 && !addrs.some((a) => isPrivateIp(a.address));
  } catch {
    ok = true; // unresolvable: Chrome can't reach it either
  }
  dnsCache.set(h, { ok, at: Date.now() });
  return ok;
}

/**
 * Locks down a browser context that opens untrusted websites: every request (navigation, redirect, image, script,
 * fetch) to a private/internal address or a non-web scheme is blocked.
 */
export async function guardContext(ctx: BrowserContext): Promise<void> {
  await ctx.route('**/*', async (route) => {
    try {
      const u = new URL(route.request().url());
      if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return route.continue();
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !(await hostIsPublic(u.hostname))) return route.abort('blockedbyclient');
    } catch {
      return route.abort('blockedbyclient').catch(() => {});
    }
    return route.continue().catch(() => {});
  });
}

/** Pop-up windows opened by the audited page are closed straight away. */
export function guardPage(page: Page): void {
  page.on('popup', (p) => { p.close().catch(() => {}); });
}

/** New page in its own locked-down context (private addresses blocked, no downloads, no pop-ups). */
export async function safePage(browser: Browser, opts: { userAgent?: string; viewport?: { width: number; height: number } } = {}): Promise<Page> {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: false });
  await guardContext(ctx);
  const page = await ctx.newPage();
  guardPage(page);
  return page;
}
