import { Platform } from "react-native";
import { buildUrl, resolveReachableUrl } from "@/lib/http-client";
import { useConfigStore } from "@/store/config-store";
import { SERVICE_DEFAULTS } from "@/lib/constants";
import { getDemoResponse } from "@/lib/demo-data";
import { QB_ADD_REFUSED_MESSAGE } from "@/lib/download-client-error";
import { registerSessionReset } from "@/lib/session-registry";
import { createCookieSessionCache, NATIVE_JAR_SENTINEL } from "@/lib/cookie-session-cache";
import {
  advanceLifetimeBase,
  makeLifetimeBase,
  needsFullAnswer,
  type LifetimeBase,
} from "@/lib/qbit-lifetime-totals";
import { deleteKey, getJSON, setJSON } from "@/store/storage";
import type {
  QBTransferInfo,
  QBServerState,
  QBTorrent,
  QBTorrentFile,
  QBTorrentTracker,
  QBSpeedPreferences,
} from "@/lib/types";

// One session per qBittorrent instance UUID, so two simultaneously-configured
// qBits keep separate session state. See lib/cookie-session-cache.ts.
const cookies = createCookieSessionCache();
// A restore may reuse this id with other settings.
registerSessionReset(cookies.clearIfUsed);

// fetch has no time limit of its own, so a request a busy qBittorrent never
// finishes would hold its connection, and the poll behind it, forever.
// Reads only: a delete or an upload may rightly take long, and aborting it
// wouldn't undo it.
const READ_TIMEOUT_MS = 30_000;
// The whole torrent list (and a big torrent's file list): thousands of torrents
// over a slow remote link can rightly take longer than 30s, and cutting them off
// would mean the list never loads.
const LIST_TIMEOUT_MS = 120_000;
// Logins and the health check.
const PROBE_TIMEOUT_MS = 15_000;

/** `read` takes what it needs from the answer, body included, within the limit. */
async function fetchWithin<T>(
  ms: number,
  url: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await read(await fetch(url, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

// Resolve which qBittorrent instance to talk to. The hooks layer (step 3) will
// thread instanceId explicitly; until then, callers default to the active
// qBittorrent picked by the user (or the first instance if none is active).
function resolveQbInstanceId(instanceId?: string): string {
  if (instanceId) return instanceId;
  const id = useConfigStore.getState().getActiveInstanceId("qbittorrent");
  if (!id) throw new Error("No qBittorrent instance configured");
  return id;
}

/**
 * Open a qBittorrent cookie session using username/password.
 */
export async function qbLogin(instanceId?: string): Promise<boolean> {
  const id = resolveQbInstanceId(instanceId);
  // Bound before the settings are read: a clear in between discards this
  // login.
  const session = cookies.session(id);
  const store = useConfigStore.getState();
  const secrets = store.instanceSecrets[id] ?? {};
  const baseUrl = resolveReachableUrl("qbittorrent", id);
  const apiBase = SERVICE_DEFAULTS.qbittorrent.apiBasePath;

  // Custom headers first so the reverse proxy lets /auth/login through; then
  // the form Content-Type wins. We deliberately ignore a user-supplied
  // `Cookie` so the platform jar can populate SID on the response.
  const headers = new Headers();
  const customHeaders = store.getMergedHeaders("qbittorrent", id);
  for (const [k, v] of Object.entries(customHeaders)) {
    if (k.toLowerCase() === "cookie") continue;
    headers.set(k, v);
  }
  headers.set("Content-Type", "application/x-www-form-urlencoded");

  const url = buildUrl(baseUrl, apiBase, "/auth/login");
  // qBittorrent 5.2.0+ replies 204 No Content (empty body) on a successful
  // login — changelog "WEBAPI: Send 204 when WebAPI response contains no
  // data". Older builds reply 200 with body "Ok."; a rejected login replies
  // 200 with "Fails.". Treat 204 as success and only validate the body on a
  // 200 so newer servers stop being misread as auth failures.
  const isLoggedIn = async (response: Response) =>
    response.ok && (response.status === 204 || (await response.text()).trim() === "Ok.");

  const login = await cookies.login(id, session, url, () =>
    fetchWithin(
      PROBE_TIMEOUT_MS,
      url,
      {
        method: "POST",
        headers,
        body: `username=${encodeURIComponent(secrets.username ?? "")}&password=${encodeURIComponent(secrets.password ?? "")}`,
      },
      async (response) => ({ ok: await isLoggedIn(response), headers: response.headers }),
    ),
  );
  if (!login.ok) return false;

  // Try to extract the SID so we can attach it as a Cookie header. If we
  // can't read Set-Cookie (iOS always strips it; Android usually does because
  // OkHttp's CookieJar consumes it), the platform jar still has the cookie
  // and will auto-attach it on subsequent requests — record a sentinel so
  // ensureAuth() knows we've authenticated.
  if (Platform.OS !== "ios") {
    const setCookieHeader = login.headers.get("set-cookie");
    const match = setCookieHeader?.match(/SID=([^;]+)/);
    if (match?.[1]) return cookies.storeCookie(id, session, match[1]);
  }
  return cookies.storeCookie(id, session, NATIVE_JAR_SENTINEL);
}

/**
 * Ensure we have an active session before making requests.
 * Deduplicates concurrent login attempts.
 */
async function ensureAuth(instanceId: string): Promise<void> {
  if (await cookies.getCookie(instanceId)) return;
  const entry = cookies.session(instanceId);
  if (entry.loginPromise) {
    // Waiters must propagate the leader's outcome — otherwise a failed login
    // returns void to the waiter, which then sends an unauth'd request and
    // surfaces an opaque 403 (or worse, silently recovers via the retry path
    // while the *leader* shows "auth failed" — see #87).
    const ok = await entry.loginPromise;
    if (!ok) throw new Error("qBittorrent authentication failed");
    return;
  }
  // Single retry with brief backoff: qBittorrent 5.x can transiently return a
  // non-Ok login response under concurrent first-time auth (e.g. cold boot
  // race when several widgets mount at once). qBT's default anti-bruteforce
  // is 5 failed auths/min, so one retry is well under the threshold.
  const p = (async (): Promise<boolean> => {
    if (await qbLogin(instanceId)) return true;
    await new Promise((r) => setTimeout(r, 200));
    return qbLogin(instanceId);
  })();
  entry.loginPromise = p;
  try {
    const ok = await p;
    if (!ok) throw new Error("qBittorrent authentication failed");
  } finally {
    entry.loginPromise = null;
  }
}

// Carries the HTTP status alongside the message so callers can branch on it
// (e.g. 409 from /torrents/add) without parsing the string. The message text is
// unchanged for callers that match on it.
export class QbHttpError extends Error {
  constructor(public status: number) {
    super(`qBittorrent request failed: ${status}`);
    this.name = "QbHttpError";
  }
}

async function parseQbResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type");
  if (contentType?.includes("application/json")) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
}

function applyCookie(headers: Headers, cookie: string | null): void {
  headers.delete("Cookie");
  if (cookie && cookie !== NATIVE_JAR_SENTINEL) {
    headers.set("Cookie", `SID=${cookie}`);
  }
}

async function qbRequest<T>(
  path: string,
  options?: RequestInit,
  instanceId?: string,
  readTimeout = READ_TIMEOUT_MS,
): Promise<T> {
  const id = resolveQbInstanceId(instanceId);
  // Bound before the settings are read, like the login.
  const session = cookies.session(id);
  const store = useConfigStore.getState();

  if (store.demoMode) {
    await new Promise((r) => setTimeout(r, 80 + Math.random() * 120));
    return (getDemoResponse("qbittorrent", path) ?? undefined) as T;
  }

  const inst = store.getInstance("qbittorrent", id);
  if (!inst?.enabled) {
    throw new Error("qBittorrent is not enabled");
  }
  const baseUrl = resolveReachableUrl("qbittorrent", id);
  if (!baseUrl) throw new Error("No URL configured for qBittorrent");
  const apiBase = SERVICE_DEFAULTS.qbittorrent.apiBasePath;
  const apiKey = store.instanceSecrets[id]?.apiKey?.trim();

  const headers = new Headers(options?.headers);

  // Apply custom headers FIRST. We skip `Cookie` so the user can't accidentally
  // clobber the SID; applyCookie() then sets/replaces the Cookie header itself.
  const customHeaders = store.getMergedHeaders("qbittorrent", id);
  for (const [k, v] of Object.entries(customHeaders)) {
    if (k.toLowerCase() === "cookie") continue;
    headers.set(k, v);
  }

  if (apiKey) {
    headers.delete("Cookie");
    headers.set("Authorization", `Bearer ${apiKey}`);
  } else {
    await ensureAuth(id);
    applyCookie(headers, await cookies.cookieForRequest(id, session));
  }

  const send = () => {
    const url = buildUrl(baseUrl, apiBase, path);
    const init: RequestInit = {
      ...options,
      headers,
      ...(apiKey ? { credentials: "omit" } : {}),
    };
    const read = async (response: Response) => ({
      status: response.status,
      ok: response.ok,
      body: response.ok ? await parseQbResponse<T>(response) : undefined,
    });
    return (options?.method ?? "GET") === "GET"
      ? fetchWithin(readTimeout, url, init, read)
      : fetch(url, init).then(read);
  };

  let answer = await send();

  // Re-authenticate if session expired
  if (!apiKey && answer.status === 403) {
    await cookies.dropCookie(id, session);
    await ensureAuth(id);
    applyCookie(headers, await cookies.cookieForRequest(id, session));
    answer = await send();
  }

  if (!answer.ok) throw new QbHttpError(answer.status);
  return answer.body as T;
}

/**
 * Clear the stored qBittorrent session cookie. Call on sign-out or after the
 * user changes their qBittorrent password so we don't try to reuse a
 * now-invalid session. With no `instanceId`, clears every cached instance —
 * useful when the user has just rotated credentials and wants a clean slate.
 */
export async function qbClearSession(instanceId?: string): Promise<void> {
  if (instanceId) {
    forgetLifetime(instanceId);
    await cookies.clear(instanceId);
    return;
  }
  // Clear every known instance's cache + storage.
  const store = useConfigStore.getState();
  const ids = (store.serviceInstances.qbittorrent ?? []).map((i) => i.id);
  // Include any sessions we might have for instances not currently in the
  // store (e.g. after a deletion that didn't clean up).
  ids.push(...cookies.ids());
  for (const id of new Set(ids)) {
    forgetLifetime(id);
    await cookies.clear(id);
  }
}

/**
 * Health-probe variant used by the polling health hook. Unlike the form-driven
 * Test Connection flow with a password, this reuses the cached SID via
 * qbRequest so the probe doesn't:
 *   • create parallel sessions that race against the app's own qbLogin cookie
 *   • count against qBittorrent's brute-force lockout (5 failed logins / min)
 *     when a transient network blip flips one probe into a "Fails." response
 * If the cached session is missing or expired, qbRequest's 403 recovery does
 * exactly one re-login — same as a real API call — so a genuinely-broken
 * credential still surfaces as auth_failed. API keys are validated directly
 * against /app/version without opening a session.
 */
export async function qbHealthCheck(
  instanceId: string,
): Promise<"ok" | "auth_failed" | "offline"> {
  try {
    const version = await qbRequest<string>("/app/version", undefined, instanceId, PROBE_TIMEOUT_MS);
    if (typeof version === "string" && version.length > 0) return "ok";
    return "offline";
  } catch (err) {
    if (
      (err instanceof QbHttpError && (err.status === 401 || err.status === 403)) ||
      (err instanceof Error && err.message === "qBittorrent authentication failed")
    ) {
      return "auth_failed";
    }
    return "offline";
  }
}

// --- Transfer Info ---

export function getTransferInfo(instanceId?: string): Promise<QBTransferInfo> {
  return qbRequest<QBTransferInfo>("/transfer/info", undefined, instanceId);
}

// --- Lifetime totals (see lib/qbit-lifetime-totals.ts) ---

const FULL_ANSWER_TIMEOUT_MS = 60_000;
// After a failed attempt: the request is heavy, and a qBittorrent that just
// failed it is likely struggling.
const FULL_ANSWER_RETRY_MS = 10 * 60 * 1000;

// Often enough to notice a restart that happened while the app was closed.
const LIFETIME_SAVE_MS = 60_000;

interface Lifetime {
  base: LifetimeBase | null;
  // When `base` was last stored.
  savedAt: number;
  // When the full answer in flight, or the last failed one, was asked for.
  askedAt: number;
  // Number of the newest request that `base` takes into account.
  request: number;
}

const lifetimeKey = (id: string) => `qbittorrent.lifetime.${id}`;
const lifetimes = new Map<string, Lifetime>();
let requests = 0;

function lifetimeOf(id: string): Lifetime {
  let lifetime = lifetimes.get(id);
  if (!lifetime) {
    const base = getJSON<LifetimeBase>(lifetimeKey(id)) ?? null;
    lifetime = { base, savedAt: 0, askedAt: 0, request: 0 };
    lifetimes.set(id, lifetime);
  }
  return lifetime;
}

function forgetLifetime(id: string): void {
  lifetimes.delete(id);
  deleteKey(lifetimeKey(id));
}
// The id may now stand for another server.
registerSessionReset(forgetLifetime);

async function fetchLifetimeBase(id: string, lifetime: Lifetime): Promise<void> {
  lifetime.askedAt = Date.now();
  try {
    const { server_state: state } = await qbRequest<{
      server_state: { [K in keyof QBServerState]: NonNullable<QBServerState[K]> };
    }>("/sync/maindata?rid=0", undefined, id, FULL_ANSWER_TIMEOUT_MS);
    // Forgotten meanwhile: the answer may be from the previous server.
    if (lifetimes.get(id) !== lifetime) return;
    const now = Date.now();
    const base = makeLifetimeBase(state, now);
    Object.assign(lifetime, { base, savedAt: now, askedAt: 0, request: ++requests });
    setJSON(lifetimeKey(id), base);
  } catch {
    // Speeds keep working without it; tried again after FULL_ANSWER_RETRY_MS.
  }
}

/**
 * Speeds and session counters, plus the lifetime totals when `withLifetime`.
 * Those are null until the first full answer is in, which is fetched in the
 * background so the speeds never wait for it.
 */
export async function getServerState(
  instanceId?: string,
  withLifetime = true,
): Promise<QBServerState> {
  const id = resolveQbInstanceId(instanceId);
  // Demo data is instant, and must not leave a stored base behind.
  if (useConfigStore.getState().demoMode) {
    return (await qbRequest<{ server_state: QBServerState }>("/sync/maindata", undefined, id))
      .server_state;
  }
  const request = ++requests;
  const info = await getTransferInfo(id);
  // An auth proxy's login page arrives as a string (#239).
  if (typeof info?.dl_info_data !== "number") {
    throw new Error("Unexpected answer from qBittorrent");
  }
  const state: QBServerState = { ...info, alltime_dl: null, alltime_ul: null };
  if (!withLifetime) return state;

  const lifetime = lifetimeOf(id);
  const now = Date.now();
  // An answer overtaken by a newer one has lower counters, which would look
  // like a restart.
  if (lifetime.base && request > lifetime.request) {
    lifetime.base = advanceLifetimeBase(lifetime.base, info);
    lifetime.request = request;
    if (Math.abs(now - lifetime.savedAt) > LIFETIME_SAVE_MS) {
      lifetime.savedAt = now;
      setJSON(lifetimeKey(id), lifetime.base);
    }
  }
  if (lifetime.base) {
    state.alltime_dl = lifetime.base.dl + info.dl_info_data;
    state.alltime_ul = lifetime.base.ul + info.up_info_data;
  }
  if (
    needsFullAnswer(lifetime.base, now) &&
    Math.abs(now - lifetime.askedAt) > FULL_ANSWER_RETRY_MS
  ) {
    void fetchLifetimeBase(id, lifetime);
  }
  return state;
}

// --- Torrents ---

// Mirrors the query params accepted by `GET /api/v2/torrents/info`. `sort` is
// any field name from `QBTorrent` (e.g. "progress", "added_on", "dlspeed").
// `hashes` are joined with `|` per the qBT 5.0 API.
export type QBTorrentFilter =
  | "all"
  | "downloading"
  | "seeding"
  | "completed"
  | "paused"
  | "active"
  | "inactive"
  | "stalled"
  | "errored";

export interface GetTorrentsOptions {
  filter?: QBTorrentFilter;
  category?: string;
  tag?: string;
  sort?: keyof QBTorrent;
  reverse?: boolean;
  limit?: number;
  offset?: number;
  hashes?: string[];
}

export function getTorrents(
  options: GetTorrentsOptions = {},
  instanceId?: string,
): Promise<QBTorrent[]> {
  const params = new URLSearchParams();
  if (options.filter) params.set("filter", options.filter);
  if (options.category !== undefined) params.set("category", options.category);
  if (options.tag !== undefined) params.set("tag", options.tag);
  if (options.sort) params.set("sort", options.sort);
  if (options.reverse !== undefined) params.set("reverse", String(options.reverse));
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  if (options.hashes && options.hashes.length > 0) {
    params.set("hashes", options.hashes.join("|"));
  }
  const query = params.toString();
  return qbRequest<QBTorrent[]>(
    `/torrents/info${query ? `?${query}` : ""}`,
    undefined,
    instanceId,
    LIST_TIMEOUT_MS,
  );
}

export function getTorrentFiles(
  hash: string,
  instanceId?: string,
): Promise<QBTorrentFile[]> {
  return qbRequest<QBTorrentFile[]>(
    `/torrents/files?hash=${hash}`,
    undefined,
    instanceId,
    LIST_TIMEOUT_MS,
  );
}

export function getTorrentTrackers(
  hash: string,
  instanceId?: string,
): Promise<QBTorrentTracker[]> {
  return qbRequest<QBTorrentTracker[]>(
    `/torrents/trackers?hash=${hash}`,
    undefined,
    instanceId,
  );
}

// /torrents/categories returns an object keyed by category name:
//   { "Movies": { name: "Movies", savePath: "/data/movies" }, ... }
// The filter UI only needs the names, so we return them sorted. An empty/
// unexpected body yields [] so the category filter just doesn't render.
export async function getCategories(instanceId?: string): Promise<string[]> {
  const data = await qbRequest<Record<string, unknown>>(
    "/torrents/categories",
    undefined,
    instanceId,
  );
  if (!data || typeof data !== "object") return [];
  return Object.keys(data).sort((a, b) => a.localeCompare(b));
}

// --- Torrent Actions ---

// qBittorrent 5.0 renamed /torrents/pause → /torrents/stop and
// /torrents/resume → /torrents/start. Try the new path first and fall back
// to the legacy path on 404 so we work against both 4.x and 5.x servers.
async function qbActionWithFallback(
  primary: string,
  legacy: string,
  body: string,
  instanceId?: string,
): Promise<void> {
  try {
    await qbRequest(
      primary,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      instanceId,
    );
  } catch (err) {
    if (err instanceof Error && err.message.endsWith(": 404")) {
      await qbRequest(
        legacy,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        },
        instanceId,
      );
      return;
    }
    throw err;
  }
}

export function pauseTorrents(
  hashes: string[],
  instanceId?: string,
): Promise<void> {
  return qbActionWithFallback(
    "/torrents/stop",
    "/torrents/pause",
    `hashes=${hashes.join("|")}`,
    instanceId,
  );
}

export function resumeTorrents(
  hashes: string[],
  instanceId?: string,
): Promise<void> {
  return qbActionWithFallback(
    "/torrents/start",
    "/torrents/resume",
    `hashes=${hashes.join("|")}`,
    instanceId,
  );
}

// /torrents/reannounce forces an immediate tracker re-announce for the given
// hashes. Returns 200 with no body. Useful to kick a stalled torrent that's
// waiting on its next scheduled announce.
export function reannounceTorrents(
  hashes: string[],
  instanceId?: string,
): Promise<void> {
  return qbRequest(
    "/torrents/reannounce",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `hashes=${hashes.join("|")}`,
    },
    instanceId,
  );
}

export function deleteTorrents(
  hashes: string[],
  deleteFiles = false,
  instanceId?: string,
): Promise<void> {
  return qbRequest(
    "/torrents/delete",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `hashes=${hashes.join("|")}&deleteFiles=${deleteFiles}`,
    },
    instanceId,
  );
}

// Tag applied on add when the instance's `tagAddedTorrents` setting is on, so
// server-side scripts/filters can tell app-added torrents apart (#289).
export const DASHBOARR_TAG = "Dashboarr";

export async function addTorrentMagnet(
  magnetUri: string,
  instanceId?: string,
  category?: string,
  tags?: string[],
): Promise<void> {
  const params = new URLSearchParams({ urls: magnetUri });
  // Both category and tags are auto-created server-side when they don't exist
  // yet (unlike /torrents/setCategory, which 409s on unknown names).
  if (category) params.set("category", category);
  if (tags?.length) params.set("tags", tags.join(","));
  await postTorrentsAdd(
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    },
    instanceId,
  );
}

// Add a local .torrent file. /torrents/add takes the file as a multipart part
// named `torrents` (repeatable; we send one). React Native's fetch uploads a
// { uri, name, type } descriptor as a file part and sets the multipart
// Content-Type (with boundary) itself, so no header is passed here — the
// same shape as SABnzbd's addfile upload. Category/tags ride along as plain
// form fields.
export async function addTorrentFile(
  fileUri: string,
  fileName: string,
  instanceId?: string,
  category?: string,
  tags?: string[],
): Promise<void> {
  const form = new FormData();
  form.append("torrents", {
    uri: fileUri,
    name: fileName,
    type: "application/x-bittorrent",
  } as unknown as Blob);
  if (category) form.append("category", category);
  if (tags?.length) form.append("tags", tags.join(","));
  await postTorrentsAdd({ body: form }, instanceId);
}

// Shared /torrents/add POST + the two ways qBittorrent says "added nothing".
async function postTorrentsAdd(
  init: { headers?: Record<string, string>; body: BodyInit },
  instanceId?: string,
): Promise<void> {
  let result: unknown;
  try {
    result = await qbRequest<unknown>(
      "/torrents/add",
      { method: "POST", ...init },
      instanceId,
    );
  } catch (err) {
    // qBittorrent 5.1+ reports "added nothing" as 409 Conflict with an empty
    // body, which surfaced as a bare "qBittorrent request failed: 409" (#329).
    if (err instanceof QbHttpError && err.status === 409) {
      throw new Error(QB_ADD_REFUSED_MESSAGE);
    }
    // 415 is the documented answer to a file that isn't a valid torrent.
    if (err instanceof QbHttpError && err.status === 415) {
      throw new Error("qBittorrent rejected the file: not a valid .torrent");
    }
    throw err;
  }
  // qBittorrent 5.0 and older report the same thing as 200 with the body
  // "Fails.", which used to resolve as a success and show "Torrent added"
  // while nothing had been queued.
  if (typeof result === "string" && result.trim() === "Fails.") {
    throw new Error(QB_ADD_REFUSED_MESSAGE);
  }
}

// --- Speed Limits ---

// /transfer/setDownloadLimit and /setUploadLimit take bytes/s. 0 = unlimited.
export function setDownloadLimit(
  bytesPerSec: number,
  instanceId?: string,
): Promise<void> {
  return qbRequest(
    "/transfer/setDownloadLimit",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `limit=${Math.max(0, Math.round(bytesPerSec))}`,
    },
    instanceId,
  );
}

export function setUploadLimit(
  bytesPerSec: number,
  instanceId?: string,
): Promise<void> {
  return qbRequest(
    "/transfer/setUploadLimit",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `limit=${Math.max(0, Math.round(bytesPerSec))}`,
    },
    instanceId,
  );
}

// --- Share Limits (per-torrent) ---

// /torrents/setShareLimits. ratioLimit is a float; seedingTimeLimit and
// inactiveSeedingTimeLimit are in minutes. For all three, -2 = use the global
// limit and -1 = no limit. We don't surface the inactive-seeding limit in the
// UI, so we always send -2 to leave the user's global setting untouched.
export function setShareLimits(
  hashes: string[],
  ratioLimit: number,
  seedingTimeLimit: number,
  instanceId?: string,
): Promise<void> {
  const body = new URLSearchParams({
    hashes: hashes.join("|"),
    ratioLimit: String(ratioLimit),
    seedingTimeLimit: String(seedingTimeLimit),
    inactiveSeedingTimeLimit: "-2",
  }).toString();
  return qbRequest(
    "/torrents/setShareLimits",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
    instanceId,
  );
}

// --- Category (per-torrent) ---

// /torrents/setCategory assigns `category` to the given hashes. An empty string
// clears the category (uncategorized). qBittorrent returns 409 only when the
// category name doesn't exist — we only ever pass a name returned by
// getCategories() or "", so that path is never hit.
export function setTorrentCategory(
  hashes: string[],
  category: string,
  instanceId?: string,
): Promise<void> {
  const body = new URLSearchParams({
    hashes: hashes.join("|"),
    category,
  }).toString();
  return qbRequest(
    "/torrents/setCategory",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
    instanceId,
  );
}

// --- Alternative Speed Mode ---

// /transfer/speedLimitsMode returns "0" (off) or "1" (on) as plain text.
export async function getSpeedLimitsMode(instanceId?: string): Promise<boolean> {
  const raw = await qbRequest<string>("/transfer/speedLimitsMode", undefined, instanceId);
  return String(raw).trim() === "1";
}

export function toggleSpeedLimitsMode(instanceId?: string): Promise<void> {
  return qbRequest(
    "/transfer/toggleSpeedLimitsMode",
    { method: "POST" },
    instanceId,
  );
}

// /app/preferences exposes alt_dl_limit / alt_up_limit (and global dl_limit /
// up_limit) in bytes/s. 0 = unlimited. The wiki claims KiB/s but the real API
// returns bytes — verified against a running instance (9216 == "9 KiB/s" in
// the desktop UI).
export async function getSpeedPreferences(
  instanceId?: string,
): Promise<QBSpeedPreferences> {
  const prefs = await qbRequest<Record<string, unknown>>(
    "/app/preferences",
    undefined,
    instanceId,
  );
  const num = (key: string) => {
    const v = prefs[key];
    return typeof v === "number" && v > 0 ? v : 0;
  };
  return {
    dl_limit: num("dl_limit"),
    up_limit: num("up_limit"),
    alt_dl_limit: num("alt_dl_limit"),
    alt_up_limit: num("alt_up_limit"),
  };
}

// Set alt limits via /app/setPreferences. Values are bytes/s; 0 = unlimited.
export function setAltSpeedLimits(
  limits: { dl?: number; up?: number },
  instanceId?: string,
): Promise<void> {
  const sanitized: Record<string, number> = {};
  if (limits.dl !== undefined) {
    sanitized.alt_dl_limit = Math.max(0, Math.round(limits.dl));
  }
  if (limits.up !== undefined) {
    sanitized.alt_up_limit = Math.max(0, Math.round(limits.up));
  }
  return qbRequest(
    "/app/setPreferences",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `json=${encodeURIComponent(JSON.stringify(sanitized))}`,
    },
    instanceId,
  );
}
