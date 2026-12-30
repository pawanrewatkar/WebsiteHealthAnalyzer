import 'server-only';
import { launchBrowser, safePage } from '@/lib/audit/browser';
import { assertPublicHost } from '@/lib/discover';
import { AUDIT_DEVICES } from '@/lib/audit/types';

export interface LinkResult {
  href: string;
  text: string;
  status: number | null; // null = could not reach (timeout / blocked / network error)
}

const UA = AUDIT_DEVICES.desktop.ua;

async function status(href: string): Promise<number | null> {
  try {
    await assertPublicHost(new URL(href).hostname);
    const init = { redirect: 'manual' as const, headers: { 'user-agent': UA, accept: 'text/html,*/*' } };
    let res = await fetch(href, { ...init, method: 'HEAD', signal: AbortSignal.timeout(7000) });
    if ([403, 404, 405].includes(res.status)) {
      res = await fetch(href, { ...init, method: 'GET', signal: AbortSignal.timeout(7000) });
      await res.body?.cancel().catch(() => {});
    }
    return res.status;
  } catch {
    return null;
  }
}

/** Loads the page, collects every http(s) link, and returns each with its HTTP status code. */
export async function checkPageLinks(url: string): Promise<{ links: LinkResult[]; total: number }> {
  const browser = await launchBrowser();
  try {
    const page = await safePage(browser, { userAgent: UA });
    // Resolve as soon as the server responds ('commit'); some pages (event calendars, heavy widgets)
    // never fire DOMContentLoaded quickly, so don't hard-fail — read whatever links are present.
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: 30_000 });
    } catch {
      /* server did not respond in time (slow page or bot throttling) — try to read the DOM anyway */
    }
    await page.waitForLoadState('domcontentloaded', { timeout: 12_000 }).catch(() => {});
    // Give JavaScript-rendered pages time to inject their links.
    await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const anchors = (await page.evaluate(`(() => {
      const out = []; const seen = new Set();
      for (const a of document.querySelectorAll('a[href]')) {
        let href = a.href;
        if (!/^https?:/i.test(href)) continue;
        href = href.split('#')[0];
        if (!href || seen.has(href)) continue;
        seen.add(href);
        out.push({ href, text: (a.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80) });
      }
      return out;
    })()`).catch(() => [])) as { href: string; text: string }[];

    // Real pages almost always have links (nav/footer). Zero means the page wasn't readable
    // (timed out, throttled, or a bot-check page) — report that clearly instead of "0 links found".
    if (anchors.length === 0) throw new Error('load-failed');

    const list = anchors.slice(0, 500);
    const results: LinkResult[] = new Array(list.length);
    const deadline = Date.now() + 50_000;
    let i = 0;
    const worker = async () => {
      while (i < list.length && Date.now() < deadline) {
        const idx = i++;
        const l = list[idx];
        results[idx] = { href: l.href, text: l.text, status: await status(l.href) };
      }
    };
    await Promise.all(Array.from({ length: 20 }, worker));
    return { links: results.filter(Boolean), total: anchors.length };
  } finally {
    await browser.close().catch(() => {});
  }
}
