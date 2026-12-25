export type AuditDevice = 'mobile' | 'ipad' | 'desktop';
export type AuditPriority = 'P1' | 'P2' | 'P3';

export const AUDIT_DEVICES: Record<AuditDevice, { label: string; width: number; height: number; mobile: boolean; ua: string }> = {
  mobile: {
    label: 'Mobile',
    width: 390,
    height: 844,
    mobile: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  ipad: {
    label: 'iPad',
    width: 820,
    height: 1180,
    mobile: true,
    ua: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  desktop: {
    label: 'Desktop',
    width: 1920,
    height: 1080,
    mobile: false,
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
};
export const DEVICE_ORDER: AuditDevice[] = ['desktop', 'mobile', 'ipad'];

export interface AuditOptions {
  ui: boolean;
  functional: boolean;
  suggestions: boolean;
  accessibility?: boolean;
}

export interface FormValues {
  name: string;
  email: string;
  phone: string;
  message: string;
}

export const DUMMY_FORM: FormValues = {
  name: 'QA Tester',
  email: 'qa.tester@example.com',
  phone: '9876543210',
  message: 'This is a website QA test message. Please ignore.',
};

export interface AuditRequest {
  url: string;
  pageName: string;
  isHome: boolean;
  device: AuditDevice;
  /** 'page' = UI/functional/suggestion checks; 'forms' = form testing (run once, on one device). */
  phase: 'page' | 'forms';
  options: AuditOptions;
  form: FormValues;
  checkLinks: boolean;
  /** Optional staging URL where CAPTCHA is off, so protected forms can be submitted legitimately. */
  formUrl?: string;
}

export interface AuditFinding {
  /** Check id, e.g. 'contrast' (used for impact / fix text). */
  check: string;
  /** Same key on different devices = same issue (merged into one row). */
  key: string;
  kind: 'defect' | 'suggestion' | 'a11y';
  /** Accessibility (WCAG) details, only for kind 'a11y'. */
  a11y?: A11yInfo;
  type: 'UI' | 'Functional' | 'UI / Functional';
  module: string;
  description: string;
  priority: AuditPriority;
  pageUrl: string;
  pageName: string;
  device: AuditDevice;
  /** JPEG screenshot as base64 (no data: prefix). */
  shot?: string;
}

/** One keyboard Tab stop (desktop accessibility run). */
export interface TabStop {
  n: number;
  name: string;
  role: string;
  visible: 'Yes' | 'No' | 'Faint' | 'Hidden';
  underHeader: boolean;
  inFrame: boolean;
  note?: string;
}

/** Extra accessibility data for the report, per page and device. */
export interface A11yMeta {
  tabOrder?: TabStop[];
  content?: string[];
  passed?: string[];
}

export interface AuditCallResult {
  findings: AuditFinding[];
  meta?: { h1Size?: string; bodySize?: string; a11y?: A11yMeta };
  error?: string;
}

/** Accessibility data kept with an audit for the report (Page Results, Tab Order, What Passed, earlier rounds). */
export interface A11yPageData {
  url: string;
  name: string;
  device: AuditDevice;
  meta?: A11yMeta;
  error?: string;
}

/** One report row: an issue merged across devices. */
export interface AuditRow {
  id: string;
  check: string;
  kind: 'defect' | 'suggestion' | 'a11y';
  /** Accessibility (WCAG) details, only for kind 'a11y'. */
  a11y?: A11yInfo;
  type: AuditFinding['type'];
  module: string;
  description: string;
  priority: AuditPriority;
  pageUrl: string;
  pageName: string;
  devices: AuditDevice[];
  shots: { device: AuditDevice; data: string }[];
}

export interface A11yInfo {
  criterion: string;
  level: string;
  element: string;
  standard: string;
  current: string;
  fix: string;
}
