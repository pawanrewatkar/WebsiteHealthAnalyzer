import StepsBanner from './StepsBanner';

/** QA Tools banner. */
export default function QaHero() {
  return (
    <StepsBanner
      title="Manual QA, automated"
      highlight="in three steps"
      summary="Check links and find repeated sections, for one page or the whole website."
      steps={[
        ['Choose a tool', 'Link Checker or Section Finder.'],
        ['Enter a page or website', 'We scan one page or every page of the site.'],
        ['Download the results', 'Status codes, matching pages and screenshots, as Excel or CSV.'],
      ]}
    />
  );
}
