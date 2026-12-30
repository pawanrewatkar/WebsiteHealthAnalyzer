import StepsBanner from './StepsBanner';

/** Page Speed banner. */
export default function SpeedHero() {
  return (
    <StepsBanner
      title="Speed-test any page"
      highlight="in three steps"
      summary="Real Core Web Vitals from Google PageSpeed Insights, on mobile and desktop."
      steps={[
        ['Enter a URL', 'One page, an Excel list of URLs, or a whole website.'],
        ['We run Google Lighthouse', 'On mobile and desktop, measuring the Core Web Vitals.'],
        ['Get fixes and reports', 'What slows the page down and how to fix it, as Excel and PDF.'],
      ]}
    />
  );
}
