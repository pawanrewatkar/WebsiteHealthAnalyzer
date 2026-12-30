'use client';

import { Check, Compass, ListTree } from 'lucide-react';
import { cn } from './ui';

export type PageSource = 'main' | 'sitemap';

const SOURCES: { id: PageSource; title: string; desc: string; icon: typeof Compass }[] = [
  { id: 'main', title: 'Main pages', desc: 'Pages visitors can reach from the header, footer and inner links', icon: Compass },
  { id: 'sitemap', title: 'Sitemap', desc: 'Every page listed in the website’s sitemap', icon: ListTree },
];
const LIMITS = [15, 50, 100, 500];

/** "Find pages from" + "How many" options, shared by Page Speed and Website Audit. */
export default function PageSourcePicker({
  source,
  onSource,
  limit,
  onLimit,
  disabled,
}: {
  source: PageSource;
  onSource: (s: PageSource) => void;
  limit: number;
  onLimit: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="mt-4 grid gap-4 rounded-2xl border border-blue-100 via-white p-4 lg:grid-cols-[1fr_auto] lg:items-end bg-slate-50">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-900">Find pages from</p>
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
          {SOURCES.map((s) => {
            const on = source === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                onClick={() => onSource(s.id)}
                className={cn(
                  'relative flex items-start gap-3 rounded-xl border-2 p-3 text-left transition disabled:opacity-60',
                  on ? 'border-blue-800 shadow-md shadow-slate-200 ring-2 ring-blue-100 bg-slate-50' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-sm',
                )}
              >
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', on ? 'text-white shadow-sm bg-blue-900' : 'bg-slate-100 text-slate-500')}>
                  <s.icon className="h-5 w-5" />
                </span>
                <span className="pr-5">
                  <span className={cn('block text-sm font-bold', on ? 'text-blue-900' : 'text-slate-800')}>{s.title}</span>
                  <span className="block text-xs text-slate-500">{s.desc}</span>
                </span>
                {on && (
                  <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-blue-900 text-white">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-900">How many pages</p>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          {LIMITS.map((n) => (
            <button
              key={n}
              type="button"
              disabled={disabled}
              onClick={() => onLimit(n)}
              className={cn(
                'min-w-12 rounded-lg px-3 py-2 text-sm font-bold transition',
                limit === n ? 'text-white shadow-md shadow-slate-200 bg-blue-900' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {n === 500 ? 'All' : n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
