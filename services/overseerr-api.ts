import {
  AuthProxyResponseError,
  HttpError,
  ensureSeerrSession,
  seerrFetchMe,
  seerrLogout,
  serviceRequest,
  urlBlock,
} from "@/lib/http-client";
import { useConfigStore } from "@/store/config-store";
import {
  isSeerrSessionRejection,
  readSeerrMe,
  seerrAuthMode,
  seerrUsesSession,
  type SeerrMe,
} from "@/lib/seerr-auth";
import {
  drainSeerrLogins,
  dropSeerrSession,
  invalidateSeerrSession,
  seerrSessionGeneration,
  seerrSessionIds,
  setSeerrSession,
  suspendSeerrLogins,
} from "@/lib/seerr-session";
import { seerrHostOf } from "@/lib/seerr-auth";
import type {
  OverseerrMediaType,
  OverseerrMediaListResponse,
  OverseerrMediaResult,
  OverseerrRequestsResponse,
  OverseerrSearchResponse,
  OverseerrGenreSliderItem,
  OverseerrRequest,
  OverseerrRequestCount,
  OverseerrTrendingResult,
  OverseerrMovieDetails,
  OverseerrTVDetails,
  OverseerrServerInfo,
  OverseerrServerDetails,
  OverseerrUsersResponse,
  OverseerrRelatedVideo,
  DiscoverSlider,
  DiscoverSliderInput,
  DiscoverSliderCreate,
} from "@/lib/types";

export interface OverseerrRequestOptions {
  serverId?: number;
  profileId?: number;
  rootFolder?: string;
  tags?: number[];
  // When true, the request targets the 4K Radarr/Sonarr server. Seerr resolves
  // the default 4K server when serverId is omitted.
  is4k?: boolean;
  // File the request on behalf of another Seerr account (#332). `requestedBy`
  // becomes that user; permitted because the API key authenticates as the admin,
  // who holds both MANAGE_USERS and MANAGE_REQUESTS (an AND check upstream).
  // This is the same field Seerr's own "Request As" dropdown sends, and it is
  // declared in both forks' schemas.
  //
  // Note the split: `requestedBy` and the quota check follow this user, but the
  // approval decision is taken from the CALLER. Since `hasPermission` returns
  // true outright for ADMIN, an admin API key always yields an APPROVED
  // request, whatever the target account's own permissions say — this cannot
  // be used to route requests into someone's pending queue.
  userId?: number;
}

type SeerrRequestOptions = NonNullable<Parameters<typeof serviceRequest>[2]>;

/**
 * Every Seerr call goes through here instead of serviceRequest directly (#332).
 *
 * In API-key mode (and demo mode) this IS serviceRequest. In a sign-in mode it
 * establishes the session first, then retries exactly once when Seerr rejects
 * the request as unauthenticated. The shape is services/navidrome-api.ts's
 * `native()` wrapper with one extra step: Seerr answers 403 both for "no
 * session" and for "no permission", so before re-logging in it asks
 * GET /auth/me whether the session is still alive. A live session means the
 * 403 was a permission denial, which is rethrown as-is (the UI gates those
 * calls on the account's permissions anyway) instead of churning a fresh
 * server-side session for nothing.
 */
function seerrRequest<T>(path: string, options: SeerrRequestOptions = {}): Promise<T> {
  const store = useConfigStore.getState();
  const id = options.instanceId ?? store.getActiveInstanceId("overseerr");
  const inst = id ? store.getInstance("overseerr", id) : undefined;
  if (!id || !inst || store.demoMode || !seerrUsesSession(seerrAuthMode(inst))) {
    return serviceRequest<T>("overseerr", path, options);
  }
  return sessionRequest<T>(id, path, options);
}

async function sessionRequest<T>(
  id: string,
  path: string,
  options: SeerrRequestOptions,
): Promise<T> {
  // One target URL per attempt, used for the session, the request and the
  // post-mortem alike. Sessions are per host (the jar's scope), and with
  // auto-switch the active URL can change between any two awaits; resolving
  // it once here is what keeps a session established on host A from being
  // followed by a request to host B carrying whatever cookie B has.
  const attempt = async (retried: boolean): Promise<T> => {
    const store = useConfigStore.getState();
    const baseUrl = store.getActiveUrl("overseerr", id);
    if (!baseUrl) throw new Error("No URL configured for overseerr");
    const host = seerrHostOf(baseUrl);
    // Captured before the attempt: if the session dies underneath us, exactly
    // one caller's generation matches and triggers the re-login.
    const generation = seerrSessionGeneration(id, host);
    try {
      await ensureSeerrSession(id, baseUrl);
      return await serviceRequest<T>("overseerr", path, { ...options, instanceId: id, baseUrl });
    } catch (err) {
      if (
        retried ||
        !(err instanceof HttpError) ||
        err instanceof AuthProxyResponseError ||
        !isSeerrSessionRejection(err.status)
      ) {
        throw err;
      }
      const live = await seerrFetchMe(baseUrl, store.getMergedHeaders("overseerr", id)).catch(
        () => null,
      );
      if (live) {
        setSeerrSession(id, host, live);
        // A live session proves the rejection was a permission denial ONLY if
        // it is the same session this request used. If another caller already
        // replaced the dead one (generation advanced), this rejection was the
        // old session's and the request deserves its retry.
        if (seerrSessionGeneration(id, host) !== generation) return attempt(true);
        throw err;
      }
      invalidateSeerrSession(id, host, generation);
      return attempt(true);
    }
  };
  return attempt(false);
}

/**
 * The account this instance acts as. In a sign-in mode that is the signed-in
 * user; in API-key mode it is whoever the key belongs to (the admin). Either
 * way the payload's `permissions` bitfield is what lib/seerr-permissions.ts
 * turns into UI capabilities.
 *
 * Always a live GET /auth/me, in every mode. In a sign-in mode the session
 * wrapper establishes the session first (which already returns the account),
 * so the first read costs one extra round-trip; what that buys is that a
 * refetch actually re-reads the account instead of answering from the
 * login-time cache, so a permission the admin grants or revokes reaches the
 * UI on the next refetch rather than the next app launch.
 */
export async function getSeerrMe(instanceId?: string): Promise<SeerrMe> {
  const store = useConfigStore.getState();
  const id = instanceId ?? store.getActiveInstanceId("overseerr");
  if (!id) throw new Error("Service overseerr has no configured instance");
  // Resolved once so the request and the cache entry name the same host.
  const baseUrl = store.demoMode ? undefined : store.getActiveUrl("overseerr", id);
  const me = readSeerrMe(
    await seerrRequest<unknown>("/auth/me", { instanceId: id, ...(baseUrl ? { baseUrl } : {}) }),
  );
  if (!me) throw new Error("Unrecognized /auth/me response from Seerr");
  if (!store.demoMode && baseUrl) setSeerrSession(id, seerrHostOf(baseUrl), me);
  return me;
}

/**
 * Log the instance's session out (best effort) and forget it, so the next
 * request signs in again with whatever credentials are stored by then. Called
 * before a credential save and before instance removal, the piholeClearSession
 * precedent: it resolves the host from the store at call time, so it has to
 * run BEFORE updateInstance rewrites the URL.
 *
 * The logout is unconditional, NOT gated on the in-memory `established`
 * flag or the stored mode: the platform jar keeps the cookie across launches
 * while this cache does not, so after a restart there can be a live session
 * nothing in memory knows about. POST /auth/logout answers 200 with or
 * without a session, so the cost of asking is one cheap call.
 *
 * It runs against EVERY configured URL, not just the active one: the jar
 * scopes cookies per host, so an instance whose local and remote URLs are
 * different hosts holds two independent sessions, and a network switch would
 * otherwise resurface the inactive host's old-account cookie. Except a
 * private address while off the home network: that is the one request the
 * LAN guard exists to stop (and it would only hang for its 5s timeout); the
 * stale mark in step 4 makes the skipped logout safe, because the next login
 * on that host posts credentials instead of trusting the leftover cookie.
 *
 * Ordering is the whole point:
 *  1. drop, then DRAIN: a drop supersedes an in-flight login but cannot cancel
 *     its request, whose Set-Cookie still lands when it answers. Waiting for
 *     it here is what stops an old-credential login from landing AFTER the
 *     logout meant to end it (and after the new account's login).
 *  2. log out of every host.
 *  3. drop and drain once more, for anything that started during 1 and 2.
 *  4. mark every host stale (persisted): until a credential login succeeds on
 *     a host, nothing there trusts the jar. That is the backstop for a logout
 *     the server never received (unreachable host, app killed mid-save,
 *     restart before the change took), because the jar remembers what this
 *     process forgets.
 * The whole span runs behind suspendSeerrLogins, so no NEW login (health
 * poll, a refetch) can start between the drain and the stale mark and escape
 * both.
 */
export async function seerrClearSession(instanceId?: string): Promise<void> {
  const store = useConfigStore.getState();
  const ids = instanceId ? [instanceId] : seerrSessionIds();
  for (const id of ids) {
    const release = suspendSeerrLogins(id);
    try {
      const inst = store.getInstance("overseerr", id);
      const urlsByHost = new Map<string, string>();
      for (const url of [inst?.localUrl ?? "", inst?.remoteUrl ?? ""]) {
        const host = seerrHostOf(url);
        if (host && !urlsByHost.has(host)) urlsByHost.set(host, url);
      }

      dropSeerrSession(id);
      await drainSeerrLogins(id);
      if (!store.demoMode && inst) {
        const headers = store.getMergedHeaders("overseerr", id);
        for (const url of urlsByHost.values()) {
          // Both guards: a LAN host off Wi-Fi and a VPN-only Remote URL with
          // no VPN up (#394) would each hang the logout until the timeout.
          if (urlBlock(url, inst)) continue;
          await seerrLogout(url, headers);
        }
      }
      dropSeerrSession(id);
      await drainSeerrLogins(id);
      if (urlsByHost.size > 0) store.markSeerrHostsStale(id, [...urlsByHost.keys()]);
    } finally {
      release();
    }
  }
}

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

// Per-instance routing: every function takes an optional `instanceId` that
// scopes the request to a specific Seerr instance. When omitted, the user's
// active Seerr is used (legacy single-instance behavior).

// --- Requests ---

// Overseerr's OpenAPI schema rejects unknown query params via
// express-openapi-validator. `sortDirection` isn't declared, so sending it
// 500s the request — the server only ever sorts DESC.
export function getRequests(
  page = 1,
  pageSize = 20,
  filter?: "all" | "approved" | "pending" | "processing" | "available",
  sort: "added" | "modified" = "added",
  instanceId?: string,
): Promise<OverseerrRequestsResponse> {
  return seerrRequest<OverseerrRequestsResponse>("/request", {
    params: {
      take: pageSize,
      skip: (page - 1) * pageSize,
      sort,
      ...(filter && filter !== "all" ? { filter } : {}),
    },
    instanceId,
  });
}

export function getRequestCount(instanceId?: string): Promise<OverseerrRequestCount> {
  return seerrRequest<OverseerrRequestCount>("/request/count", {
    instanceId,
  });
}

// --- Search ---

export function searchMedia(
  query: string,
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>("/search", {
    params: { query, page },
    instanceId,
  });
}

// --- Trending / Discover ---

export function getTrending(
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>("/discover/trending", {
    params: { page },
    instanceId,
  });
}

export function getPopularMovies(
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>("/discover/movies", {
    params: { page },
    instanceId,
  });
}

export function getPopularTV(
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>("/discover/tv", {
    params: { page },
    instanceId,
  });
}

export function getUpcomingMovies(
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>("/discover/movies/upcoming", {
    params: { page },
    instanceId,
  });
}

// Seerr has no /discover/recently-added endpoint (verified against both the
// Overseerr and Jellyseerr route sources) — the web UI's Recently Added slider
// reads GET /media sorted by mediaAddedAt and hydrates each bare Media entity
// (ids + status only) from the movie/tv details endpoints. We do the same and
// shape the result as a search response so the row renders like any other
// slider. Entries whose details fetch fails are dropped rather than failing
// the whole row.
export async function getRecentlyAdded(
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  const media = await seerrRequest<OverseerrMediaListResponse>("/media", {
    params: { filter: "allavailable", take: 20, sort: "mediaAdded" },
    instanceId,
  });
  const hydrated = await Promise.allSettled(
    (media.results ?? []).map(async (entity): Promise<OverseerrMediaResult> => {
      if (entity.mediaType === "movie") {
        const d = await getMovieDetails(entity.tmdbId, instanceId);
        return {
          id: d.id,
          mediaType: "movie",
          title: d.title,
          overview: d.overview ?? "",
          posterPath: d.posterPath,
          backdropPath: d.backdropPath,
          releaseDate: d.releaseDate,
          voteAverage: d.voteAverage ?? 0,
          mediaInfo: d.mediaInfo ?? { status: entity.status, status4k: entity.status4k },
        };
      }
      const d = await getTVDetails(entity.tmdbId, instanceId);
      return {
        id: d.id,
        mediaType: "tv",
        name: d.name,
        overview: d.overview ?? "",
        posterPath: d.posterPath,
        backdropPath: d.backdropPath,
        firstAirDate: d.firstAirDate,
        voteAverage: d.voteAverage ?? 0,
        mediaInfo: d.mediaInfo ?? { status: entity.status, status4k: entity.status4k },
      };
    }),
  );
  const results = hydrated
    .filter(
      (r): r is PromiseFulfilledResult<OverseerrMediaResult> => r.status === "fulfilled",
    )
    .map((r) => r.value);
  return {
    page: 1,
    totalPages: 1,
    totalResults: results.length,
    results,
  };
}

// --- Browse by network / studio / genre ---
// Path-param discover endpoints. Only `page` is sent — Overseerr's
// express-openapi-validator 500s on undeclared query params, so `language` is
// intentionally omitted. Responses carry an extra network/studio/genre object
// alongside `results`, which we ignore (OverseerrSearchResponse reads results).

export function getNetworkContent(
  networkId: number,
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>(`/discover/tv/network/${networkId}`, {
    params: { page },
    instanceId,
  });
}

export function getStudioContent(
  studioId: number,
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>(`/discover/movies/studio/${studioId}`, {
    params: { page },
    instanceId,
  });
}

// Genre ids differ between movie and tv, so the caller picks the media type
// (which also selects the endpoint).
export function getGenreContent(
  mediaType: OverseerrMediaType,
  genreId: number,
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  const path =
    mediaType === "movie"
      ? `/discover/movies/genre/${genreId}`
      : `/discover/tv/genre/${genreId}`;
  return seerrRequest<OverseerrSearchResponse>(path, {
    params: { page },
    instanceId,
  });
}

export function getGenreSlider(
  mediaType: OverseerrMediaType,
  instanceId?: string,
): Promise<OverseerrGenreSliderItem[]> {
  return seerrRequest<OverseerrGenreSliderItem[]>(`/discover/genreslider/${mediaType}`, {
    instanceId,
  });
}

export function getUpcomingTv(
  page = 1,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  return seerrRequest<OverseerrSearchResponse>("/discover/tv/upcoming", {
    params: { page },
    instanceId,
  });
}

// Generic /discover/{movies,tv} query, used to render custom keyword/streaming
// sliders. Genre/studio/network customs reuse the dedicated path-param helpers
// above. CAUTION: Overseerr's express-openapi-validator 500s on undeclared
// query params, so we strip undefined and only send declared ones (verified
// against the spec: genre, keywords, studio, network, watchProviders,
// watchRegion, page).
export interface DiscoverQueryParams {
  page?: number;
  keywords?: number | string;
  watchProviders?: string;
  watchRegion?: string;
}

export function getDiscover(
  mediaType: OverseerrMediaType,
  params: DiscoverQueryParams,
  instanceId?: string,
): Promise<OverseerrSearchResponse> {
  const path = mediaType === "movie" ? "/discover/movies" : "/discover/tv";
  const clean: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") clean[key] = value;
  }
  return seerrRequest<OverseerrSearchResponse>(path, {
    params: clean,
    instanceId,
  });
}

// --- Discover customization (settings/discover sliders) ---
// These hit Seerr's discover-settings API and require an admin API key. The
// app's configured Seerr key is normally an admin key; a non-admin key 403s on
// GET, which the Discover tab handles by falling back to its built-in layout.

export function getDiscoverSliders(instanceId?: string): Promise<DiscoverSlider[]> {
  return seerrRequest<DiscoverSlider[]>("/settings/discover", {
    instanceId,
  });
}

// Bulk reorder/enable/rename. The server sets each slider's `order` from its
// array index, so send the array already in the desired display order.
export function saveDiscoverSliders(
  sliders: DiscoverSliderInput[],
  instanceId?: string,
): Promise<DiscoverSlider[]> {
  return seerrRequest<DiscoverSlider[]>("/settings/discover", {
    method: "POST",
    body: JSON.stringify(sliders),
    instanceId,
  });
}

export function addDiscoverSlider(
  body: DiscoverSliderCreate,
  instanceId?: string,
): Promise<DiscoverSlider> {
  return seerrRequest<DiscoverSlider>("/settings/discover/add", {
    method: "POST",
    body: JSON.stringify(body),
    instanceId,
  });
}

export function updateDiscoverSlider(
  sliderId: number,
  body: DiscoverSliderCreate,
  instanceId?: string,
): Promise<DiscoverSlider> {
  return seerrRequest<DiscoverSlider>(`/settings/discover/${sliderId}`, {
    method: "PUT",
    body: JSON.stringify(body),
    instanceId,
  });
}

export function deleteDiscoverSlider(
  sliderId: number,
  instanceId?: string,
): Promise<void> {
  return seerrRequest<void>(`/settings/discover/${sliderId}`, {
    method: "DELETE",
    instanceId,
  });
}

// Resets all sliders to the built-in defaults. GET per Overseerr's route
// definition; returns 204 (empty body).
export function resetDiscoverSliders(instanceId?: string): Promise<void> {
  return seerrRequest<void>("/settings/discover/reset", {
    instanceId,
  });
}

// --- Request Media ---

export function requestMovie(
  tmdbId: number,
  options?: OverseerrRequestOptions,
  instanceId?: string,
): Promise<OverseerrRequest> {
  return seerrRequest<OverseerrRequest>("/request", {
    method: "POST",
    body: JSON.stringify({
      mediaType: "movie",
      mediaId: tmdbId,
      ...options,
    }),
    instanceId,
  });
}

// Seerr requires `seasons` for TV requests; "all" resolves server-side to every
// non-special season.
export function requestTV(
  tmdbId: number,
  seasons: number[] | "all" = "all",
  options?: OverseerrRequestOptions,
  instanceId?: string,
): Promise<OverseerrRequest> {
  return seerrRequest<OverseerrRequest>("/request", {
    method: "POST",
    body: JSON.stringify({
      mediaType: "tv",
      mediaId: tmdbId,
      seasons,
      ...options,
    }),
    instanceId,
  });
}

// --- Approve / Decline ---

export function approveRequest(
  requestId: number,
  instanceId?: string,
): Promise<OverseerrRequest> {
  return seerrRequest<OverseerrRequest>(`/request/${requestId}/approve`, {
    method: "POST",
    instanceId,
  });
}

export function declineRequest(
  requestId: number,
  instanceId?: string,
): Promise<OverseerrRequest> {
  return seerrRequest<OverseerrRequest>(`/request/${requestId}/decline`, {
    method: "POST",
    instanceId,
  });
}

// Removes just the request record. With MANAGE_REQUESTS any request can be
// deleted; otherwise only pending ones. Leaves the underlying media untouched —
// use deleteMedia() to untrack the media itself.
export function deleteRequest(
  requestId: number,
  instanceId?: string,
): Promise<void> {
  return seerrRequest<void>(`/request/${requestId}`, {
    method: "DELETE",
    instanceId,
  });
}

// --- Users ---

// The accounts on this Seerr, used by the "Request As" picker (#332).
//
// Only `take`, `skip` and `sort` may be sent. Seerr also accepts
// `sortDirection`, `q` and `includeIds`, but Overseerr's schema declares none
// of them, and express-openapi-validator rejects undeclared QUERY params with a
// 500 (the same trap as `sortDirection` on /request above) — so the request has
// to stay inside the intersection of both forks. `displayname` is in both
// enums. Body properties are not affected: those schemas set no
// `additionalProperties: false`, which is why the `tags` we send on /request is
// accepted despite being undeclared.
//
// `take` is NOT optional in practice: omitted, the server defaults the page
// size to 10, so a household with more accounts than that would silently lose
// the rest.
export function getOverseerrUsers(
  take = 100,
  instanceId?: string,
): Promise<OverseerrUsersResponse> {
  return seerrRequest<OverseerrUsersResponse>("/user", {
    params: { take, skip: 0, sort: "displayname" },
    instanceId,
  });
}

// --- Media Details ---

export function getMovieDetails(
  tmdbId: number,
  instanceId?: string,
): Promise<OverseerrMovieDetails> {
  return seerrRequest<OverseerrMovieDetails>(`/movie/${tmdbId}`, {
    instanceId,
  });
}

export function getTVDetails(
  tmdbId: number,
  instanceId?: string,
): Promise<OverseerrTVDetails> {
  return seerrRequest<OverseerrTVDetails>(`/tv/${tmdbId}`, {
    instanceId,
  });
}

// --- Delete Media (resets Overseerr status so it can be re-requested) ---

export function deleteMedia(mediaId: number, instanceId?: string): Promise<void> {
  return seerrRequest<void>(`/media/${mediaId}`, {
    method: "DELETE",
    instanceId,
  });
}

// --- Service discovery (Radarr/Sonarr instances configured in Seerr) ---

export function getOverseerrRadarrServers(
  instanceId?: string,
): Promise<OverseerrServerInfo[]> {
  return seerrRequest<OverseerrServerInfo[]>("/service/radarr", {
    instanceId,
  });
}

export function getOverseerrSonarrServers(
  instanceId?: string,
): Promise<OverseerrServerInfo[]> {
  return seerrRequest<OverseerrServerInfo[]>("/service/sonarr", {
    instanceId,
  });
}

export function getOverseerrRadarrServerDetails(
  id: number,
  instanceId?: string,
): Promise<OverseerrServerDetails> {
  return seerrRequest<OverseerrServerDetails>(`/service/radarr/${id}`, {
    instanceId,
  });
}

export function getOverseerrSonarrServerDetails(
  id: number,
  instanceId?: string,
): Promise<OverseerrServerDetails> {
  return seerrRequest<OverseerrServerDetails>(`/service/sonarr/${id}`, {
    instanceId,
  });
}

// --- Helpers ---

export function getPosterUrl(posterPath: string | undefined | null, size: "w185" | "w342" | "w500" = "w342"): string | null {
  if (!posterPath) return null;
  return `${TMDB_IMAGE_BASE}/${size}${posterPath}`;
}

export function getProfileUrl(profilePath?: string | null, size = "w185"): string | null {
  return profilePath ? `${TMDB_IMAGE_BASE}/${size}${profilePath}` : null;
}

export function getBackdropUrl(backdropPath: string | undefined | null): string | null {
  if (!backdropPath) return null;
  return `${TMDB_IMAGE_BASE}/w780${backdropPath}`;
}

// Pick the best playable trailer from a title's related videos. We can only
// embed YouTube, and prefer an official trailer, then teaser, then any clip.
const TRAILER_TYPE_PRIORITY: OverseerrRelatedVideo["type"][] = [
  "Trailer",
  "Teaser",
  "Clip",
  "Featurette",
  "Behind the Scenes",
];

export function pickTrailer(
  videos: OverseerrRelatedVideo[] | undefined | null,
): OverseerrRelatedVideo | null {
  const youtube = (videos ?? []).filter(
    (v) => v.site === "YouTube" && !!v.key,
  );
  if (youtube.length === 0) return null;
  for (const type of TRAILER_TYPE_PRIORITY) {
    const match = youtube.find((v) => v.type === type);
    if (match) return match;
  }
  return youtube[0];
}
