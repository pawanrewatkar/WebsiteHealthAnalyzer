import StepsBanner from './StepsBanner';

/** Website Audit banner. */
export default function AuditHero() {
  return (
    <StepsBanner
      title="Audit your website"
      highlight="in three steps"
      summary="UI, functional and accessibility checks on desktop, mobile and iPad."
      steps={[
        ['Enter your website', 'Pick main pages or the sitemap, or test a single page.'],
        ['We check every page', 'Layout, links, forms, menus and WCAG 2.2 accessibility, in a real browser.'],
        ['Get a report with proof', 'Prioritised issues with marked screenshots, as Excel and PowerPoint.'],
      ]}
    />
  );
}
