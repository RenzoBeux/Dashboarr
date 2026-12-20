import { serviceRequest } from "@/lib/http-client";
import { INTERACTIVE_SEARCH_TIMEOUT } from "@/lib/constants";
import {
  autoRows,
  radarrImportFiles,
  toRadarrCandidates,
  type ArrImportMode,
  type RadarrManualImportFile,
} from "@/lib/manual-import";
import type {
  RadarrMovie,
  RadarrQueue,
  RadarrManualImportItem,
  RadarrHistory,
  RadarrHistoryRecord,
  RadarrWantedMissing,
  RadarrSearchResult,
  RadarrImage,
  RadarrRelease,
  RadarrCollection,
  ArrQualityDefinition,
  ArrQueueRemoveOptions,
  ArrDeleteOptions,
} from "@/lib/types";

// --- Image helpers ---

export function getRadarrPoster(
  images: RadarrImage[] | undefined | null,
): string | null {
  if (!images?.length) return null;
  const poster = images.find((i) => i.coverType === "poster");
  // Prefer remoteUrl (TMDB CDN, immutable, fast) over url (local proxy).
  return poster?.remoteUrl || poster?.url || null;
}

export function getRadarrFanart(
  images: RadarrImage[] | undefined | null,
): string | null {
  if (!images?.length) return null;
  const fanart = images.find((i) => i.coverType === "fanart");
  return fanart?.remoteUrl || fanart?.url || null;
}

// Per-instance routing: every function takes an optional `instanceId` that
// scopes the request to a specific Radarr instance. When omitted, the user's
// active Radarr instance is used (legacy single-instance behavior).

// --- Movies ---

export function getMovies(instanceId?: string): Promise<RadarrMovie[]> {
  return serviceRequest<RadarrMovie[]>("radarr", "/movie", { instanceId });
}

export function getMovie(id: number, instanceId?: string): Promise<RadarrMovie> {
  return serviceRequest<RadarrMovie>("radarr", `/movie/${id}`, { instanceId });
}

// --- Collections ---

// Radarr filters /collection by the COLLECTION's TMDB id (the `collection`
// field on a movie resource). The endpoint always returns an array; match on
// tmdbId defensively and fall back to the first element. Returns null (not
// undefined — TanStack Query rejects undefined) when Radarr knows nothing
// about the collection.
export function getCollectionByTmdbId(
  collectionTmdbId: number,
  instanceId?: string,
): Promise<RadarrCollection | null> {
  return serviceRequest<RadarrCollection[]>("radarr", "/collection", {
    params: { tmdbId: collectionTmdbId },
    instanceId,
  }).then(
    (list) => list.find((c) => c.tmdbId === collectionTmdbId) ?? list[0] ?? null,
  );
}

// --- Queue ---

// `includeUnknownMovieItems` matters for the queue-issues banner (#285): a
// grab whose movie was deleted from the library is exactly the kind that gets
// stuck, and Radarr hides those by default. The page size is generous for a
// related reason: the effective default sort is `timeleft` *descending* (the
// controller's ascending default only applies to SortDirection.Default, and an
// omitted direction deserializes to Descending), and TimeleftComparer ranks a
// missing timeleft highest — so blocked and pending items crowd the front of
// page 1 and a small page clips the live downloads off the back. Callers must
// go through lib/arr-queue-query, which owns the shared cache entry's args.
export function getQueue(
  page = 1,
  pageSize = 100,
  includeMovie = true,
  instanceId?: string,
): Promise<RadarrQueue> {
  return serviceRequest<RadarrQueue>("radarr", "/queue", {
    params: { page, pageSize, includeMovie, includeUnknownMovieItems: true },
    instanceId,
  });
}

/**
 * Removes a queue item. See ArrQueueRemoveOptions for what the flags do; the
 * defaults match Radarr's own (`removeFromClient=true`, no blocklist).
 */
export function removeFromQueue(
  queueId: number,
  opts: ArrQueueRemoveOptions = {},
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("radarr", `/queue/${queueId}`, {
    method: "DELETE",
    params: {
      removeFromClient: opts.removeFromClient ?? true,
      blocklist: opts.blocklist ?? false,
      skipRedownload: opts.skipRedownload ?? false,
    },
    instanceId,
  });
}

// --- Manual import (#325, #306) ---

/**
 * The import candidates Radarr matched for a completed download — the same
 * list its own Manual Import screen shows. `filterExistingFiles: false` so
 * nothing the scan found is hidden, including files it could not map.
 */
export function getManualImportCandidates(
  downloadId: string,
  instanceId?: string,
): Promise<RadarrManualImportItem[]> {
  return serviceRequest<RadarrManualImportItem[]>("radarr", "/manualimport", {
    params: { downloadId, filterExistingFiles: false },
    instanceId,
  });
}

/**
 * The import candidates in any folder on the Radarr host (#470), for files
 * copied there by hand. `filterExistingFiles: true` only drops files already
 * recorded for the matched movie (MediaFileService.FilterExistingFiles compares
 * against its movie files' paths), so a new file in a movie's own folder still
 * shows, and after a copy import from a drop folder the same files are listed
 * again on the next scan.
 *
 * Never add `movieId` here: with a movieId and no downloadId the controller
 * returns that movie's EXISTING files and ignores `folder` entirely
 * (ManualImportController.GetMediaFiles). The scan walks the folder and parses
 * every file, so it gets the interactive-search timeout and the caller's abort
 * signal.
 */
export function getFolderImportCandidates(
  folder: string,
  instanceId?: string,
  signal?: AbortSignal,
): Promise<RadarrManualImportItem[]> {
  return serviceRequest<RadarrManualImportItem[]>("radarr", "/manualimport", {
    params: { folder, filterExistingFiles: true },
    timeout: INTERACTIVE_SEARCH_TIMEOUT,
    instanceId,
    signal,
  });
}

/**
 * Every quality this instance knows. The manual-import screen offers these
 * when Radarr parsed no quality off the file name, which is exactly the case
 * where the release is named in a way it can't read (#306).
 */
export function getQualityDefinitions(
  instanceId?: string,
): Promise<ArrQualityDefinition[]> {
  return serviceRequest<ArrQualityDefinition[]>("radarr", "/qualitydefinition", {
    instanceId,
  });
}

/**
 * Issues the ManualImport command for already-built file payloads. The command
 * imports regardless of rejections, which is what makes it a *force*.
 * `importMode: "auto"` (the default) matches Radarr's own download import:
 * copy vs. hardlink/move follows the download client. A folder import must
 * pass "move" or "copy" instead, see resolveImportMode in lib/manual-import.ts.
 */
export function runManualImport(
  files: RadarrManualImportFile[],
  instanceId?: string,
  importMode: ArrImportMode = "auto",
): Promise<void> {
  return serviceRequest<void>("radarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "ManualImport", files, importMode }),
    instanceId,
  });
}

/**
 * Imports a completed download Radarr refused to import ("Import blocked",
 * typically a grab-anyway release that isn't a quality upgrade), replacing the
 * existing movie file. The one-tap path: it sends only what Radarr already
 * matched by itself. A release whose name Radarr can't parse resolves to no
 * movie at all, so this rejects instead of silently importing nothing — that
 * case needs the manual-import screen, where the mapping is chosen by hand.
 */
export async function forceImportQueueItem(
  downloadId: string,
  instanceId?: string,
): Promise<void> {
  const candidates = toRadarrCandidates(
    await getManualImportCandidates(downloadId, instanceId),
  );
  const rows = autoRows("radarr", candidates);
  if (rows.length === 0) {
    throw new Error(
      "Radarr couldn't match this download to a movie. Use Manual import to map the files yourself.",
    );
  }
  return runManualImport(radarrImportFiles(rows, downloadId), instanceId);
}

// --- History ---

export function getHistory(
  page = 1,
  pageSize = 50,
  instanceId?: string,
): Promise<RadarrHistory> {
  return serviceRequest<RadarrHistory>("radarr", "/history", {
    params: {
      page,
      pageSize,
      sortKey: "date",
      sortDirection: "descending",
      includeMovie: true,
    },
    instanceId,
  });
}

// Per-movie history: grabs, imports, deletions for a single movie. Unlike the
// global /history above this endpoint returns a plain array (not paged) and is
// sorted date-descending by the server. includeMovie:false keeps the payload
// lean since the caller already has the movie.
export function getMovieHistory(
  movieId: number,
  instanceId?: string,
): Promise<RadarrHistoryRecord[]> {
  return serviceRequest<RadarrHistoryRecord[]>("radarr", "/history/movie", {
    params: { movieId, includeMovie: false },
    instanceId,
  });
}

// --- Wanted / Missing ---

export function getWantedMissing(
  page = 1,
  pageSize = 1,
  instanceId?: string,
): Promise<RadarrWantedMissing> {
  return serviceRequest<RadarrWantedMissing>("radarr", "/wanted/missing", {
    params: { page, pageSize, sortKey: "movieMetadata.sortTitle", sortDirection: "ascending" },
    instanceId,
  });
}

// Walks every page of the wanted/missing list. Fetches page 1 to learn the
// total, then pulls the remaining pages in parallel and concatenates them so
// the Wanted view, Still Pending card, and Radarr Queue Missing badge see the
// complete list (issues #156, #581).
export async function getAllWantedMissing(
  instanceId?: string,
): Promise<RadarrWantedMissing> {
  const pageSize = 100;
  const first = await getWantedMissing(1, pageSize, instanceId);
  const totalPages = Math.max(1, Math.ceil(first.totalRecords / pageSize));
  if (totalPages <= 1) return first;
  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      getWantedMissing(i + 2, pageSize, instanceId),
    ),
  );
  const records = rest.reduce(
    (acc, page) => acc.concat(page.records),
    [...first.records],
  );
  return { ...first, pageSize: records.length, records };
}

// --- Search ---

export function searchMovies(
  term: string,
  instanceId?: string,
): Promise<RadarrSearchResult[]> {
  return serviceRequest<RadarrSearchResult[]>("radarr", "/movie/lookup", {
    params: { term },
    instanceId,
  });
}

// --- Add Movie ---

export type RadarrMinimumAvailability =
  | "announced"
  | "inCinemas"
  | "released";

export type RadarrMonitorOption =
  | "movieOnly"
  | "movieAndCollection"
  | "none";

export function addMovie(
  movie: {
    tmdbId: number;
    title: string;
    qualityProfileId: number;
    rootFolderPath: string;
    monitored?: boolean;
    searchForMovie?: boolean;
    minimumAvailability?: RadarrMinimumAvailability;
    monitor?: RadarrMonitorOption;
    tags?: number[];
  },
  instanceId?: string,
): Promise<RadarrMovie> {
  return serviceRequest<RadarrMovie>("radarr", "/movie", {
    method: "POST",
    body: JSON.stringify({
      tmdbId: movie.tmdbId,
      title: movie.title,
      qualityProfileId: movie.qualityProfileId,
      rootFolderPath: movie.rootFolderPath,
      monitored: movie.monitored ?? true,
      minimumAvailability: movie.minimumAvailability ?? "released",
      tags: movie.tags ?? [],
      addOptions: {
        searchForMovie: movie.searchForMovie ?? true,
        monitor: movie.monitor ?? "movieOnly",
      },
    }),
    instanceId,
  });
}

// --- Delete Movie ---

// Radarr spells the exclusion param `addImportExclusion` (MovieController
// `DeleteMovie(int id, bool deleteFiles, bool addImportExclusion)`), unlike
// Sonarr and Lidarr's `addImportListExclusion`. See ArrDeleteOptions.
export function deleteMovie(
  id: number,
  opts: ArrDeleteOptions = {},
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("radarr", `/movie/${id}`, {
    method: "DELETE",
    params: {
      deleteFiles: opts.deleteFiles ?? false,
      addImportExclusion: opts.addExclusion ?? false,
    },
    instanceId,
  });
}

// --- Search Command ---

export function searchForMovie(movieId: number, instanceId?: string): Promise<void> {
  return serviceRequest<void>("radarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "MoviesSearch", movieIds: [movieId] }),
    instanceId,
  });
}

// Rescans the movie's folder on disk (#470): drops records of files that are
// gone and imports new video files found in it, in place. Deliberately not
// RefreshMovie (Radarr's "Refresh & Scan" button): that refreshes TMDB
// metadata first and then skips the scan when the instance's "Rescan Movie
// Folder after Refresh" is set to Never. RescanMovie scans unconditionally.
export function rescanMovie(movieId: number, instanceId?: string): Promise<void> {
  return serviceRequest<void>("radarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "RescanMovie", movieId }),
    instanceId,
  });
}

// Searches every monitored missing movie. With no FilterKey/FilterValue the
// MissingMoviesSearch command defaults to all monitored missing movies — the
// equivalent of Radarr's Wanted › Missing › "Search All" button (mirrors
// Sonarr's searchAllMissingEpisodes).
export function searchAllMissingMovies(instanceId?: string): Promise<void> {
  return serviceRequest<void>("radarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "MissingMoviesSearch" }),
    instanceId,
  });
}

// --- Interactive Release Search & Grab ---

export function getReleasesForMovie(
  movieId: number,
  instanceId?: string,
  signal?: AbortSignal,
): Promise<RadarrRelease[]> {
  return serviceRequest<RadarrRelease[]>("radarr", "/release", {
    params: { movieId },
    timeout: INTERACTIVE_SEARCH_TIMEOUT,
    instanceId,
    signal,
  });
}

export function grabRadarrRelease(
  guid: string,
  indexerId: number,
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("radarr", "/release", {
    method: "POST",
    body: JSON.stringify({ guid, indexerId }),
    instanceId,
  });
}

// --- Toggle Monitored (via bulk editor endpoint) ---

export function toggleMovieMonitored(
  movieId: number,
  monitored: boolean,
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("radarr", "/movie/editor", {
    method: "PUT",
    body: JSON.stringify({ movieIds: [movieId], monitored }),
    instanceId,
  });
}

// --- Change Root Folder (via bulk editor endpoint) ---
//
// The single PUT /movie/{id}?moveFiles=true does NOT work for a root-folder
// change: it derives the move destination from the body's stale `path` (so
// source == destination, no move) and the single-movie save overload never
// recomputes `path` from the new `rootFolderPath` — leaving an inconsistent
// record that "reverts" to the old location on the next GET (issue #83). The
// editor endpoint derives the destination from `rootFolderPath` server-side and
// rewrites `path` consistently. Send ONLY the id + rootFolderPath + moveFiles —
// never echo back the old `path`. moveFiles:false still changes the root (Path
// rebuilt under the new root, files left in place); moveFiles:true also moves.
export function changeMovieRootFolder(
  movieId: number,
  rootFolderPath: string,
  moveFiles: boolean,
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("radarr", "/movie/editor", {
    method: "PUT",
    body: JSON.stringify({ movieIds: [movieId], rootFolderPath, moveFiles }),
    instanceId,
  });
}

// --- Update Movie (full PUT) ---
//
// Radarr expects the entire movie resource on PUT. Our `RadarrMovie` type is a
// subset of the API response, but because we always pass the cached GET result
// through (spread + override), every runtime field is preserved.
export function updateMovie(
  movie: RadarrMovie,
  instanceId?: string,
  options?: { moveFiles?: boolean },
): Promise<RadarrMovie> {
  const query = options?.moveFiles ? "?moveFiles=true" : "";
  return serviceRequest<RadarrMovie>("radarr", `/movie/${movie.id}${query}`, {
    method: "PUT",
    body: JSON.stringify(movie),
    instanceId,
  });
}

// --- Calendar ---

export function getCalendar(
  startDate: string,
  endDate: string,
  options: { unmonitored?: boolean } = {},
  instanceId?: string,
): Promise<RadarrMovie[]> {
  return serviceRequest<RadarrMovie[]>("radarr", "/calendar", {
    params: {
      start: startDate,
      end: endDate,
      unmonitored: options.unmonitored ?? false,
    },
    instanceId,
  });
}

// --- Quality Profiles ---

export interface RadarrQualityProfile {
  id: number;
  name: string;
}

export function getQualityProfiles(
  instanceId?: string,
): Promise<RadarrQualityProfile[]> {
  return serviceRequest<RadarrQualityProfile[]>("radarr", "/qualityprofile", {
    instanceId,
  });
}

// --- Root Folders ---

export interface RadarrRootFolder {
  id: number;
  path: string;
  freeSpace: number;
}

export function getRootFolders(instanceId?: string): Promise<RadarrRootFolder[]> {
  return serviceRequest<RadarrRootFolder[]>("radarr", "/rootfolder", { instanceId });
}

// Tags live in services/arr-tags.ts — Radarr, Sonarr and Lidarr all
// serve an identical { id, label } list at /tag, so one fetcher covers all three.
