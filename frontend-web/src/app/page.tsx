import Link from 'next/link';
import { RoleList } from '@/components/RoleList';

/** Public landing page. Signed-in users go to their role dashboard via /sign-in. */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-12 px-6 py-16">
      <header className="flex flex-col items-start gap-6">
        <h1 className="text-5xl font-semibold tracking-tight text-teal-800 sm:text-6xl dark:text-teal-300">
          CareLoop
        </h1>
        <p className="max-w-2xl text-xl text-zinc-700 dark:text-zinc-300">
          Book a doctor, share your medical reports with them, and keep every prescription in one
          place.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/sign-in"
            className="rounded-md bg-teal-700 px-5 py-2.5 font-medium text-white hover:bg-teal-800"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="rounded-md border border-zinc-300 px-5 py-2.5 font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            Create a patient account
          </Link>
        </div>
      </header>
      <RoleList />
    </main>
  );
}
