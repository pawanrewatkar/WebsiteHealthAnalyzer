// Scripts evaluated inside the audited page. Kept as plain JavaScript strings so the bundler
// cannot inject helpers that do not exist in the browser.

/** Shared helpers, prepended to every in-page script. */
const HELPERS = String.raw`
  const vw = innerWidth, vh = innerHeight;
  document.documentElement.style.scrollBehavior = 'auto'; // no smooth scrolling while auditing
  let n = document.querySelectorAll('[data-qa-i]').length;
  const mark = (el) => { if (!el) return null; if (!el.dataset.qaI) el.dataset.qaI = String(++n); return el.dataset.qaI; };
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const label = (el) => (el.getAttribute('aria-label') || el.getAttribute('alt') || el.innerText || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const section = (el) => el.closest('footer,[class*="footer" i],[id*="footer" i]') ? 'footer' : el.closest('header,[class*="header" i],[id*="header" i]') ? 'header' : el.closest('nav') ? 'navigation' : 'main';
  const lum = (c) => { const m = String(c).match(/[\d.]+/g); if (!m || m.length < 3) return null; const v = m.map(Number); const l = [v[0], v[1], v[2]].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return { l: 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2], a: v.length > 3 ? v[3] : 1 }; };
  const bgLum = (el) => { for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage && s.backgroundImage !== 'none') return null; const c = lum(s.backgroundColor); if (c && c.a > 0.9) return c.l; } return 1; };
  const contrastOf = (el) => { const s = getComputedStyle(el); const fg = lum(s.color); const bg = bgLum(el); if (!fg || bg == null || fg.a < 0.5) return null; const a = Math.max(fg.l, bg), b = Math.min(fg.l, bg); return (a + 0.05) / (b + 0.05); };
  const textEls = () => { const out = []; for (const el of document.body.querySelectorAll('*')) { if (out.length > 2500) break; if (['SCRIPT','STYLE','NOSCRIPT','SVG','PATH'].includes(el.tagName)) continue; let direct = false; for (const c of el.childNodes) if (c.nodeType === 3 && c.textContent.trim().length > 1) { direct = true; break; } if (direct && vis(el)) out.push(el); } return out; };
`;

/** Auto-scroll to the bottom (loads lazy content), then back to the top. */
export const AUTO_SCROLL = String.raw`(async () => {
  const end = Date.now() + 7000;
  let y = 0;
  while (Date.now() < end) {
    y += Math.round(innerHeight * 0.8);
    scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 180));
    if (y >= document.documentElement.scrollHeight - innerHeight) break;
  }
  scrollTo(0, 0);
})()`;

/** Closes cookie banners / offer pop-ups, then removes any remaining large overlay. */
export const CLOSE_POPUPS = String.raw`(() => {
  const re = /^(accept( all)?( cookies)?|allow( all)?( cookies)?|agree|i agree|i accept|got it|ok|okay|close|close dialog|close modal|no,? thanks|dismiss|×|✕|x|continue|maybe later|not now)$/i;
  const boxSel = '[role=dialog],[aria-modal=true],[class*=cookie i],[id*=cookie i],[class*=popup i],[id*=popup i],[class*=modal i],[class*=consent i],[id*=consent i],[class*=newsletter i],[class*=klaviyo i],[class*=privacy i]';
  let closed = 0;
  for (const el of document.querySelectorAll('button,[role=button],a,[aria-label]')) {
    const t = (el.getAttribute('aria-label') || el.innerText || '').trim();
    if (!re.test(t) || !el.closest(boxSel)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    try { el.click(); closed++; } catch (e) {}
  }
  for (const el of document.querySelectorAll('body *')) {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' || el.closest('header')) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < innerWidth * innerHeight * 0.3 || (+s.zIndex || 0) < 10) continue;
    el.remove(); closed++;
  }
  document.documentElement.style.overflow = ''; document.body.style.overflow = '';
  return closed;
})()`;

/** Main UI + suggestion checks. Argument: { device, isHome, ui, suggestions }. */
export const PAGE_CHECKS = String.raw`(async (args) => {
  ${HELPERS}
  const out = [];
  const add = (check, el, data) => { data = data || {}; if (data.els) { data.refs = data.els.filter(Boolean).slice(0, 3).map(mark).join(','); delete data.els; } out.push({ check, ref: mark(el), label: el ? label(el) : '', section: el ? section(el) : 'page', data }); };
  const touch = args.device !== 'desktop';
  const isShop = !!document.querySelector('a[href*="/cart"], [class*="cart-icon" i], [aria-label*="cart" i]') || /add to (cart|bag|basket)/i.test(document.body.innerText || '');
  const bodyText = document.body.innerText || '';
  const texts = textEls();

  if (args.ui) {
    // Horizontal scroll
    const sw = document.documentElement.scrollWidth;
    if (sw > vw + 4) {
      let worst = null, right = vw + 1;
      for (const el of document.body.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (r.right > right && r.width < sw + 2 && r.width > 0 && vis(el)) { right = r.right; worst = el; } }
      add('h-scroll', worst, { sw, vw });
    }
    // Images
    const imgs = [...document.images];
    const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0 && (i.currentSrc || i.getAttribute('src')) && getComputedStyle(i).display !== 'none');
    if (broken.length) add('broken-img', broken[0], { els: broken, count: broken.length, src: (broken[0].currentSrc || broken[0].src || '').slice(0, 120) });
    const shown = imgs.filter((i) => vis(i) && i.naturalWidth > 0);
    const noAlt = shown.filter((i) => !i.hasAttribute('alt') && i.getAttribute('role') !== 'presentation' && i.getBoundingClientRect().width > 40);
    if (noAlt.length) add('no-alt', noAlt[0], { els: noAlt, count: noAlt.length });
    const stretched = shown.filter((i) => { const r = i.getBoundingClientRect(); const fit = getComputedStyle(i).objectFit; if (r.width < 60 || r.height < 60 || (fit && fit !== 'fill')) return false; const d = (i.naturalWidth / i.naturalHeight) / (r.width / r.height); return d > 1.2 || d < 0.83; });
    if (stretched.length) add('stretched-img', stretched[0], { els: stretched, count: stretched.length });
    const lowRes = shown.filter((i) => { const r = i.getBoundingClientRect(); return r.width > 150 && i.naturalWidth < r.width * 0.7; });
    if (lowRes.length) add('lowres-img', lowRes[0], { els: lowRes, count: lowRes.length, natural: lowRes[0].naturalWidth, shown: Math.round(lowRes[0].getBoundingClientRect().width) });
    // Contrast, grouped by area
    const bad = {};
    for (const el of texts) {
      const ratio = contrastOf(el); if (ratio == null) continue;
      const s = getComputedStyle(el); const size = parseFloat(s.fontSize); const large = size >= 24 || (size >= 18.6 && +s.fontWeight >= 700);
      if (ratio >= (large ? 3 : 4.5)) continue;
      const area = el.closest('button,[class*="btn" i],[class*="button" i]') ? 'button' : section(el);
      if (!bad[area]) bad[area] = { el, ratio, count: 0, els: [] };
      bad[area].count++; if (bad[area].els.length < 3) bad[area].els.push(el);
      if (ratio < bad[area].ratio) { bad[area].el = el; bad[area].ratio = ratio; }
    }
    for (const area in bad) add('contrast', bad[area].el, { els: [bad[area].el, ...bad[area].els.filter((e) => e !== bad[area].el)], area, ratio: Math.round(bad[area].ratio * 100) / 100, count: bad[area].count });
    // Headings
    const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter((h) => (h.textContent || '').trim() && getComputedStyle(h).display !== 'none');
    const h1 = hs.filter((h) => h.tagName === 'H1');
    if (!h1.length) add('no-h1', null);
    else if (h1.length > 1) add('multi-h1', h1[1], { els: h1, count: h1.length });
    let prev = 0; const skips = [], skipEls = [], miss = [];
    for (const h of hs) { const lv = +h.tagName[1]; if (prev && lv > prev + 1) { const t = (h.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40); skips.push('H' + prev + ' → H' + lv + ' at “' + t + '”'); skipEls.push(h); const m = []; for (let k = prev + 1; k < lv; k++) m.push('<h' + k + '>'); miss.push(m.join(', ') + ' missing between <h' + prev + '> and <h' + lv + '> “' + t + '”'); } prev = lv; }
    if (skips.length) add('skip-heading', skipEls[0], { els: skipEls, count: skips.length, list: skips.slice(0, 6).join('; '), missing: miss.slice(0, 6).join('; ') });
    // Empty headings are reported by the Accessibility audit (WCAG 1.3.1 / 2.4.6), not here.
    // Fonts
    const fams = {};
    for (const el of texts) { const f = getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim(); fams[f] = (fams[f] || 0) + 1; }
    const used = Object.keys(fams).filter((f) => fams[f] >= 3);
    if (used.length > 3) add('many-fonts', null, { fonts: used.slice(0, 6).join(', ') });
    // Bullet points: no large gap between the bullet / icon and its text
    const gaps = [];
    for (const li of document.querySelectorAll('li')) {
      if (gaps.length > 5 || !vis(li) || li.closest('nav,header,footer,[class*="footer" i],[role=menu],[role=menubar]')) continue;
      // Link lists (icon + link, e.g. quick links): the icon gap is a styling choice, not a text-list defect.
      const la = li.querySelector('a'); if (la && la.innerText.trim() === li.innerText.trim()) continue;
      const w = document.createTreeWalker(li, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? 1 : 3) });
      const t = w.nextNode(); if (!t) continue;
      const rg = document.createRange(); rg.selectNodeContents(t); const tr = rg.getBoundingClientRect(); if (!tr.width) continue;
      const ls = getComputedStyle(li); const lr = li.getBoundingClientRect();
      const icon = [...li.querySelectorAll('svg,img,i')].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.width < 40 && r.right <= tr.left + 1 && Math.abs((r.top + r.bottom) / 2 - (tr.top + tr.bottom) / 2) < 20; });
      const pseudo = !['none', 'normal', '""'].includes(getComputedStyle(li, '::before').content);
      const gap = icon ? tr.left - icon.getBoundingClientRect().right : tr.left - lr.left;
      const limit = icon ? 16 : ls.listStyleType !== 'none' ? 24 : pseudo ? 34 : 9999;
      if (gap > limit) gaps.push({ li, gap: Math.round(gap) });
    }
    if (gaps.length) add('bullet-gap', gaps[0].li, { els: gaps.map((g) => g.li), gap: gaps[0].gap, count: gaps.length });
    // CTA buttons next to / below each other should be the same size
    const ctas = [...document.querySelectorAll('a,button')].filter((e) => { if (!vis(e) || e.closest('header,nav,footer,form,li')) return false; const st = getComputedStyle(e); const r = e.getBoundingClientRect(); return (e.innerText || '').trim().length > 1 && r.width >= 60 && r.height >= 28 && r.height < 90 && (st.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(st.borderTopWidth) > 0); });
    const byParent = new Map();
    for (const e of ctas) byParent.set(e.parentElement, [...(byParent.get(e.parentElement) || []), e]);
    for (const [k, list] of [...byParent]) if (list.length === 1 && k && k.parentElement) { byParent.delete(k); byParent.set(k.parentElement, [...(byParent.get(k.parentElement) || []), ...list]); }
    let cta = null;
    for (const list of byParent.values()) for (let i = 0; !cta && i < list.length - 1; i++) {
      const a = list[i].getBoundingClientRect(), b = list[i + 1].getBoundingClientRect();
      const row = Math.abs(a.top - b.top) < 6, stack = Math.abs(a.left - b.left) < 6 && b.top >= a.bottom - 2 && b.top - a.bottom < 40;
      if ((row && (Math.abs(a.height - b.height) > 4 || Math.max(a.width, b.width) / Math.min(a.width, b.width) > 1.25)) || (stack && (Math.abs(a.width - b.width) > 8 || Math.abs(a.height - b.height) > 4)))
        cta = { els: [list[i], list[i + 1]], how: row ? 'side by side' : 'one below the other', sizes: Math.round(a.width) + '×' + Math.round(a.height) + 'px vs ' + Math.round(b.width) + '×' + Math.round(b.height) + 'px' };
    }
    if (cta) add('cta-unequal', cta.els[0], { els: cta.els, how: cta.how, sizes: cta.sizes, labels: label(cta.els[0]).slice(0, 30) + '” and “' + label(cta.els[1]).slice(0, 30) });
    // Touch devices: small text and small tap targets
    if (touch) {
      const small = texts.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12);
      if (small.length >= 5) add('small-text', small[0], { els: small, count: small.length });
      const taps = [...document.querySelectorAll('a[href],button')].filter((el) => { if (!vis(el) || el.closest('p,li p')) return false; const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; });
      if (taps.length >= 3) add('tap-small', taps[0], { els: taps, count: taps.length });
    }
    // Fixed / floating elements covering footer links
    scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 500));
    for (const a of document.querySelectorAll('footer a, [class*="footer" i] a')) {
      const r = a.getBoundingClientRect();
      if (!vis(a) || r.top < 0 || r.bottom > vh) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || a.contains(hit) || hit.contains(a)) continue;
      let fixed = null;
      for (let e = hit; e && e !== document.body; e = e.parentElement) { if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) { fixed = e; break; } }
      // A sticky header / top bar only hides what is scrolling under it; scrolling up reveals the link, so skip it.
      if (fixed) { const fr = fixed.getBoundingClientRect(); if (fr.top <= 1 && fr.bottom < vh * 0.4) continue; }
      if (fixed) { add('fixed-overlap', a, { by: label(fixed).slice(0, 40) || fixed.tagName.toLowerCase() }); break; }
    }
    scrollTo(0, 0);
  }

  if (args.suggestions) {
    const logo = [...document.querySelectorAll('header img, header svg, [class*="header" i] img, [class*="logo" i] img, [class*="logo" i] svg, img[alt*="logo" i]')].filter((el) => vis(el) && /logo/i.test((el.getAttribute('class') || '') + (el.getAttribute('alt') || '') + (el.closest('[class*="logo" i],[id*="logo" i]') ? 'logo' : ''))).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    if (logo && logo.getBoundingClientRect().width < (vw < 500 ? 80 : 110)) add('logo-small', logo, { w: Math.round(logo.getBoundingClientRect().width) });
    const pm = bodyText.match(/powered by (shopify|wordpress|wix|squarespace|woocommerce|bigcommerce)/i);
    if (pm) { const el = [...document.querySelectorAll('footer *, [class*="footer" i] *')].reverse().find((e) => /powered by/i.test(e.innerText || '')); add('powered-by', el || null, { platform: pm[1] }); }
    const main = document.querySelector('main') || document.body;
    const hero = [...main.querySelectorAll('section, div, picture, video, img')].find((e) => { const r = e.getBoundingClientRect(); return r.top < 250 && r.height > vh * 1.05 && r.width > vw * 0.8 && (e.querySelector('img,video,picture') || getComputedStyle(e).backgroundImage !== 'none' || /IMG|VIDEO|PICTURE/.test(e.tagName)) && e.children.length < 15; });
    if (hero && args.device === 'desktop') add('banner-tall', hero, { h: Math.round(hero.getBoundingClientRect().height), vh });
    const atc = [...document.querySelectorAll('button, input[type=submit]')].find((b) => vis(b) && /add to (cart|bag|basket)/i.test(b.innerText || b.value || ''));
    if (args.isHome) {
      const cta = [...main.querySelectorAll('a, button')].find((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return vis(e) && r.top < vh && r.top > 0 && (e.innerText || '').trim().length > 1 && !e.closest('header,nav') && (s.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(s.borderWidth) > 0); });
      if (!cta) add('no-cta', null);
      if (!document.querySelector('input[type=search], input[name=q], a[href*="search"], [aria-label*="search" i], [class*="search" i]')) add('no-search', null);
      if (!document.querySelector('input[type=email]')) add('no-newsletter', null);
      if (!document.querySelector('link[rel*="icon"]')) add('no-favicon', null);
      if (!document.querySelector('a[href*="instagram."], a[href*="facebook."], a[href*="twitter."], a[href*="x.com"], a[href*="youtube."], a[href*="tiktok."], a[href*="linkedin."], a[href*="pinterest."]')) add('no-social', null);
      if (isShop && !/shipping|delivery|return|refund/i.test(bodyText)) add('no-trust', null);
      if (document.documentElement.scrollHeight > vh * 5 && !/back to top|scroll to top/i.test(bodyText) && !document.querySelector('[class*="back-to-top" i],[class*="scroll-top" i],[class*="backtotop" i],[aria-label*="top" i]')) add('no-back-top', null);
      if (args.device === 'desktop') {
        const header = document.querySelector('header') || document.querySelector('[class*="header" i]');
        if (header) { scrollTo(0, 1200); await new Promise((r) => setTimeout(r, 400)); const r = header.getBoundingClientRect(); if (r.bottom <= 1 || !vis(header)) add('no-sticky', null); scrollTo(0, 0); }
      }
    }
    if (atc) {
      if (!/review|rating|★|stars/i.test(bodyText)) add('no-reviews', null);
      if (!/you may also like|related products|recommended|similar products|frequently bought/i.test(bodyText)) add('no-related', null);
      if (args.device === 'mobile' && atc.getBoundingClientRect().top > vh) add('atc-fold', atc, {});
      const qty = document.querySelector('input[name=quantity], input[type=number][name*=qty i], quantity-input');
      if (qty && args.device !== 'mobile') { const q = qty.getBoundingClientRect(), a = atc.getBoundingClientRect(); if (a.top >= q.bottom - 2) add('atc-beside', atc, {}); }
    }
  }

  // Links for the server-side broken-link check
  const seen = new Set(); const links = [];
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.href; if (!/^https?:/i.test(href) || seen.has(href.split('#')[0])) continue;
    seen.add(href.split('#')[0]);
    links.push({ href: href.split('#')[0], ref: mark(a), label: label(a) || (a.querySelector('svg,img') ? 'icon' : ''), section: section(a) });
    if (links.length >= 60) break;
  }
  const h1el = document.querySelector('h1'); const p = document.querySelector('main p, p');
  return { issues: out, links, meta: { h1Size: h1el ? getComputedStyle(h1el).fontSize : undefined, bodySize: p ? getComputedStyle(p).fontSize : undefined } };
})`;

/** Finds the mobile menu toggle and returns its ref and the number of visible links. */
export const MENU_PROBE = String.raw`(() => {
  ${HELPERS}
  const btn = [...document.querySelectorAll('header button, header summary, header [role=button], header a, button[aria-controls], [class*="hamburger" i], [class*="menu-toggle" i], [class*="nav-toggle" i], [class*="burger" i], [aria-label*="menu" i]')]
    .find((el) => vis(el) && /menu|hamburger|burger|navigation|nav-toggle|drawer/i.test((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('class') || '') + ' ' + (el.innerText || '').slice(0, 20) + ' ' + (el.getAttribute('aria-controls') || '')));
  document.querySelectorAll("[data-qa-v]").forEach((a) => a.removeAttribute("data-qa-v"));
  [...document.querySelectorAll("a[href]")].forEach((a) => { if (vis(a)) a.setAttribute("data-qa-v", "1"); });
  return { ref: mark(btn), links: 0 };
})()`;

export const VISIBLE_LINKS = String.raw`(() => {
  ${HELPERS}
  // Links that became visible since MENU_PROBE (i.e. the opened menu).
  return [...document.querySelectorAll("a[href]:not([data-qa-v])")].filter((a) => { if (!vis(a)) return false; const r = a.getBoundingClientRect(); return r.top < vh && r.bottom > 0 && r.left < vw && r.right > 0; }).length;
})()`;

/** Passive, read-only security signals from the loaded page (no payloads are sent). */
export const SECURITY_CHECKS = String.raw`(() => {
  ${HELPERS}
  const https = location.protocol === 'https:';
  // Mixed content: insecure sub-resources on a secure page.
  const mixed = [];
  if (https) for (const el of document.querySelectorAll('[src],[href]')) {
    const u = el.getAttribute('src') || (el.tagName === 'LINK' ? el.getAttribute('href') : '');
    if (/^http:\/\//i.test(u || '')) { mixed.push(u.slice(0, 120)); if (mixed.length >= 5) break; }
  }
  // Password field served without HTTPS.
  const insecurePw = !https && !!document.querySelector('input[type=password]');
  // target=_blank links without rel=noopener (tab-nabbing).
  let unsafeBlank = 0;
  for (const a of document.querySelectorAll('a[target=_blank]')) if (!/noopener|noreferrer/i.test(a.getAttribute('rel') || '')) unsafeBlank++;
  return { https, mixed, insecurePw, unsafeBlank, host: location.hostname };
})()`;

/** Lists testable forms (contact / newsletter). */
export const FIND_FORMS = String.raw`(() => {
  ${HELPERS}
  const forms = [];
  document.querySelectorAll('form').forEach((f, i) => {
    if (f.getAttribute('role') === 'search' || /search/i.test(f.getAttribute('action') || '') || f.querySelector('input[type=search], input[name=q]')) return;
    if (/cart|checkout|login|account|password/i.test(f.getAttribute('action') || '')) return;
    const email = f.querySelector('input[type=email], input[name*=email i]');
    if (!email && !f.querySelector('textarea')) return;
    if (!vis(f) && !vis(email || f)) return;
    const captcha = !!f.querySelector('iframe[src*=recaptcha], iframe[src*=hcaptcha], .g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]');
    const textarea = !!f.querySelector('textarea');
    const named = f.closest('section,div')?.querySelector('h2,h3,h4');
    const phone = !!f.querySelector('input[type=tel], input[name*=phone i], input[name*=mobile i], input[name*=tel i]');
    const action = (f.getAttribute('action') || location.href);
    const insecureAction = /^http:\/\//i.test(action) && !/^http:\/\/localhost/i.test(action);
    forms.push({ index: i, kind: textarea ? 'contact' : 'newsletter', captcha, phone, insecureAction, section: section(f), title: named ? named.innerText.trim().slice(0, 50) : '' });
  });
  return forms;
})()`;

/** Reads text/state after a submit attempt. Argument: form index. */
export const FORM_STATE = String.raw`((index) => {
  ${HELPERS}
  const f = document.querySelectorAll('form')[index];
  const invalid = f ? !!f.querySelector(':invalid') : false;
  const text = document.body.innerText || '';
  let successEl = null;
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.children.length > 3) continue;
    const t = (el.innerText || '').trim();
    if (t.length > 3 && t.length < 200 && /thank|success|subscribed|received|been sent|in touch|welcome|signed up|confirm/i.test(t)) { successEl = el; break; }
  }
  return { formRef: mark(f), invalid, text, url: location.href, successRef: mark(successEl), successText: successEl ? successEl.innerText.trim().slice(0, 120) : '', successContrast: successEl ? (contrastOf(successEl) || null) : null };
})`;

/** Fills a form. Argument: { index, values, invalidEmail, empty }. */
export const FILL_FORM = String.raw`((a) => {
  const f = document.querySelectorAll('form')[a.index]; if (!f) return false;
  const set = (el, v) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const d = Object.getOwnPropertyDescriptor(proto, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  for (const el of f.querySelectorAll('input, textarea, select')) {
    const type = (el.getAttribute('type') || 'text').toLowerCase(); const nm = ((el.getAttribute('name') || '') + ' ' + (el.id || '') + ' ' + (el.getAttribute('placeholder') || '') + ' ' + (el.getAttribute('autocomplete') || '')).toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'file', 'search', 'password'].includes(type)) continue;
    if (a.empty) { if (type === 'checkbox' || type === 'radio') el.checked = false; else if (el.tagName !== 'SELECT') set(el, ''); continue; }
    if (type === 'checkbox') { if (el.required || /consent|agree|terms|accept|privacy/.test(nm)) el.checked = true; continue; }
    if (type === 'radio') { if (!f.querySelector('input[type=radio][name="' + el.name + '"]:checked')) el.checked = true; continue; }
    if (el.tagName === 'SELECT') { if (el.options.length > 1) { el.selectedIndex = 1; el.dispatchEvent(new Event('change', { bubbles: true })); } continue; }
    const isTel = type === 'tel' || /phone|mobile|tel/.test(nm);
    let v = 'Test';
    if (type === 'email' || /email/.test(nm)) v = a.invalidEmail ? 'abc@' : a.values.email;
    else if (isTel) v = a.invalidPhone ? 'abcde' : a.values.phone;
    else if (el.tagName === 'TEXTAREA' || /message|comment|body|enquiry|inquiry/.test(nm)) v = a.values.message;
    else if (/first/.test(nm)) v = a.values.name.split(' ')[0];
    else if (/last|surname/.test(nm)) v = a.values.name.split(' ').slice(1).join(' ') || 'Tester';
    else if (/name/.test(nm)) v = a.values.name;
    else if (type === 'number') v = '1';
    else if (type === 'date') v = '2030-01-01';
    else if (type === 'url') v = 'https://example.com';
    // Negative / edge-case overrides (text-like fields only; email handled above).
    const textLike = ['text', 'tel', 'url', 'search', ''].includes(type) || el.tagName === 'TEXTAREA' || /email/.test(nm);
    if (a.whitespace && textLike) v = '     ';
    else if (a.tooLong && textLike) v = (type === 'email' || /email/.test(nm)) ? 'a'.repeat(250) + '@example.com' : 'Lorem ipsum '.repeat(40);
    set(el, v);
  }
  return true;
})`;

/** Draws a red highlight box around an element (or nothing) for the screenshot. Argument: ref or null. */
/** Draws red boxes around the listed elements (comma-separated refs) for the screenshot. */
export const HIGHLIGHT = String.raw`((refs) => {
  document.querySelectorAll('.__qa_box').forEach((b) => b.remove());
  const els = String(refs || '').split(',').filter(Boolean).map((r) => document.querySelector('[data-qa-i="' + r + '"]')).filter(Boolean);
  if (!els.length) return false;
  // Instant scroll (sites with CSS smooth scrolling would otherwise still be moving when the box is drawn).
  document.documentElement.style.scrollBehavior = 'auto';
  els[0].scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  let drawn = 0;
  els.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.bottom < 0 || r.top > innerHeight) return;
    // Anchored to the page (not the screen), so the box always sits on the exact element.
    const b = document.createElement('div'); b.className = '__qa_box';
    b.style.cssText = 'position:absolute;z-index:2147483647;pointer-events:none;border:4px solid #ef4444;border-radius:4px;box-shadow:0 0 0 3px rgba(239,68,68,.3);left:' + (r.left + scrollX - 5) + 'px;top:' + (r.top + scrollY - 5) + 'px;width:' + (r.width + 10) + 'px;height:' + (r.height + 10) + 'px';
    if (!drawn) { const t = document.createElement('div'); t.textContent = 'ISSUE'; t.style.cssText = 'position:absolute;left:-4px;top:' + (r.top > 26 ? '-24px' : '100%') + ';background:#ef4444;color:#fff;font:bold 11px/1 Arial,sans-serif;padding:4px 7px;border-radius:3px;letter-spacing:.5px'; b.appendChild(t); }
    document.documentElement.appendChild(b); drawn++;
  });
  return drawn > 0;
})`;

/** Icon-only clickable elements in the page content (may open a small pop-up). */
export const ICON_TARGETS = String.raw`(() => {
  ${HELPERS}
  return [...document.querySelectorAll('button, [role=button], a[href="#"], a[href^="javascript"], a:not([href])')].filter((e) => {
    if (!vis(e) || e.closest('header,nav,footer,form,[role=dialog]')) return false;
    const r = e.getBoundingClientRect();
    return r.width <= 80 && r.height <= 80 && (e.innerText || '').trim().length <= 2 && e.querySelector('svg,img,i,[class*=icon i]');
  }).slice(0, 4).map((e) => ({ ref: mark(e), label: label(e) || 'icon' }));
})()`;

const POPUP_SEL = '[role=dialog],[aria-modal=true],[class*=modal i],[class*=popup i],[class*=lightbox i],[class*=popover i],[class*=tooltip i],[class*=drawer i],[class*=fancybox i]';

/** Remembers what is already visible before an icon is clicked. */
export const POPUP_MARK = String.raw`(() => {
  ${HELPERS}
  for (const e of document.querySelectorAll('body *')) if ((e.matches('${POPUP_SEL}') || getComputedStyle(e).position === 'fixed') && vis(e)) e.setAttribute('data-qa-p', '1');
})()`;

/** Finds the pop-up that appeared and checks it fits and its content is aligned. */
export const POPUP_CHECK = String.raw`(() => {
  ${HELPERS}
  const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
  const cands = [...document.querySelectorAll('body *')].filter((e) => !e.hasAttribute('data-qa-p') && (e.matches('${POPUP_SEL}') || (getComputedStyle(e).position === 'fixed' && (+getComputedStyle(e).zIndex || 0) >= 10)) && vis(e) && area(e) > vw * vh * 0.03);
  if (!cands.length) return null;
  let pop = cands.filter((e) => area(e) < vw * vh * 0.95).sort((a, b) => area(b) - area(a))[0];
  if (!pop) { const full = cands[0]; pop = [...full.querySelectorAll('*')].filter((e) => vis(e) && area(e) < vw * vh * 0.95).sort((a, b) => area(b) - area(a))[0] || full; }
  const r = pop.getBoundingClientRect(); const probs = []; let img = null, cut = null;
  if (r.left < -2 || r.right > vw + 2 || r.top < -2 || r.bottom > vh + 2) probs.push('the pop-up does not fit inside the screen');
  if (pop.scrollWidth > pop.clientWidth + 4 && getComputedStyle(pop).overflowX !== 'visible') probs.push('its content is wider than the pop-up and needs horizontal scrolling');
  for (const c of pop.querySelectorAll('*')) {
    if (!vis(c)) continue;
    const cr = c.getBoundingClientRect();
    const out = cr.right > r.right + 3 || cr.left < r.left - 3;
    if (c.tagName === 'IMG') { const d = c.naturalWidth ? (c.naturalWidth / c.naturalHeight) / (cr.width / cr.height) : 1; if (out || ((d > 1.2 || d < 0.83) && getComputedStyle(c).objectFit === 'fill')) img = img || c; }
    else if (out) cut = cut || c;
  }
  if (img) probs.push('an image inside it is stretched or does not fit');
  if (cut) probs.push('some content is cut off or sticks out of it (e.g. “' + label(cut).slice(0, 30) + '”)');
  return { probs, refs: [pop, img, cut].filter(Boolean).map(mark).join(',') };
})()`;
