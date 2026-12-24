import 'server-only';
import type { Frame, Page } from 'playwright-core';
import { HIGHLIGHT } from './inpage';
import type { AuditFinding, AuditRequest } from './types';

// Screen-reader (NVDA-style) reading checks and real keyboard checks, on the page AND inside embedded
// frames (quizzes, booking widgets, forms in iframes). Each issue becomes an 'a11y' finding with a red-box
// screenshot, shown in the Accessibility tab.

interface Issue {
  id: string;
  title: string;
  sc: string;
  level: 'A' | 'AA';
  priority: AuditFinding['priority'];
  frame?: Frame;
  refs: string[];
  examples: string[];
  count: number;
  standard: string;
  fix: string;
  shot?: string;
}

const tag = `const tag = (el) => { if (!el.dataset.qaI) el.dataset.qaI = 'sr' + Math.random().toString(36).slice(2, 8); return el.dataset.qaI; };
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden="true"]'); };
  const txt = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  const name = (el) => { const lb = el.getAttribute('aria-labelledby'); if (lb) return txt(lb.split(/\\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' '));
    if (el.getAttribute('aria-label')) return txt(el.getAttribute('aria-label'));
    if (el.tagName === 'IMG') return txt(el.getAttribute('alt'));
    let t = ''; el.childNodes.forEach((n) => { if (n.nodeType === 3) t += n.textContent; else if (n.nodeType === 1) { const c = n; if (c.getAttribute('aria-hidden') === 'true') return; t += ' ' + (c.tagName === 'IMG' ? c.getAttribute('alt') || '' : c.tagName === 'svg' ? c.querySelector('title')?.textContent || '' : name(c)); } });
    return txt(t) || txt(el.getAttribute('title')); };
  const NATIVE = 'a[href],button,input,select,textarea,summary,iframe,video,audio';
  const ROLES = /^(button|link|checkbox|radio|switch|tab|menuitem|menuitemcheckbox|menuitemradio|option|treeitem|gridcell|slider|spinbutton|combobox|textbox|searchbox)$/;`;

/** What a screen reader would read out: unclear link text, file-name alt text, heading jumps, label/name mismatch, controls with no role. */
const READ_CHECKS = `(() => { ${tag}
  const out = {};
  const add = (id, el, ex) => { (out[id] ??= { refs: [], examples: [], count: 0 }); if (out[id].refs.length < 3) out[id].refs.push(tag(el)); if (out[id].examples.length < 4 && ex && !out[id].examples.includes(ex)) out[id].examples.push(ex); out[id].count++; };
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
  if (window === top && ![...document.querySelectorAll('h1')].some(vis)) add('no-h1', document.body, 'No visible h1');
  for (const el of document.querySelectorAll('a[aria-label],button[aria-label],[role=button][aria-label],[role=link][aria-label]')) { if (!vis(el)) continue;
    const seen = txt(el.innerText).toLowerCase(); const said = txt(el.getAttribute('aria-label')).toLowerCase();
    if (seen.length > 2 && /[a-z]/.test(seen) && !said.includes(seen)) add('label-mismatch', el, 'Shows “' + seen.slice(0, 40) + '” but reads “' + said.slice(0, 40) + '”'); }
  for (const el of document.querySelectorAll('a[href],button,[role=button]')) { if (!vis(el)) continue; const n = name(el); if (n && n.length <= 1 && !/[a-z0-9]/i.test(n)) add('symbol-name', el, 'Reads only “' + n + '”'); }
  // Items you can Tab to and select, but coded as plain list items / divs: NVDA reads only their text, not "button" / "checkbox" / "selected".
  for (const el of document.querySelectorAll('[tabindex]')) {
    if (el.tabIndex < 0 || !vis(el) || el.matches(NATIVE) || ROLES.test(el.getAttribute('role') || '') || el === document.body) continue;
    if (el.querySelector(NATIVE + ',[role=button],[role=link]') || !txt(el.innerText)) continue;
    const sib = el.parentElement ? [...el.parentElement.children].filter((c) => c.tabIndex >= 0 && !c.matches(NATIVE)).length : 0;
    add(sib >= 2 ? 'choice-norole' : 'focus-norole', el, '“' + txt(el.innerText).slice(0, 30) + '” (' + el.tagName.toLowerCase() + (el.getAttribute('role') ? ' role=' + el.getAttribute('role') : '') + ')'); }
  if (window === top && document.querySelector('nav a, header a') && links.length > 15) { const first = [...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')][0];
    if (!(first && first.getAttribute('href')?.startsWith('#') && /skip|main|content/i.test(name(first) + first.getAttribute('href')))) add('no-skip', first || document.body, 'First Tab stop: “' + (first ? name(first).slice(0, 40) : 'none') + '”'); }
  return out; })()`;

/** Things that look clickable but can't be reached with Tab. */
const NOT_FOCUSABLE = `(() => { ${tag}
  const out = { refs: [], examples: [], count: 0 };
  for (const el of document.querySelectorAll('[onclick],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=radio],[role=option]')) {
    if (!vis(el) || el.matches('a[href],button,input,select,textarea,summary') || el.tabIndex >= 0 || el.closest('a[href],button,[role=radiogroup] [tabindex="0"],[role=listbox][tabindex]')) continue;
    out.count++; if (out.refs.length < 3) out.refs.push(tag(el)); if (out.examples.length < 4) out.examples.push('“' + (name(el) || el.tagName.toLowerCase()).slice(0, 40) + '”'); }
  return out; })()`;

/** Called after every Tab press, in each frame: describes the focused element (null if focus is not in this frame). */
const FOCUS_INFO = `(() => { ${tag}
  if (!document.hasFocus()) return null;
  const el = document.activeElement; if (!el || el === document.body || el === document.documentElement || /^(IFRAME|FRAME)$/.test(el.tagName)) return null;
  // Read the FINAL focus style: switch animations off so a fading-in outline isn't measured half-way.
  const prevT = el.style.getPropertyValue('transition'), prevP = el.style.getPropertyPriority('transition');
  el.style.setProperty('transition', 'none', 'important');
  const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
  const hidden = r.width < 2 || r.height < 2 || s.visibility === 'hidden' || s.opacity === '0' || r.bottom + scrollY < 0 || r.right < 0 || r.left > innerWidth + 50 || !!el.closest('[aria-hidden="true"]');
  const pick = (st) => [st.outlineStyle, st.outlineWidth, st.outlineColor, st.boxShadow, st.backgroundColor, st.color, st.borderColor, st.textDecorationLine].join('|');
  const keep = (st) => ({ os: st.outlineStyle, ow: parseFloat(st.outlineWidth) || 0, oc: st.outlineColor, oo: parseFloat(st.outlineOffset) || 0, sh: st.boxShadow, bg: st.backgroundColor, c: st.color, bw: parseFloat(st.borderTopWidth) || 0, bc: st.borderTopColor, td: st.textDecorationLine });
  const on = keep(s); const onKey = pick(s); const wrap = el.parentElement ? pick(getComputedStyle(el.parentElement)) : '';
  el.blur(); const offSt = getComputedStyle(el); const off = keep(offSt); const offKey = pick(offSt); const wrapOff = el.parentElement ? pick(getComputedStyle(el.parentElement)) : ''; el.focus({ preventScroll: true });
  const noRing = onKey === offKey && wrap === wrapOff;
  // Is the focus indicator strong enough to see? (WCAG 2.4.7 / 2.4.13 / 1.4.11: at least 2px and 3:1 contrast)
  const parse = (c) => { const m = String(c).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[\\s,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const mix = (c, b) => (c ? [0, 1, 2].map((i) => c[i] * c[3] + b[i] * (1 - c[3])) : b);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  let behind = [255, 255, 255], unknownBg = false; for (let e = el; e; e = e.parentElement) { const st = getComputedStyle(e); if (st.backgroundImage !== 'none') { unknownBg = true; break; } if (e === el) continue; const c = parse(st.backgroundColor); if (c && c[3] > 0.5) { behind = mix(c, [255, 255, 255]); break; } }
  // A focus halo (box-shadow) counts as visible only if it is at least 2px and mostly opaque (e.g. Shopify's white ring).
  const shNums = String(on.sh).replace(/rgba?\\([^)]*\\)/g, '').trim().split(/\\s+/).map(parseFloat);
  const ringShadow = on.sh !== 'none' && Math.max(shNums[3] || 0, (shNums[2] || 0) / 2) >= 2 && (parse(on.sh) || [0, 0, 0, 1])[3] >= 0.5;
  let faint = '';
  if (!noRing && !unknownBg && !ringShadow) {
    const own = mix(parse(on.bg), behind);
    if (on.os !== 'none' && on.ow > 0) {
      const oc = mix(parse(on.oc), behind);
      if (on.ow < 2 || (parse(on.oc) || [0, 0, 0, 1])[3] < 0.5) faint = 'the focus outline is only ' + on.ow + 'px thick' + ((parse(on.oc) || [0, 0, 0, 1])[3] < 1 ? ' and ' + Math.round((parse(on.oc) || [0, 0, 0, 1])[3] * 100) + '% visible' : '');
      else if (ratio(oc, behind) < 3 && ratio(oc, own) < 3) faint = 'the focus outline colour has too little contrast (' + ratio(oc, behind).toFixed(1) + ':1, needs 3:1)';
      else if (on.oo <= 0 && off.bw > 0 && ratio(mix(parse(off.bc), behind), oc) < 1.5) faint = 'the focus outline is the same colour as the existing border, so the item only looks slightly thicker';
    } else {
      const a = own, b = mix(parse(off.bg), behind);
      if (ratio(a, b) < 3 && ratio(mix(parse(on.c), a), mix(parse(off.c), b)) < 3 && on.bc === off.bc && on.td === off.td) faint = 'focus only changes the colour slightly';
    }
  }
  if (prevT) el.style.setProperty('transition', prevT, prevP); else el.style.removeProperty('transition');
  return { ref: tag(el), name: (name(el) || el.tagName.toLowerCase()).slice(0, 50), hidden, noRing, faint, y: r.top + scrollY, ti: +(el.getAttribute('tabindex') || 0) }; })()`;

/** Buttons / answer choices whose activation usually changes the content in place (quizzes, steppers, multi-step forms). */
const ACTION_TARGETS = `((done) => { ${tag}
  const GO = /^(start|begin|next|continue|take( the)? quiz|start( the)? quiz|get started|let'?s go|go|skip)\\b/i;
  const NO = /submit|send|buy|cart|checkout|pay|order|subscribe|delete|remove|book|sign|log ?in|register/i;
  const ok = (el) => vis(el) && !el.closest('header,footer,nav,[role=banner],[role=contentinfo],[role=navigation],form[action]') && !el.hasAttribute('aria-haspopup') && !el.hasAttribute('aria-controls');
  const out = [];
  for (const el of document.querySelectorAll('button,[role=button],input[type=button]')) { const n = name(el) || el.value || ''; if (out.length < 2 && ok(el) && GO.test(n) && !NO.test(n) && !done.includes(n)) out.push({ ref: tag(el), name: n.slice(0, 40), choice: false }); }
  for (const el of document.querySelectorAll('[tabindex="0"],[role=radio],[role=option],[role=checkbox]')) { if (el.matches(NATIVE)) continue; const n = txt(el.innerText); if (out.length < 3 && n && ok(el) && !done.includes(n)) { out.push({ ref: tag(el), name: n.slice(0, 40), choice: true }); break; } }
  return out; })`;

const STATE = `((ref) => { const el = document.querySelector('[data-qa-i="' + ref + '"]');
  const live = [...document.querySelectorAll('[aria-live]:not([aria-live=off]),[role=status],[role=alert],[role=log],[role=progressbar]')].map((e) => (e.textContent || '') + (e.getAttribute('aria-valuenow') || '')).join('|');
  const a = document.activeElement;
  return { connected: !!el && el.isConnected, cls: el ? el.className + '' : '', aria: el ? ['aria-checked', 'aria-selected', 'aria-pressed', 'aria-expanded', 'aria-current'].map((k) => el.getAttribute(k) || '').join('|') : '', live, text: document.body.innerText.length + ':' + document.body.innerText.slice(0, 400), lost: !a || a === document.body || a === document.documentElement || (el && a === el && !el.isConnected) }; })`;

const FOCUS_META = {
  none: { title: 'Keyboard: no visible focus when tabbing', sc: '2.4.7', level: 'AA' as const, priority: 'P1' as const, standard: 'When a keyboard user presses Tab, the focused link/button must show a clear outline.', fix: 'Add a :focus-visible style (e.g. outline: 2px solid; outline-offset: 2px). Do not use outline:none without a replacement.' },
  faint: { title: 'Keyboard: focus indicator is too faint to see', sc: '2.4.7, 1.4.11', level: 'AA' as const, priority: 'P2' as const, standard: 'The focus indicator must be clearly visible: at least 2px thick, with 3:1 contrast against what is next to it, and clearly different from the unfocused state.', fix: 'Use a contrasting :focus-visible outline with a gap, e.g. outline: 3px solid #005fcc; outline-offset: 3px (a different colour from the border).' },
};

const READ_META: Record<string, Omit<Issue, 'refs' | 'examples' | 'id' | 'count'>> = {
  generic: { title: 'Screen reader: link text makes no sense on its own', sc: '2.4.4', level: 'A', priority: 'P2', standard: 'Screen reader users often list all links. Each link must say where it goes (e.g. “Read more about Aftercare”).', fix: 'Change the link text, or add an aria-label that names the destination.' },
  ambiguous: { title: 'Screen reader: same link text goes to different pages', sc: '2.4.4', level: 'A', priority: 'P3', standard: 'Links read with the same words should go to the same place.', fix: 'Make each link text unique, e.g. add the page or service name.' },
  'alt-bad': { title: 'Screen reader: image is read as a file name or “image”', sc: '1.1.1', level: 'A', priority: 'P2', standard: 'Alt text must describe the image. NVDA reads the alt text aloud.', fix: 'Write a short description of the image, or alt="" if it is decorative.' },
  'heading-skip': { title: 'Screen reader: heading levels jump (e.g. h2 → h4)', sc: '1.3.1', level: 'A', priority: 'P3', standard: 'Screen reader users navigate by headings; levels should go in order without skipping.', fix: 'Use the next heading level (h2 → h3) and style it with CSS instead.' },
  'no-h1': { title: 'Screen reader: page has no main heading (h1)', sc: '1.3.1', level: 'A', priority: 'P2', standard: 'Every page should have one h1 that says what the page is.', fix: 'Mark the page title as h1.' },
  'label-mismatch': { title: 'Screen reader: reads different words than shown on screen', sc: '2.5.3', level: 'A', priority: 'P2', standard: 'The spoken name must contain the visible text so voice users can say it.', fix: 'Make the aria-label start with the visible text, or remove the aria-label.' },
  'symbol-name': { title: 'Screen reader: button/link is read only as a symbol', sc: '4.1.2', level: 'A', priority: 'P1', standard: 'NVDA reads symbols like “×” or “›” as nothing useful. Controls need a real name.', fix: 'Add an aria-label such as “Close” or “Next slide”.' },
  'choice-norole': { title: 'Screen reader: answer choices are not announced as selectable options', sc: '4.1.2', level: 'A', priority: 'P1', standard: 'Choices the user can select (quiz answers, options, filters) must say what they are and whether they are selected. Coded as plain list items/divs, NVDA only says e.g. “list item, Avid” — not “radio button / checkbox, not selected”.', fix: 'Use real radio buttons/checkboxes (or <button aria-pressed>), or add role="radio"/"checkbox" with aria-checked, inside a group with role="radiogroup"/"group" and an accessible name (the question).' },
  'focus-norole': { title: 'Screen reader: focusable item has no role (read as plain text)', sc: '4.1.2', level: 'A', priority: 'P2', standard: 'An element you can Tab to must tell screen readers what it is (button, link, checkbox…).', fix: 'Use a <button> or <a href>, or add the correct role and state attributes.' },
  'no-skip': { title: 'Keyboard: no “Skip to main content” link', sc: '2.4.1', level: 'A', priority: 'P3', standard: 'Keyboard users must be able to skip the menu and jump straight to the content.', fix: 'Add a “Skip to main content” link as the first Tab stop.' },
};

/** The page plus embedded frames big enough to hold real content (quizzes, widgets, embedded forms). */
export async function contentFrames(page: Page): Promise<Frame[]> {
  const out: Frame[] = [page.mainFrame()];
  for (const f of page.frames()) {
    if (f === page.mainFrame() || out.length >= 5) continue;
    if (!/^https?:|^about:srcdoc/.test(f.url()) || /preview-bar|web-pixels|pixel|analytics|recaptcha|hcaptcha|doubleclick|googletag|google\.[a-z.]+\/maps|maps\.google|youtube|youtu\.be|vimeo|wistia|loom\.com|facebook\.com|twitter\.com|platform\.x\.com|instagram|tiktok|spotify|soundcloud|chat|intercom|zendesk|tawk/i.test(f.url())) continue;
    const box = await f.frameElement().then((h) => h.boundingBox()).catch(() => null);
    if (box && box.width >= 250 && box.height >= 120) out.push(f);
  }
  return out;
}

/** Screenshot with a red box on elements (data-qa-i refs) inside any frame. Returns base64 JPEG. */
export async function shotIn(page: Page, frame: Frame, refs: string): Promise<string | undefined> {
  try {
    if (frame !== page.mainFrame()) await (await frame.frameElement()).scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    const ok = await frame.evaluate(`${HIGHLIGHT}(${JSON.stringify(refs)})`);
    if (!ok) return undefined;
    await page.waitForTimeout(250);
    const buf = await page.screenshot({ type: 'jpeg', quality: 50 });
    await frame.evaluate("document.querySelectorAll('.__qa_box').forEach((b) => b.remove())").catch(() => {});
    return buf.toString('base64');
  } catch {
    return undefined;
  }
}

function addIssue(list: Issue[], meta: Omit<Issue, 'refs' | 'examples' | 'count' | 'frame'> & { frame: Frame; refs: string[]; examples: string[]; count: number }) {
  const cur = list.find((i) => i.id === meta.id);
  if (!cur) return list.push({ ...meta });
  cur.count += meta.count;
  for (const e of meta.examples) if (cur.examples.length < 4 && !cur.examples.includes(e)) cur.examples.push(e);
  if (!cur.refs.length && meta.refs.length) { cur.refs = meta.refs; cur.frame = meta.frame; }
}

function toFindings(issues: Issue[], req: AuditRequest): AuditFinding[] {
  return issues.map((it) => ({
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
    a11y: { criterion: it.sc, level: it.level, element: it.examples.join('; '), standard: it.standard, current: `${it.count} found. ${it.examples.join('. ')}`, fix: it.fix },
    shot: it.shot,
  }));
}

async function withShots(page: Page, issues: Issue[], deadline: number) {
  for (const it of issues) if (!it.shot && it.frame && it.refs.length && Date.now() < deadline - 4000) it.shot = await shotIn(page, it.frame, it.refs.join(','));
}

export async function checkScreenReader(page: Page, req: AuditRequest, deadline: number): Promise<AuditFinding[]> {
  const issues: Issue[] = [];
  const frames = await contentFrames(page);
  for (const frame of frames) {
    const read = await frame.evaluate(READ_CHECKS).catch(() => ({})) as Record<string, { refs: string[]; examples: string[]; count: number }>;
    for (const [id, v] of Object.entries(read)) if (READ_META[id]) addIssue(issues, { id, ...READ_META[id], frame, ...v });
    const nf = await frame.evaluate(NOT_FOCUSABLE).catch(() => null) as { refs: string[]; examples: string[]; count: number } | null;
    if (nf && nf.count) addIssue(issues, { id: 'kb-unreachable', title: 'Keyboard: clickable item cannot be reached with Tab', sc: '2.1.1', level: 'A', priority: 'P1', frame, ...nf, standard: 'Everything you can click with a mouse must also work with the keyboard.', fix: 'Use a real <button> or <a href>, or add tabindex="0" and Enter/Space key handling.' });
  }

  // Real keyboard walk: press Tab and follow the focus (into embedded frames too).
  if (req.device === 'desktop') {
    await page.evaluate('scrollTo(0, 0); document.activeElement && document.activeElement.blur && document.activeElement.blur()').catch(() => {});
    // Start Tab from the top of the page without clicking (a click could hit a link/bar and navigate away).
    await page.evaluate("document.body.setAttribute('tabindex', '-1'); document.body.focus({ preventScroll: true }); document.body.removeAttribute('tabindex')").catch(() => {});
    const kb: Record<string, { frame?: Frame; refs: string[]; ex: string[] }> = { noRing: { refs: [], ex: [] }, faint: { refs: [], ex: [] }, hidden: { refs: [], ex: [] }, back: { refs: [], ex: [] } };
    const note = (k: string, frame: Frame, ref: string, ex: string) => { const b = kb[k]; if (!b.frame) b.frame = frame; if (b.frame === frame && b.refs.length < 3) b.refs.push(ref); b.ex.push(ex); };
    const seen = new Set<string>();
    let prev: { key: string; y: number; frame: Frame } | null = null;
    let same = 0, trap: { frame: Frame; ref: string; ex: string } | null = null, empty = 0;
    for (let i = 0; i < 150 && Date.now() < deadline - 12_000; i++) {
      await page.keyboard.press('Tab');
      type Focus = { ref: string; name: string; hidden: boolean; noRing: boolean; faint: string; y: number; ti: number };
      let found: Focus | null = null, fr: Frame = frames[0];
      for (const frame of frames) { found = (await frame.evaluate(FOCUS_INFO).catch(() => null)) as Focus | null; if (found) { fr = frame; break; } }
      if (!found) { if (++empty > 3) break; continue; }
      const f: Focus = found;
      empty = 0;
      const key = frames.indexOf(fr) + ':' + f.ref;
      if (prev && key === prev.key) { if (++same >= 2) { trap = { frame: fr, ref: f.ref, ex: `Focus stuck on “${f.name}”` }; break; } continue; }
      same = 0;
      if (seen.has(key)) break; // looped back to the start: done
      seen.add(key);
      if (f.hidden) note('hidden', fr, f.ref, `“${f.name}”`);
      else if (f.noRing) note('noRing', fr, f.ref, `“${f.name}”`);
      else if (f.faint) note('faint', fr, f.ref, `“${f.name}”: ${f.faint}`);
      if ((prev && prev.frame === fr && f.y < prev.y - 600) || f.ti > 0) note('back', fr, f.ref, f.ti > 0 ? `“${f.name}” has tabindex=${f.ti}` : `Jumps back up the page to “${f.name}”`);
      prev = { key, y: f.y, frame: fr };
    }
    await page.keyboard.press('Escape').catch(() => {});
    const add = (k: string, meta: Omit<Issue, 'refs' | 'examples' | 'count' | 'frame'>) => { const b = kb[k]; if (b.ex.length) addIssue(issues, { ...meta, frame: b.frame!, refs: b.refs, examples: b.ex.slice(0, 4), count: b.ex.length }); };
    add('noRing', { id: 'kb-focus', ...FOCUS_META.none });
    add('faint', { id: 'kb-focus-faint', ...FOCUS_META.faint });
    add('hidden', { id: 'kb-hidden', title: 'Keyboard: Tab focus goes to hidden elements', sc: '2.4.3', level: 'A', priority: 'P2', standard: 'Tab should only stop on things the user can see. Hidden menus or slides must not take focus.', fix: 'Add tabindex="-1" / inert / display:none to hidden items until they are shown.' });
    add('back', { id: 'kb-order', title: 'Keyboard: Tab order does not follow the page order', sc: '2.4.3', level: 'A', priority: 'P2', standard: 'Focus must move in a logical order, top to bottom, left to right.', fix: 'Remove positive tabindex values and match the HTML order to the visual order.' });
    if (trap) addIssue(issues, { id: 'kb-trap', title: 'Keyboard trap: Tab cannot move past an element', sc: '2.1.2', level: 'A', priority: 'P1', frame: trap.frame, refs: [trap.ref], examples: [trap.ex], count: 1, standard: 'Keyboard users must always be able to move focus away with Tab.', fix: 'Fix the script that keeps pulling focus back to this element.' });
  }
  await withShots(page, issues, deadline);
  return toFindings(issues, req);
}

/**
 * Presses in-page buttons (Start / Next / an answer choice) with the keyboard and checks what a keyboard and screen reader
 * user experiences: does focus move to the new content, is the change announced, is the selected state announced?
 * Runs LAST in the page audit because it changes the page (e.g. advances a quiz). Desktop only.
 */
export async function checkFocusAfterActions(page: Page, req: AuditRequest, deadline: number): Promise<AuditFinding[]> {
  if (req.device !== 'desktop') return [];
  const issues: Issue[] = [];
  const startUrl = page.url();
  const done: string[] = [];
  const frames = await contentFrames(page);
  outer: for (const frame of frames) {
    for (let step = 0; step < 4 && Date.now() < deadline - 9000; step++) {
      const targets = await frame.evaluate(`${ACTION_TARGETS}(${JSON.stringify(done)})`).catch(() => []) as { ref: string; name: string; choice: boolean }[];
      const t = targets[0];
      if (!t) break;
      done.push(t.name);
      const before = await frame.evaluate(`${STATE}(${JSON.stringify(t.ref)})`).catch(() => null) as { connected: boolean; cls: string; aria: string; live: string; text: string; lost: boolean } | null;
      if (!before) break;
      const shot = await shotIn(page, frame, t.ref);
      await frame.evaluate(`document.querySelector('[data-qa-i="${t.ref}"]').focus()`).catch(() => {});
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1300);
      if (page.url() !== startUrl || frame.isDetached()) break outer;
      const after = await frame.evaluate(`${STATE}(${JSON.stringify(t.ref)})`).catch(() => null) as typeof before;
      if (!after) break;
      const changed = after.text !== before.text;
      if (changed && after.lost) {
        addIssue(issues, { id: 'kb-focus-lost', title: 'Keyboard: focus is lost after pressing a button (new content not focused)', sc: '2.4.3', level: 'A', priority: 'P1', frame, refs: [t.ref], examples: [`After pressing “${t.name}”, focus drops to the page body`], count: 1, shot, standard: 'When a button shows new content in place (next question, next step), keyboard focus must move to that new content (e.g. its heading) — not drop to the top of the page.', fix: 'After the content changes, move focus to the new question/step heading (give it tabindex="-1" and call .focus()).' });
        if (after.live === before.live) addIssue(issues, { id: 'sr-not-announced', title: 'Screen reader: content changes are not announced', sc: '4.1.3', level: 'AA', priority: 'P1', frame, refs: [t.ref], examples: [`After pressing “${t.name}”, the new content/progress is not announced`], count: 1, shot, standard: 'Screen reader users must be told when new content appears (new question, progress like “13% complete”, errors), either by moving focus to it or with a live region.', fix: 'Move focus to the new heading, and put progress/status text in an element with role="status" (aria-live="polite").' });
      }
      if (changed) {
        const read = await frame.evaluate(READ_CHECKS).catch(() => ({})) as Record<string, { refs: string[]; examples: string[]; count: number }>;
        for (const id of ['choice-norole', 'focus-norole', 'symbol-name', 'heading-skip'] as const) if (read[id]) addIssue(issues, { id, ...READ_META[id], frame, ...read[id] });
        // Focus style of the new content as a keyboard user sees it: press Tab (real keyboard focus) a few times.
        for (let k = 0; k < 3; k++) {
          await page.keyboard.press('Tab');
          const fi = await frame.evaluate(FOCUS_INFO).catch(() => null) as { ref: string; name: string; faint: string; noRing: boolean } | null;
          if (!fi) continue;
          const ex = fi.noRing ? `“${fi.name}”: no visible focus` : fi.faint ? `“${fi.name}”: ${fi.faint}` : '';
          if (ex) { addIssue(issues, { id: fi.noRing ? 'kb-focus-step' : 'kb-focus-faint-step', ...(fi.noRing ? FOCUS_META.none : FOCUS_META.faint), title: (fi.noRing ? FOCUS_META.none : FOCUS_META.faint).title + ' (in content shown after pressing a button)', frame, refs: [fi.ref], examples: [ex], count: 1 }); break; }
        }
      }
      if (t.choice && after.connected && after.cls !== before.cls && after.aria === before.aria) {
        addIssue(issues, { id: 'sr-state', title: 'Screen reader: selected state of a choice is not announced', sc: '4.1.2', level: 'A', priority: 'P1', frame, refs: [t.ref], examples: [`“${t.name}” changes look when selected, but no aria-checked / aria-selected / aria-pressed tells screen readers`], count: 1, shot, standard: 'When an option is selected, screen readers must announce it (e.g. “checkbox, checked”).', fix: 'Add aria-checked="true/false" (role="checkbox"/"radio") or aria-pressed on the choice and update it on selection.' });
      }
    }
  }
  await withShots(page, issues, deadline);
  return toFindings(issues, req);
}
