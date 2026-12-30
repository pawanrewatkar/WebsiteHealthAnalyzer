'use client';

import { useState } from 'react';
import { LayoutList, Link2 } from 'lucide-react';
import { cn } from './ui';
import LinkChecker from './LinkChecker';
import SectionFinder from './SectionFinder';

const TOOLS = [
  { id: 'links', label: 'Link Checker', Icon: Link2 },
  { id: 'sections', label: 'Section Finder', Icon: LayoutList },
] as const;

export default function QaTools() {
  const [tool, setTool] = useState<(typeof TOOLS)[number]['id']>('links');
  return (
    <div className="space-y-5">
      {/* Sub-tabs: small pills (selected = filled colour) so they look different from the main tabs above. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3" role="tablist" aria-label="QA tools">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Choose a tool:</span>
        {TOOLS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tool === id}
            onClick={() => setTool(id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition',
              tool === id
                ? 'bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-md'
                : 'border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700',
            )}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {tool === 'links' ? <LinkChecker /> : <SectionFinder />}
    </div>
  );
}
