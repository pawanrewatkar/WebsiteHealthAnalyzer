'use client';

import { useRef, useState } from 'react';
import { Camera, ClipboardCheck, FileSpreadsheet, Monitor, Presentation, Smartphone, Tablet } from 'lucide-react';

/** Website Audit banner: 3D browser window being scanned, P1–P3 issue pins, health ring and feature chips. */
export default function AuditHero() {
  const ref = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0, active: false });

  const move = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTilt({ x: -((e.clientY - r.top) / r.height - 0.5) * 18, y: ((e.clientX - r.left) / r.width - 0.5) * 22, active: true });
  };

  // Issue pins on the scanned page (position %, priority colour, pop-in delay).
  const pins = [
    { l: '18%', t: '30%', p: 'P1', c: 'bg-red-500 shadow-red-300', d: '0.4s' },
    { l: '70%', t: '46%', p: 'P2', c: 'bg-amber-400 shadow-amber-200', d: '1.1s' },
    { l: '42%', t: '74%', p: 'P3', c: 'bg-emerald-500 shadow-emerald-200', d: '1.8s' },
  ];
  const chips = [
    { icon: Camera, label: 'Screenshot', value: 'Issue marked', cls: 'left-0 top-4', z: 80, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '0s' },
    { icon: ClipboardCheck, label: 'Form test', value: 'Validated ✓', cls: 'right-0 top-0', z: 95, color: 'text-emerald-700 bg-emerald-50 border-emerald-200', delay: '-1.4s' },
    { icon: Presentation, label: 'Reports', value: 'Excel + PPT', cls: 'right-0 bottom-6', z: 70, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '-2.6s' },
  ];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-blue-100 p-6 sm:p-8 bg-slate-50">
      <div className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full bg-blue-200/50 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-10 h-72 w-72 rounded-full bg-blue-200/50 blur-3xl" />

      <div className="relative grid items-center gap-8 md:grid-cols-2">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white/70 px-3 py-1 text-xs font-semibold text-blue-900">
            <ClipboardCheck className="h-3.5 w-3.5" /> UI · Functional · Suggestions
          </span>
          <h2 className="mt-3 text-2xl font-bold leading-tight text-slate-800 sm:text-3xl">
            Audit your whole website,{' '}
            <span className="bg-gradient-to-r from-blue-500 via-blue-500 to-blue-500 bg-clip-text text-transparent">page by page</span>
          </h2>
          <p className="mt-3 max-w-md text-sm text-slate-600">
            Automated checks for layout, contrast, images, links, menus and forms. Every issue is prioritised P1 to P3 with a marked screenshot, ready as Excel and PowerPoint reports.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
            {[
              [Monitor, 'Desktop'],
              [Smartphone, 'Mobile'],
              [Tablet, 'iPad'],
              [FileSpreadsheet, 'Excel & PPT'],
            ].map(([Icon, t]) => {
              const I = Icon as typeof Monitor;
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
            {/* Browser window being scanned */}
            <div className="absolute left-1/2 top-1/2 h-48 w-60 overflow-hidden rounded-2xl border border-white bg-white/85 shadow-xl shadow-slate-200/70 backdrop-blur" style={{ transform: 'translate(-50%, -50%) translateZ(30px)' }}>
              <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50/80 px-3 py-2">
                <span className="h-2 w-2 rounded-full bg-red-300" />
                <span className="h-2 w-2 rounded-full bg-amber-300" />
                <span className="h-2 w-2 rounded-full bg-emerald-300" />
                <span className="ml-2 h-2.5 flex-1 rounded-full bg-slate-200" />
              </div>
              <div className="relative space-y-2 p-3">
                <div className="h-14 rounded-lg bg-slate-50" />
                <div className="flex gap-2">
                  <div className="h-10 flex-1 rounded-md bg-slate-100" />
                  <div className="h-10 flex-1 rounded-md bg-slate-100" />
                  <div className="h-10 flex-1 rounded-md bg-slate-100" />
                </div>
                <div className="h-2.5 w-3/4 rounded-full bg-slate-100" />
                <div className="h-2.5 w-1/2 rounded-full bg-slate-100" />
                {/* scanning line */}
                <div className="audit-scan absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-transparent via-blue-300/50 to-transparent">
                  <div className="absolute inset-x-0 top-1/2 h-0.5 bg-blue-900 shadow-[0_0_10px_2px_rgba(232,121,249,0.7)]" />
                </div>
                {pins.map((p) => (
                  <span
                    key={p.p}
                    className={`audit-pin absolute flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-extrabold text-white shadow-md ring-2 ring-white ${p.c}`}
                    style={{ left: p.l, top: p.t, animationDelay: p.d }}
                  >
                    {p.p}
                  </span>
                ))}
              </div>
            </div>

            {/* Health score ring */}
            <div className="absolute bottom-0 left-2 flex items-center gap-2 rounded-2xl border border-white bg-white/90 px-3 py-2 shadow-lg shadow-slate-200" style={{ transform: 'translateZ(90px)' }}>
              <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90">
                <circle cx="18" cy="18" r="15" fill="none" stroke="#dbeafe" strokeWidth="4" />
                <circle cx="18" cy="18" r="15" fill="none" stroke="url(#audit-ring)" strokeWidth="4" strokeLinecap="round" pathLength={100} className="audit-ring" />
                <defs>
                  <linearGradient id="audit-ring" x1="0" x2="1">
                    <stop offset="0%" stopColor="#1e3a8a" />
                    <stop offset="100%" stopColor="#f59e0b" />
                  </linearGradient>
                </defs>
              </svg>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Health</p>
                <p className="text-sm font-extrabold text-blue-900">86 / 100</p>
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
