'use client';

import { clearDemoFiles } from '@/demo/files';
import { resetDb } from '@/demo/db';

/** Always visible in demo mode, so nobody mistakes the sample data for a live system. */
export function DemoBanner() {
  async function reset() {
    resetDb();
    await clearDemoFiles();
    sessionStorage.clear();
    // A full reload also drops every cached response; the role guard then shows sign-in.
    window.location.reload();
  }
  return (
    <div
      role="note"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-zinc-900 px-4 py-1.5 text-center text-xs text-zinc-100 dark:bg-zinc-800"
    >
      <span>Demo mode: sample data in this browser, test payments only</span>
      <button type="button" onClick={() => void reset()} className="underline underline-offset-2">
        Reset demo data
      </button>
    </div>
  );
}
