// Shared link-status classification (used by the UI and the Excel report).

export type LinkCat = 'ok' | 'redirect' | 'broken' | 'blocked' | 'unreachable';

// Only codes that truly mean "page gone / server failure" count as broken.
// 400/401/403/429/999 etc. are usually anti-bot or auth responses (Facebook, LinkedIn, Instagram…)
// that work fine in a real browser, so they are "could not verify", not broken.
export const BROKEN_CODES = new Set([404, 410, 500, 502, 504]);

export function classifyLink(status: number | null): LinkCat {
  if (status == null) return 'unreachable';
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 300 && status < 400) return 'redirect';
  if (BROKEN_CODES.has(status)) return 'broken';
  return 'blocked';
}

export const CAT_RESULT: Record<LinkCat, string> = {
  ok: 'OK',
  redirect: 'Redirect',
  broken: 'Broken',
  blocked: 'Could not verify',
  unreachable: 'Could not verify',
};

// Excel cell fills (ARGB).
export const CAT_FILL: Record<LinkCat, string> = {
  ok: 'FFD6F2DE',
  redirect: 'FFFCEFC7',
  broken: 'FFF9CDD2',
  blocked: 'FFFBE3CB',
  unreachable: 'FFE6EBF1',
};
