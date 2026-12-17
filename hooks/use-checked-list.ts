import {
  useQuery,
  useQueryClient,
  type QueryFunctionContext,
  type QueryKey,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { POLLING_INTERVALS } from "@/lib/constants";
import { isYoungerThan } from "@/lib/utils";

// A hanging check must not hold up the list that waits for it.
const CHECK_TIMEOUT_MS = 5000;

/**
 * The query behind a view of a whole library or Wanted list, which can be many
 * megabytes. While the view is on screen, a tiny request every minute
 * (`readSignature`, e.g. the newest history entry) tells whether the list
 * changed, and only then is it loaded again. A signature misses some changes,
 * so a list older than 10 minutes is reloaded too.
 *
 * Other readers of the same key (lookups, the Still Pending card) use a plain query.
 */
export function useCheckedList<T>({
  readSignature,
  ...options
}: {
  queryKey: QueryKey;
  queryFn: (context: QueryFunctionContext) => Promise<T>;
  enabled: boolean;
  placeholderData?: UseQueryOptions<T>["placeholderData"];
  readSignature: () => Promise<string | number>;
}) {
  const client = useQueryClient();
  const { queryKey, queryFn, enabled } = options;
  // Holds the signature read before the loaded list, or null while unknown. Its
  // own prefix, so refreshing a whole service doesn't run the check as well.
  const signatureKey = ["list-signature", ...queryKey];

  const list = useQuery<T>({
    ...options,
    queryFn: async (context) => {
      // Before the list, never alongside it: a change between the two then costs
      // one more reload instead of going unnoticed.
      const signature = await withTimeout(readSignature()).catch(() => null);
      const data = await queryFn(context);
      if (signature !== null) client.setQueryData(signatureKey, signature);
      return data;
    },
    staleTime: POLLING_INTERVALS.libraryReload,
  });

  useQuery({
    queryKey: signatureKey,
    queryFn: async () => {
      const loaded = () => client.getQueryData<string | number>(signatureKey) ?? null;
      // A load under way reads its own signature.
      if (client.getQueryState(queryKey)?.fetchStatus === "fetching") return loaded();
      const signature = await withTimeout(readSignature()).catch(() => null);
      const state = client.getQueryState(queryKey);
      // A failed check says nothing about the list. An invalidated one was marked
      // stale by a change in the app, or failed to load.
      const changed = signature !== null && (signature !== loaded() || !!state?.isInvalidated);
      const old =
        !!state?.dataUpdatedAt &&
        !isYoungerThan(state.dataUpdatedAt, POLLING_INTERVALS.libraryReload, Date.now());
      if (!changed && !old) return loaded();
      // The view's own refetch: the query may hold a lookup's plain queryFn.
      await list.refetch({ throwOnError: true, cancelRefetch: false });
      return loaded();
    },
    enabled,
    staleTime: POLLING_INTERVALS.libraryCheck,
    refetchInterval: POLLING_INTERVALS.libraryCheck,
    retry: false,
    // Nothing here is shown, so it never re-renders the view.
    notifyOnChangeProps: [],
  });

  return list;
}

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Check timed out")), CHECK_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
