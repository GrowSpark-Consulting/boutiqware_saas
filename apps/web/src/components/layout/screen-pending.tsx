import { Hammer } from 'lucide-react';
import { NAV } from './nav';

/** Title for a path from the sidebar definition, e.g. /app/banking/income -> "Income". */
export function titleFor(path: string): string {
  for (const e of NAV) {
    if (e.kind === 'link' && (path === e.href || path.startsWith(e.href + '/'))) return e.label;
    if (e.kind === 'group') {
      const all = [...e.items, ...(e.nested?.items ?? [])].sort((a, b) => b.href.length - a.href.length);
      const hit = all.find((i) => path === i.href || path.startsWith(i.href + '/'));
      if (hit) return hit.label;
    }
  }
  const last = path.split('/').filter(Boolean).pop() ?? '';
  return last.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** Placeholder for screens not built yet (layout review checkpoint). Shows no data. */
export function ScreenPending({ path }: { path: string }) {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink-800">{titleFor(path)}</h1>
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-ink-300 bg-white p-12 text-center shadow-soft">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
          <Hammer size={22} />
        </div>
        <p className="text-base font-bold text-ink-800">This screen is next in the build.</p>
        <p className="max-w-md text-sm text-ink-500">The layout around it (sidebar, header, branch and notifications) is ready for review. Its API is done.</p>
        <code className="rounded bg-ink-100 px-2 py-1 text-xs text-ink-500">{path}</code>
      </div>
    </div>
  );
}
