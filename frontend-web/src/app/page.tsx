import { RoleList } from '@/components/RoleList';

/** Phase 0 placeholder. Auth screens and role dashboards arrive in Phase 1. */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-2">
        <h1 className="text-4xl font-semibold tracking-tight">MEDICARE</h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          Doctor appointments and medical report management.
        </p>
      </header>
      <RoleList />
      <p className="text-sm text-zinc-500">Sign-in is coming in the next phase.</p>
    </main>
  );
}
