import 'server-only';
import type { Frame, Page } from 'playwright-core';
import { CLOSE_POPUPS, HIGHLIGHT } from './inpage';
import type { AuditFinding, AuditRequest, TabStop } from './types';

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
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return txt(el.labels && el.labels[0] ? el.labels[0].innerText : '') || txt(el.getAttribute('placeholder')) || txt(el.getAttribute('title')) || (el.type === 'submit' || el.type === 'button' ? txt(el.value) : '');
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
  if (window === top && document.querySelector('nav a, header a') && links.length > 15) { const firsts = [...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].slice(0, 8); const first = firsts[0];
    // The skip link may come after a cookie banner: look at the first few Tab stops.
    if (!firsts.some((f) => (f.getAttribute('href')?.startsWith('#') && /skip|main|content/i.test(name(f) + f.getAttribute('href'))) || /^skip (to|navigation)|skip to (main )?content|jump to (main )?content/i.test(name(f)))) add('no-skip', first || document.body, 'First Tab stop: “' + (first ? name(first).slice(0, 40) : 'none') + '”'); }
  // More than one main heading.
  if (window === top) { const h1s = [...document.querySelectorAll('h1')].filter(vis); if (h1s.length > 1) add('multi-h1', h1s[1], h1s.length + ' main headings: ' + h1s.slice(0, 3).map((h) => '“' + txt(h.textContent).slice(0, 30) + '”').join(', ')); }
  // Links that open a new tab or a PDF without saying so.
  for (const a of links) { const n = (name(a) + ' ' + (a.getAttribute('title') || '')).toLowerCase(); if (!name(a)) continue;
    const pdf = /\\.pdf(\\?|#|$)/i.test(a.getAttribute('href') || '');
    if ((a.target === '_blank' || pdf) && !/new (tab|window)|opens|external|pdf|download/.test(n)) add('newtab', a, '“' + name(a).slice(0, 30) + '”' + (pdf ? ' (PDF)' : ' (new tab)')); }
  // Links that go nowhere (href="#" / javascript:) but are read as links.
  for (const a of links) { const h = (a.getAttribute('href') || '').trim(); if ((h === '#' || /^javascript:/i.test(h)) && !a.getAttribute('role') && !a.hasAttribute('aria-controls') && !a.hasAttribute('aria-expanded') && !a.hasAttribute('aria-haspopup')) add('dead-link', a, '“' + (name(a) || 'no text').slice(0, 30) + '” → ' + h.slice(0, 20)); }
  // Bullet points typed as text instead of a real list.
  const BUL = /^\\s*([•·▪◦●■–\\-*✓✔]|\\d+[.)])\\s+\\S/; const seenPar = new Set(); let scanned = 0;
  for (const el of document.querySelectorAll('p,div')) { if (++scanned > 3000) break; if (el.closest('ul,ol,[role=list],nav,header,footer,table') || (el.tagName === 'DIV' && el.querySelector('p,div,ul,ol,li,table')) || !vis(el)) continue;
    const lines = (el.innerText || '').split('\\n').filter((l) => l.trim());
    if (lines.length >= 3 && lines.filter((l) => BUL.test(l)).length >= 3) { add('fake-list', el, '“' + txt(lines[0]).slice(0, 40) + '…”'); continue; }
    const par = el.parentElement; if (!par || seenPar.has(par)) continue;
    const sibs = [...par.children].filter((c) => /^(P|DIV)$/.test(c.tagName) && BUL.test(c.innerText || ''));
    if (sibs.length >= 3) { seenPar.add(par); add('fake-list', sibs[0], '“' + txt(sibs[0].innerText).slice(0, 40) + '…”'); } }
  // Data tables with no header cells.
  for (const t of document.querySelectorAll('table')) { if (!vis(t) || /presentation|none/.test(t.getAttribute('role') || '') || t.rows.length < 2 || !t.rows[0] || t.rows[0].cells.length < 2) continue;
    if (!t.querySelector('th,[role=columnheader],[role=rowheader]')) add('table-noheader', t, t.rows.length + ' rows × ' + t.rows[0].cells.length + ' columns, no header cells'); }
  // Embedded frames with a meaningless title.
  for (const f of document.querySelectorAll('iframe')) { if (!vis(f)) continue; const t = txt(f.getAttribute('title') || f.getAttribute('aria-label')); if (t && /^(i?frame|untitled|widget|embed|content|null|undefined|\\d+)$/i.test(t)) add('frame-vague', f, 'title="' + t + '"'); }
  // Form fields: required marked only with *, and personal-data fields without autocomplete.
  for (const f of document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=search]),select,textarea')) { if (!vis(f) || f.closest('[role=search]')) continue;
    const lab = (f.labels && f.labels[0] ? f.labels[0].innerText : '') + ' ' + (f.getAttribute('placeholder') || '') + ' ' + (f.getAttribute('aria-label') || '');
    if (/\\*/.test(lab) && !f.required && f.getAttribute('aria-required') !== 'true') add('required-unmarked', f, '“' + txt(lab).slice(0, 30) + '”');
    const kind = (f.type + ' ' + f.name + ' ' + f.id + ' ' + lab).toLowerCase();
    const auto = (f.getAttribute('autocomplete') || '').toLowerCase();
    if ((!auto || auto === 'off') && (/^(email|tel)$/.test(f.type) || /(first|last|full|your)[ _-]?name|^name\\b|e-?mail|phone|mobile|address|postcode|zip|city/.test(kind)) && !/company|business|coupon|promo|gift|search|message|comment/.test(kind)) add('autocomplete-missing', f, '“' + (txt(lab) || f.name || f.type).slice(0, 30) + '”'); }
  // Fields named only by placeholder text (it disappears when typing).
  for (const f of document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=image]),textarea')) {
    if (!vis(f) || !f.getAttribute('placeholder') || (f.labels && f.labels.length && txt(f.labels[0].innerText)) || f.getAttribute('aria-label') || f.getAttribute('aria-labelledby') || f.getAttribute('title')) continue;
    add('placeholder-label', f, 'placeholder “' + txt(f.getAttribute('placeholder')).slice(0, 30) + '”'); }
  // Hidden radio buttons / checkboxes with a styled label (common for product options, swatches, sizes, filters): mouse only.
  for (const inp of document.querySelectorAll('input[type=radio],input[type=checkbox]')) { if (inp.disabled) continue; const s = getComputedStyle(inp);
    if (!(s.display === 'none' || s.visibility === 'hidden')) continue;
    const lab = (inp.labels && inp.labels[0]) || inp.closest('label'); if (!lab || !vis(lab) || lab.tabIndex >= 0 || lab.querySelector('[tabindex="0"],[role=radio],[role=checkbox],[role=switch],button,a[href]')) continue;
    add('hidden-input', lab, '“' + (txt(lab.innerText) || inp.value || inp.name).slice(0, 30) + '”'); }
  // Headings with no text (read as an empty "heading").
  for (const h of document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')) { if (getComputedStyle(h).display === 'none' || h.closest('[aria-hidden="true"]') || h.getBoundingClientRect().width === 0) continue;
    if (!txt(h.innerText) && !h.querySelector('img[alt]:not([alt=""]),[aria-label]')) add('empty-heading', h, '<' + h.tagName.toLowerCase() + '> with no text'); }
  // Big bold text that looks like a heading but is not coded as one.
  const bodyFs = parseFloat(getComputedStyle(document.body).fontSize) || 16; let fh = 0;
  for (const el of document.querySelectorAll('p,div,span,strong,b')) { if (++fh > 4000) break;
    if (el.closest('h1,h2,h3,h4,h5,h6,[role=heading],a,button,label,nav,header,footer,li,table,legend,[class*=price i],[class*=badge i],[class*=logo i],[class*=rating i],[class*=count i],[class*=author i],[class*=name i],[class*=byline i],[class*=testimonial i],[class*=quote i],blockquote') || el.querySelector('h1,h2,h3,h4,h5,h6,p,div,a,button,img,input')) continue;
    const t = txt(el.innerText); if (t.length < 3 || t.length > 60 || /[0-9$€£₹¥%]/.test(t)) continue;
    const st = getComputedStyle(el); if (parseFloat(st.fontSize) < Math.max(22, bodyFs * 1.4) || +st.fontWeight < 600 || !vis(el)) continue;
    add('fake-heading', el, '“' + t.slice(0, 40) + '”'); }
  if (window === top && !document.querySelector('main,[role=main]')) add('no-main', document.body, 'No <main> area on the page');
  // Video / audio: sound that starts by itself, moving video without pause, videos without captions.
  for (const v of document.querySelectorAll('video,audio')) { const shown = v.tagName === 'AUDIO' || vis(v); if (!shown) continue;
    const auto = v.autoplay || !v.paused; const nearPause = !!(v.parentElement && [...v.parentElement.querySelectorAll('button,[role=button]')].some((b) => /pause|stop|play/i.test(name(b) + ' ' + String(b.className))));
    if (auto && !v.muted && v.volume > 0) add('autoplay-sound', v, (v.tagName === 'AUDIO' ? 'Audio' : 'Video') + ' plays with sound by itself');
    if (v.tagName === 'VIDEO' && auto && (v.loop || !(v.duration <= 5)) && !v.controls && !nearPause) add('video-pause', v, 'Moving video' + (v.loop ? ' (loops)' : '') + ' with no pause button');
    if (v.tagName === 'VIDEO' && v.controls && !v.querySelector('track[kind=captions],track[kind=subtitles]')) add('video-captions', v, 'Video with controls has no captions track'); }
  // Login: pasting a password blocked (password managers cannot fill it).
  for (const pw of document.querySelectorAll('input[type=password]')) { if (!vis(pw)) continue;
    if (/return false|preventDefault/i.test(pw.getAttribute('onpaste') || '') || (pw.getAttribute('autocomplete') || '').toLowerCase() === 'off') add('auth-paste', pw, 'Password field blocks paste / password managers'); }
  // Visible CAPTCHA challenges need a manual check.
  for (const c of document.querySelectorAll('iframe[src*="recaptcha/api2/anchor"],iframe[src*="hcaptcha"],.h-captcha,.cf-turnstile,[class*=captcha i]:not(.grecaptcha-badge)')) { if (!vis(c) || c.getBoundingClientRect().height < 40) continue; add('captcha', c, 'CAPTCHA on a form'); break; }
  // Menu (hamburger) buttons that do not say if the menu is open.
  for (const b of document.querySelectorAll('header button,header [role=button],[class*=menu-toggle i],[class*=hamburger i],[class*=nav-toggle i],[class*=navbar-toggler i],[aria-controls*=menu i],[aria-controls*=nav i]')) {
    if (!vis(b) || b.matches('summary') || b.closest('summary') || b.hasAttribute('aria-expanded') || b.hasAttribute('aria-haspopup') || b.hasAttribute('aria-pressed')) continue;
    if (!/menu|navigation|hamburger|nav|toggle/i.test(name(b) + ' ' + String(b.className) + ' ' + (b.getAttribute('aria-controls') || ''))) continue;
    add('menu-state', b, '“' + (name(b) || 'menu button').slice(0, 30) + '”'); }
  return out; })()`;

/** Text and links that look wrong (shown separately as "content notes", not as accessibility issues). */
export const CONTENT_NOTES = `(() => { const notes = []; const t = document.body ? document.body.innerText || '' : '';
  const main = document.querySelector('main,[role=main]') || document.body; const words = (main.innerText || '').split(/\\s+/).filter(Boolean).length;
  if (words < 60) notes.push('The page has very little content (' + words + ' words) – it may be empty or unfinished.');
  if (/lorem ipsum/i.test(t)) notes.push('Placeholder text “Lorem ipsum” is shown on the page.');
  if (/coming soon|under construction|page not found/i.test((main.innerText || '').slice(0, 3000)) && words < 400) notes.push('The page says “coming soon” / “under construction” / “not found”.');
  const m = t.match(/(?:©|copyright)\\s*(?:\\d{4}\\s*[-–]\\s*)?(\\d{4})/i); if (m && +m[1] < new Date().getFullYear()) notes.push('The copyright year shows ' + m[1] + ' – it may be out of date.');
  const bad = [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => /^https?:\\/\\/(localhost|127\\.|0\\.0\\.0\\.0|[^/]*example\\.(com|org)|(staging|dev|test)\\.)/i.test(h));
  if (bad.length) notes.push(bad.length + ' link(s) point to a test or local address, e.g. ' + bad[0].slice(0, 80));
  return notes; })()`;

/** Things that look clickable but can't be reached with Tab. */
const NOT_FOCUSABLE = `(() => { ${tag}
  const out = { refs: [], examples: [], count: 0 };
  for (const el of document.querySelectorAll('[onclick],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=radio],[role=option],a:not([href])')) {
    if (!vis(el) || el.matches('a[href],button,input,select,textarea,summary') || el.tabIndex >= 0 || el.closest('a[href],button,[role=radiogroup] [tabindex="0"],[role=listbox][tabindex]')) continue;
    if (el.matches('a:not([href]):not([role])') && (getComputedStyle(el).cursor !== 'pointer' || !txt(el.innerText))) continue;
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
  let hidden = r.width < 2 || r.height < 2 || s.visibility === 'hidden' || s.opacity === '0' || r.bottom + scrollY < 0 || r.right < 0 || r.left > innerWidth + 50 || !!el.closest('[aria-hidden="true"]');
  // Focused item cut off by a clipping container (e.g. an off-screen carousel slide that did not scroll into view).
  if (!hidden) for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const st = getComputedStyle(e); if (!/hidden|clip/.test(st.overflowX + st.overflowY)) continue; const b = e.getBoundingClientRect(); if (b.width > 0 && (r.right <= b.left + 1 || r.left >= b.right - 1 || r.bottom <= b.top + 1 || r.top >= b.bottom - 1)) { hidden = true; break; } }
  // Focused item completely covered by a sticky / fixed bar (WCAG 2.4.11).
  let obscured = false;
  if (!hidden) { const pts = [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2], [r.left + r.width / 2, r.top + r.height / 2]].filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
    let cov = 0; for (const [x, y] of pts) { const t = document.elementFromPoint(x, y); if (!t || t === el || el.contains(t) || t.contains(el)) continue;
      for (let e = t; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') { if (!e.contains(el) && !/preview|wpadminbar|admin-bar|wp-toolbar|editor-bar/i.test(e.id + ' ' + String(e.className) + ' ' + (e.getAttribute('src') || '')) && !e.querySelector('iframe[src*=preview i],iframe[id*=preview i],[id*=preview-bar i]')) cov++; break; } } }
    obscured = pts.length > 0 && cov === pts.length; }
  const IMPLICIT = { A: 'link', BUTTON: 'button', SELECT: 'combo box', TEXTAREA: 'edit', SUMMARY: 'button', IFRAME: 'frame' };
  const role = el.getAttribute('role') || (el.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio button', submit: 'button', button: 'button', range: 'slider' })[el.type] || 'edit' : IMPLICIT[el.tagName] || el.tagName.toLowerCase());
  const pick = (st) => [st.outlineStyle, st.outlineWidth, st.outlineColor, st.boxShadow, st.backgroundColor, st.color, st.borderColor, st.textDecorationLine].join('|');
  const keep = (st) => ({ os: st.outlineStyle, ow: parseFloat(st.outlineWidth) || 0, oc: st.outlineColor, oo: parseFloat(st.outlineOffset) || 0, sh: st.boxShadow, bg: st.backgroundColor, c: st.color, bw: parseFloat(st.borderTopWidth) || 0, bc: st.borderTopColor, td: st.textDecorationLine });
  const on = keep(s); const onKey = pick(s); const wrap = el.parentElement ? pick(getComputedStyle(el.parentElement)) : '';
  el.blur(); const offSt = getComputedStyle(el); const offR = el.getBoundingClientRect();
  // Items that only appear when focused (e.g. "Skip to main content") are clearly visible when they get focus.
  const appeared = offR.width < 2 || offR.height < 2 || offR.right < 0 || offR.bottom < 0 || offR.left > innerWidth || getComputedStyle(el).opacity === '0'; const off = keep(offSt); const offKey = pick(offSt); const wrapOff = el.parentElement ? pick(getComputedStyle(el.parentElement)) : ''; el.focus({ preventScroll: true });
  const noRing = onKey === offKey && wrap === wrapOff;
  // Is the focus indicator strong enough to see? (WCAG 2.4.7 / 2.4.13 / 1.4.11: at least 2px and 3:1 contrast)
  const parse = (c) => { const m = String(c).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[\\s,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const mix = (c, b) => (c ? [0, 1, 2].map((i) => c[i] * c[3] + b[i] * (1 - c[3])) : b);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  let behind = [255, 255, 255], unknownBg = false; for (let e = el; e; e = e.parentElement) { const st = getComputedStyle(e); if (st.backgroundImage !== 'none') { unknownBg = true; break; } if (e === el) continue; const c = parse(st.backgroundColor); if (c && c[3] > 0.5) { behind = mix(c, [255, 255, 255]); break; } }
  // A focus halo (box-shadow) counts as visible only if it is at least 2px and mostly opaque (e.g. Shopify's white ring).
  const shNums = String(on.sh).replace(/rgba?\\([^)]*\\)/g, '').trim().split(/\\s+/).map(parseFloat);
  const ringShadow = on.sh !== 'none' && on.sh !== off.sh && Math.max(shNums[3] || 0, (shNums[2] || 0) / 2, Math.abs(shNums[0] || 0), Math.abs(shNums[1] || 0)) >= 2 && (parse(on.sh) || [0, 0, 0, 1])[3] >= 0.5;
  // A fully transparent outline is only for Windows high-contrast mode: judge the other focus changes instead.
  const outline = on.os !== 'none' && on.ow > 0 && (parse(on.oc) || [0, 0, 0, 1])[3] >= 0.1;
  let faint = '';
  // outline-style "auto" = the browser's own focus ring (a clear two-colour ring): accepted.
  if (!noRing && !unknownBg && !ringShadow && !appeared && on.os !== 'auto') {
    const own = mix(parse(on.bg), behind);
    const bgChange = ratio(own, mix(parse(off.bg), behind)) >= 3;
    if (outline && !bgChange) {
      const oc = mix(parse(on.oc), behind);
      if (on.ow < 2 || (parse(on.oc) || [0, 0, 0, 1])[3] < 0.5) faint = 'the focus outline is only ' + on.ow + 'px thick' + ((parse(on.oc) || [0, 0, 0, 1])[3] < 1 ? ' and ' + Math.round((parse(on.oc) || [0, 0, 0, 1])[3] * 100) + '% visible' : '');
      else if (ratio(oc, behind) < 3 && ratio(oc, own) < 3) faint = 'the focus outline colour has too little contrast (' + ratio(oc, behind).toFixed(1) + ':1, needs 3:1)';
      else if (on.oo <= 0 && off.bw > 0 && ratio(mix(parse(off.bc), behind), oc) < 1.5) faint = 'the focus outline is the same colour as the existing border, so the item only looks slightly thicker';
    } else if (!outline) {
      const a = own, b = mix(parse(off.bg), behind);
      if (ratio(a, b) < 3 && ratio(mix(parse(on.c), a), mix(parse(off.c), b)) < 3 && on.bc === off.bc && on.td === off.td) faint = 'focus only changes the colour slightly';
    }
  }
  if (prevT) el.style.setProperty('transition', prevT, prevP); else el.style.removeProperty('transition');
  return { ref: tag(el), name: (name(el) || el.tagName.toLowerCase()).slice(0, 50), role, hidden, obscured, noRing, faint, y: r.top + scrollY, ti: +(el.getAttribute('tabindex') || 0) }; })()`;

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
  'multi-h1': { title: 'Screen reader: page has more than one main heading (h1)', sc: '1.3.1', level: 'A', priority: 'P3', standard: 'A page should have one h1 that names the page, so screen reader users know where they are.', fix: 'Keep one h1 for the page title and change the others to h2.' },
  newtab: { title: 'Screen reader: link opens a new tab or a PDF without warning', sc: '3.2.2', level: 'A', priority: 'P3', standard: 'People should be told before a link opens a new tab or a file, otherwise the Back button stops working and they get lost.', fix: 'Add “(opens in a new tab)” or “(PDF)” to the link text or its aria-label.' },
  'dead-link': { title: 'Screen reader: “link” that goes nowhere (href="#")', sc: '4.1.2', level: 'A', priority: 'P3', standard: 'Screen readers announce these as links, but they do not open a page. Things that do an action must be buttons.', fix: 'Use a <button> for actions, or give the link a real address.' },
  'fake-list': { title: 'Screen reader: bullet points are typed as text, not a real list', sc: '1.3.1', level: 'A', priority: 'P3', standard: 'Real lists tell screen reader users how many items there are (“list with 5 items”). Typed bullets are read as plain text.', fix: 'Use <ul>/<ol> with <li> items and style the bullets with CSS.' },
  'table-noheader': { title: 'Screen reader: table has no header cells', sc: '1.3.1', level: 'A', priority: 'P2', standard: 'Screen readers read the column/row header with each cell. Without header cells the numbers have no meaning.', fix: 'Mark the first row/column as <th> (with scope="col"/"row"). If it is only for layout, add role="presentation".' },
  'frame-vague': { title: 'Screen reader: embedded frame has a meaningless title', sc: '4.1.2', level: 'A', priority: 'P3', standard: 'The frame title is read when entering it, so it must say what is inside (e.g. “Product quiz”).', fix: 'Change the iframe title to describe its content.' },
  'required-unmarked': { title: 'Screen reader: required field is shown only with “*”', sc: '3.3.2', level: 'A', priority: 'P3', standard: 'Screen readers often skip or say “star”. Required fields must be marked in code too.', fix: 'Add the required (or aria-required="true") attribute to the field.' },
  'placeholder-label': { title: 'Forms: field is labelled only by placeholder text', sc: '3.3.2', level: 'A', priority: 'P3', standard: 'Placeholder text disappears as soon as you type, is often light grey, and is not always read by screen readers. Every field needs a visible label.', fix: 'Add a visible <label for="…"> to each field (the placeholder can stay as an example).' },
  'hidden-input': { title: 'Keyboard: options can only be chosen with a mouse (hidden radio buttons / checkboxes)', sc: '2.1.1, 4.1.2', level: 'A', priority: 'P1', standard: 'Product options, sizes, colour swatches and filters made from hidden inputs (display:none) cannot be reached with Tab or read by screen readers.', fix: 'Hide the input visually only (e.g. a “visually-hidden” / sr-only class with clip), not with display:none or visibility:hidden, so it stays focusable.' },
  'empty-heading': { title: 'Screen reader: empty heading', sc: '1.3.1, 2.4.6', level: 'AA', priority: 'P3', standard: 'Screen readers announce “heading” with nothing after it, which is confusing when moving by headings.', fix: 'Remove the empty heading tag, or put the heading text inside it.' },
  'fake-heading': { title: 'Screen reader: text looks like a heading but is not coded as one', sc: '1.3.1', level: 'A', priority: 'P3', standard: 'Large bold titles must be real headings (h2, h3…), otherwise screen reader users cannot jump to that section.', fix: 'Use the right heading tag (h2/h3) for section titles and keep the same look with CSS.' },
  'no-main': { title: 'Screen reader: page has no “main” area', sc: '1.3.1', level: 'A', priority: 'P3', standard: 'A <main> area lets screen reader users jump straight to the page content (NVDA key D).', fix: 'Wrap the page content (not header/footer) in <main>.' },
  'autoplay-sound': { title: 'Sound plays by itself when the page opens', sc: '1.4.2', level: 'A', priority: 'P1', standard: 'Sound that starts automatically talks over the screen reader. It must be muted by default or stoppable straight away.', fix: 'Start videos muted (add the muted attribute) or do not autoplay; give a clear pause / mute button.' },
  'video-pause': { title: 'Moving video has no pause button', sc: '2.2.2', level: 'A', priority: 'P2', standard: 'Background or looping videos that move for more than 5 seconds must have a pause/stop control.', fix: 'Add a visible Pause button (or controls), and respect “reduce motion” settings.' },
  'video-captions': { title: 'Video may have no captions (check)', sc: '1.2.2', level: 'A', priority: 'P2', standard: 'Videos with speech need captions for deaf and hard-of-hearing users.', fix: 'Add a captions track (<track kind="captions">) or captions on the video player; check the video for speech.' },
  'auth-paste': { title: 'Login: password field blocks paste / password managers', sc: '3.3.8', level: 'AA', priority: 'P2', standard: 'People with memory difficulties rely on password managers and pasting. Login must not block them.', fix: 'Remove the paste blocking and autocomplete="off"; use autocomplete="current-password" / "new-password".' },
  captcha: { title: 'Manual check needed: CAPTCHA on a form', sc: '3.3.8', level: 'AA', priority: 'P3', standard: 'CAPTCHAs can block blind and dyslexic users. There must be an accessible alternative (e.g. audio, or a CAPTCHA that needs no puzzle).', fix: 'Use a no-puzzle option (e.g. reCAPTCHA v3, Turnstile) or provide another way; test it with keyboard and NVDA.' },
  'menu-state': { title: 'Screen reader: menu / toggle button does not say if it is open or closed', sc: '4.1.2', level: 'A', priority: 'P2', standard: 'Buttons that open a menu, search box or panel (e.g. the hamburger menu) must announce “collapsed” / “expanded”.', fix: 'Add aria-expanded="false" to the button and set it to "true" when the menu/panel opens.' },
  'autocomplete-missing': { title: 'Forms: personal fields do not allow autofill', sc: '1.3.5', level: 'AA', priority: 'P3', standard: 'Fields for name, email, phone and address must say what they collect so browsers and assistive tools can fill them in.', fix: 'Add autocomplete="name" / "email" / "tel" / "street-address" etc. to each field.' },
};

/** Moving sliders / carousels / tickers: snapshot now (prev = null), or list the ones that moved on their own and have no pause button. */
const CAROUSEL = `((prev) => { ${tag}
  const sig = (el) => [...el.querySelectorAll('*')].slice(0, 80).map((e) => { const s = getComputedStyle(e); return s.transform + '/' + s.opacity + '/' + (e.scrollLeft | 0) + (/(^|\\s)(is-)?(active|current|selected)/i.test(String(e.className)) ? 'A' : ''); }).join('|') + (el.scrollLeft | 0);
  if (prev) return prev.filter((p) => { const el = document.querySelector('[data-qa-i="' + p.ref + '"]'); return el && !p.pause && sig(el) !== p.sig; }).map((p) => ({ ref: p.ref, name: p.name }));
  const out = [];
  for (const el of document.querySelectorAll('[class*=carousel i],[class*=slider i],[class*=slideshow i],[class*=swiper i],[class*=slick i],[class*=splide i],[class*=flickity i],[class*=glide i],[class*=owl- i],[class*=keen-slider i],[class*=embla i],[class*=flexslider i],[class*=bx-wrapper i],[class*=rev_slider i],[class*=rs-module i],[class*=elementor-slides i],[class*=w-slider i],[class*=gallery-slideshow i],[class*=marquee i],[class*=ticker i],[class*=scrolling-text i],[aria-roledescription=carousel],marquee')) {
    if (out.length >= 4) break; const r = el.getBoundingClientRect();
    if (r.width < 200 || r.height < 40 || !vis(el) || el.closest('header,footer,[role=banner],[role=contentinfo]') || out.some((o) => o.el.contains(el) || el.contains(o.el))) continue;
    const box = (el.parentElement && el.parentElement.parentElement) || el;
    const pause = [...box.querySelectorAll('button,[role=button],a')].some((b) => /pause|stop|play/i.test(name(b) + ' ' + String(b.className)));
    out.push({ el, ref: tag(el), sig: sig(el), pause, name: (txt(el.getAttribute('aria-label')) || String(el.className).split(' ')[0]).slice(0, 40) }); }
  return out.map(({ el, ...o }) => o); })`;

/** "Show more" / accordion buttons in the content that open a hidden panel right after them. */
const TOGGLE_TARGETS = `(() => { ${tag}
  const out = [];
  for (const el of document.querySelectorAll('button,[role=button],[tabindex="0"]')) { if (out.length >= 2) break;
    if (!vis(el) || el.hasAttribute('aria-expanded') || el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-pressed') || el.closest('header,footer,nav,form,[role=banner],[role=contentinfo],[role=navigation],[class*=carousel i],[class*=slider i],[class*=swiper i]')) continue;
    const nx = el.nextElementSibling || (el.parentElement && el.parentElement.nextElementSibling); if (!nx || nx.contains(el) || !txt(nx.textContent)) continue;
    const s = getComputedStyle(nx); const closed = s.display === 'none' || nx.hidden || (nx.getBoundingClientRect().height < 2 && s.overflow !== 'visible');
    const n = name(el); if (!closed || !n || /submit|buy|cart|checkout|pay|delete|remove|sign|log ?in|subscribe/i.test(n)) continue;
    out.push({ ref: tag(el), panel: tag(nx), name: n.slice(0, 40), native: el.matches('button') }); }
  return out; })()`;
const PANEL_OPEN = `((p) => { const el = document.querySelector('[data-qa-i="' + p.panel + '"]'), b = document.querySelector('[data-qa-i="' + p.ref + '"]'); if (!el) return { open: false }; const s = getComputedStyle(el);
  return { open: el.getBoundingClientRect().height > 4 && s.display !== 'none' && s.visibility !== 'hidden', state: b ? b.getAttribute('aria-expanded') || b.getAttribute('aria-pressed') : null }; })`;

/** Buttons in the content that open a pop-up / dialog. */
const DIALOG_TARGETS = `(() => { ${tag}
  const out = [];
  for (const el of document.querySelectorAll('[aria-haspopup=dialog],[aria-haspopup=true],[data-toggle=modal],[data-bs-toggle=modal],[data-micromodal-trigger],[data-fancybox],[data-modal],[data-modal-open],[data-open-modal],[data-popup-open],[data-a11y-dialog-show],[aria-controls]')) { if (out.length >= 2) break;
    if (!vis(el) || el.closest('header,footer,nav,[role=banner],[role=contentinfo],[role=navigation]')) continue;
    const id = el.getAttribute('aria-controls'), t = id && document.getElementById(id);
    if (!el.matches('[aria-haspopup],[data-toggle],[data-bs-toggle],[data-micromodal-trigger],[data-fancybox],[data-modal],[data-modal-open],[data-open-modal],[data-popup-open],[data-a11y-dialog-show]') && !(t && t.matches('[role=dialog],[role=alertdialog],[aria-modal],dialog'))) continue;
    const n = name(el); if (/submit|buy|cart|checkout|pay|delete|remove|sign|log ?in|subscribe/i.test(n)) continue;
    out.push({ ref: tag(el), name: (n || el.tagName.toLowerCase()).slice(0, 40) }); }
  return out; })()`;
const DIALOG_STATE = `((ref) => { ${tag}
  const el = document.querySelector('[data-qa-i="' + ref + '"]'); const id = el && el.getAttribute('aria-controls');
  const c = [...document.querySelectorAll('[role=dialog],[role=alertdialog],[aria-modal=true],dialog[open],[role=menu],[role=listbox]')]; if (id && document.getElementById(id)) c.push(document.getElementById(id));
  const open = c.find((d) => vis(d)); const a = document.activeElement;
  return { open: !!open, ref: open ? tag(open) : null, inside: !!(open && a && open.contains(a)), back: !!el && a === el }; })`;

/** First content form that can be tested with an EMPTY submit (no search, no CAPTCHA, no payment). */
const FORM_TARGET = `(() => { ${tag}
  for (const f of document.querySelectorAll('form')) {
    if (!vis(f) || f.closest('header,footer,nav,[role=search]') || f.matches('[role=search]') || f.querySelector('input[type=search],input[name=q],[class*=captcha i],iframe[src*=captcha],.g-recaptcha,.h-captcha,.cf-turnstile')) continue;
    const fields = [...f.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]),textarea,select')].filter(vis); if (!fields.length) continue;
    const btn = f.querySelector('button[type=submit],input[type=submit],button:not([type])'); if (!btn || !vis(btn) || /buy|cart|checkout|pay|order|delete/i.test(name(btn) + ' ' + (btn.value || ''))) continue;
    fields.forEach((x) => { if (x.tagName !== 'SELECT') x.value = ''; });
    return { form: tag(f), btn: tag(btn), native: !f.noValidate && fields.some((x) => x.required), text: f.innerText || '' }; }
  return null; })()`;
const FORM_ERRORS = `((p) => { ${tag}
  const f = document.querySelector('[data-qa-i="' + p.form + '"]'); if (!f) return null;
  const ERR = /error|required|invalid|please (enter|fill|provide|select)|can.t be blank|cannot be blank|not valid|must be/i;
  const old = p.text.split('\\n').map((s) => s.trim());
  const fresh = (f.innerText || '').split('\\n').map((s) => s.trim()).filter((s) => s && s.length < 160 && ERR.test(s) && !old.includes(s));
  if (!fresh.length) return { shown: false };
  const fields = [...f.querySelectorAll('input,textarea,select')];
  const invalid = fields.some((x) => x.getAttribute('aria-invalid') === 'true');
  const described = fields.some((x) => ((x.getAttribute('aria-describedby') || '') + ' ' + (x.getAttribute('aria-errormessage') || '')).trim().split(/\\s+/).some((id) => { const e = id && document.getElementById(id); return e && ERR.test(e.textContent || ''); }));
  const live = [...document.querySelectorAll('[aria-live]:not([aria-live=off]),[role=alert],[role=status]')].some((e) => fresh.some((l) => (e.textContent || '').includes(l.slice(0, 25))));
  const a = document.activeElement; const focused = !!a && a !== document.body && (f.contains(a) && a.matches('input,textarea,select') || ERR.test(a.textContent || ''));
  // The message itself: the smallest new element whose text is an error.
  const errEl = [...f.querySelectorAll('*')].find((e) => { const t = txt(e.textContent); return t && t.length < 120 && ERR.test(t) && !p.text.includes(t) && ![...e.children].some((c) => ERR.test(c.textContent || '')); });
  return { shown: true, invalid, described, live, focused, ref: errEl ? tag(errEl) : p.form, text: (errEl ? txt(errEl.textContent) : fresh[0]).slice(0, 80) }; })`;

/** At 320px wide: content that sticks out to the side (needs side-scrolling) or is cut off. */
const REFLOW = `(() => { ${tag}
  const W = document.documentElement.clientWidth; const out = { refs: [], examples: [], count: 0, scroll: document.documentElement.scrollWidth - W };
  let n = 0;
  for (const el of document.querySelectorAll('body *')) { if (++n > 5000) break;
    if (!vis(el) || /^(SCRIPT|STYLE|svg|path|BR)$/.test(el.tagName)) continue;
    const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) || /^(IMG|INPUT|BUTTON|SELECT|TEXTAREA|VIDEO|CANVAS|IFRAME)$/.test(el.tagName); if (!own) continue;
    const r = el.getBoundingClientRect(); if (r.right <= W + 4 || r.left >= W - 2) continue;
    let ok = false; for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const s = getComputedStyle(e);
      if (s.position === 'fixed' || e.matches('table,pre,code,[class*=carousel i],[class*=slider i],[class*=swiper i],[class*=slick i],[class*=marquee i],[class*=scroll i]')) { ok = true; break; }
      if (/auto|scroll/.test(s.overflowX) && e !== document.body) { ok = true; break; } }
    if (ok || (out.refs.length && out.refs.some((rf) => { const p = document.querySelector('[data-qa-i="' + rf + '"]'); return p && (p.contains(el) || el.contains(p)); }))) continue;
    out.count++; if (out.refs.length < 3) out.refs.push(tag(el)); if (out.examples.length < 4) out.examples.push('“' + (txt(el.innerText || el.getAttribute('alt') || el.tagName.toLowerCase())).slice(0, 35) + '” is ' + Math.round(r.right - W) + 'px past the edge'); }
  return out; })()`;

/** Reads a PNG screenshot (base64) in the page and returns the contrast of the text colour against the pixels behind it. */
const PIXEL_CONTRAST = `(async (p) => {
  const bin = atob(p.b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([u], { type: 'image/png' })); const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, bmp.width, bmp.height).data;
  const m = String(p.fg).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const fg = m[1].split(/[\\s,\\/]+/).filter(Boolean).map(Number);
  const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const L = lum(fg[0], fg[1], fg[2]); const rs = [];
  for (let i = 0; i < d.length; i += 16) { const l = lum(d[i], d[i + 1], d[i + 2]); rs.push((Math.max(l, L) + 0.05) / (Math.min(l, L) + 0.05)); }
  rs.sort((a, b) => a - b); return rs.length ? rs[Math.floor(rs.length * 0.2)] : null; })`;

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

export async function checkScreenReader(page: Page, req: AuditRequest, deadline: number): Promise<{ findings: AuditFinding[]; stops: TabStop[] }> {
  const issues: Issue[] = [];
  const stops: TabStop[] = [];
  const frames = await contentFrames(page);
  // Large embedded frames that cannot be tested automatically (chat / CAPTCHA / blocked third-party widgets): manual check.
  const manual: string[] = [];
  for (const f of page.frames()) {
    if (frames.includes(f) || !/^https?:/.test(f.url()) || /youtube|youtu\.be|vimeo|wistia|loom\.com|google\.[a-z.]+\/maps|maps\.google|pixel|analytics|doubleclick|googletag|preview-bar|web-pixels/i.test(f.url())) continue;
    const box = await f.frameElement().then((h) => h.boundingBox()).catch(() => null);
    if (box && box.width >= 250 && box.height >= 120) manual.push(new URL(f.url()).hostname);
  }
  for (const frame of frames.slice(1)) if (!(await frame.evaluate('1').catch(() => null))) manual.push(new URL(frame.url()).hostname);
  if (manual.length) addIssue(issues, { id: 'manual-frame', title: 'Manual check needed: embedded content could not be tested automatically', sc: 'Manual check', level: 'A', priority: 'P3', frame: frames[0], refs: [], examples: [...new Set(manual)].slice(0, 4), count: manual.length, standard: 'Third-party widgets (chat, CAPTCHA, booking or other embedded tools) block automated testing. They must still work with a keyboard and a screen reader.', fix: 'Test these embedded parts by hand with Tab and NVDA, or ask the widget provider for their accessibility statement.' });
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
    const kb: Record<string, { frame?: Frame; refs: string[]; ex: string[] }> = { noRing: { refs: [], ex: [] }, faint: { refs: [], ex: [] }, hidden: { refs: [], ex: [] }, back: { refs: [], ex: [] }, obscured: { refs: [], ex: [] } };
    const note = (k: string, frame: Frame, ref: string, ex: string) => { const b = kb[k]; if (!b.frame) b.frame = frame; if (b.frame === frame && b.refs.length < 3) b.refs.push(ref); b.ex.push(ex); };
    const seen = new Set<string>();
    let prev: { key: string; y: number; frame: Frame } | null = null;
    let same = 0, trap: { frame: Frame; ref: string; ex: string } | null = null, empty = 0;
    for (let i = 0; i < 150 && Date.now() < deadline - 12_000; i++) {
      await page.keyboard.press('Tab');
      type Focus = { ref: string; name: string; role: string; hidden: boolean; obscured: boolean; noRing: boolean; faint: string; y: number; ti: number };
      let found: Focus | null = null, fr: Frame = frames[0];
      for (const frame of frames) { found = (await frame.evaluate(FOCUS_INFO).catch(() => null)) as Focus | null; if (found) { fr = frame; break; } }
      if (!found) { if (++empty > 3) break; continue; }
      let f: Focus = found;
      // A slide may still be animating into view: look again before calling it hidden.
      if (f.hidden || f.obscured) { await page.waitForTimeout(450); f = ((await fr.evaluate(FOCUS_INFO).catch(() => null)) as Focus | null) || f; }
      empty = 0;
      const key = frames.indexOf(fr) + ':' + f.ref;
      if (prev && key === prev.key) { if (++same >= 2) { trap = { frame: fr, ref: f.ref, ex: `Focus stuck on “${f.name}”` }; break; } continue; }
      same = 0;
      if (seen.has(key)) break; // looped back to the start: done
      seen.add(key);
      if (f.hidden) note('hidden', fr, f.ref, `“${f.name}”`);
      else if (f.noRing) note('noRing', fr, f.ref, `“${f.name}”`);
      else if (f.faint) note('faint', fr, f.ref, `“${f.name}”: ${f.faint}`);
      if (f.obscured && !f.hidden) note('obscured', fr, f.ref, `“${f.name}”`);
      stops.push({ n: stops.length + 1, name: f.name, role: f.role, visible: f.hidden ? 'Hidden' : f.noRing ? 'No' : f.faint ? 'Faint' : 'Yes', underHeader: f.obscured, inFrame: fr !== frames[0], note: f.faint || (f.ti > 0 ? `tabindex=${f.ti}` : '') });
      if ((prev && prev.frame === fr && f.y < prev.y - 600) || f.ti > 0) note('back', fr, f.ref, f.ti > 0 ? `“${f.name}” has tabindex=${f.ti}` : `Jumps back up the page to “${f.name}”`);
      prev = { key, y: f.y, frame: fr };
    }
    await page.keyboard.press('Escape').catch(() => {});
    const add = (k: string, meta: Omit<Issue, 'refs' | 'examples' | 'count' | 'frame'>) => { const b = kb[k]; if (b.ex.length) addIssue(issues, { ...meta, frame: b.frame!, refs: b.refs, examples: b.ex.slice(0, 4), count: b.ex.length }); };
    add('noRing', { id: 'kb-focus', ...FOCUS_META.none });
    add('faint', { id: 'kb-focus-faint', ...FOCUS_META.faint });
    add('hidden', { id: 'kb-hidden', title: 'Keyboard: Tab focus goes to hidden elements', sc: '2.4.3', level: 'A', priority: 'P2', standard: 'Tab should only stop on things the user can see. Hidden menus or slides must not take focus.', fix: 'Add tabindex="-1" / inert / display:none to hidden items until they are shown.' });
    add('back', { id: 'kb-order', title: 'Keyboard: Tab order does not follow the page order', sc: '2.4.3', level: 'A', priority: 'P2', standard: 'Focus must move in a logical order, top to bottom, left to right.', fix: 'Remove positive tabindex values and match the HTML order to the visual order.' });
    add('obscured', { id: 'kb-obscured', title: 'Keyboard: focused item is hidden under a sticky header or bar', sc: '2.4.11', level: 'AA', priority: 'P2', standard: 'When an item gets keyboard focus it must not be completely covered by a sticky header, footer, cookie bar or chat button.', fix: 'Add scroll-padding-top (equal to the header height) to html, or make the bar not cover focused items.' });
    if (trap) addIssue(issues, { id: 'kb-trap', title: 'Keyboard trap: Tab cannot move past an element', sc: '2.1.2', level: 'A', priority: 'P1', frame: trap.frame, refs: [trap.ref], examples: [trap.ex], count: 1, standard: 'Keyboard users must always be able to move focus away with Tab.', fix: 'Fix the script that keeps pulling focus back to this element.' });
  }
  await withShots(page, issues, deadline);
  return { findings: toFindings(issues, req), stops };
}

/** Snapshot of moving sliders/carousels (call before other checks, compare a few seconds later with carouselCheck). */
export async function carouselStart(page: Page) {
  return { at: Date.now(), list: (await page.evaluate(`${CAROUSEL}(null)`).catch(() => [])) as { ref: string; sig: string; pause: boolean; name: string }[] };
}

/** Sliders that moved on their own (5+ seconds of movement) with no pause/stop button. WCAG 2.2.2. */
export async function carouselCheck(page: Page, req: AuditRequest, start: Awaited<ReturnType<typeof carouselStart>>, deadline: number): Promise<AuditFinding[]> {
  if (!start.list.length) return [];
  const wait = 5500 - (Date.now() - start.at);
  if (wait > 0) { if (Date.now() + wait > deadline - 12_000) return []; await page.waitForTimeout(wait); }
  const moved = (await page.evaluate(`${CAROUSEL}(${JSON.stringify(start.list)})`).catch(() => [])) as { ref: string; name: string }[];
  if (!moved.length) return [];
  const issues: Issue[] = [];
  addIssue(issues, { id: 'carousel-pause', title: 'Moving slider / carousel has no pause button', sc: '2.2.2', level: 'A', priority: 'P2', frame: page.mainFrame(), refs: moved.slice(0, 2).map((m) => m.ref), examples: moved.map((m) => `“${m.name}” moves on its own`), count: moved.length, standard: 'Content that moves by itself for more than 5 seconds must have a pause/stop button, so people who read slowly or are distracted by motion can stop it.', fix: 'Add a visible Pause button (and stop auto-play when the slider gets keyboard focus or the mouse is over it).' });
  await withShots(page, issues, deadline);
  return toFindings(issues, req);
}

/** Text on images / gradients (axe cannot judge these): hide the text, screenshot what is behind it, and measure the contrast from the pixels. */
export async function imageContrast(page: Page, req: AuditRequest, items: { ref: string; fg: string; large: boolean; text: string }[], deadline: number): Promise<AuditFinding[]> {
  const bad: { ref: string; ex: string }[] = [];
  for (const it of items.slice(0, 6)) {
    if (Date.now() > deadline - 10_000) break;
    // Only the area behind the letters (not the element's border/padding). Skipped on zoomed-out pages (coordinates would not match the screenshot).
    const box = (await page.evaluate(`(() => { const el = document.querySelector('[data-qa-i="${it.ref}"]'); if (!el) return null; el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const rg = document.createRange(); rg.selectNodeContents(el); const b = rg.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height, scale: window.visualViewport ? visualViewport.scale : 1 }; })()`).catch(() => null)) as { x: number; y: number; width: number; height: number; scale: number } | null;
    if (!box || box.width < 4 || box.height < 4 || Math.abs(box.scale - 1) > 0.01) continue;
    const css = `[data-qa-i="${it.ref}"],[data-qa-i="${it.ref}"] *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}`;
    await page.evaluate(`(() => { const s = document.createElement('style'); s.id = '__qa_ct'; s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); })()`).catch(() => {});
    const vp = page.viewportSize();
    const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, (vp?.width || 1920) - Math.max(0, box.x)), height: Math.min(box.height, (vp?.height || 1080) - Math.max(0, box.y)) };
    const buf = clip.width > 2 && clip.height > 2 ? await page.screenshot({ type: 'png', clip }).catch(() => null) : null;
    await page.evaluate("document.getElementById('__qa_ct')?.remove()").catch(() => {});
    if (!buf) continue;
    const ratio = (await page.evaluate(`${PIXEL_CONTRAST}(${JSON.stringify({ b64: buf.toString('base64'), fg: it.fg })})`).catch(() => null)) as number | null;
    const need = it.large ? 3 : 4.5;
    if (ratio != null && ratio < need) bad.push({ ref: it.ref, ex: `“${it.text}”: about ${ratio.toFixed(1)}:1 (needs ${need}:1)` });
  }
  if (!bad.length) return [];
  const issues: Issue[] = [];
  addIssue(issues, { id: 'contrast-image', title: 'Text on an image or colour gradient is hard to read', sc: '1.4.3', level: 'AA', priority: 'P2', frame: page.mainFrame(), refs: bad.slice(0, 3).map((b) => b.ref), examples: bad.map((b) => b.ex), count: bad.length, standard: 'Text must have at least 4.5:1 contrast with what is behind it (3:1 for large text). Measured from a screenshot of the image behind the text.', fix: 'Add a dark/light overlay behind the text, a solid text background, or move the text off the busy part of the image.' });
  await withShots(page, issues, deadline);
  return toFindings(issues, req);
}

/** Reflow (WCAG 1.4.10): at 320px wide, content must fit without side-scrolling. Mobile run only; restores the viewport. */
export async function checkReflow(page: Page, req: AuditRequest, deadline: number): Promise<AuditFinding[]> {
  if (req.device !== 'mobile' || Date.now() > deadline - 8000) return [];
  const vp = page.viewportSize();
  const issues: Issue[] = [];
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(900);
    const r = (await page.evaluate(REFLOW).catch(() => null)) as { refs: string[]; examples: string[]; count: number; scroll: number } | null;
    if (r && r.count) {
      addIssue(issues, { id: 'reflow', title: 'Zoom / small screen: content does not fit at 320px wide', sc: '1.4.10', level: 'AA', priority: 'P2', frame: page.mainFrame(), refs: r.refs, examples: [...(r.scroll > 4 ? [`Page scrolls sideways by ${r.scroll}px`] : []), ...r.examples], count: r.count, standard: 'People who zoom in to 400% (same as a 320px wide screen) must be able to read everything without scrolling sideways, and nothing may be cut off.', fix: 'Use flexible widths (max-width:100%, flex-wrap, no fixed pixel widths) so these items wrap at 320px.' });
      await withShots(page, issues, deadline);
    }
  } finally {
    if (vp) await page.setViewportSize(vp).catch(() => {});
  }
  return toFindings(issues, req);
}

/** Show more / accordion buttons: open them with Space (and Enter) and check the open/closed state is announced. */
async function checkToggles(page: Page, frame: Frame, issues: Issue[], deadline: number) {
  const list = (await frame.evaluate(TOGGLE_TARGETS).catch(() => [])) as { ref: string; panel: string; name: string; native: boolean }[];
  for (const t of list) {
    if (Date.now() > deadline - 12_000) break;
    const focused = await frame.evaluate(`(() => { const e = document.querySelector('[data-qa-i="${t.ref}"]'); e.focus(); return document.activeElement === e; })()`).catch(() => false);
    if (!focused) continue;
    const shot = await shotIn(page, frame, t.ref);
    await page.keyboard.press(t.native ? 'Enter' : 'Space');
    await page.waitForTimeout(700);
    let st = (await frame.evaluate(`${PANEL_OPEN}(${JSON.stringify(t)})`).catch(() => null)) as { open: boolean; state: string | null } | null;
    if (st && !st.open && !t.native) {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(700);
      st = (await frame.evaluate(`${PANEL_OPEN}(${JSON.stringify(t)})`).catch(() => null)) as typeof st;
      if (st?.open) addIssue(issues, { id: 'kb-space', title: 'Keyboard: Space key does not work on a button', sc: '2.1.1', level: 'A', priority: 'P2', frame, refs: [t.ref], examples: [`“${t.name}” opens with Enter but not with Space`], count: 1, shot, standard: 'Buttons must work with both Enter and Space, like a real button.', fix: 'Use a real <button>, or handle the Space key as well as Enter.' });
    }
    if (st?.open && !st.state) addIssue(issues, { id: 'expand-nostate', title: 'Screen reader: “show more” / accordion does not say if it is open or closed', sc: '4.1.2', level: 'A', priority: 'P2', frame, refs: [t.ref], examples: [`“${t.name}” opens a section, but no aria-expanded tells screen readers`], count: 1, shot, standard: 'Buttons that show and hide content must announce “expanded” / “collapsed”.', fix: 'Add aria-expanded="false" to the button and switch it to "true" when the section opens.' });
  }
}

/** Pop-ups opened from the content: focus moves into them, Esc closes them, focus returns to the button. */
async function checkDialogs(page: Page, frame: Frame, issues: Issue[], deadline: number, startUrl: string) {
  const list = (await frame.evaluate(DIALOG_TARGETS).catch(() => [])) as { ref: string; name: string }[];
  for (const t of list) {
    if (Date.now() > deadline - 12_000) break;
    type DS = { open: boolean; ref: string | null; inside: boolean; back: boolean };
    const before = (await frame.evaluate(`${DIALOG_STATE}(${JSON.stringify(t.ref)})`).catch(() => null)) as DS | null;
    if (!before || before.open) continue;
    await frame.evaluate(`document.querySelector('[data-qa-i="${t.ref}"]').focus()`).catch(() => {});
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    if (page.url() !== startUrl) return;
    const open = (await frame.evaluate(`${DIALOG_STATE}(${JSON.stringify(t.ref)})`).catch(() => null)) as DS | null;
    if (!open?.open) continue;
    const shot = await shotIn(page, frame, open.ref || t.ref);
    if (!open.inside) addIssue(issues, { id: 'dialog-focus', title: 'Keyboard: focus does not move into the pop-up when it opens', sc: '2.4.3', level: 'A', priority: 'P2', frame, refs: [open.ref || t.ref], examples: [`After pressing “${t.name}”, focus stays behind the pop-up`], count: 1, shot, standard: 'When a pop-up opens, keyboard focus must move into it, otherwise keyboard and screen reader users keep working on the page behind it.', fix: 'Move focus to the pop-up (its heading or first button) when it opens, and keep Tab inside it until it closes.' });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const after = (await frame.evaluate(`${DIALOG_STATE}(${JSON.stringify(t.ref)})`).catch(() => null)) as DS | null;
    if (after?.open) {
      addIssue(issues, { id: 'esc-no-close', title: 'Keyboard: Esc key does not close the pop-up', sc: '2.1.1', level: 'A', priority: 'P2', frame, refs: [open.ref || t.ref], examples: [`Pop-up opened by “${t.name}” stays open after Esc`], count: 1, shot, standard: 'Keyboard users expect Esc to close pop-ups and menus.', fix: 'Close the pop-up when Esc is pressed and return focus to the button that opened it.' });
      await frame.evaluate(CLOSE_POPUPS).catch(() => {});
    } else if (after && !after.back) addIssue(issues, { id: 'dialog-return', title: 'Keyboard: focus is lost after closing a pop-up', sc: '2.4.3', level: 'A', priority: 'P3', frame, refs: [t.ref], examples: [`After closing the “${t.name}” pop-up, focus does not go back to the button`], count: 1, standard: 'When a pop-up closes, focus must return to the button that opened it.', fix: 'Call .focus() on the opening button when the pop-up closes.' });
  }
}

/** Empty submit only (never real data): are the error messages linked to the fields and announced? */
async function checkFormErrors(page: Page, frame: Frame, issues: Issue[], deadline: number, startUrl: string) {
  if (Date.now() > deadline - 10_000) return;
  const t = (await frame.evaluate(FORM_TARGET).catch(() => null)) as { form: string; btn: string; native: boolean; text: string } | null;
  if (!t || t.native) return; // native browser validation is announced by screen readers
  await frame.evaluate(`document.querySelector('[data-qa-i="${t.btn}"]').focus()`).catch(() => {});
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  if (page.url() !== startUrl || frame.isDetached()) return;
  const r = (await frame.evaluate(`${FORM_ERRORS}(${JSON.stringify(t)})`).catch(() => null)) as { shown: boolean; invalid: boolean; described: boolean; live: boolean; focused: boolean; ref: string; text: string } | null;
  if (!r?.shown) return;
  if (!r.described && !r.invalid) addIssue(issues, { id: 'form-err-link', title: 'Forms: error message is not connected to the field', sc: '3.3.1, 1.3.1', level: 'A', priority: 'P2', frame, refs: [r.ref], examples: [`Error “${r.text}” is shown, but the field has no aria-invalid / aria-describedby`], count: 1, standard: 'When a field has an error, screen readers must hear it when they reach the field (“invalid entry, Email is required”).', fix: 'Set aria-invalid="true" on the field and link the message with aria-describedby="<error id>".' });
  if (!r.live && !r.focused) addIssue(issues, { id: 'form-err-announce', title: 'Forms: error messages are not announced', sc: '4.1.3', level: 'AA', priority: 'P2', frame, refs: [r.ref], examples: [`After pressing submit, “${r.text}” appears but nothing is announced and focus does not move`], count: 1, standard: 'After a failed submit, screen reader users must be told about the errors – by moving focus to the first wrong field or an error summary, or with role="alert".', fix: 'Move focus to the first field with an error, or put the messages in an element with role="alert".' });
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
  for (const frame of frames) {
    if (Date.now() > deadline - 12_000) break;
    await checkDialogs(page, frame, issues, deadline, startUrl).catch(() => {});
    if (page.url() !== startUrl) return toFindings(issues, req);
    await checkToggles(page, frame, issues, deadline).catch(() => {});
    if (page.url() !== startUrl) return toFindings(issues, req);
  }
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
      let after: typeof before | null = null;
      if (t.choice) {
        // Answer choices must work with Space as well as Enter.
        await page.keyboard.press('Space');
        await page.waitForTimeout(800);
        if (page.url() !== startUrl || frame.isDetached()) break outer;
        after = await frame.evaluate(`${STATE}(${JSON.stringify(t.ref)})`).catch(() => null) as typeof before | null;
        if (after && after.text === before.text && after.cls === before.cls && after.aria === before.aria) {
          await frame.evaluate(`document.querySelector('[data-qa-i="${t.ref}"]')?.focus()`).catch(() => {});
          await page.keyboard.press('Enter');
          await page.waitForTimeout(1300);
          if (page.url() !== startUrl || frame.isDetached()) break outer;
          after = await frame.evaluate(`${STATE}(${JSON.stringify(t.ref)})`).catch(() => null) as typeof before | null;
          if (after && (after.text !== before.text || after.cls !== before.cls || after.aria !== before.aria)) addIssue(issues, { id: 'kb-space', title: 'Keyboard: Space key does not work on a button', sc: '2.1.1', level: 'A', priority: 'P2', frame, refs: [t.ref], examples: [`Answer “${t.name}” works with Enter but not with Space`], count: 1, shot, standard: 'Buttons and answer choices must work with both Enter and Space, like real buttons / checkboxes.', fix: 'Use real <button>/<input type="radio|checkbox">, or handle the Space key as well as Enter.' });
        }
      } else {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1300);
        if (page.url() !== startUrl || frame.isDetached()) break outer;
        after = await frame.evaluate(`${STATE}(${JSON.stringify(t.ref)})`).catch(() => null) as typeof before | null;
      }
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
  // Empty form submit last (it may change or leave the page).
  if (page.url() === startUrl) for (const frame of frames) { if (frame.isDetached()) continue; await checkFormErrors(page, frame, issues, deadline, startUrl).catch(() => {}); break; }
  await withShots(page, issues, deadline);
  return toFindings(issues, req);
}
