import type { A11yInfo, AuditFinding, AuditPriority } from './types';

export interface RawIssue {
  check: string;
  ref: string | null;
  label: string;
  section: string;
  data: Record<string, string | number | boolean | undefined>;
}

type Tpl = {
  kind: AuditFinding['kind'];
  type: AuditFinding['type'];
  priority: AuditPriority | ((i: RawIssue) => AuditPriority);
  module: (i: RawIssue, page: string) => string;
  text: (i: RawIssue, page: string) => string;
  /** WCAG details – present only for accessibility checks (kind 'a11y'). */
  a11y?: (i: RawIssue) => A11yInfo;
};

const where = (s: string) => (s === 'header' ? 'header section' : s === 'footer' ? 'footer section' : s === 'navigation' ? 'navigation menu' : 'page');
const q = (s: string) => (s ? `“${s}”` : '');
const areaName = (a: unknown) => (a === 'button' ? 'a few buttons' : a === 'footer' ? 'the footer section' : a === 'header' ? 'the header section' : 'the page content');

const T: Record<string, Tpl> = {
  'h-scroll': {
    kind: 'defect', type: 'UI', priority: 'P2', module: () => 'Layout',
    text: (i, p) => `On the ${p} page, the content is wider than the screen, so the page gets a horizontal scroll bar and users can drag the page sideways${i.label ? ` (the element ${q(i.label)} goes outside the screen)` : ''}. This disrupts the layout and causes unnecessary horizontal scrolling, leading to a poor user experience. As per standard responsive design practice, all content should fit within the screen width.`,
  },
  'broken-img': {
    kind: 'defect', type: 'UI', priority: 'P1', module: () => 'Images',
    text: (i, p) => `On the ${p} page, ${i.data.count === 1 ? 'an image does' : `${i.data.count} images do`} not load and appear broken or empty. Broken images make the page look incomplete and reduce users’ trust in the website. All images should load correctly.`,
  },
  'no-alt': {
    kind: 'a11y', type: 'UI', priority: 'P3', module: () => 'Image missing alt text',
    text: (i, p) => `On the ${p} page, ${i.data.count} image(s) do not have alternative (alt) text. Screen-reader users cannot understand what these images show, and search engines cannot read them. Each meaningful image should have a short description in its alt text.`,
    a11y: (i) => ({
      criterion: '1.1.1', level: 'A', element: 'Images without an alt attribute',
      standard: 'All meaningful non-text content (images) must have a text alternative via the alt attribute (WCAG 1.1.1, Level A).',
      current: `${i.data.count} image(s) have no alt text.`,
      fix: 'Add concise, descriptive alt text to each meaningful image; use alt="" for purely decorative images.',
    }),
  },
  'stretched-img': {
    kind: 'defect', type: 'UI', priority: 'P2', module: () => 'Images',
    text: (i, p) => `On the ${p} page, ${i.data.count === 1 ? 'an image appears' : `${i.data.count} images appear`} stretched or squashed because the displayed size does not match the image’s original proportions${i.label ? ` (${q(i.label)})` : ''}. This makes the visuals look distorted and unprofessional. Images should keep their original aspect ratio.`,
  },
  'lowres-img': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Images',
    text: (i, p) => `On the ${p} page, ${i.data.count === 1 ? 'an image is' : `${i.data.count} images are`} displayed larger than their actual resolution (for example ${i.data.natural}px wide image shown at ${i.data.shown}px), so they may look blurry. Higher-resolution images should be used for a sharp, high-quality look.`,
  },
  contrast: {
    kind: 'a11y', type: 'UI', priority: (i) => (Number(i.data.ratio) < 3 ? 'P1' : 'P2'), module: () => 'Low text / background contrast',
    text: (i, p) => `On the ${p} page, the colour contrast between the text and the background in ${areaName(i.data.area)}${i.label ? ` (for example ${q(i.label)})` : ''} does not meet accessibility standards (contrast ratio ${i.data.ratio}:1, minimum required 4.5:1). This makes the text difficult to read for users with low vision or when viewed on screens with poor visibility, resulting in a poor accessibility experience.`,
    a11y: (i) => ({
      criterion: '1.4.3', level: 'AA', element: i.label ? `For example ${q(i.label)}` : areaName(i.data.area),
      standard: 'Text (and images of text) must have a contrast ratio of at least 4.5:1 against its background, or 3:1 for large text (WCAG 1.4.3, Level AA).',
      current: `Contrast ratio ${i.data.ratio}:1 in ${areaName(i.data.area)} — below the 4.5:1 minimum.`,
      fix: 'Darken the text or lighten the background (or vice versa) so the contrast ratio is at least 4.5:1.',
    }),
  },
  'no-h1': {
    kind: 'defect', type: 'UI', priority: 'P2', module: () => 'Heading structure',
    text: (_i, p) => `The ${p} page does not have a main heading (H1 tag). As per standard SEO and accessibility practice, every page should have one H1 heading that describes the page content, so search engines and screen readers understand the page.`,
  },
  'multi-h1': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Heading structure',
    text: (i, p) => `The ${p} page has ${i.data.count} main headings (H1 tags). A page should have only one H1 heading; other section titles should use H2–H6. Multiple H1 tags confuse search engines and screen-reader users.`,
  },
  'skip-heading': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Heading structure',
    text: (i, p) => `On the ${p} page, the heading hierarchy (H1 to H6) is not in order – ${i.data.count} level skip(s) found: ${i.data.list}. Headings should follow a proper hierarchy (H1 → H2 → H3 → H4 …) without skipping levels, so the page structure is clear for screen readers and search engines.${i.data.missing ? ` Missing heading tag(s): ${i.data.missing}.` : ''}`,
  },
  'bullet-gap': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Bullet points',
    text: (i, p) => `On the ${p} page, there is extra space (about ${i.data.gap}px) between the bullet points and their text${i.label ? ` (for example ${q(i.label.slice(0, 40))})` : ''}, in ${i.data.count} list item(s). The bullet and its content should sit close together so the list reads as one clear unit.`,
  },
  'cta-unequal': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Buttons (CTA)',
    text: (i, p) => `On the ${p} page, the CTA buttons “${i.data.labels}” placed ${i.data.how} are not the same size (${i.data.sizes}). Buttons shown together should have equal width and height for a balanced, professional look.`,
  },
  'popup-fit': {
    kind: 'defect', type: 'UI / Functional', priority: 'P2', module: () => 'Pop-up',
    text: (i, p) => `On the ${p} page, after clicking the ${q(String(i.data.trigger))} icon, the small pop-up that opens is not displayed properly: ${i.data.problems}. The pop-up and everything inside it (text, images, buttons) should fit within the screen and be properly aligned.`,
  },
  'empty-heading': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Heading structure',
    text: (i, p) => `On the ${p} page, there is an empty heading tag (${i.data.tag}) with no text. Empty headings are announced by screen readers and create confusion; they should be removed or filled with meaningful text.`,
  },
  'many-fonts': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Typography',
    text: (i, p) => `The ${p} page uses more than three different font families (${i.data.fonts}). Using too many fonts makes the design look inconsistent. As per standard UI practice, the website should use one or two font families consistently.`,
  },
  'small-text': {
    kind: 'defect', type: 'UI', priority: 'P2', module: () => 'Typography',
    text: (i, p) => `On the ${p} page, some text is smaller than 12px${i.label ? ` (for example ${q(i.label)})` : ''}, which is hard to read on small screens. Text should be at least 12–14px on mobile devices for comfortable reading.`,
  },
  'tap-small': {
    kind: 'a11y', type: 'UI', priority: 'P2', module: () => 'Touch target too small',
    text: (i, p) => `On the ${p} page, ${i.data.count} buttons or links are too small to tap easily on touch screens (smaller than 24×24px${i.label ? `, for example ${q(i.label)}` : ''}). Users may tap the wrong item. Touch targets should be large enough with enough spacing between them.`,
    a11y: (i) => ({
      criterion: '2.5.8', level: 'AA', element: i.label ? `For example ${q(i.label)}` : 'Buttons / links',
      standard: 'Touch targets must be at least 24×24 CSS pixels, or have sufficient spacing from adjacent targets (WCAG 2.5.8, Level AA).',
      current: `${i.data.count} button(s)/link(s) are smaller than 24×24px.`,
      fix: 'Increase the tap area to at least 24×24px (ideally 44×44px) and add spacing between adjacent targets.',
    }),
  },
  'fixed-overlap': {
    kind: 'defect', type: 'UI', priority: 'P1', module: () => 'Footer',
    text: (i, p) => `On the ${p} page, a floating/fixed element (${q(String(i.data.by))}) covers part of the footer section, so footer links such as ${q(i.label)} are partially hidden underneath it. This impacts readability and usability, as users cannot see or click these links properly.`,
  },
  'broken-link': {
    kind: 'defect', type: 'Functional', priority: (i) => (Number(i.data.status) >= 500 ? 'P2' : 'P1'), module: (i) => (i.section === 'footer' ? 'Footer' : i.section === 'header' || i.section === 'navigation' ? 'Header / Navigation' : 'Links'),
    text: (i, p) => `When users click on the ${i.label && i.label !== 'icon' ? `${q(i.label)} link` : 'icon link'} in the ${where(i.section)} of the ${p} page, they are redirected to ${Number(i.data.status) >= 500 ? `a server error page (error ${i.data.status})` : 'a “404 Page Not Found” page'} instead of the intended page (${i.data.href}). This results in broken navigation and a poor user experience.`,
  },
  'menu-broken': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: () => 'Header (Hamburger menu)',
    text: (_i, p) => `On the ${p} page, clicking the hamburger menu icon does not open the navigation menu, so users cannot access the other pages of the website from this device. The menu should open and show all navigation links when tapped.`,
  },
  'menu-bg-scroll': {
    kind: 'defect', type: 'UI', priority: 'P2', module: () => 'Header (Hamburger menu)',
    text: (_i, p) => `On the ${p} page, when the hamburger menu is open, the page behind it can still be scrolled. While scrolling, the menu can move, close or reappear, which is confusing for users. The page behind should stay locked while the menu is open.`,
  },
  'menu-no-close': {
    kind: 'defect', type: 'Functional', priority: 'P2', module: () => 'Header (Hamburger menu)',
    text: (_i, p) => `On the ${p} page, after opening the hamburger menu, it does not close when the close icon is tapped or the Escape key is pressed. Users may get stuck in the menu, which creates a poor user experience.`,
  },
  'js-error': {
    kind: 'defect', type: 'Functional', priority: 'P2', module: () => 'Page scripts',
    text: (i, p) => `The ${p} page shows a JavaScript error in the browser (${q(String(i.data.message))}). Script errors can stop features such as sliders, menus, filters or cart buttons from working properly and should be fixed by the developer.`,
  },
  'load-failed': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: () => 'Page',
    text: (i, p) => `The ${p} page could not be loaded properly (${i.data.reason}). Users visiting this page will see an error instead of the page content.`,
  },
  'form-empty': {
    kind: 'defect', type: 'Functional', priority: 'P2', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, when users click the submit button of the ${i.data.formName} without filling in any details, no error or required-field message is shown. Users are not told which fields are mandatory. The form should highlight the required fields with clear messages.`,
  },
  'form-empty-accepted': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, the ${i.data.formName} can be submitted without filling in any details, and a success message is shown. This allows empty/spam submissions. Required fields should be validated before the form is submitted.`,
  },
  'form-invalid-email': {
    kind: 'defect', type: 'Functional', priority: (i) => (i.data.accepted ? 'P1' : 'P2'), module: (i) => `${i.data.formName}`,
    text: (i, p) =>
      i.data.accepted
        ? `On the ${p} page, the ${i.data.formName} accepts an invalid email address such as “abc@” and shows a success message. Wrong email addresses will be saved and the business will not be able to reply. The form should show a clear message like “Please enter a valid email address”.`
        : `On the ${p} page, when an invalid email address such as “abc@” is entered in the ${i.data.formName} and submitted, no error message is shown to the user. Users may not realise their email is wrong. The form should show a clear message like “Please enter a valid email address”.`,
  },
  'form-no-confirmation': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, after filling in valid details and submitting the ${i.data.formName}, no success or thank-you message appears. Users cannot tell whether their submission was successful and may submit again or leave. A clear confirmation message should be shown after a successful submission.`,
  },
  'form-error': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, submitting the ${i.data.formName} with valid details shows an error (${q(String(i.data.message))}) instead of a success message. Users are unable to contact the business / subscribe through this form.`,
  },
  'form-success-contrast': {
    kind: 'defect', type: 'UI', priority: 'P2', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, after submitting the ${i.data.formName}, the success message ${q(String(i.data.message))} is displayed with low colour contrast (${i.data.ratio}:1), which makes it hard to read. According to standard UI/UX and accessibility practices, success messages should be clearly readable, typically shown in green with sufficient contrast.`,
  },
  'form-captcha': {
    kind: 'defect', type: 'Functional', priority: 'P3', module: (i) => `${i.data.formName}`,
    text: (i, p) => `The ${i.data.formName} on the ${p} page is protected by CAPTCHA / bot verification, so it could not be submitted automatically. To test the full submission, point the audit at a staging URL where CAPTCHA is disabled (Form details → “Staging URL”), or test this form manually.`,
  },
  'form-whitespace-accepted': {
    kind: 'defect', type: 'Functional', priority: 'P2', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, the ${i.data.formName} can be submitted with only spaces in the required fields, and a success message is shown. Whitespace-only input lets through blank / junk submissions. Fields should be trimmed and validated as empty.`,
  },
  'form-phone-accepted': {
    kind: 'defect', type: 'Functional', priority: 'P3', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, the ${i.data.formName} accepts letters (“abcde”) in the phone number field and submits successfully. The phone field should accept only valid digits / phone formats.`,
  },
  'form-nolimit': {
    kind: 'defect', type: 'Functional', priority: 'P3', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, the ${i.data.formName} accepts a very long input (hundreds of characters) with no maximum-length validation. Add a sensible maximum length to prevent oversized or abusive submissions.`,
  },
  'form-insecure': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: (i) => `${i.data.formName}`,
    text: (i, p) => `On the ${p} page, the ${i.data.formName} submits its data over an insecure HTTP connection, so the information users enter can be read by others on the network. The form should post over HTTPS.`,
  },
  'sec-https': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: () => 'Security (HTTPS)',
    text: (_i, p) => `The ${p} page is served over an insecure HTTP connection, not HTTPS. Data sent to and from the site is not encrypted, browsers mark the site “Not secure”, and it hurts trust and SEO. Install an SSL certificate and redirect all traffic to HTTPS.`,
  },
  'sec-password-http': {
    kind: 'defect', type: 'Functional', priority: 'P1', module: () => 'Security (Login)',
    text: (_i, p) => `The ${p} page contains a password field but is not served over HTTPS. Passwords entered here can be intercepted. Serve any page with a password field over HTTPS.`,
  },
  'sec-mixed': {
    kind: 'defect', type: 'Functional', priority: 'P2', module: () => 'Security (Mixed content)',
    text: (i, p) => `The ${p} page is loaded over HTTPS but includes ${i.data.count} insecure HTTP resource(s) (for example ${i.data.example}). Browsers may block these or show a “Not fully secure” warning. Load all resources over HTTPS.`,
  },
  'sec-headers': {
    kind: 'defect', type: 'Functional', priority: 'P2', module: () => 'Security (HTTP headers)',
    text: (i, p) => `The ${p} page is missing ${i.data.count} recommended security header(s): ${i.data.list}. These headers protect against clickjacking, content-type attacks and data leakage. Add them in the server / hosting configuration.`,
  },
  'sec-cookie': {
    kind: 'defect', type: 'Functional', priority: 'P3', module: () => 'Security (Cookies)',
    text: (i, p) => `On the ${p} page, ${i.data.count} cookie(s) (for example “${i.data.example}”) are set without the full Secure, HttpOnly and SameSite protections. This increases the risk of cookie theft or cross-site attacks. Set these flags on cookies.`,
  },
  'sec-tabnabbing': {
    kind: 'defect', type: 'Functional', priority: 'P3', module: () => 'Security (External links)',
    text: (i, p) => `On the ${p} page, ${i.data.count} link(s) open in a new tab (target="_blank") without rel="noopener". The opened page can then control the original tab (“tab-nabbing”). Add rel="noopener noreferrer" to these links.`,
  },
  'sec-info': {
    kind: 'defect', type: 'Functional', priority: 'P3', module: () => 'Security (Information disclosure)',
    text: (i, p) => `The ${p} page's server reveals software version details in its response headers (${i.data.list}). This helps attackers find known vulnerabilities. Hide or remove version information from server headers.`,
  },
  'font-inconsistent': {
    kind: 'defect', type: 'UI', priority: 'P3', module: () => 'Typography',
    text: (i) => `The main heading (H1) font size is not consistent across pages (${i.data.detail}). Inconsistent heading sizes make the website look unpolished. Headings of the same level should use the same font size on all pages.`,
  },
  // Suggestions
  'logo-small': {
    kind: 'suggestion', type: 'UI', priority: 'P1', module: () => 'Header (Logo)',
    text: (i) => `The site logo appears small (about ${i.data.w}px wide). Since it represents the brand’s value, it should be made more prominent, clear, and visually appealing to create a stronger brand impression.`,
  },
  'powered-by': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'Footer (Powered by text)',
    text: (i) => `Remove the “Powered by ${i.data.platform}” text from the footer to give the site a cleaner, more professional look and better align with the brand identity.`,
  },
  'banner-tall': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: (_i, p) => `${p} (Banner)`,
    text: (_i, p) => `The banner on the ${p} page appears too tall, requiring users to scroll to view it completely. It would be better if the banner were adjusted to fit within the first fold, ensuring users can see the full banner without scrolling and improving the overall visual experience.`,
  },
  'no-cta': {
    kind: 'suggestion', type: 'UI', priority: 'P1', module: () => 'Homepage (First screen)',
    text: () => `The first screen of the homepage does not show a clear call-to-action button (for example “Shop Now” or “Explore Collection”). Adding a prominent CTA above the fold guides users to the next step and can increase engagement and sales.`,
  },
  'no-search': {
    kind: 'suggestion', type: 'UI / Functional', priority: 'P2', module: () => 'Header (Search)',
    text: () => `The website does not show a search option in the header. Adding a visible search icon or search bar helps users quickly find products or information, improving navigation and conversions.`,
  },
  'no-newsletter': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'Homepage / Footer (Newsletter)',
    text: () => `The homepage does not have a newsletter signup. Adding a simple email signup (for example in the footer) helps build a returning audience and increases engagement.`,
  },
  'no-favicon': {
    kind: 'suggestion', type: 'UI', priority: 'P3', module: () => 'Branding (Favicon)',
    text: () => `The website does not have a favicon (the small brand icon in the browser tab). Adding a favicon improves brand recognition and makes the site look more professional in browser tabs and bookmarks.`,
  },
  'no-social': {
    kind: 'suggestion', type: 'UI', priority: 'P3', module: () => 'Footer (Social links)',
    text: () => `The footer does not include links to the brand’s social media profiles. Adding social media icons builds trust and lets users follow and engage with the brand on other platforms.`,
  },
  'no-trust': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'Homepage (Trust information)',
    text: () => `The homepage does not mention shipping, delivery or return information. Showing short trust points (for example “Free shipping”, “Easy returns”, “Secure payment”) near the top of the page builds confidence and encourages users to buy.`,
  },
  'no-back-top': {
    kind: 'suggestion', type: 'UI / Functional', priority: 'P3', module: () => 'Homepage (Back to top)',
    text: () => `The homepage is long but has no “Back to top” button. Adding one helps users return to the menu quickly without long scrolling, especially on mobile devices.`,
  },
  'no-sticky': {
    kind: 'suggestion', type: 'UI', priority: 'P3', module: () => 'Header (Sticky header)',
    text: () => `The header disappears when users scroll down the page. Making the header sticky keeps the menu, search and cart always accessible, making navigation easier and improving the shopping experience.`,
  },
  'no-reviews': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'PDP (Reviews)',
    text: (_i, p) => `The product page (${p}) does not show customer reviews or ratings. Displaying star ratings and reviews builds trust and helps users make buying decisions, which can increase conversions.`,
  },
  'no-related': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'PDP (Related products)',
    text: (_i, p) => `The product page (${p}) does not show a “You May Also Like” or related products section. Adding one encourages users to explore more products and can increase the average order value.`,
  },
  'atc-fold': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'PDP (Add to Cart)',
    text: (_i, p) => `On mobile devices, the Add to Cart button on the product page (${p}) is not visible on the first screen; users need to scroll to find it. A sticky Add to Cart bar or moving the button higher would make purchasing easier and can increase conversions.`,
  },
  'atc-beside': {
    kind: 'suggestion', type: 'UI', priority: 'P2', module: () => 'PDP',
    text: (_i, p) => `On the product page (${p}), the Add to Cart button should be placed beside the quantity box instead of below it. This adjustment will improve the UI alignment, utilize space more efficiently, and reduce the unwanted white space beside the quantity box.`,
  },
};

/** Kind of a check ('defect' | 'a11y' | 'suggestion'); 'a11y' checks belong to the Accessibility test, not the UI audit. */
export const checkKind = (check: string) => T[check]?.kind;

/** Issues that usually come from the shared header/footer/theme: merged across pages into one row. */
export const SITE_WIDE = new Set(['contrast', 'logo-small', 'powered-by', 'no-social', 'no-sticky', 'no-search', 'no-favicon', 'many-fonts', 'fixed-overlap', 'broken-link', 'tap-small', 'small-text', 'menu-broken', 'menu-no-close', 'menu-bg-scroll']);

export function describe(i: RawIssue, ctx: { pageUrl: string; pageName: string; device: AuditFinding['device'] }): Omit<AuditFinding, 'shot'> | null {
  const t = T[i.check];
  if (!t) return null;
  const page = (ctx.pageName || 'this').replace(/\s*page$/i, '') || 'Home';
  return {
    check: i.check,
    key: `${i.check}|${SITE_WIDE.has(i.check) ? 'site' : ctx.pageUrl}|${i.data.href ?? i.data.area ?? i.data.formName ?? ''}`,
    kind: t.kind,
    type: t.type,
    module: t.module(i, page),
    description: t.text(i, page),
    priority: typeof t.priority === 'function' ? t.priority(i) : t.priority,
    pageUrl: ctx.pageUrl,
    pageName: ctx.pageName,
    device: ctx.device,
    ...(t.a11y ? { a11y: t.a11y(i) } : {}),
  };
}
