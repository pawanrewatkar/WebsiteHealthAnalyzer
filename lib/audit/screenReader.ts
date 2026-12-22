import 'server-only';
import type { Page } from 'playwright-core';
import type { AuditFinding, AuditRequest } from './types';

// Screen-reader (NVDA-style) reading checks and real Tab-key navigation checks.
// Each issue becomes an 'a11y' finding with a red-box screenshot, shown in the Accessibility tab.

interface Issue {
  id: string;
  title: string;
  sc: string;
  level: 'A' | 'AA';
  priority: AuditFinding['priority'];
  refs: string[];
  examples: string[];
  standard: string;
  fix: string;
}

const tag = `const tag = (el) => { if (!el.dataset.qaI) el.dataset.qaI = 'sr' + Math.random().toString(36).slice(2, 8); return el.dataset.qaI; };
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const txt = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const name = (el) => { const lb = el.getAttribute('aria-labelledby'); if (lb) return txt(lb.split(/\\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' '));
    if (el.getAttribute('aria-label')) return txt(el.getAttribute('aria-label'));
    if (el.tagName === 'IMG') return txt(el.getAttribute('alt'));
    let t = ''; el.childNodes.forEach((n) => { if (n.nodeType === 3) t += n.textContent; else if (n.nodeType === 1) { const c = n; if (c.getAttribute('aria-hidden') === 'true') return; t += ' ' + (c.tagName === 'IMG' ? c.getAttribute('alt') || '' : c.tagName === 'svg' ? c.querySelector('title')?.textContent || '' : name(c)); } });
    return txt(t) || txt(el.getAttribute('title')); };`;

/** What a screen reader would read out: unclear link text, file-name alt text, heading jumps, label/name mismatch. */
const READ_CHECKS = `(() => { ${tag}
  const out = {};
  const add = (id, el, ex) => { (out[id] ??= { refs: [], examples: [] }); if (out[id].refs.length < 3) out[id].refs.push(tag(el)); if (out[id].examples.length < 4 && ex && !out[id].examples.includes(ex)) out[id].examples.push(ex); out[id].count = (out[id].count || 0) + 1; };
  const GENERIC = /^(click here|here|read more|more|learn more|know more|see more|view more|details|more info|click|link|this|go|continue|view|read|explore|discover)$/i;
  const links = [...document.querySelectorAll('a[href]')].filter(vis);
  const byName = {};
  for (const a of links) { const n = name(a); if (!n) continue;
    if (GENERIC.test(n.replace(/[»›→>.…]+$/, '').trim())) add('generic', a, '“' + n + '”');
    const k = n.toLowerCase(); const h = a.href.split('#')[0]; (byName[k] ??= { hrefs: new Set(), els: [] }).hrefs.add(h); byName[k].els.push(a); }
  for (const [k, v] of Object.entries(byName)) if (v.hrefs.size > 1 && !GENERIC.test(k)) add('ambiguous', v.els[0], '“' + k + '” → ' + v.hrefs.size + ' different pages');
  for (const img of document.querySelectorAll('img[alt]')) { if (!vis(img)) continue; const a = txt(img.getAttribute('alt'));
    if (/\\.(jpe?g|png|gif|webp|svg|avif)$/i.test(a) || /^(img|dsc|image|photo|screenshot)[-_ ]?\\d+/i.test(a) || /^(image|photo|picture|graphic|icon|logo|banner|img)$/i.test(a)) add('alt-bad', img, 'alt="' + a + '"'); }
  let last = 0; for (const h of document.querySelectorAll('h1,h2,h3,h4,h5,h6')) { if (!vis(h)) continue; const l = +h.tagName[1]; if (last && l > last + 1) add('heading-skip', h, 'h' + last + ' → h' + l + ' “' + txt(h.textContent).slice(0, 50) + '”'); last = l; }
  if (![...document.querySelectorAll('h1')].some(vis)) add('no-h1', document.body, 'No visible h1');
  for (const el of document.querySelectorAll('a[aria-label],button[aria-label],[role=button][aria-label],[role=link][aria-label]')) { if (!vis(el)) continue;
    const seen = txt(el.innerText).toLowerCase(); const said = txt(el.getAttribute('aria-label')).toLowerCase();
    if (seen.length > 2 && /[a-z]/.test(seen) && !said.includes(seen)) add('label-mismatch', el, 'Shows “' + seen.slice(0, 40) + '” but reads “' + said.slice(0, 40) + '”'); }
  for (const el of document.querySelectorAll('a[href],button,[role=button]')) { if (!vis(el)) continue; const n = name(el); if (n && n.length <= 1 && !/[a-z0-9]/i.test(n)) add('symbol-name', el, 'Reads only “' + n + '”'); }
  if (document.querySelector('nav a, header a') && links.length > 15) { const first = [...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')][0];
    if (!(first && first.getAttribute('href')?.startsWith('#') && /skip|main|content/i.test(name(first) + first.getAttribute('href')))) add('no-skip', first || document.body, 'First Tab stop: “' + (first ? name(first).slice(0, 40) : 'none') + '”'); }
  return out; })()`;

/** Called after every Tab press: describes the element that now has focus. */
const FOCUS_INFO = `(() => { ${tag}
  const el = document.activeElement; if (!el || el === document.body || el === document.documentElement) return null;
  const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
  const hidden = r.width < 2 || r.height < 2 || s.visibility === 'hidden' || s.opacity === '0' || r.bottom + scrollY < 0 || r.right < 0 || r.left > innerWidth + 50 || !!el.closest('[aria-hidden="true"]');
  const pick = (st) => [st.outlineStyle, st.outlineWidth, st.outlineColor, st.boxShadow, st.backgroundColor, st.color, st.borderColor, st.textDecorationLine].join('|');
  const on = pick(s); const wrap = el.parentElement ? pick(getComputedStyle(el.parentElement)) : '';
  el.blur(); const off = pick(getComputedStyle(el)); const wrapOff = el.parentElement ? pick(getComputedStyle(el.parentElement)) : ''; el.focus({ preventScroll: true });
  const noRing = on === off && wrap === wrapOff;
  return { ref: tag(el), name: (name(el) || el.tagName.toLowerCase()).slice(0, 50), hidden, noRing, y: r.top + scrollY, ti: +(el.getAttribute('tabindex') || 0) }; })()`;

/** Things that look clickable but can't be reached with Tab. */
const NOT_FOCUSABLE = `(() => { ${tag}
  const out = { refs: [], examples: [], count: 0 };
  for (const el of document.querySelectorAll('[onclick],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch]')) {
    if (!vis(el) || el.matches('a[href],button,input,select,textarea,summary') || el.tabIndex >= 0 || el.closest('a[href],button')) continue;
    out.count++; if (out.refs.length < 3) out.refs.push(tag(el)); if (out.examples.length < 4) out.examples.push('“' + (name(el) || el.tagName.toLowerCase()).slice(0, 40) + '”'); }
  return out; })()`;

const READ_META: Record<string, Omit<Issue, 'refs' | 'examples' | 'id'>> = {
  generic: { title: 'Screen reader: link text makes no sense on its own', sc: '2.4.4', level: 'A', priority: 'P2', standard: 'Screen reader users often list all links. Each link must say where it goes (e.g. “Read more about Aftercare”).', fix: 'Change the link text, or add an aria-label that names the destination.' },
  ambiguous: { title: 'Screen reader: same link text goes to different pages', sc: '2.4.4', level: 'A', priority: 'P3', standard: 'Links read with the same words should go to the same place.', fix: 'Make each link text unique, e.g. add the page or service name.' },
  'alt-bad': { title: 'Screen reader: image is read as a file name or “image”', sc: '1.1.1', level: 'A', priority: 'P2', standard: 'Alt text must describe the image. NVDA reads the alt text aloud.', fix: 'Write a short description of the image, or alt="" if it is decorative.' },
  'heading-skip': { title: 'Screen reader: heading levels jump (e.g. h2 → h4)', sc: '1.3.1', level: 'A', priority: 'P3', standard: 'Screen reader users navigate by headings; levels should go in order without skipping.', fix: 'Use the next heading level (h2 → h3) and style it with CSS instead.' },
  'no-h1': { title: 'Screen reader: page has no main heading (h1)', sc: '1.3.1', level: 'A', priority: 'P2', standard: 'Every page should have one h1 that says what the page is.', fix: 'Mark the page title as h1.' },
  'label-mismatch': { title: 'Screen reader: reads different words than shown on screen', sc: '2.5.3', level: 'A', priority: 'P2', standard: 'The spoken name must contain the visible text so voice users can say it.', fix: 'Make the aria-label start with the visible text, or remove the aria-label.' },
  'symbol-name': { title: 'Screen reader: button/link is read only as a symbol', sc: '4.1.2', level: 'A', priority: 'P1', standard: 'NVDA reads symbols like “×” or “›” as nothing useful. Controls need a real name.', fix: 'Add an aria-label such as “Close” or “Next slide”.' },
  'no-skip': { title: 'Keyboard: no “Skip to main content” link', sc: '2.4.1', level: 'A', priority: 'P3', standard: 'Keyboard users must be able to skip the menu and jump straight to the content.', fix: 'Add a “Skip to main content” link as the first Tab stop.' },
};

export async function checkScreenReader(page: Page, req: AuditRequest, deadline: number, snap: (p: Page, ref: string | null) => Promise<string | undefined>): Promise<AuditFinding[]> {
  const issues: Issue[] = [];
  const read = await page.evaluate<Record<string, { refs: string[]; examples: string[]; count: number }>>(READ_CHECKS).catch(() => ({}) as Record<string, { refs: string[]; examples: string[]; count: number }>);
  for (const [id, v] of Object.entries(read)) if (READ_META[id]) issues.push({ id, ...READ_META[id], refs: v.refs, examples: [`${v.count} found`, ...v.examples] });

  // Real keyboard walk: press Tab and follow the focus.
  const kb = { noRing: [] as string[], noRingEx: [] as string[], hidden: [] as string[], hiddenEx: [] as string[], back: [] as string[], backEx: [] as string[], trap: null as string | null, trapEx: '', stops: 0 };
  if (!AUDIT_MOBILE(req)) {
    await page.evaluate('scrollTo(0, 0); document.activeElement && document.activeElement.blur && document.activeElement.blur()').catch(() => {});
    await page.mouse.click(1, 1).catch(() => {});
    const seen = new Set<string>();
    let prev: { ref: string; y: number } | null = null;
    let same = 0;
    for (let i = 0; i < 120 && Date.now() < deadline - 12_000; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate<{ ref: string; name: string; hidden: boolean; noRing: boolean; y: number; ti: number } | null>(FOCUS_INFO).catch(() => null);
      if (!f) { if (i > 0) break; else continue; }
      if (prev && f.ref === prev.ref) { if (++same >= 2) { kb.trap = f.ref; kb.trapEx = `Focus stuck on “${f.name}”`; break; } continue; }
      same = 0;
      if (seen.has(f.ref)) break; // looped back to the start: done
      seen.add(f.ref);
      kb.stops++;
      if (f.hidden) { if (kb.hidden.length < 3) kb.hidden.push(f.ref); kb.hiddenEx.push(`“${f.name}”`); }
      else if (f.noRing) { if (kb.noRing.length < 3) kb.noRing.push(f.ref); kb.noRingEx.push(`“${f.name}”`); }
      if ((prev && f.y < prev.y - 600) || f.ti > 0) { if (kb.back.length < 3) kb.back.push(f.ref); kb.backEx.push(f.ti > 0 ? `“${f.name}” has tabindex=${f.ti}` : `Jumps back up the page to “${f.name}”`); }
      prev = { ref: f.ref, y: f.y };
    }
    await page.keyboard.press('Escape').catch(() => {});
    const ex = (a: string[]) => [`${a.length} found`, ...a.slice(0, 4)];
    if (kb.noRing.length) issues.push({ id: 'kb-focus', title: 'Keyboard: no visible focus when tabbing', sc: '2.4.7', level: 'AA', priority: 'P1', refs: kb.noRing, examples: ex(kb.noRingEx), standard: 'When a keyboard user presses Tab, the focused link/button must show a clear outline.', fix: 'Add a :focus-visible style (e.g. outline: 2px solid; outline-offset: 2px). Do not use outline:none without a replacement.' });
    if (kb.hidden.length) issues.push({ id: 'kb-hidden', title: 'Keyboard: Tab focus goes to hidden elements', sc: '2.4.3', level: 'A', priority: 'P2', refs: kb.hidden, examples: ex(kb.hiddenEx), standard: 'Tab should only stop on things the user can see. Hidden menus or slides must not take focus.', fix: 'Add tabindex="-1" / inert / display:none to hidden items until they are shown.' });
    if (kb.back.length) issues.push({ id: 'kb-order', title: 'Keyboard: Tab order does not follow the page order', sc: '2.4.3', level: 'A', priority: 'P2', refs: kb.back, examples: ex(kb.backEx), standard: 'Focus must move in a logical order, top to bottom, left to right.', fix: 'Remove positive tabindex values and match the HTML order to the visual order.' });
    if (kb.trap) issues.push({ id: 'kb-trap', title: 'Keyboard trap: Tab cannot move past an element', sc: '2.1.2', level: 'A', priority: 'P1', refs: [kb.trap], examples: [kb.trapEx], standard: 'Keyboard users must always be able to move focus away with Tab.', fix: 'Fix the script that keeps pulling focus back to this element.' });
  }
  const nf = await page.evaluate<{ refs: string[]; examples: string[]; count: number }>(NOT_FOCUSABLE).catch(() => null);
  if (nf && nf.count) issues.push({ id: 'kb-unreachable', title: 'Keyboard: clickable item cannot be reached with Tab', sc: '2.1.1', level: 'A', priority: 'P1', refs: nf.refs, examples: [`${nf.count} found`, ...nf.examples], standard: 'Everything you can click with a mouse must also work with the keyboard.', fix: 'Use a real <button> or <a href>, or add tabindex="0" and Enter/Space key handling.' });

  const out: AuditFinding[] = [];
  for (const it of issues) {
    out.push({
      check: 'a11y',
      key: `sr|${it.id}|${req.url}`,
      kind: 'a11y',
      type: 'UI',
      module: it.title,
      description: `${it.title} – ${req.pageName} page.`,
      priority: it.priority,
      pageUrl: req.url,
      pageName: req.pageName,
      device: req.device,
      a11y: { criterion: it.sc, level: it.level, element: it.examples.slice(1).join('; '), standard: it.standard, current: it.examples.join('. '), fix: it.fix },
      shot: it.refs.length && Date.now() < deadline - 4000 ? await snap(page, it.refs.join(',')) : undefined,
    });
  }
  return out;
}

const AUDIT_MOBILE = (req: AuditRequest) => req.device !== 'desktop';
