import Link from 'next/link';

/** Signed-in landing page until each feature phase adds its screens. */
export function DashboardPlaceholder({ title, upcoming }: { title: string; upcoming: string[] }) {
  return (
    <>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        You are signed in. Manage your details on the{' '}
        <Link href="/account" className="text-teal-700 underline dark:text-teal-400">
          account page
        </Link>
        .
      </p>
      <section aria-labelledby="coming-soon" className="flex flex-col gap-2">
        <h2 id="coming-soon" className="font-medium">
          Coming soon
        </h2>
        <ul className="list-inside list-disc text-sm text-zinc-600 dark:text-zinc-400">
          {upcoming.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
