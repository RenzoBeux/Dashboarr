import { QueryClient, type QueryObserver } from "@tanstack/react-query";

type Interval = number | false | undefined;
type IntervalFn = (query: unknown) => Interval;

export interface ScreenQueryClient {
  client: QueryClient;
  setFocused: (focused: boolean) => void;
}

/**
 * A QueryClient for one screen: same cache, mutations and defaults as `parent`,
 * but the queries created through it only poll while the screen is focused.
 *
 * Only the intervals stop. The queries stay mounted, so the data on screen is
 * never garbage collected, and invalidations, pull-to-refresh and first loads
 * work as they do on a visible screen. Back in focus, a query whose interval
 * has passed is fetched at once. One without an interval (a lookup in a whole
 * Radarr library) is left alone, however stale. Queries created through another
 * client (the root watchers, the visible screen) keep their own interval, even
 * on the same key.
 */
export function createScreenQueryClient(
  parent: QueryClient,
  initiallyFocused: boolean,
): ScreenQueryClient {
  let focused = initiallyFocused;
  // The interval functions made below. They mark this screen's polled queries.
  const intervals = new WeakSet<object>();

  const client = new QueryClient({
    queryCache: parent.getQueryCache(),
    mutationCache: parent.getMutationCache(),
    defaultOptions: parent.getDefaultOptions(),
  });

  // Every hook (useQuery, useQueries, useInfiniteQuery) builds its options here.
  const withDefaults = client.defaultQueryOptions.bind(client) as (options: any) => any;
  client.defaultQueryOptions = ((options: any) => {
    const result = withDefaults(options);
    const interval: Interval | IntervalFn = result.refetchInterval;
    if (!interval || intervals.has(interval as object)) return result;
    const whileFocused: IntervalFn = (query) => {
      if (!focused) return false;
      return typeof interval === "function" ? interval(query) : interval;
    };
    intervals.add(whileFocused);
    result.refetchInterval = whileFocused;
    return result;
  }) as QueryClient["defaultQueryOptions"];

  const polledObservers = () =>
    client
      .getQueryCache()
      .getAll()
      .flatMap((query) => query.observers as QueryObserver[])
      .filter(({ options }) => intervals.has(options.refetchInterval as object));

  return {
    client,
    setFocused(next) {
      if (next === focused) return;
      focused = next;
      for (const observer of polledObservers()) {
        // Makes the observer read its interval again, and stop or start its timer.
        observer.setOptions(observer.options);
        if (!focused || !observer.getCurrentResult().isEnabled) continue;
        // Polls were missed: fetch now instead of one interval from now.
        const query = observer.getCurrentQuery();
        const interval = (observer.options.refetchInterval as IntervalFn)(query);
        const { dataUpdatedAt, errorUpdatedAt } = query.state;
        if (interval && Date.now() - Math.max(dataUpdatedAt, errorUpdatedAt) >= interval) {
          void observer.refetch({ cancelRefetch: false });
        }
      }
    },
  };
}
