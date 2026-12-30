import { NextResponse } from 'next/server';
import { normalizeUrl } from '@/lib/urls';
import { assertPublicHost } from '@/lib/discover';
import { checkPageLinks } from '@/lib/qa/links';

export const maxDuration = 60;

export async function POST(request: Request) {
  const b = await request.json().catch(() => ({}));
  const url = normalizeUrl(b?.url);
  if (!url) return NextResponse.json({ error: 'Enter a valid public page URL.' }, { status: 400 });
  try {
    await assertPublicHost(new URL(url).hostname);
  } catch {
    return NextResponse.json({ error: 'This address cannot be checked (not a public website).' }, { status: 400 });
  }
  try {
    return NextResponse.json(await checkPageLinks(url));
  } catch {
    return NextResponse.json({ error: 'This page did not respond in time — it is either very slow or blocks automated access, so its links could not be read. It may still work in a normal browser.' }, { status: 502 });
  }
}
