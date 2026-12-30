import { NextResponse } from 'next/server';
import { normalizeUrl } from '@/lib/urls';
import { assertPublicHost } from '@/lib/discover';
import { listSections, pageLinks, scanPages, sitemapUrls, type Target } from '@/lib/qa/sections';

export const maxDuration = 60;

/** Section Finder steps (the browser drives them in small batches so big sites fit the time limit). */
export async function POST(request: Request) {
  const b = await request.json().catch(() => ({}));
  const deadline = Date.now() + 50_000;
  const action = String(b?.action || '');
  const pub = async (u: unknown) => {
    const n = normalizeUrl(String(u || ''));
    if (!n) return null;
    try { await assertPublicHost(new URL(n).hostname); return n; } catch { return null; }
  };
  try {
    if (action === 'sections') {
      const url = await pub(b.url);
      if (!url) return NextResponse.json({ error: 'Enter a valid public page URL.' }, { status: 400 });
      return NextResponse.json({ sections: await listSections(url) });
    }
    if (action === 'sitemap') {
      const url = await pub(b.url);
      if (!url) return NextResponse.json({ error: 'Enter a valid public website URL.' }, { status: 400 });
      return NextResponse.json({ urls: await sitemapUrls(url, deadline) });
    }
    const urls = (Array.isArray(b.urls) ? b.urls : []).slice(0, 40).map(String).filter((u: string) => /^https?:\/\//i.test(u));
    if (action === 'links') return NextResponse.json(await pageLinks(urls, !!b.hf, deadline));
    if (action === 'scan') {
      const targets = (Array.isArray(b.targets) ? b.targets : []).slice(0, 10) as Target[];
      if (!targets.length) return NextResponse.json({ error: 'Nothing to search for.' }, { status: 400 });
      const only = b.only === 'exact' || b.only === 'kind' ? b.only : undefined;
      return NextResponse.json({ results: await scanPages(urls, targets, { where: b.where === 'headings' ? 'headings' : 'anywhere', only, shots: !!b.shots }, deadline) });
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    console.error('[sections]', action, e);
    return NextResponse.json({ error: 'The page did not respond in time or blocks automated access.' }, { status: 502 });
  }
}
