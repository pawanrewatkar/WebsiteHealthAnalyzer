import 'server-only';
import type { Browser, Frame, Page } from 'playwright-core';
import { assertPublicHost } from '@/lib/discover';
import { guardContext, guardPage, launchBrowser } from './browser';
import { carouselCheck, carouselStart, checkFocusAfterActions, checkReflow, checkScreenReader, CONTENT_NOTES, contentFrames, imageContrast, shotIn } from './screenReader';
import { checkKind, describe, type RawIssue } from './describe';
import fs from 'node:fs';
import path from 'node:path';
import { AUTO_SCROLL, CLOSE_POPUPS, FILL_FORM, FIND_FORMS, FORM_STATE, HIGHLIGHT, ICON_TARGETS, MENU_PROBE, PAGE_CHECKS, POPUP_CHECK, POPUP_MARK, SECURITY_CHECKS, VISIBLE_LINKS } from './inpage';
import { AUDIT_DEVICES, type A11yMeta, type AuditCallResult, type AuditFinding, type AuditRequest } from './types';

const MAX_SHOTS = 8;
const RANK = { P1: 0, P2: 1, P3: 2 } as const;

/** Evaluates an in-page script string, optionally calling it with a JSON argument. */
async function ev<T = unknown>(page: Page, script: string, arg?: unknown): Promise<T> {
  return page.evaluate(arg === undefined ? script : `${script}(${JSON.stringify(arg)})`) as Promise<T>;
}

async function openPage(browser: Browser, req: AuditRequest): Promise<Page> {
  const d = AUDIT_DEVICES[req.device];
  const ctx = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    deviceScaleFactor: 1,
    isMobile: d.mobile,
    hasTouch: d.mobile,
    userAgent: d.ua,
    acceptDownloads: false,
  });
  // Never let the audited page reach private / internal addresses (checked by DNS too), and no pop-ups.
  await guardContext(ctx);
  const page = await ctx.newPage();
  guardPage(page);
  page.setDefaultTimeout(8000);
  return page;
}

async function load(page: Page, url: string) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 });
  await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await ev(page, CLOSE_POPUPS).catch(() => 0);
  return res;
}

const BLOCKED = 'This website blocks automated testing (bot protection / access denied), so it could not be audited automatically. Ask the site owner to allow-list the audit, or test it manually.';

/** Detects bot-protection / access-denied pages so they are not reported as UI issues. */
async function isBlocked(page: Page): Promise<boolean> {
  const text = await page.evaluate('(document.body && document.body.innerText || "").slice(0, 2000)').catch(() => '') as string;
  return text.length < 1500 && /access denied|you have been blocked|verify you are (a )?human|attention required|are you a robot|checking your browser|request blocked|protected by (blockify|cloudflare)/i.test(text);
}

async function snap(page: Page, ref: string | null): Promise<string | undefined> {
  try {
    const ok = await ev<boolean>(page, HIGHLIGHT, ref);
    if (!ok) await page.evaluate('scrollTo(0, 0)');
    await page.waitForTimeout(250);
    const buf = await page.screenshot({ type: 'jpeg', quality: 50 });
    await page.evaluate("document.querySelectorAll('.__qa_box').forEach((b) => b.remove())");
    return buf.toString('base64');
  } catch {
    return undefined;
  }
}

async function linkStatus(href: string): Promise<number | null> {
  try {
    await assertPublicHost(new URL(href).hostname);
    const init = { redirect: 'manual' as const, headers: { 'user-agent': AUDIT_DEVICES.desktop.ua, accept: 'text/html,*/*' } };
    let res = await fetch(href, { ...init, method: 'HEAD', signal: AbortSignal.timeout(6000) });
    if ([403, 404, 405].includes(res.status)) {
      res = await fetch(href, { ...init, method: 'GET', signal: AbortSignal.timeout(6000) });
      await res.body?.cancel().catch(() => {});
    }
    return res.status;
  } catch {
    return null; // network errors / bot blocking are not reported as broken links
  }
}

async function checkLinks(links: { href: string; ref: string; label: string; section: string }[], deadline: number): Promise<RawIssue[]> {
  const out: RawIssue[] = [];
  const list = links.slice(0, 40);
  let i = 0;
  const worker = async () => {
    while (i < list.length && Date.now() < deadline - 15_000) {
      const l = list[i++];
      const status = await linkStatus(l.href);
      if (status === 404 || status === 410 || (status != null && status >= 500)) {
        out.push({ check: 'broken-link', ref: l.ref, label: l.label, section: l.section, data: { href: l.href, status } });
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return out.slice(0, 10);
}

/** Passive, non-intrusive security checks: response headers, HTTPS, cookies, mixed content. No payloads sent. */
async function checkSecurity(page: Page, res: import('playwright-core').Response | null | undefined): Promise<RawIssue[]> {
  const out: RawIssue[] = [];
  const s = await ev<{ https: boolean; mixed: string[]; insecurePw: boolean; unsafeBlank: number; host: string }>(page, SECURITY_CHECKS).catch(() => null);
  if (!s) return out;
  if (!s.https) out.push({ check: 'sec-https', ref: null, label: '', section: 'page', data: {} });
  if (s.insecurePw) out.push({ check: 'sec-password-http', ref: null, label: '', section: 'page', data: {} });
  if (s.mixed.length) out.push({ check: 'sec-mixed', ref: null, label: '', section: 'page', data: { count: s.mixed.length, example: s.mixed[0] } });
  if (s.unsafeBlank >= 3) out.push({ check: 'sec-tabnabbing', ref: null, label: '', section: 'page', data: { count: s.unsafeBlank } });

  const h = res ? res.headers() : {};
  if (s.https) {
    const missing: string[] = [];
    const csp = h['content-security-policy'];
    if (!csp) missing.push('Content-Security-Policy');
    if (!h['strict-transport-security']) missing.push('Strict-Transport-Security (HSTS)');
    if (!h['x-content-type-options']) missing.push('X-Content-Type-Options');
    if (!h['x-frame-options'] && !/frame-ancestors/i.test(csp || '')) missing.push('X-Frame-Options / frame-ancestors');
    if (!h['referrer-policy']) missing.push('Referrer-Policy');
    if (missing.length) out.push({ check: 'sec-headers', ref: null, label: '', section: 'page', data: { count: missing.length, list: missing.join(', ') } });
  }
  // Version disclosure in response headers.
  const leaks = ['server', 'x-powered-by', 'x-aspnet-version', 'x-generator'].map((k) => (h[k] ? `${k}: ${h[k]}` : '')).filter((v) => v && /[0-9]/.test(v));
  if (leaks.length) out.push({ check: 'sec-info', ref: null, label: '', section: 'page', data: { list: leaks.join('; ').slice(0, 160) } });

  try {
    const cookies = await page.context().cookies();
    const weak = cookies.filter((c) => !c.secure || !c.httpOnly || !c.sameSite || c.sameSite === 'None');
    if (s.https && weak.length) out.push({ check: 'sec-cookie', ref: null, label: '', section: 'page', data: { count: weak.length, example: weak[0].name } });
  } catch {}
  return out;
}

async function checkMenu(page: Page): Promise<RawIssue[]> {
  const probe = await ev<{ ref: string | null; links: number }>(page, MENU_PROBE);
  if (!probe.ref) return [];
  const base = { ref: probe.ref, label: 'Menu', section: 'header', data: {} };
  await page.locator(`[data-qa-i="${probe.ref}"]`).click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(900);
  const open = await ev<number>(page, VISIBLE_LINKS);
  if (open < 1) return [{ check: 'menu-broken', ...base }];
  // Page behind the open menu should not scroll (scroll over the dimmed area at the right edge).
  const found: RawIssue[] = [];
  const vp = page.viewportSize();
  const y0 = await page.evaluate(() => scrollY).catch(() => 0);
  if (vp) {
    await page.mouse.move(vp.width - 8, vp.height * 0.7).catch(() => {});
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 250).catch(() => {}); await page.waitForTimeout(150); }
    await page.waitForTimeout(400);
    const y1 = await page.evaluate(() => scrollY).catch(() => y0);
    if (y1 - y0 > 100) found.push({ check: 'menu-bg-scroll', ...base, ref: null });
    await page.evaluate((y) => scrollTo(0, y), y0).catch(() => {});
    await page.waitForTimeout(300);
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);
  let now = await ev<number>(page, VISIBLE_LINKS);
  if (now > 0) {
    // Many themes use the same toggle (☰ / ✕) to close the menu.
    await page.locator(`[data-qa-i="${probe.ref}"]`).click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(500);
    now = await ev<number>(page, VISIBLE_LINKS);
  }
  if (now > 0) {
    await page.locator('[aria-label*="close" i]:visible').first().click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(500);
    now = await ev<number>(page, VISIBLE_LINKS);
  }
  return now > 0 ? [...found, { check: 'menu-no-close', ...base, ref: null }] : found;
}

function finalize(raw: { issue: RawIssue; shot?: string }[], req: AuditRequest): AuditFinding[] {
  const ctx = { pageUrl: req.url, pageName: req.pageName, device: req.device };
  const seen = new Set<string>();
  const out: AuditFinding[] = [];
  for (const { issue, shot } of raw) {
    const f = describe(issue, ctx);
    if (!f || seen.has(f.key)) continue;
    seen.add(f.key);
    out.push({ ...f, shot });
  }
  return out;
}

async function pagePhase(browser: Browser, req: AuditRequest, deadline: number): Promise<AuditCallResult> {
  const page = await openPage(browser, req);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e).slice(0, 140)));
  const fail = (reason: string): AuditCallResult => ({
    findings: finalize([{ issue: { check: 'load-failed', ref: null, label: '', section: 'page', data: { reason } } }], req),
  });
  let res;
  try {
    res = await load(page, req.url);
  } catch {
    return fail('the page took too long to load or could not be reached');
  }
  if (await isBlocked(page)) return { findings: [], error: BLOCKED };
  if (res && res.status() >= 400) return fail(`the server returned error ${res.status()}`);

  await ev(page, AUTO_SCROLL).catch(() => {});
  await page.waitForTimeout(600);
  await ev(page, CLOSE_POPUPS).catch(() => 0);
  const r = await ev<{ issues: RawIssue[]; links: { href: string; ref: string; label: string; section: string }[]; meta: AuditCallResult['meta'] }>(page, PAGE_CHECKS, {
    device: req.device,
    isHome: req.isHome,
    // The UI block also holds the contrast / touch-target / alt-text checks, which belong to the Accessibility test.
    ui: req.options.ui || req.options.accessibility,
    suggestions: req.options.suggestions,
  });
  const a11y = !!req.options.accessibility;
  // Keep the WCAG checks only when Accessibility is selected, and the other UI defects only when UI is selected.
  const raw: RawIssue[] = r.issues.filter((i) => { const k = checkKind(i.check); return k === 'a11y' ? a11y : k === 'defect' ? !!req.options.ui : true; });
  // Accessibility (axe-core) runs first on the freshly scrolled, popup-closed page, so link-checking
  // and screenshots on large sites never starve it of the time budget (it has its own screenshots).
  const a11yMeta: A11yMeta = {};
  const car = a11y ? await carouselStart(page) : null;
  const axe = a11y && Date.now() < deadline - 6000 ? await checkA11y(page, req).catch(() => null) : null;
  const a11yFindings = axe ? axe.out : [];
  if (axe) a11yMeta.passed = axe.passed;
  if (a11y) a11yMeta.content = (await page.evaluate(CONTENT_NOTES).catch(() => [])) as string[];
  if (car) a11yFindings.push(...(await carouselCheck(page, req, car, deadline).catch(() => [])));
  if (axe?.inc.length && Date.now() < deadline - 15000) a11yFindings.push(...(await imageContrast(page, req, axe.inc, deadline).catch(() => [])));
  if (a11y && Date.now() < deadline - 15000) {
    const sr = await checkScreenReader(page, req, deadline).catch(() => null);
    if (sr) { a11yFindings.push(...sr.findings); if (sr.stops.length) a11yMeta.tabOrder = sr.stops; }
  }
  if (req.options.functional) {
    if (req.checkLinks) raw.push(...(await checkLinks(r.links, deadline)));
    for (const message of [...new Set(errors)].slice(0, 2)) raw.push({ check: 'js-error', ref: null, label: '', section: 'page', data: { message, href: message } });
    // Passive security checks (once per page, on the same pass as links).
    if (req.checkLinks) raw.push(...(await checkSecurity(page, res).catch(() => [])));
  }

  // Screenshots: most important first, within the time budget.
  const order = raw
    .map((issue) => ({ issue, f: describe(issue, { pageUrl: req.url, pageName: req.pageName, device: req.device }) }))
    .filter((x) => x.f)
    .sort((a, b) => RANK[a.f!.priority] - RANK[b.f!.priority]);
  const withShots: { issue: RawIssue; shot?: string }[] = [];
  let shots = 0;
  for (const { issue } of order) {
    const shot = shots < MAX_SHOTS && Date.now() < deadline - 4000 ? await snap(page, (issue.data.refs as string) || issue.ref) : undefined;
    if (shot) shots++;
    withShots.push({ issue, shot });
  }
  // Icon pop-ups: click icons in the content and check the pop-up fits (UI audit).
  if (req.options.ui) withShots.push(...(await checkIconPopups(page, deadline).catch(() => [])));
  // Menu last, so an open menu never covers the other screenshots.
  if (req.options.functional && AUDIT_DEVICES[req.device].mobile) {
    for (const issue of await checkMenu(page).catch(() => [])) withShots.push({ issue, shot: await snap(page, issue.ref) });
  }
  const findings = finalize(withShots, req);
  findings.push(...a11yFindings);
  // Keyboard/screen reader behaviour after pressing Start / Next / an answer: last, because it changes the page.
  if (a11y && Date.now() < deadline - 9000) findings.push(...(await checkFocusAfterActions(page, req, deadline).catch(() => [])));
  // Reflow at 320px (mobile run): last, because it resizes the page.
  if (a11y) findings.push(...(await checkReflow(page, req, deadline).catch(() => [])));
  return { findings, meta: { ...r.meta, ...(a11y ? { a11y: a11yMeta } : {}) } };
}

async function checkIconPopups(page: Page, deadline: number): Promise<{ issue: RawIssue; shot?: string }[]> {
  const out: { issue: RawIssue; shot?: string }[] = [];
  const targets = await ev<{ ref: string; label: string }[]>(page, ICON_TARGETS).catch(() => []);
  const start = page.url();
  for (const t of targets) {
    if (Date.now() > deadline - 10_000) break;
    await ev(page, POPUP_MARK).catch(() => {});
    const clicked = await page.locator(`[data-qa-i="${t.ref}"]`).click({ timeout: 2000 }).then(() => true).catch(() => false);
    if (!clicked) continue;
    await page.waitForTimeout(800);
    if (page.url() !== start) {
      await page.goBack().catch(() => {});
      await page.waitForTimeout(800);
      continue;
    }
    const res = await ev<{ probs: string[]; refs: string } | null>(page, POPUP_CHECK).catch(() => null);
    if (res && res.probs.length) {
      const issue: RawIssue = { check: 'popup-fit', ref: res.refs.split(',')[0], label: t.label, section: 'main', data: { trigger: t.label, problems: res.probs.join('; '), refs: res.refs, href: t.label } };
      out.push({ issue, shot: await snap(page, res.refs) });
    }
    await page.keyboard.press('Escape').catch(() => {});
    await ev(page, CLOSE_POPUPS).catch(() => 0);
    await page.waitForTimeout(300);
  }
  return out;
}

// ---------------------------------------------------------------- accessibility (axe-core, WCAG 2.x A + AA)

let AXE: string | null = null;
const axeSource = () => (AXE ??= fs.readFileSync(path.join(process.cwd(), 'node_modules/axe-core/axe.min.js'), 'utf8'));
const IMPACT: Record<string, AuditFinding['priority']> = { critical: 'P1', serious: 'P1', moderate: 'P2', minor: 'P3' };

interface AxeViolation {
  id: string;
  impact: string;
  help: string;
  description: string;
  helpUrl: string;
  tags: string[];
  count: number;
  nodes: { ref: string | null; target: string; html: string; summary: string }[];
}

async function checkA11y(page: Page, req: AuditRequest): Promise<{ out: AuditFinding[]; passed: string[]; inc: { ref: string; fg: string; large: boolean; text: string }[] }> {
  // Scan the page AND embedded frames (quizzes, widgets, embedded forms), merging the same rule into one row.
  const RUN = `(async () => {
    const r = await axe.run(document, { iframes: false, runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations', 'incomplete'] });
    const tagEl = (el) => { if (!el.dataset.qaI) el.dataset.qaI = 'ax' + Math.random().toString(36).slice(2, 8); return el.dataset.qaI; };
    // False alarm: breadcrumb links ("Home / Shop") are not links inside a block of text.
    for (const v of r.violations) if (v.id === 'link-in-text-block') v.nodes = v.nodes.filter((n) => { const el = typeof n.target[0] === 'string' ? document.querySelector(n.target[0]) : null; return !(el && el.closest('[class*=breadcrumb i],[aria-label*=breadcrumb i],[id*=breadcrumb i]')); });
    // Text on images / gradients: axe cannot judge it, so it is measured from a screenshot afterwards.
    const cc = r.incomplete.find((v) => v.id === 'color-contrast');
    const inc = (cc ? cc.nodes : []).filter((n) => (n.any || []).some((c) => /bgImage|bgGradient|imgNode/.test((c.data && c.data.messageKey) || ''))).map((n) => typeof n.target[0] === 'string' ? document.querySelector(n.target[0]) : null).filter((el) => el && (el.innerText || '').trim()).slice(0, 8)
      .map((el) => { const s = getComputedStyle(el); const size = parseFloat(s.fontSize); return { ref: tagEl(el), fg: s.color, large: size >= 24 || (+s.fontWeight >= 700 && size >= 18.66), text: el.innerText.trim().replace(/\\s+/g, ' ').slice(0, 40) }; });
    const viol = r.violations.filter((v) => v.nodes.length).map((v) => ({ id: v.id, impact: v.impact || 'moderate', help: v.help, description: v.description, helpUrl: v.helpUrl, tags: v.tags, count: v.nodes.length,
      nodes: v.nodes.slice(0, 3).map((n) => { const el = typeof n.target[0] === 'string' ? document.querySelector(n.target[0]) : null; let ref = null; if (el) { if (!el.dataset.qaI) el.dataset.qaI = 'ax' + Math.random().toString(36).slice(2, 8); ref = el.dataset.qaI; } return { ref, target: n.target.join(' '), html: n.html.slice(0, 180), summary: n.failureSummary || '' }; }) }));
    return { viol, inc, passed: r.passes.map((p) => p.help) };
  })()`;
  const violations: (AxeViolation & { frame: Frame })[] = [];
  const passed = new Set<string>();
  let inc: { ref: string; fg: string; large: boolean; text: string }[] = [];
  for (const frame of await contentFrames(page)) {
    const res = await frame.evaluate(axeSource()).then(() => frame.evaluate(RUN)).catch(() => null) as { viol: AxeViolation[]; inc: typeof inc; passed: string[] } | null;
    if (!res) continue;
    res.passed.forEach((p) => passed.add(p));
    if (frame === page.mainFrame()) inc = res.inc;
    const found = res.viol;
    for (const v of found) {
      const cur = violations.find((x) => x.id === v.id);
      if (!cur) violations.push({ ...v, frame });
      else cur.count += v.count;
    }
  }
  const out: AuditFinding[] = [];
  for (const v of violations.slice(0, 15)) {
    const sc = v.tags.filter((t) => /^wcag\d{3,4}$/.test(t)).map((t) => { const d = t.slice(4); return `${d[0]}.${d[1]}.${d.slice(2)}`; });
    const level = v.tags.some((t) => /^wcag2\d?aa$/.test(t)) ? 'AA' : 'A';
    const n = v.nodes[0];
    const current = n ? n.summary.replace(/^Fix (any|all) of the following:\s*/i, '').replace(/\n\s*/g, ' ').slice(0, 400) : '';
    const refs = v.nodes.map((x) => x.ref).filter(Boolean).join(',');
    out.push({
      check: 'a11y',
      key: `a11y|${v.id}|${req.url}`,
      kind: 'a11y',
      type: 'UI',
      module: v.help,
      description: `${v.help} – ${v.count} element(s) on the ${req.pageName} page.`,
      priority: IMPACT[v.impact] || 'P2',
      pageUrl: req.url,
      pageName: req.pageName,
      device: req.device,
      a11y: {
        criterion: sc.length ? sc.join(', ') : 'Best practice',
        level,
        // Remove the audit's own marker attributes from the selector / HTML shown in the report.
        element: n ? `${n.target}  ${n.html}`.replace(/\[data-qa-[ip]="[^"]*"\]|\s?data-qa-[ip]="[^"]*"/g, '') : '',
        standard: v.description,
        current: `${v.count} element(s) fail this rule. ${current}`,
        fix: `${v.help}. Update every affected element so it meets WCAG ${level}. Guidance: ${v.helpUrl}`,
      },
      shot: refs ? await shotIn(page, v.frame, refs) : undefined,
    });
  }
  const failed = new Set(violations.map((v) => v.help));
  return { out, passed: [...passed].filter((p) => !failed.has(p)), inc };
}

interface FormState {
  formRef: string | null;
  invalid: boolean;
  text: string;
  url: string;
  successRef: string | null;
  successText: string;
  successContrast: number | null;
}

const SUCCESS_RE = /thank|success|subscribed|received|been sent|in touch|signed up|welcome/i;
const ERROR_RE = /error|went wrong|failed|try again|invalid|required|can.t be blank|cannot be blank|please (enter|fill|provide)|not valid/i;

async function attempt(page: Page, req: AuditRequest, index: number, mode: { empty?: boolean; invalidEmail?: boolean; invalidPhone?: boolean; whitespace?: boolean; tooLong?: boolean }) {
  await load(page, req.formUrl || req.url);
  const before = await ev<FormState>(page, FORM_STATE, index);
  await ev(page, FILL_FORM, { index, values: req.form, ...mode });
  const form = page.locator('form').nth(index);
  const submit = form.locator('button[type=submit], input[type=submit], button:not([type])').first();
  if (await submit.count()) await submit.click({ timeout: 4000, force: true }).catch(() => {});
  else await form.locator('input[type=email]').first().press('Enter').catch(() => {});
  await page.waitForTimeout(2500);
  await page.waitForLoadState('load', { timeout: 6000 }).catch(() => {});
  await ev(page, CLOSE_POPUPS).catch(() => 0);
  const after = await ev<FormState>(page, FORM_STATE, index);
  const old = new Set(before.text.split('\n').map((s) => s.trim()));
  const fresh = after.text.split('\n').map((s) => s.trim()).filter((s) => s && !old.has(s));
  const urlChanged = after.url !== before.url;
  return {
    after,
    challenge: /\/challenge|captcha/i.test(after.url),
    success: fresh.some((s) => SUCCESS_RE.test(s)) || /posted=true|thank|success/i.test(urlChanged ? after.url : ''),
    error: fresh.find((s) => ERROR_RE.test(s) && s.length < 160) || '',
    blocked: !urlChanged && after.invalid,
  };
}

async function formsPhase(browser: Browser, req: AuditRequest, deadline: number): Promise<AuditCallResult> {
  const page = await openPage(browser, req);
  try {
    await load(page, req.formUrl || req.url);
  } catch {
    return { findings: [] };
  }
  if (await isBlocked(page)) return { findings: [], error: BLOCKED };
  const forms = await ev<{ index: number; kind: string; captcha: boolean; phone: boolean; insecureAction: boolean; section: string; title: string }[]>(page, FIND_FORMS);
  const raw: { issue: RawIssue; shot?: string }[] = [];
  for (const f of forms.slice(0, 2)) {
    if (Date.now() > deadline - 15_000) break;
    const formName = f.kind === 'newsletter' ? `newsletter subscription form${f.section === 'footer' ? ' in the footer' : ''}` : `${f.title ? `“${f.title}” ` : ''}contact form`;
    const issue = (check: string, data: RawIssue['data'] = {}): RawIssue => ({ check, ref: null, label: '', section: f.section, data: { formName, ...data } });
    const add = async (i: RawIssue, ref: string | null) => raw.push({ issue: i, shot: await snap(page, ref) });
    if (f.insecureAction) await add(issue('form-insecure'), null);
    // CAPTCHA-protected forms can only be fully submitted when the user points testing at a
    // staging URL (or test key) where CAPTCHA is off; otherwise we report, never bypass.
    if (f.captcha && !req.formUrl) {
      await add(issue('form-captcha'), null);
      continue;
    }
    try {
      const empty = await attempt(page, req, f.index, { empty: true });
      if (empty.success) await add(issue('form-empty-accepted'), empty.after.formRef);
      else if (!empty.blocked && !empty.error) await add(issue('form-empty'), empty.after.formRef);

      const bad = await attempt(page, req, f.index, { invalidEmail: true });
      if (bad.success) await add(issue('form-invalid-email', { accepted: true }), bad.after.formRef);
      else if (!bad.blocked && !bad.error) await add(issue('form-invalid-email'), bad.after.formRef);

      // Negative / edge cases (run while time allows).
      if (Date.now() < deadline - 22_000) {
        const ws = await attempt(page, req, f.index, { whitespace: true });
        if (ws.success) await add(issue('form-whitespace-accepted'), ws.after.formRef);
      }
      if (f.phone && Date.now() < deadline - 18_000) {
        const ph = await attempt(page, req, f.index, { invalidPhone: true });
        if (ph.success) await add(issue('form-phone-accepted'), ph.after.formRef);
      }
      if (Date.now() < deadline - 15_000) {
        const long = await attempt(page, req, f.index, { tooLong: true });
        if (long.error && /too long|maximum|max |exceed|limit/i.test(long.error)) {
          /* good: length is validated */
        } else if (long.success) await add(issue('form-nolimit'), long.after.formRef);
      }

      if (Date.now() > deadline - 10_000) continue;
      const real = await attempt(page, req, f.index, {});
      if (real.challenge) await add(issue('form-captcha'), null);
      else if (real.success) {
        const ratio = real.after.successContrast;
        if (ratio != null && ratio < 4.5) await add(issue('form-success-contrast', { message: real.after.successText, ratio: Math.round(ratio * 100) / 100 }), real.after.successRef);
      } else if (real.error) await add(issue('form-error', { message: real.error }), real.after.formRef);
      else await add(issue('form-no-confirmation'), real.after.formRef);
    } catch {
      // A form that breaks the test is skipped rather than failing the whole page.
    }
  }
  return { findings: finalize(raw, req) };
}

export async function runAudit(req: AuditRequest): Promise<AuditCallResult> {
  const deadline = Date.now() + 52_000;
  const browser = await launchBrowser();
  try {
    return req.phase === 'forms' ? await formsPhase(browser, req, deadline) : await pagePhase(browser, req, deadline);
  } finally {
    await browser.close().catch(() => {});
  }
}
