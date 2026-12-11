import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Card';
import { errorText } from '@/lib/api/hooks';

interface LoadState {
  isPending: boolean;
  error: Error | null;
  data?: unknown;
}

/** Loading and error states for one resource; renders the children once data is there. */
export function Loaded({ state, children }: { state: LoadState; children: React.ReactNode }) {
  // A failed background reload keeps what is already on screen.
  if (state.error && state.data === undefined) return <Alert>{errorText(state.error)}</Alert>;
  if (state.isPending) {
    return (
      <p role="status" className="py-8 text-center text-zinc-500">
        Loading…
      </p>
    );
  }
  return children;
}

interface ListState<T> extends LoadState {
  items: T[];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
}

/** A paginated list with its loading, error, empty and "load more" states. */
export function ListView<T>({
  list,
  empty,
  children,
}: {
  list: ListState<T>;
  empty: React.ReactNode;
  children: (items: T[]) => React.ReactNode;
}) {
  return (
    <Loaded state={list}>
      {/* An empty page is not the end of the list while there is a next cursor (API_SPEC §1). */}
      {list.items.length === 0 && !list.hasNextPage ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        children(list.items)
      )}
      {list.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            busy={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      ) : null}
    </Loaded>
  );
}

/** Table that scrolls sideways on small screens instead of squeezing its columns. */
export function Table({
  caption,
  head,
  children,
}: {
  caption: string;
  head: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <table className="w-full text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
          <tr>
            {head.map((label) => (
              <th key={label} scope="col" className="font-medium whitespace-nowrap">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{children}</tbody>
      </table>
    </div>
  );
}
