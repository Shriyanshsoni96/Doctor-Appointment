import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { ApiError, type ApiClient, type ApiList, type QueryValue } from '@careloop/shared';
import { useApi } from './ApiProvider';

type Query = Record<string, QueryValue>;

/** One resource: `GET path` → `data`. */
export function useResource<T>(path: string, query: Query = {}, refetchInterval?: number) {
  const api = useApi();
  return useQuery({
    queryKey: ['api', path, query],
    queryFn: ({ signal }) => api.getData<T>(path, { query, signal }),
    refetchInterval: refetchInterval ?? false,
  });
}

/** A cursor-paginated list: pages are joined, and `fetchNextPage` loads more. */
export function useList<T>(path: string, query: Query = {}) {
  const api = useApi();
  const result = useInfiniteQuery({
    queryKey: ['api-list', path, query],
    queryFn: ({ pageParam, signal }) =>
      api.request<ApiList<T>>('GET', path, { query: { ...query, cursor: pageParam }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
  return { ...result, items: result.data?.pages.flatMap((page) => page.data) ?? [] };
}

/** A change on the server. Afterwards everything on screen is reloaded, since one change
 * (a cancellation, say) touches appointments, slots, payments and notifications. */
export function useAction<TInput = void, TResult = unknown>(
  run: (api: ApiClient, input: TInput) => Promise<TResult>,
): UseMutationResult<TResult, Error, TInput> {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TInput) => run(api, input),
    onSettled: () => queryClient.invalidateQueries(),
  });
}

/** Required by the API on POSTs marked 🔁. */
export const idempotencyKey = () => crypto.randomUUID();

export function errorText(error: unknown): string {
  if (error instanceof ApiError && error.code !== 'NETWORK_ERROR') return error.message;
  return 'We could not reach CareLoop. Check your connection and try again.';
}
