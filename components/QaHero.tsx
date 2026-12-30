'use client';

import { useRef, useState } from 'react';
import { FileSpreadsheet, LayoutList, Link2, Network, Wrench } from 'lucide-react';

/** QA Tools banner: 3D site map of pages being checked (link status badges), section-found ring and feature chips. */
export default function QaHero() {
  const ref = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0, active: false });

  const move = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTilt({ x: -((e.clientY - r.top) / r.height - 0.5) * 18, y: ((e.clientX - r.left) / r.width - 0.5) * 22, active: true });
  };

  // Child pages of the site map (position %, link status badge, pop-in delay).
  const pages = [
    { l: '6%', s: '200', c: 'bg-emerald-500', d: '0.3s' },
    { l: '37%', s: '404', c: 'bg-red-500', d: '1s' },
    { l: '68%', s: '301', c: 'bg-amber-400', d: '1.7s' },
  ];
  const chips = [
    { icon: Link2, label: 'Links checked', value: '1,240 · 3 broken', cls: 'left-0 top-2', z: 80, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '0s' },
    { icon: LayoutList, label: 'Section found', value: 'FAQ on 48 pages', cls: 'right-0 top-0', z: 95, color: 'text-emerald-700 bg-emerald-50 border-emerald-200', delay: '-1.4s' },
    { icon: FileSpreadsheet, label: 'Reports', value: 'Excel + CSV', cls: 'right-0 bottom-6', z: 70, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '-2.6s' },
  ];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-blue-100 bg-slate-50 p-6 sm:p-8">
      <div className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full bg-blue-200/50 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-10 h-72 w-72 rounded-full bg-blue-200/50 blur-3xl" />

      <div className="relative grid items-center gap-8 md:grid-cols-2">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white/70 px-3 py-1 text-xs font-semibold text-blue-900">
            <Wrench className="h-3.5 w-3.5" /> Links · Sections · Content
          </span>
          <h2 className="mt-3 text-2xl font-bold leading-tight text-slate-800 sm:text-3xl">
            Hours of manual QA, <span className="text-blue-500">done in minutes</span>
          </h2>
          <p className="mt-3 max-w-md text-sm text-slate-600">
            Check every link and its status code, find every page that uses the same section, and get the results as clear Excel reports with screenshots, for one page or the whole website.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
            {[
              [Link2, 'Link status'],
              [LayoutList, 'Section finder'],
              [Network, 'Whole website'],
              [FileSpreadsheet, 'Excel & CSV'],
            ].map(([Icon, t]) => {
              const I = Icon as typeof Link2;
              return (
                <span key={t as string} className="inline-flex items-center gap-1.5 rounded-full border border-white bg-white/80 px-3 py-1.5 shadow-sm">
                  <I className="h-3.5 w-3.5 text-blue-900" /> {t as string}
                </span>
              );
            })}
          </div>
        </div>

        {/* 3D scene */}
        <div
          ref={ref}
          onPointerMove={move}
          onPointerLeave={() => setTilt({ x: 0, y: 0, active: false })}
          className="relative mx-auto h-64 w-full max-w-sm select-none"
          style={{ perspective: '900px' }}
          aria-hidden="true"
        >
          <div
            className={tilt.active ? '' : 'speed-float'}
            style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`, transition: tilt.active ? 'transform 80ms linear' : 'transform 600ms ease' }}
          >
            {/* Site map: home page linked to three inner pages */}
            <div className="absolute left-1/2 top-1/2 h-48 w-60 rounded-2xl border border-white bg-white/85 p-3 shadow-xl shadow-slate-200/70 backdrop-blur" style={{ transform: 'translate(-50%, -50%) translateZ(30px)' }}>
              <div className="mx-auto h-11 w-20 rounded-lg border border-slate-200 bg-slate-50 p-1.5">
                <div className="h-1.5 w-3/4 rounded-full bg-blue-900/70" />
                <div className="mt-1 h-1.5 w-1/2 rounded-full bg-slate-200" />
                <div className="mt-1 h-1.5 w-2/3 rounded-full bg-slate-200" />
              </div>
              <svg className="absolute inset-x-0 top-[58px] h-10 w-full" viewBox="0 0 240 40" preserveAspectRatio="none">
                <path d="M120 0 V14 M40 14 H200 M40 14 V40 M120 14 V40 M200 14 V40" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="3 3" />
              </svg>
              {pages.map((p) => (
                <div key={p.s} className="absolute top-[98px] h-[72px] w-[26%] rounded-lg border border-slate-200 bg-slate-50 p-1.5" style={{ left: p.l }}>
                  <div className="h-1.5 w-3/4 rounded-full bg-slate-300" />
                  <div className="mt-1 h-1.5 w-1/2 rounded-full bg-slate-200" />
                  {/* the repeated section, highlighted on each page */}
                  <div className="mt-2 h-5 rounded border-2 border-emerald-500 bg-emerald-50" />
                  <span className={`audit-pin absolute -right-2 -top-2 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold text-white shadow-md ring-2 ring-white ${p.c}`} style={{ animationDelay: p.d }}>
                    {p.s}
                  </span>
                </div>
              ))}
            </div>

            {/* Pages scanned ring */}
            <div className="absolute bottom-0 left-2 flex items-center gap-2 rounded-2xl border border-white bg-white/90 px-3 py-2 shadow-lg shadow-slate-200" style={{ transform: 'translateZ(90px)' }}>
              <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90">
                <circle cx="18" cy="18" r="15" fill="none" stroke="#dbeafe" strokeWidth="4" />
                <circle cx="18" cy="18" r="15" fill="none" stroke="#1e3a8a" strokeWidth="4" strokeLinecap="round" pathLength={100} className="audit-ring" />
              </svg>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Pages scanned</p>
                <p className="text-sm font-extrabold text-blue-900">626 / 626</p>
              </div>
            </div>

            {/* Floating feature chips */}
            {chips.map((c) => (
              <div key={c.label} className={`absolute ${c.cls}`} style={{ transform: `translateZ(${c.z}px)` }}>
                <div className={`speed-bob flex items-center gap-2 rounded-xl border px-3 py-2 shadow-lg shadow-slate-200 ${c.color}`} style={{ animationDelay: c.delay }}>
                  <c.icon className="h-4 w-4" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">{c.label}</p>
                    <p className="text-xs font-extrabold">{c.value}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
