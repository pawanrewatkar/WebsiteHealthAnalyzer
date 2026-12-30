'use client';

import { useRef, useState } from 'react';
import { Gauge, Monitor, Smartphone, Zap } from 'lucide-react';

/** Page Speed banner: 3D speedometer card that tilts with the mouse, with floating metric chips. */
export default function SpeedHero() {
  const ref = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0, active: false });

  const move = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    setTilt({ x: -py * 18, y: px * 22, active: true });
  };

  // Gauge arc: 240° sweep, radius 80, centre (100,100).
  const arc = 'M 30.7 140 A 80 80 0 1 1 169.3 140';
  const chips = [
    { label: 'FCP', value: '0.9 s', cls: 'left-0 top-6', z: 70, color: 'text-emerald-600 bg-emerald-50 border-emerald-200', delay: '0s' },
    { label: 'LCP', value: '1.2 s', cls: 'right-0 top-2', z: 90, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '-1.5s' },
    { label: 'CLS', value: '0.02', cls: 'left-2 bottom-4', z: 60, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '-3s' },
    { label: 'TBT', value: '40 ms', cls: 'right-2 bottom-8', z: 80, color: 'text-blue-900 bg-blue-50 border-blue-200', delay: '-2.2s' },
  ];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-blue-100 p-6 sm:p-8 bg-slate-50">
      <div className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full bg-blue-200/50 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-10 h-72 w-72 rounded-full bg-blue-200/50 blur-3xl" />

      <div className="relative grid items-center gap-8 md:grid-cols-2">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white/70 px-3 py-1 text-xs font-semibold text-blue-900">
            <Zap className="h-3.5 w-3.5" /> Powered by Google Lighthouse
          </span>
          <h2 className="mt-3 text-2xl font-bold leading-tight text-slate-800 sm:text-3xl">
            Make every page{' '}
            <span className="bg-gradient-to-r from-blue-500 via-blue-500 to-blue-500 bg-clip-text text-transparent">lightning fast</span>
          </h2>
          <p className="mt-3 max-w-md text-sm text-slate-600">
            Measure Core Web Vitals on Mobile and Desktop, find what slows your pages down, and download clear Excel &amp; PDF reports for your team.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
            {[
              [Smartphone, 'Mobile'],
              [Monitor, 'Desktop'],
              [Gauge, '5 Core metrics'],
            ].map(([Icon, t]) => {
              const I = Icon as typeof Gauge;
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
            style={{
              position: 'absolute',
              inset: 0,
              transformStyle: 'preserve-3d',
              transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
              transition: tilt.active ? 'transform 80ms linear' : 'transform 600ms ease',
            }}
          >
            {/* Gauge card */}
            <div
              className="absolute left-1/2 top-1/2 flex h-52 w-56 flex-col items-center justify-center rounded-3xl border border-white bg-white/80 shadow-xl shadow-slate-200/70 backdrop-blur"
              style={{ transform: 'translate(-50%, -50%) translateZ(30px)' }}
            >
              <svg viewBox="0 0 200 170" className="h-36 w-44">
                <defs>
                  <linearGradient id="speed-arc" x1="0" x2="1">
                    <stop offset="0%" stopColor="#60a5fa" />
                    <stop offset="55%" stopColor="#1e40af" />
                    <stop offset="100%" stopColor="#1e3a8a" />
                  </linearGradient>
                </defs>
                <path d={arc} fill="none" stroke="#dbeafe" strokeWidth="14" strokeLinecap="round" />
                <path d={arc} fill="none" stroke="url(#speed-arc)" strokeWidth="14" strokeLinecap="round" pathLength={100} className="speed-arc" />
                {Array.from({ length: 9 }, (_, i) => {
                  const a = ((-210 + i * 30) * Math.PI) / 180;
                  return <line key={i} x1={100 + 62 * Math.cos(a)} y1={100 + 62 * Math.sin(a)} x2={100 + 54 * Math.cos(a)} y2={100 + 54 * Math.sin(a)} stroke="#bfdbfe" strokeWidth="3" strokeLinecap="round" />;
                })}
                <g className="speed-needle" style={{ transformOrigin: '100px 100px' }}>
                  <line x1="100" y1="100" x2="100" y2="40" stroke="#1e3a8a" strokeWidth="5" strokeLinecap="round" />
                </g>
                <circle cx="100" cy="100" r="9" fill="#1e3a8a" />
                <circle cx="100" cy="100" r="4" fill="#fff" />
              </svg>
              <div className="-mt-6 text-center">
                <p className="text-3xl font-extrabold text-blue-900">92</p>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Good performance</p>
              </div>
            </div>

            {/* Floating metric chips at different depths */}
            {chips.map((c) => (
              <div key={c.label} className={`absolute ${c.cls}`} style={{ transform: `translateZ(${c.z}px)` }}>
                <div className={`speed-bob rounded-xl border px-3 py-2 shadow-lg shadow-slate-200 ${c.color}`} style={{ animationDelay: c.delay }}>
                  <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">{c.label}</p>
                  <p className="text-sm font-extrabold">{c.value}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
