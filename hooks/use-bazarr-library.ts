import { useEffect, useMemo, useRef } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  getBazarrMovieCount,
  getBazarrMovies,
  getBazarrSeriesList,
  getEpisodeHistory,
  getMovieHistory,
  getWantedEpisodes,
} from "@/services/bazarr-api";
import { useCheckedList } from "@/hooks/use-checked-list";
import { historyStreamsToPage, mergeHistoryStreams } from "@/lib/bazarr-history";
import type { BazarrHistoryResponse } from "@/lib/types";

/**
 * The Bazarr tab's data: the whole movie/series library and paged history.
 * Like the subtitle hooks, they take the Bazarr instance explicitly.
 */

const HISTORY_PAGE = 50;

export const bazarrLibraryKey = (bazarrId: string, kind: "movies" | "series") =>
  ["bazarr", bazarrId, "library", kind] as const;

// The job watcher reloads the library after work started from the app; the check
// catches what Bazarr does on its own. The newest history entry covers every
// subtitle added or removed. `timestamp` would change by itself ("2 hours ago").
const historySignature = ({ data, total }: BazarrHistoryResponse) =>
  `${total}:${data[0]?.parsed_timestamp ?? ""}`;

export function useBazarrMovieLibrary(bazarrId: string | null, enabled = true) {
  return useCheckedList({
    queryKey: bazarrLibraryKey(bazarrId ?? "", "movies"),
    queryFn: ({ signal }) => getBazarrMovies(bazarrId!, signal),
    enabled: !!bazarrId && enabled,
    // Bazarr lists a movie once it has a file, so an import raises the count.
    readSignature: async () => {
      const [history, count] = await Promise.all([
        getMovieHistory(0, 1, bazarrId!),
        getBazarrMovieCount(bazarrId!),
      ]);
      return `${historySignature(history)}:${count}`;
    },
  });
}

export function useBazarrSeriesLibrary(bazarrId: string | null, enabled = true) {
  return useCheckedList({
    queryKey: bazarrLibraryKey(bazarrId ?? "", "series"),
    queryFn: ({ signal }) => getBazarrSeriesList(bazarrId!, signal),
    enabled: !!bazarrId && enabled,
    // A new episode doesn't change the number of series, but it usually starts
    // out without subtitles, so it raises the number of wanted episodes.
    readSignature: async () => {
      const [history, wanted] = await Promise.all([
        getEpisodeHistory(0, 1, bazarrId!),
        getWantedEpisodes(0, 1, bazarrId!),
      ]);
      return `${historySignature(history)}:${wanted.total}`;
    },
  });
}

function useHistoryStream(bazarrId: string | null, kind: "movies" | "episodes", enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ["bazarr", bazarrId ?? "", "history", kind, "paged"],
    queryFn: ({ pageParam, signal }) =>
      (kind === "movies" ? getMovieHistory : getEpisodeHistory)(
        pageParam,
        HISTORY_PAGE,
        bazarrId!,
        signal,
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.data.length, 0);
      return loaded < last.total && last.data.length > 0 ? loaded : undefined;
    },
    enabled: !!bazarrId && enabled,
  });
}

/**
 * Movie and episode history merged newest first. `filter` decides which
 * streams load; `loadMore` pages whichever stream the merged list is waiting
 * on.
 */
export function useBazarrHistory(
  bazarrId: string | null,
  filter: "all" | "movies" | "episodes",
) {
  const movies = useHistoryStream(bazarrId, "movies", filter !== "episodes");
  const episodes = useHistoryStream(bazarrId, "episodes", filter !== "movies");

  const more = {
    movies: filter !== "episodes" && !!movies.hasNextPage,
    episodes: filter !== "movies" && !!episodes.hasNextPage,
  };
  const movieItems = useMemo(
    () => (filter === "episodes" ? [] : (movies.data?.pages.flatMap((p) => p.data) ?? [])),
    [filter, movies.data],
  );
  const episodeItems = useMemo(
    () => (filter === "movies" ? [] : (episodes.data?.pages.flatMap((p) => p.data) ?? [])),
    [filter, episodes.data],
  );
  // A stream whose first page hasn't come yet has no cutoff to hold the
  // other one back: showing the faster stream in full would drop most of it
  // again once the slower one lands. Wait for both.
  const waiting =
    (filter !== "episodes" && !movies.data && !movies.error) ||
    (filter !== "movies" && !episodes.data && !episodes.error);
  // Memoized on the loaded pages, so the list only re-renders when they change.
  const entries = useMemo(
    () => (waiting ? [] : mergeHistoryStreams(movieItems, episodeItems, more)),
    // `more` derives from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [waiting, movieItems, episodeItems, more.movies, more.episodes],
  );

  // The end reached while a stream refetched: page once the refetch settles,
  // since the list won't fire onEndReached again for the same content.
  const endPending = useRef(false);
  // Page count each requested next page started from. A refetch that starts
  // meanwhile cancels the page request (cancelRefetch) and reloads only the
  // pages held; no new rows means no new onEndReached, so retry on settle.
  const requested = useRef<{ movies?: number; episodes?: number }>({});
  const loadMore = () => {
    const page = historyStreamsToPage(movieItems, episodeItems, more);
    // isFetching, not isFetchingNextPage: fetchNextPage cancels a running
    // refetch (pull-to-refresh, job watcher) and appends to stale pages.
    const refetching = (q: typeof movies) => q.isFetching && !q.isFetchingNextPage;
    if ((page.movies && refetching(movies)) || (page.episodes && refetching(episodes))) {
      endPending.current = true;
    }
    if (page.movies && !movies.isFetching) {
      requested.current.movies = movies.data?.pages.length ?? 0;
      void movies.fetchNextPage();
    }
    if (page.episodes && !episodes.isFetching) {
      requested.current.episodes = episodes.data?.pages.length ?? 0;
      void episodes.fetchNextPage();
    }
  };
  const settled = !movies.isFetching && !episodes.isFetching;
  useEffect(() => {
    if (!settled) return;
    // A failed page is not retried here (it would loop); scrolling retries.
    const lost = (q: typeof movies, from?: number) =>
      from !== undefined && !q.isFetchNextPageError && (q.data?.pages.length ?? 0) <= from;
    const retry =
      endPending.current ||
      lost(movies, requested.current.movies) ||
      lost(episodes, requested.current.episodes);
    endPending.current = false;
    requested.current = {};
    if (retry && (more.movies || more.episodes)) loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  return {
    entries,
    isLoading: waiting,
    // Only the streams on screen: a stream the filter turned off keeps its
    // last error.
    error:
      (filter !== "episodes" ? movies.error : null) ??
      (filter !== "movies" ? episodes.error : null) ??
      null,
    hasMore: more.movies || more.episodes,
    isFetchingMore:
      (filter !== "episodes" && movies.isFetchingNextPage) ||
      (filter !== "movies" && episodes.isFetchingNextPage),
    loadMore,
  };
}
