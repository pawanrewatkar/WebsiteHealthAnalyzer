import type { ReactNode } from 'react';

/** Tab banner: headline, one-line summary and a "how it works" row of three steps (same design on every tab). */
export default function StepsBanner({ title, highlight, summary, steps }: { title: string; highlight: string; summary: ReactNode; steps: [string, string][] }) {
  return (
    <section className="rounded-2xl bg-[#0b1f4d] p-6 text-white sm:p-8">
      <h2 className="text-2xl font-extrabold leading-tight sm:text-3xl">
        {title} <span className="text-amber-400">{highlight}</span>
      </h2>
      <p className="mt-2 text-sm text-slate-300 sm:text-base">{summary}</p>
      <ol className="mt-6 grid gap-3 md:grid-cols-3">
        {steps.map(([head, text], i) => (
          <li key={head} className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400 font-extrabold text-[#0b1f4d]">{i + 1}</span>
            <span>
              <b className="block text-[15px]">{head}</b>
              <span className="text-sm leading-snug text-slate-400">{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
