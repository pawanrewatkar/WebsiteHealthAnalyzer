// What the Website Audit covers. Prefix: "A|" automated, "P|" partly automated, "M|" manual (tester).
export type CheckLevel = 'auto' | 'partial' | 'manual';
export interface ChecklistGroup {
  audit: 'UI Audit' | 'Functional Audit' | 'Suggestions';
  title: string;
  items: { level: CheckLevel; text: string }[];
}

const RAW: [ChecklistGroup['audit'], string, string[]][] = [
  ['UI Audit', 'Layout & Alignment', [
    'A|No overlapping elements (floating widgets, sticky bars, announcement bars)',
    'A|No unnecessary horizontal scrollbar',
    'A|Elements are not cut off or pushed outside the screen',
    'A|Sticky and fixed elements do not cover content or footer links',
    'P|Consistent section spacing, card alignment and equal spacing',
    'M|Sections are aligned as per the design',
  ]],
  ['UI Audit', 'Typography & Fonts', [
    'A|Heading hierarchy (one H1, no skipped levels)',
    'A|No empty headings (reported in the Accessibility audit)',
    'A|Number of font families used on a page',
    'A|Heading and body font sizes consistent across pages',
    'A|Text is not too small to read on mobile',
    'M|Font family, weight and line height match the design',
  ]],
  ['UI Audit', 'Colours & Accessibility', [
    'A|Text and background colour contrast (WCAG AA) – Accessibility test',
    'A|Button and link text contrast – Accessibility test',
    'A|Success message readability after form submission',
    'M|Colours match the design and brand guidelines',
  ]],
  ['UI Audit', 'Images & Media', [
    'A|Broken or missing images',
    'A|Stretched or distorted images (wrong aspect ratio)',
    'A|Low resolution / blurry images',
    'A|Images have alt text – Accessibility test',
    'A|Lazy-loaded images load while scrolling (pages are auto-scrolled)',
    'M|Image cropping and visual quality as per design',
  ]],
  ['UI Audit', 'Responsiveness (selected devices)', [
    'A|Layout fits Mobile, iPad and Desktop screen widths',
    'A|Buttons and links are large enough to tap on touch devices – Accessibility test',
    'P|Cards, grids and footer columns stack correctly',
    'M|Landscape orientation and breakpoint transitions',
  ]],
  ['Functional Audit', 'Links & Navigation', [
    'A|Broken links (404 / server errors), including footer and social media icons',
    'A|Hamburger menu opens, shows links and closes (Mobile / iPad)',
    'A|Page behind the open hamburger menu cannot be scrolled (Mobile / iPad)',
    'M|Open hamburger menu stays in place while scrolling, does not hide or reappear (real Mobile / iPad device)',
    'A|JavaScript errors on the page',
    'A|Page loads successfully',
    'M|Links open the correct intended page',
  ]],
  ['Functional Audit', 'Forms & Newsletter', [
    'A|Empty form submit shows required-field errors',
    'A|Invalid email address is rejected',
    'A|Form submits with valid details (dummy or your details)',
    'A|Success / thank-you message appears after submit',
    'A|Forms protected by CAPTCHA are reported as not tested',
    'A|Pop-ups and cookie banners are closed automatically',
  ]],
  ['Suggestions', 'Header & Branding', [
    'A|Logo size and prominence',
    'A|Sticky header for easy navigation',
    'A|Search option available',
    'A|Favicon present',
  ]],
  ['Suggestions', 'Homepage & Engagement', [
    'A|Clear call-to-action button on the first screen',
    'A|Hero banner fits within the first screen',
    'A|Newsletter signup available',
    'A|Shipping / returns / trust information visible',
    'A|Social media links in the footer',
    'A|"Powered by" platform text removed from the footer',
    'A|Back-to-top button on long pages',
  ]],
  ['Suggestions', 'Product Page (PDP)', [
    'A|Customer reviews / ratings shown',
    'A|Add to Cart visible on the first screen on mobile',
    'A|Add to Cart placed beside the quantity box',
    'A|"You may also like" / related products section',
  ]],
];

const LEVEL: Record<string, CheckLevel> = { A: 'auto', P: 'partial', M: 'manual' };

export const CHECKLIST: ChecklistGroup[] = RAW.map(([audit, title, items]) => ({
  audit,
  title,
  items: items.map((s) => ({ level: LEVEL[s[0]], text: s.slice(2) })),
}));
