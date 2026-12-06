import Link from 'next/link';
import { RoleList } from '@/components/RoleList';

/** Public landing page. Signed-in users go to their role dashboard via /sign-in. */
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
      <div className="flex gap-3">
        <Link
          href="/sign-in"
          className="rounded-md bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800"
        >
          Sign in
        </Link>
        <Link
          href="/sign-up"
          className="rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          Create a patient account
        </Link>
      </div>
    </main>
  );
}
