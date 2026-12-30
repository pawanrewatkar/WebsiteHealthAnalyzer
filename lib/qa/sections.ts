import 'server-only';
import type { Browser, Page } from 'playwright-core';
import { launchBrowser, safePage } from '@/lib/audit/browser';
import { AUTO_SCROLL, CLOSE_POPUPS } from '@/lib/audit/inpage';
import { assertPublicHost, extractLinks, extractSitemapLocs, parseRobots } from '@/lib/discover';

// Quick direct requests identify the tool honestly; pages that refuse them are opened in a normal browser tab.
const UA = 'Mozilla/5.0 (compatible; WebsiteHealthAnalyzer/1.0)';
const VIEW = { width: 1280, height: 800 };

/** Fingerprint of one page section: role (header/footer), class names, element counts, special content, heading, words. */
export interface Fp { role: string; cls: string[]; tags: Record<string, number>; f: string[]; heading: string; words: string[] }
export interface PageSection { name: string; role: string; shot?: string; fp: Fp }
export interface Target { label: string; fp?: Fp; phrase?: string }
export interface SectionMatch { t: number; type: 'exact' | 'kind' | 'text'; heading: string; shot?: string }
export interface ScanResult { url: string; matches: SectionMatch[]; error?: string }

// ------------------------------------------------------------------ in-page library (same code for live and static pages)

const LIB = String.raw`
var QA_SKIP = /initiali[sz]ed|active|animat|loaded|visible|lazy|^is-|^has-|^js-|swiper-slide-|aos|fade|show|motion|sticky|hover|focus|current|open|[0-9a-f]{6,}|[0-9]{3,}/i;
function qaNorm(s) { return (s || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase(); }
function qaText(el) {
  var c = el.cloneNode(true);
  c.querySelectorAll('script,style,noscript,template,svg').forEach(function (n) { n.remove(); });
  return (c.textContent || '').replace(/\s+/g, ' ').trim();
}
function qaWords(t) { var s = {}; qaNorm(t).split(/[^a-z0-9']+/).forEach(function (w) { if (w.length > 2) s[w] = 1; }); return Object.keys(s).slice(0, 800); }
function qaSections(live) {
  var body = document.body; if (!body) return [];
  var hdr = document.querySelector('header,[role=banner],#masthead,.site-header,.elementor-location-header,.shopify-section-group-header-group,#shopify-section-header');
  var ftr = document.querySelector('footer,[role=contentinfo],#colophon,.site-footer,.elementor-location-footer,.shopify-section-group-footer-group,#shopify-section-footer');
  if (hdr && ftr && (hdr.contains(ftr) || ftr.contains(hdr))) ftr = null;
  var SEL = 'section,.elementor-section.elementor-top-section,.e-con.e-parent,.shopify-section,.et_pb_section,.vc_row,.fl-row,.wp-block-group.alignfull,.wp-block-cover.alignfull,[data-section-type],[data-section-id]';
  var cands = [].slice.call(document.querySelectorAll(SEL)).filter(function (e) {
    return !(hdr && (hdr.contains(e) || e.contains(hdr))) && !(ftr && (ftr.contains(e) || e.contains(ftr)));
  });
  var inside = function (e) { return cands.filter(function (o) { return o !== e && e.contains(o) && !cands.some(function (m) { return m !== e && m !== o && e.contains(m) && m.contains(o); }); }); };
  var top = cands.filter(function (e) { return !cands.some(function (o) { return o !== e && o.contains(e); }); });
  var out = [];
  // Split a section into its inner blocks only if they hold (almost) all of its text — otherwise its own heading would be lost.
  var pick = function (e) {
    var inn = inside(e);
    if (inn.length >= 2) {
      var tot = qaText(e).length, cov = inn.reduce(function (n, o) { return n + qaText(o).length; }, 0);
      if (cov >= tot * 0.9) { inn.forEach(pick); return; }
    }
    out.push(e);
  };
  top.forEach(pick);
  if (!out.length) {
    var root = document.querySelector('main,[role=main],#main,#content') || body;
    out = [].slice.call(root.children).filter(function (e) { return e !== hdr && e !== ftr && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK)$/.test(e.tagName); });
  }
  var list = [];
  if (hdr) list.push({ el: hdr, role: 'header' });
  out.forEach(function (e) { list.push({ el: e, role: '' }); });
  if (ftr) list.push({ el: ftr, role: 'footer' });
  return list.filter(function (s) {
    var hasMedia = s.el.querySelector('img,iframe,video,form,lite-youtube');
    if (!hasMedia && qaText(s.el).length < 3) return false;
    if (!live) return true;
    var r = s.el.getBoundingClientRect();
    return r.height >= 40 && r.width >= 200 && (!s.el.checkVisibility || s.el.checkVisibility({ visibilityProperty: true }));
  });
}
function qaFp(el, role) {
  var cls = {};
  var add = function (e) { (e.getAttribute('class') || '').split(/\s+/).forEach(function (c) { if (c && c.length < 40 && !QA_SKIP.test(c)) cls[c] = 1; }); };
  add(el); [].slice.call(el.children).forEach(function (c) { add(c); [].slice.call(c.children).forEach(add); });
  var tags = {};
  ['h1','h2','h3','h4','h5','h6','p','li','a','button','img','iframe','form','input','video','details','table','blockquote'].forEach(function (t) { var n = el.getElementsByTagName(t).length; if (n) tags[t] = n; });
  var html = el.innerHTML, f = [];
  if (/youtube\.com\/(embed|watch|shorts)|youtu\.be\/|youtube-nocookie|lite-youtube|player\.vimeo|fast\.wistia|<video/i.test(html)) f.push('video');
  if (el.querySelector('form')) f.push('form');
  if (/<iframe[^>]+(google\.[a-z.]+\/maps|maps\.google)|maps\.googleapis/i.test(html)) f.push('map');
  if (el.querySelector('details,[class*=accordion i],[class*=faq i],[itemtype*=FAQPage i]')) f.push('accordion');
  if (el.querySelector('[class*=swiper i],[class*=slick i],[class*=carousel i],[class*=splide i],[class*=slider i]')) f.push('slider');
  if (el.querySelector('[class*=testimonial i],[class*=review i]') || /testimonial|review/i.test(el.getAttribute('class') || '')) f.push('testimonial');
  var h = el.querySelector('h1,h2,h3,h4,h5,h6,[role=heading]');
  return { role: role || '', cls: Object.keys(cls).slice(0, 120), tags: tags, f: f, heading: h ? qaText(h).slice(0, 140) : '', words: qaWords(qaText(el)) };
}
function qaInter(a, b) { var s = {}, i = 0; a.forEach(function (x) { s[x] = 1; }); b.forEach(function (x) { if (s[x]) i++; }); return i; }
function qaJac(a, b) { if (!a.length && !b.length) return 1; var i = qaInter(a, b); return i / (a.length + b.length - i); }
function qaStruct(a, b) {
  var k = {}, num = 0, den = 0, x;
  for (x in a) k[x] = 1; for (x in b) k[x] = 1;
  for (x in k) { var p = Math.log2(1 + (a[x] || 0)), q = Math.log2(1 + (b[x] || 0)); num += Math.min(p, q); den += Math.max(p, q); }
  return den ? num / den : 1;
}
// 'exact' = same layout + same content; 'kind' = same layout, content differs but heading or 30%+ of the text matches.
function qaCmp(t, c) {
  if (t.role !== c.role) return null;
  if (t.f.some(function (x) { return c.f.indexOf(x) < 0; })) return null;
  var st = qaStruct(t.tags, c.tags);
  var design = t.cls.length || c.cls.length ? 0.5 * qaJac(t.cls, c.cls) + 0.5 * st : st;
  var mx = Math.max(t.words.length, c.words.length);
  var tsim = mx ? qaInter(t.words, c.words) / mx : 1;
  if (design >= 0.5 && tsim >= 0.95) return { type: 'exact', score: design + tsim };
  var hd = t.heading && c.heading && (qaNorm(t.heading) === qaNorm(c.heading) || qaJac(qaWords(t.heading), qaWords(c.heading)) >= 0.8);
  if (design >= 0.6 && (hd || tsim >= 0.3 || (!t.heading && t.f.length && design >= 0.7))) return { type: 'kind', score: design + tsim };
  return null;
}
function qaScan(a) {
  var secs = qaSections(a.live), fps = secs.map(function (s) { return qaFp(s.el, s.role); });
  secs.forEach(function (s, i) { s.el.setAttribute('data-qa-sf', String(i)); });
  var res = [];
  (a.targets || []).forEach(function (t, ti) {
    if (t.phrase) {
      var p = qaNorm(t.phrase), hit = -1, head = '';
      if (a.where === 'headings') {
        var hs = [].slice.call(document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]'));
        for (var j = 0; j < hs.length; j++) if (qaNorm(qaText(hs[j])).indexOf(p) >= 0) { head = qaText(hs[j]).slice(0, 140); hit = secs.findIndex(function (s) { return s.el.contains(hs[j]); }); if (hit < 0) hit = -2; break; }
      } else {
        hit = secs.findIndex(function (s) { return qaNorm(qaText(s.el)).indexOf(p) >= 0; });
        if (hit < 0 && qaNorm(qaText(document.body)).indexOf(p) >= 0) hit = -2;
        if (hit >= 0) head = fps[hit].heading;
      }
      if (hit !== -1) res.push({ t: ti, type: 'text', heading: head, idx: hit, words: hit >= 0 ? fps[hit].words : [] });
      return;
    }
    var best = null;
    fps.forEach(function (c, i) { var m = qaCmp(t.fp, c); if (m && (!a.only || a.only === m.type) && (!best || m.score > best.score)) best = { t: ti, type: m.type, heading: c.heading, idx: i, score: m.score, words: c.words, role: c.role }; });
    if (best) res.push(best);
  });
  return { matches: res, textLen: qaText(document.body).length, count: secs.length };
}
`;

// ------------------------------------------------------------------ fetching

const FILES = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|xml|txt|json|css|js|mp4|webm|mp3|woff2?|ttf|gz|rss|csv|xlsx?|docx?)$/i;
const SKIP_URL = /\/(wp-admin|wp-login\.php|wp-json|xmlrpc\.php|cart|checkout|my-account|account|login|feed)(\/|$|\?)/i;
const bareHost = (h: string) => h.replace(/^www\./i, '').toLowerCase();

/** Fetches public HTML/XML directly (validates every redirect hop). */
async function getText(url: string, deadline: number): Promise<{ url: string; status: number; text: string }> {
  let cur = url;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(cur);
    if (!/^https?:$/.test(u.protocol)) throw new Error('bad-url');
    await assertPublicHost(u.hostname);
    const left = deadline - Date.now();
    if (left < 800) throw new Error('time');
    const res = await fetch(cur, { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(Math.min(15_000, left)), cache: 'no-store' });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { cur = new URL(loc, cur).href; continue; }
    const text = (await res.text()).slice(0, 4_000_000);
    return { url: cur, status: res.status, text };
  }
  throw new Error('redirects');
}

/** Reads pages: a quick direct request first; if the site refuses it, a normal browser tab (as the audits do). */
class Reader {
  private b?: Promise<Browser>;
  private active = 0;
  private waiting: (() => void)[] = [];
  constructor(private deadline: number, browser?: Browser) { if (browser) this.b = Promise.resolve(browser); this.own = !browser; }
  private own: boolean;
  async get(url: string): Promise<{ url: string; status: number; text: string }> {
    const r = await getText(url, this.deadline).catch(() => null);
    if (r && ![401, 403, 429, 503].includes(r.status)) return r;
    return this.viaBrowser(url).catch(() => r || { url, status: 0, text: '' });
  }
  private async viaBrowser(url: string) {
    if (Date.now() > this.deadline - 6000) throw new Error('time');
    if (this.active >= 3) await new Promise<void>((res) => this.waiting.push(res));
    this.active++;
    try {
      this.b ??= launchBrowser();
      const page = await safePage(await this.b, { viewport: VIEW });
      try {
        const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: Math.min(20_000, this.deadline - Date.now()) });
        await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
        const xml = /xml/i.test(res?.headers()['content-type'] || '');
        return { url: page.url(), status: res?.status() ?? 0, text: xml ? await res!.text() : await page.content() };
      } finally {
        await page.context().close().catch(() => {});
      }
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
  async close() { if (this.own && this.b) await (await this.b).close().catch(() => {}); }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

function cleanUrl(href: string, host: string): string | null {
  try {
    const u = new URL(href);
    if (!/^https?:$/.test(u.protocol) || bareHost(u.hostname) !== host || FILES.test(u.pathname) || SKIP_URL.test(u.pathname + u.search)) return null;
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

/** All page URLs from the site's sitemap(s), incl. sitemap indexes. */
export async function sitemapUrls(site: string, deadline: number): Promise<string[]> {
  const origin = new URL(site).origin, host = bareHost(new URL(site).hostname);
  const rd = new Reader(deadline);
  try {
  const queue: string[] = [];
  const robots = await rd.get(origin + '/robots.txt').catch(() => null);
  if (robots && robots.status < 400) queue.push(...parseRobots(robots.text).sitemaps);
  queue.push(origin + '/sitemap.xml', origin + '/sitemap_index.xml', origin + '/wp-sitemap.xml');
  const seen = new Set<string>(), pages = new Set<string>();
  while (queue.length && seen.size < 80 && pages.size < 5000 && Date.now() < deadline - 2000) {
    const batch = queue.splice(0, 8).filter((s) => !seen.has(s) && seen.add(s));
    const docs = await pool(batch, 8, (s) => rd.get(s).catch(() => null));
    for (const d of docs) {
      if (!d || d.status >= 400 || !/<(urlset|sitemapindex)[\s>]/i.test(d.text)) continue;
      const { isIndex, locs } = extractSitemapLocs(d.text);
      if (isIndex) queue.push(...locs.filter((l) => !/\.gz$/i.test(l)));
      else for (const l of locs) { const c = cleanUrl(l, host); if (c) pages.add(c); }
    }
  }
  return [...pages];
  } finally {
    await rd.close();
  }
}

/** Internal links found on the given pages; `hf` = only links in the header, navigation and footer. */
export async function pageLinks(urls: string[], hf: boolean, deadline: number): Promise<{ links: string[]; failed: string[] }> {
  const links = new Set<string>(), failed: string[] = [];
  const rd = new Reader(deadline);
  await pool(urls, 10, async (url) => {
    const r = await rd.get(url).catch(() => null);
    if (!r || r.status >= 400) { failed.push(url); return; }
    const host = bareHost(new URL(r.url).hostname);
    let html = r.text;
    if (hf) {
      const parts = [...html.matchAll(/<(header|footer|nav)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
      if (parts.length) html = parts.join('\n');
    }
    for (const l of extractLinks(html, r.url)) { const c = cleanUrl(l.url, host); if (c) links.add(c); }
  });
  await rd.close();
  return { links: [...links], failed };
}

// ------------------------------------------------------------------ browser work

async function loadLive(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.evaluate(CLOSE_POPUPS).catch(() => {});
  await page.evaluate(AUTO_SCROLL).catch(() => {});
  await page.waitForTimeout(500);
}

/** Screenshot of one section (top part, max one screen high). */
async function shotSection(page: Page, idx: number): Promise<string | undefined> {
  const r = (await page.evaluate(`(() => { const e = document.querySelector('[data-qa-sf="${idx}"]'); if (!e) return null;
    document.documentElement.style.setProperty('scroll-behavior', 'auto', 'important');
    e.scrollIntoView({ block: 'start', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { y: r.top, h: r.height }; })()`)) as { y: number; h: number } | null;
  if (!r) return undefined;
  // Lazy images/animations can move the page after scrolling: wait, scroll again and re-measure.
  await page.waitForTimeout(600);
  const r2 = (await page.evaluate(`(() => { const e = document.querySelector('[data-qa-sf="${idx}"]'); e.scrollIntoView({ block: 'start', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { y: r.top, h: r.height }; })()`)) as { y: number; h: number };
  await page.waitForTimeout(150);
  Object.assign(r, r2);
  const y = Math.max(0, r.y), h = Math.min(r.h - (y - r.y), VIEW.height - y);
  if (h < 20) return undefined;
  const buf = await page.screenshot({ type: 'jpeg', quality: 40, clip: { x: 0, y, width: VIEW.width, height: h }, timeout: 5000 });
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

const NAME_OF: Record<string, string> = { video: 'Video (YouTube/Vimeo)', accordion: 'FAQ / accordion', form: 'Form', map: 'Map', slider: 'Slider', testimonial: 'Testimonials / reviews' };

/** Opens the sample page and lists its sections (header, content sections, footer) with screenshots and fingerprints. */
export async function listSections(url: string): Promise<PageSection[]> {
  const deadline = Date.now() + 50_000;
  const browser = await launchBrowser();
  try {
    const page = await safePage(browser, { viewport: VIEW });
    await loadLive(page, url);
    const live = (await page.evaluate(`(() => { ${LIB}; const s = qaSections(true); s.forEach((x, i) => x.el.setAttribute('data-qa-sf', String(i))); return s.map((x) => {
      // A title for every section: its heading, else its first visible words, else its buttons/links, else image alt text.
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const h = [...x.el.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].find((e) => vis(e) && qaText(e));
      const lead = (x.el.innerText || '').split(String.fromCharCode(10)).map((t) => t.trim()).filter((t) => t.length > 1)[0] || '';
      const btns = [...x.el.querySelectorAll('a,button')].filter(vis).map((e) => (e.innerText || e.getAttribute('aria-label') || '').trim()).filter(Boolean).slice(0, 3);
      const imgs = [...x.el.querySelectorAll('img')].filter(vis);
      const alt = imgs.map((i) => (i.alt || '').trim()).filter(Boolean)[0] || '';
      const logo = x.el.querySelector('[class*=logo i] img[alt], img[class*=logo i][alt]');
      return { ...qaFp(x.el, x.role), title: x.role ? ((logo && / /.test(logo.alt) && logo.alt) || (imgs[0] && / /.test(imgs[0].alt) && imgs[0].alt) || (h && qaText(h)) || lead || '') : (h && qaText(h)) || lead || '', btns, alt, imgs: imgs.length };
    }); })()`)) as (Fp & { title: string; btns: string[]; alt: string; imgs: number })[];
    // Fingerprints are taken from the page's HTML (as the scan reads other pages), matched to the live section by text.
    const html = await new Reader(deadline, browser).get(url).then((r) => r.text).catch(() => '');
    let stat: Fp[] = [];
    if (html) {
      const sp = await safePage(browser, { viewport: VIEW });
      stat = await staticScan(sp, html, url, `(() => { ${LIB}; return qaSections(false).map((x) => qaFp(x.el, x.role)); })()`).catch(() => []) as Fp[];
    }
    const jac = (a: string[], b: string[]) => { const s = new Set(a); const i = b.filter((x) => s.has(x)).length; return a.length + b.length - i ? i / (a.length + b.length - i) : 1; };
    const out: PageSection[] = [];
    for (let i = 0; i < live.length; i++) {
      const lf = live[i];
      let fp: Fp = lf, best = 0.5;
      for (const s of stat) if (s.role === lf.role) { const j = jac(s.words, lf.words); if (j > best) { best = j; fp = s; } }
      if (fp === lf) fp = { role: lf.role, cls: lf.cls, tags: lf.tags, f: lf.f, heading: lf.heading, words: lf.words };
      const kind = lf.role === 'header' ? 'Header' : lf.role === 'footer' ? 'Footer' : lf.f.map((x) => NAME_OF[x]).filter(Boolean)[0] || 'Section';
      const cut = (t: string) => (t.length > 70 ? `${t.slice(0, 67).trim()}…` : t);
      const title = lf.title || (lf.btns.length && lf.btns.join(', ')) || (lf.alt && `Image: ${lf.alt}`) || (lf.imgs ? `${lf.imgs} image(s), no text` : 'No visible text');
      const label = kind === 'Section' && !lf.title && lf.btns.length ? 'Buttons' : kind === 'Section' && !lf.title && lf.imgs ? 'Images' : kind;
      const name = `${label} – “${cut(title.replace(/\s+/g, ' '))}”`;
      const shot = Date.now() < deadline ? await shotSection(page, i).catch(() => undefined) : undefined;
      out.push({ name, role: lf.role, shot, fp });
    }
    return out;
  } finally {
    await browser.close().catch(() => {});
  }
}

const routed = new WeakSet<Page>();

/** Parses HTML in a scripts-off, network-off tab and runs `expr` on it (fast: no images, CSS or JavaScript). */
async function staticScan(page: Page, html: string, url: string, expr: string): Promise<unknown> {
  if (!routed.has(page)) {
    routed.add(page);
    await page.route('**/*', (r) => (r.request().resourceType() === 'document' ? r.continue() : r.abort()));
  }
  const safe = html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<head\b[^>]*>/i, (m) => `${m}<base href="${url.replace(/"/g, '')}">`);
  await page.setContent(safe, { waitUntil: 'domcontentloaded', timeout: 8000 });
  return page.evaluate(expr);
}

type Raw = { matches: (SectionMatch & { idx: number; words: string[]; role?: string })[]; textLen: number; count: number };

/**
 * Checks a batch of pages for the targets. Pages are read from their HTML first (fast); a real browser is used
 * only for screenshots of matches and for pages that build their content with JavaScript.
 */
export async function scanPages(urls: string[], targets: Target[], opts: { where?: string; only?: string; shots?: boolean }, deadline: number): Promise<ScanResult[]> {
  const browser = await launchBrowser();
  try {
    const rd = new Reader(deadline - 12_000, browser);
    const htmls = await pool(urls, 8, (u) => rd.get(u).catch(() => ({ url: u, status: 0, text: '' })));
    const args = JSON.stringify({ targets: targets.map((t) => ({ fp: t.fp, phrase: t.phrase })), where: opts.where, only: opts.only });
    const sp = await safePage(browser, { viewport: VIEW });
    const results: ScanResult[] = [];
    const needLive: { i: number; raw?: Raw }[] = [];
    for (let i = 0; i < urls.length; i++) {
      const h = htmls[i];
      if (!h.text || h.status >= 400) { results.push({ url: urls[i], matches: [], error: h.status ? `HTTP ${h.status}` : 'Could not load' }); continue; }
      const raw = (await staticScan(sp, h.text, h.url, `(() => { ${LIB}; return qaScan(Object.assign(${args}, { live: false })); })()`).catch(() => null)) as Raw | null;
      results.push({ url: urls[i], matches: raw ? raw.matches.map(({ t, type, heading }) => ({ t, type, heading })) : [] });
      const jsBuilt = !raw || raw.textLen < 200 || raw.count < 2;
      if (jsBuilt || (opts.shots && raw.matches.length)) needLive.push({ i, raw: jsBuilt ? undefined : raw });
    }
    // Real browser: JavaScript-built pages are scanned live; matched pages get a screenshot of the matched section.
    await pool(needLive, 4, async ({ i, raw }) => {
      if (Date.now() > deadline - 6000) return;
      const page = await safePage(browser, { viewport: VIEW });
      try {
        await loadLive(page, urls[i]);
        const liveRaw = (await page.evaluate(`(() => { ${LIB}; return qaScan(Object.assign(${args}, { live: true })); })()`)) as Raw;
        if (!raw) results[i].matches = liveRaw.matches.map(({ t, type, heading }) => ({ t, type, heading }));
        if (!opts.shots) return;
        for (const m of results[i].matches) {
          if (Date.now() > deadline - 3000) break;
          // Find the same section on the live page (by its words) and screenshot it.
          const sm = (raw || liveRaw).matches.find((x) => x.t === m.t);
          const idx = (await page.evaluate(`(() => { ${LIB}; const w = ${JSON.stringify(sm?.words || [])}; const role = ${JSON.stringify(sm?.role || '')};
            const s = qaSections(true); let best = -1, sc = 0.2;
            s.forEach((x, k) => { x.el.setAttribute('data-qa-sf', String(k)); if (role && x.role !== role) return; const j = qaJac(qaFp(x.el, x.role).words, w); if (j > sc) { sc = j; best = k; } });
            return best; })()`)) as number;
          if (idx >= 0) m.shot = await shotSection(page, idx).catch(() => undefined);
        }
      } catch {
        if (!raw) results[i].error = 'Could not load';
      } finally {
        await page.context().close().catch(() => {});
      }
    });
    return results;
  } finally {
    await browser.close().catch(() => {});
  }
}
