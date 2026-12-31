import { useConfigStore } from "@/store/config-store";
import { SERVICE_DEFAULTS } from "@/lib/constants";
import {
  SUBSONIC_API_VERSION,
  SUBSONIC_CLIENT,
  isSubsonicAuthError,
  randomSalt,
  readSubsonicEnvelope,
  subsonicErrorMessage,
  subsonicToken,
} from "@/lib/navidrome-normalize";
import type { ServiceId } from "@/lib/constants";
import type { PiholeAuthResponse } from "@/lib/types";
import { buildUrl } from "@/lib/url-builder";
import { readTrueNasOverview, TrueNasAuthError } from "@/lib/truenas-rpc";
import { applyMediaServerAuth } from "@/lib/media-server-config";
import { versionAtLeast } from "@/lib/version-compare";
import { getDemoResponse } from "@/lib/demo-data";
import {
  isPrivateUrl,
  normalizeServiceUrl,
  resolveActiveUrlKind,
  RTORRENT_DEFAULT_RPC_PATH,
} from "@/lib/url-validation";
import { detectVpnActive, isVpnModuleAvailable } from "@/lib/vpn";
// The "an NZBHydra2 error is still HTTP 200" rule lives with the rest of that
// service's wire quirks, so the probe below and services/nzbhydra2-api.ts read
// the same envelope the same way. Pure string/object helpers — no cycle.
import { readHydraJsonError, readHydraXmlError } from "@/lib/nzbhydra2-normalize";
// Same arrangement for Pi-hole: FTL's error envelope is nested, so the probe
// below and services/pihole-api.ts read it identically. Type-only imports in
// pihole-normalize keep it cycle-free.
import { SEATS_EXCEEDED_MESSAGE, readFtlError } from "@/lib/pihole-normalize";
// The probe shares the API module's session cache so the 30s health poll
// re-validates an existing SID instead of minting a new one every cycle. This
// lives in lib/ precisely so http-client need not import services/.
import {
  PIHOLE_SID_HEADER,
  dedupedPiholeLogin,
  getPiholeSid,
  invalidatePiholeSid,
} from "@/lib/pihole-session";
// Seerr's sign-in modes (#332). Same arrangement as Pi-hole: the pure
// request/verdict helpers live in lib/seerr-auth.ts and the session cache the
// probe shares with services/overseerr-api.ts lives in lib/seerr-session.ts.
import {
  SEERR_MISSING_CREDENTIAL_MESSAGE,
  buildSeerrLoginRequest,
  classifySeerrLoginFailure,
  readSeerrMe,
  seerrAuthMode,
  seerrHasCredential,
  seerrHostOf,
  seerrSessionHostConflict,
  seerrUsesSession,
  type SeerrAuthMode,
  type SeerrMe,
} from "@/lib/seerr-auth";
import {
  SeerrLoginSuspendedError,
  dedupedSeerrLogin,
  getSeerrSessionMe,
  invalidateSeerrSession,
  invalidateSeerrSessionsOnHost,
  isSeerrSessionEstablished,
  seerrLoginsSuspended,
  seerrSessionGeneration,
  setSeerrSession,
} from "@/lib/seerr-session";
import { queryClient } from "@/lib/query-client";
import {
  basicAuthHeader,
  digestSessionKey,
  fetchWithDigestRetry,
  listAuthSchemes,
  parseAuthChallenges,
  parseDigestChallenge,
} from "@/lib/http-auth";

export { buildUrl };

const DEFAULT_TIMEOUT = 15000;

/**
 * A private/LAN host (192.168.x, 10.x, mDNS, …) is unreachable once we leave
 * the local network. Issuing the fetch anyway doesn't fail fast — it sits in
 * TCP connect until the abort timeout, and because the health grid awaits the
 * whole probe batch, one such hang freezes every dot red (the Glances/#106
 * report). Short-circuit when we KNOW we're off WiFi.
 *
 * Gated on `isOnLan === false` (confirmed off both WiFi and wired Ethernet,
 * see hooks/use-network.ts), so `null` (cold start, not yet determined) never
 * short-circuits a URL that might be fine. On non-home WiFi
 * we still attempt it — the bounded probe timeout handles that case, and the
 * existing away→remote URL resolution already keeps the LAN URL out of those
 * requests when auto-switch is on.
 *
 * Two things void the "private ⇒ unreachable" premise, both requiring a LIVE
 * tunnel (`vpn`, read from the native module on every check, see `urlBlock`:
 * the store's `isVpnActive` can lag a reconnect by up to its 15s poll, which
 * blocked a VPN-only address right after the tunnel came back and fired a
 * false "Service offline"); without one the guard always stands, so the #106
 * fail-fast is untouched:
 *
 *  1. The user opted to trust the VPN as home (`treatVpnAsHome`): WireGuard/
 *     OpenVPN/Tailscale subnet routes carry the private ranges into the tunnel,
 *     so the LAN URL may be reachable from anywhere (#185).
 *  2. The URL being requested is the instance's **Remote URL** (#356). That
 *     slot is the address the user declared for "when I'm away", so a private
 *     one there is a deliberate statement that it is reachable through their
 *     tunnel — a ZeroTier/WireGuard-assigned 10.x, or a LAN address the tunnel
 *     routes. Blocking it made the health dots red while Test Connection (which
 *     skips this guard) reported the very same URL as connected, and it forced
 *     users onto the global `treatVpnAsHome` opt-in — which then resolves to the
 *     LOCAL URL, the one their tunnel can't reach.
 *
 * A VPN without either condition is NOT trusted to reach the LOCAL URL, so the
 * guard stays up for that slot — otherwise any tunnel (even to a hostile
 * network) would silently make the private local URL "work" off Wi-Fi,
 * contradicting the opt-in. This keeps the local-slot guard aligned with
 * `getActiveUrl`/`evaluateHomeNetwork`, which only treat a VPN as home when
 * `treatVpnAsHome` is on.
 */
function lanUnreachableOffWifi(
  url: string,
  inst: { remoteUrl: string } | undefined,
  vpn: boolean,
): boolean {
  const store = useConfigStore.getState();
  // Demo mode never hits the network (probes return canned data), so don't let
  // the guard short-circuit demo services to offline when testing on cellular.
  if (store.demoMode) return false;
  if (vpn && store.treatVpnAsHome) return false;
  if (vpn && isRemoteSlotUrl(url, inst)) return false;
  return store.isOnLan === false && isPrivateUrl(url);
}

/**
 * Whether `url` is the one `getActiveUrl` took from the instance's Remote URL
 * field. Compared post-`normalizeServiceUrl` because that's what `getActiveUrl`
 * returns; an empty Remote URL never matches.
 */
function isRemoteSlotUrl(url: string, inst?: { remoteUrl: string }): boolean {
  const remote = normalizeServiceUrl(inst?.remoteUrl ?? "");
  return remote !== "" && remote === url;
}

/**
 * Why the guard tripped, appended to both the thrown error and the health-grid
 * message. "(no VPN detected)" was previously printed unconditionally, which
 * read as a lie to the one group most likely to see it — users with a tunnel up
 * whose local URL it can't route (#356). Name the actual setting instead.
 */
function lanGuardReason(vpn: boolean): string {
  return vpn ? "VPN detected, but Treat VPN as home is off" : "no VPN detected";
}

/**
 * The guard's verdict for UI that has to explain a disagreement (#356): the
 * settings "Test" button fires at the URL you typed and deliberately skips the
 * guard, so a URL can answer there while the health probes short-circuit it.
 * Returns null when nothing is being blocked, otherwise the reason to show.
 *
 * `inst` carries the IN-PROGRESS Remote URL from the form, not the saved one,
 * so the remote-slot stand-down is judged against what the user is about to
 * save.
 */
export function lanGuardBlockReason(
  url: string,
  inst?: { remoteUrl: string },
): string | null {
  const vpn = detectVpnActive();
  return lanUnreachableOffWifi(url, inst, vpn) ? lanGuardReason(vpn) : null;
}

/** The instance fields the reachability guards read; a ServiceInstance satisfies it. */
export interface GuardInstance {
  id: string;
  localUrl: string;
  remoteUrl: string;
  useRemote: boolean;
  remoteRequiresVpn?: boolean;
}

/**
 * "Remote URL needs a VPN" (#394): the user declared the Remote URL slot a
 * VPN-side address (Tailscale, WireGuard, ...). With no VPN connected that host
 * provably can't answer, so probing it only burns the connect timeout and
 * paints a verdict identical to a crashed server. Skip it, and let the UI say
 * "Waiting for VPN" instead.
 *
 * Judged on the slot, not the host: the same instance's Local URL is still
 * probed, because under auto-switch it is only ever used on a confirmed home
 * network, where the LAN needs no tunnel. A server with no LAN address puts the
 * tunnel address in the Remote URL with "Always use Remote URL" on, which
 * resolves to that slot everywhere. When both slots hold the same address (a
 * VPN that routes the home LAN, or one tunnel address used everywhere) the URL
 * alone can't say which slot picked it, so the resolver decides exactly as
 * getActiveUrl did: at home under auto-switch that is the Local slot and the
 * LAN is tried directly; with "Always use Remote URL", or away, it is the
 * Remote slot and the requirement applies.
 *
 * `vpn` is the tunnel state read live (detectVpnActive) rather than the
 * store's `isVpnActive`: that flag starts false and can lag a tunnel change
 * by up to the 15s liveness poll, which would block a VPN that is up at cold
 * start, or let a "Service offline" alert through for one that just dropped.
 * The native check is a cheap sync call, and `urlBlock` takes ONE snapshot
 * for both guards so they can never disagree about the same request.
 *
 * Stands down on a binary without the VpnStatus module (an OTA update onto an
 * old build): the check can only ever read false there, so skipping would
 * never probe the instance again. Falling through to the probe is exactly the
 * pre-#394 behavior.
 */
function remoteVpnDown(
  url: string,
  inst: GuardInstance | undefined,
  vpn: boolean,
): boolean {
  const store = useConfigStore.getState();
  if (store.demoMode || !inst?.remoteRequiresVpn) return false;
  if (!isVpnModuleAvailable()) return false;
  const remote = normalizeServiceUrl(inst.remoteUrl);
  if (!remote || url !== remote) return false;
  if (normalizeServiceUrl(inst.localUrl) === remote) {
    const { away, forcesRemote } = store.resolveInstanceNetwork(inst.id);
    const slot = resolveActiveUrlKind(
      inst,
      store.autoSwitchNetwork,
      away,
      forcesRemote,
    );
    if (slot !== "remote") return false;
  }
  return !vpn;
}

/** Health-probe and request message while a VPN-only Remote URL has no VPN. */
export const VPN_WAIT_MESSAGE =
  "Waiting for VPN (the Remote URL needs a VPN and none is connected)";

/**
 * The VPN guard's verdict for UI (#394): true when `url` is this instance's
 * Remote URL, the instance says that slot needs a VPN, and none is connected.
 * The Integrations hub, the Status widget, the service header and the
 * instance list show such an instance as "waiting for VPN" instead of broken.
 * Same in-progress-form contract as `lanGuardBlockReason`.
 */
export function vpnGuardBlocked(url: string, inst?: GuardInstance): boolean {
  return remoteVpnDown(url, inst, detectVpnActive());
}

/** Why a stored URL must not be contacted right now (#106/#185/#394), or null. */
export type UrlBlock = { kind: "vpn" } | { kind: "lan"; reason: string };

/**
 * Both reachability guards in one verdict, from one live VPN snapshot. VPN
 * first: a private tunnel address off Wi-Fi trips both, and "waiting for VPN"
 * is the useful answer. The offline-notification watcher and the Seerr logout
 * skip whatever this blocks, so a skipped probe never reads as a server down.
 */
export function urlBlock(url: string, inst?: GuardInstance): UrlBlock | null {
  const vpn = detectVpnActive();
  if (remoteVpnDown(url, inst, vpn)) return { kind: "vpn" };
  if (lanUnreachableOffWifi(url, inst, vpn)) {
    return { kind: "lan", reason: lanGuardReason(vpn) };
  }
  return null;
}

/** Request-path wording for a block, after the `${serviceId}: ` prefix. */
export function urlBlockMessage(block: UrlBlock): string {
  return block.kind === "vpn"
    ? VPN_WAIT_MESSAGE
    : `private LAN address not reachable off Wi-Fi (${block.reason})`;
}

/**
 * Thrown instead of contacting a blocked URL. `blocked` is duck-typed by the
 * query client's retry policy (lib/query-client.ts can't import this module):
 * the verdict is deterministic for the current network, so retrying with
 * backoff only delays the "Waiting for VPN" state by a few seconds.
 */
export class UrlBlockedError extends Error {
  readonly blocked = true;
  readonly block: UrlBlock;

  constructor(serviceId: string, block: UrlBlock) {
    super(`${serviceId}: ${urlBlockMessage(block)}`);
    this.name = "UrlBlockedError";
    this.block = block;
  }
}

/**
 * The URL a custom transport should send to right now: `getActiveUrl` plus the
 * two guards `serviceRequest` applies. Returns "" when no URL is configured
 * (callers keep their own "No URL configured" message) and THROWS when a guard
 * says the host can't answer, so a doomed connect fails fast instead of holding
 * every tile on "checking" for the probe deadline. Transports that fetch on
 * their own (qBittorrent, AdGuard, Plex, Tautulli, JellyStat, Deluge,
 * Transmission, Beszel) resolve through this, never through getActiveUrl.
 */
export function resolveReachableUrl(
  serviceId: ServiceId,
  instanceId: string,
): string {
  const store = useConfigStore.getState();
  const url = store.getActiveUrl(serviceId, instanceId);
  if (!url) return "";
  const block = urlBlock(url, store.getInstance(serviceId, instanceId));
  if (block) throw new UrlBlockedError(serviceId, block);
  return url;
}

interface RequestOptions extends Omit<RequestInit, "signal"> {
  timeout?: number;
  params?: Record<string, string | number | boolean>;
  // Target a specific service instance. When omitted, the active instance for
  // the kind is used (legacy single-instance behavior). Step 3 threads this
  // explicitly from the hooks layer so multi-instance setups can route each
  // request to the right server.
  instanceId?: string;
  // External abort signal (e.g. TanStack Query's queryFn signal). Composed
  // with the internal timeout controller: the fetch aborts when either fires.
  signal?: AbortSignal;
  // Pin the base URL for this one call instead of resolving the active URL
  // at send time. Used by the Seerr session wrapper (#332), which must
  // establish the session and send the request against the SAME host: with
  // auto-switch, the active URL can flip between the two awaits, and the
  // request would then go to the other host with whatever cookie it holds.
  baseUrl?: string;
  // Accept a text/* body as a real payload instead of treating it as an auth
  // proxy's HTML login page. Some services answer a JSON payload with a
  // text/html content type (Maintainerr's /api/app/status returns
  // JSON.stringify(...), which Express res.send stamps as text/html), so the
  // content-type short-circuit in looksLikeHtml would misfire. With this set,
  // an actual login page is still caught by the body-head sniff.
  allowTextBody?: boolean;
}

// "sid" is Pi-hole's session id. We always send it as the X-FTL-SID header and
// never as a query param, but FTL accepts ?sid= too — so redact it here as a
// belt-and-braces, because this URL ends up in HttpError.message, in every
// error toast, and in formatErrorForCopy's clipboard payload.
const REDACT_PARAMS = ["x-plex-token", "apikey", "api_key", "token", "sid"];

export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of Array.from(u.searchParams.keys())) {
      if (REDACT_PARAMS.includes(key.toLowerCase())) {
        u.searchParams.set(key, "***");
      }
    }
    return u.toString();
  } catch {
    return url;
  }
}

export class HttpError extends Error {
  // Parsed response body, if the server returned one. Useful for surfacing
  // *arr error messages (e.g. `{ message: "Indexer not configured" }`) to
  // the UI instead of the bare HTTP status.
  public body?: unknown;

  constructor(
    public status: number,
    public statusText: string,
    public url: string,
    body?: unknown,
  ) {
    const safe = redactUrl(url);
    super(`HTTP ${status} ${statusText} — ${safe}`);
    this.url = safe;
    this.name = "HttpError";
    this.body = body;
  }
}

// An authentication proxy (Authentik, Authelia, Cloudflare Access, …) placed in
// front of a service answers unauthenticated requests with its own HTML login
// page instead of proxying through to the API. The app sends the service's API
// key but holds no proxy session, so it receives that login page — often with a
// 200, sometimes a 302/401/403. We detect it and throw this so the UI shows an
// actionable message instead of crashing when downstream code runs array methods
// on what it assumed was JSON (issue #239).
export const AUTH_PROXY_MESSAGE =
  "This service is behind an authentication proxy. The server returned an HTML " +
  "login page instead of data, which usually means a reverse proxy like Authentik " +
  "or Authelia is intercepting the request. Add an exception for this app's API " +
  "path in your proxy, or send the proxy's auth headers under Custom Headers in " +
  "the service settings.";

export class AuthProxyResponseError extends HttpError {
  constructor(status: number, statusText: string, url: string, body?: unknown) {
    super(status, statusText, url, body);
    this.name = "AuthProxyResponseError";
    // Override the bare "HTTP 200 …" message HttpError builds with an actionable
    // one. ErrorBanner/ErrorBoundary fall back to error.message (an HTML body is
    // too long for getHttpErrorMessage to extract), so this is what users see;
    // formatErrorForCopy still reports status + redacted URL + body for debugging.
    this.message = AUTH_PROXY_MESSAGE;
  }
}

// True when a response body is (or looks like) an HTML document rather than the
// expected JSON/XML payload. Checks the content-type first, then cheaply sniffs
// the body head so a proxy that mislabels or omits the content-type is still
// caught. rtorrent's XML-RPC responses start with "<?xml" and never match here,
// so the one legitimate non-JSON caller is unaffected.
//
// allowTextBody skips the content-type short-circuit for callers that expect a
// text/* payload (e.g. Maintainerr answers JSON with a text/html content type),
// so the body-head sniff alone decides. A genuine proxy login page still trips
// the sniff, so an HTML response is caught either way.
export function looksLikeHtml(
  contentType: string | null,
  body: unknown,
  allowTextBody = false,
): boolean {
  if (!allowTextBody && contentType && contentType.toLowerCase().includes("text/html")) {
    return true;
  }
  if (typeof body !== "string") return false;
  const head = body.slice(0, 256).trimStart().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

// *arr 4xx responses look like `{ message, description }` — surface that
// message to the user when present, falling back to a string body, then to
// the HTTP status line.
export function getHttpErrorMessage(err: unknown): string | undefined {
  if (!(err instanceof HttpError)) return undefined;
  const body = err.body;
  if (body && typeof body === "object" && "message" in body) {
    const msg = (body as { message?: unknown }).message;
    if (typeof msg === "string" && msg.length > 0) return msg;
  }
  if (typeof body === "string" && body.length > 0 && body.length < 300) return body;
  return undefined;
}

// RN/Hermes has no DOMException global; aborted fetches reject with a plain
// Error named "AbortError". True for both the internal timeout abort and an
// external (query-cancellation) abort.
export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

// Produce a verbose, paste-friendly representation of any caught error.
// Used as the clipboard payload for error toasts so users can share or
// search the underlying cause even when the toast shows a friendly summary.
// URLs are already API-key-redacted by HttpError, so this is safe to share.
export function formatErrorForCopy(err: unknown): string {
  if (err instanceof HttpError) {
    const lines: string[] = [];
    lines.push(`HTTP ${err.status}${err.statusText ? ` ${err.statusText}` : ""}`);
    lines.push(err.url);
    if (err.body !== undefined && err.body !== null) {
      let bodyStr: string;
      if (typeof err.body === "string") {
        bodyStr = err.body;
      } else {
        try {
          bodyStr = JSON.stringify(err.body, null, 2);
        } catch {
          bodyStr = String(err.body);
        }
      }
      if (bodyStr.length > 0) lines.push(bodyStr);
    }
    return lines.join("\n");
  }
  if (err instanceof Error) {
    const parts = [`${err.name}: ${err.message}`];
    if (err.stack) parts.push(err.stack);
    // Errors we rewrite for the user (see lib/backend-error.ts) keep the
    // original on `cause` — that's the string worth pasting into a bug report.
    if (err.cause instanceof Error) {
      parts.push(`Caused by: ${err.cause.name}: ${err.cause.message}`);
    }
    return parts.join("\n");
  }
  try {
    return typeof err === "string" ? err : JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/**
 * Services whose API sits behind an HTTP auth mount rather than an API key.
 * These send Basic by default and upgrade to Digest when the server asks.
 * Derived from the `httpAuth` flag on SERVICE_DEFAULTS so the list cannot
 * drift from the per-service branches below. Transmission carries the flag too
 * but has its own transport in services/transmission-api.ts, which calls
 * fetchWithDigestRetry directly.
 */
function usesHttpAuth(serviceId: ServiceId): boolean {
  return SERVICE_DEFAULTS[serviceId].httpAuth === true;
}

/**
 * The API base path for one instance. Every kind uses its SERVICE_DEFAULTS
 * mount except rTorrent, whose XML-RPC mount is per-instance (#504): /RPC2 by
 * convention, but seedboxes like Whatbox serve it at /xmlrpc.
 */
function apiBasePathFor(serviceId: ServiceId, rpcPath: string | undefined): string {
  if (serviceId === "rtorrent" && rpcPath) {
    // "/" means XML-RPC at the root of the base URL; buildUrl joins with "".
    return rpcPath === "/" ? "" : rpcPath;
  }
  return SERVICE_DEFAULTS[serviceId].apiBasePath;
}

const glancesApiPaths = new Map<string, string>();

function isMissingGlancesRoute(response: Response): boolean {
  return response.status === 404 ||
    (response.ok && response.headers.get("content-type")?.includes("text/html") === true);
}

async function fetchGlances(
  baseUrl: string,
  path: string,
  fetchAtUrl: (url: string) => Promise<Response>,
  params?: RequestOptions["params"],
): Promise<{ url: string; response: Response }> {
  const defaults = SERVICE_DEFAULTS.glances;
  const cacheKey = baseUrl.replace(/\/+$/, "");
  const knownPath = glancesApiPaths.get(cacheKey);
  const apiPath = knownPath ?? defaults.apiBasePath;
  let url = buildUrl(baseUrl, apiPath, path, params);
  let response = await fetchAtUrl(url);

  // The CPU probe exists on both versions and can rediscover the API after
  // an upgrade or rollback. A known server can 404 on a disabled plugin.
  if (isMissingGlancesRoute(response) && (!knownPath || path === defaults.pingPath)) {
    const alternatePath = apiPath === "/api/5" ? defaults.apiBasePath : "/api/5";
    const alternateUrl = buildUrl(baseUrl, alternatePath, path, params);
    const alternate = await fetchAtUrl(alternateUrl);
    if (!isMissingGlancesRoute(alternate)) {
      url = alternateUrl;
      response = alternate;
      if (response.ok) glancesApiPaths.set(cacheKey, alternatePath);
    }
  } else if (response.ok && !isMissingGlancesRoute(response)) {
    glancesApiPaths.set(cacheKey, apiPath);
  }
  return { url, response };
}

export async function serviceRequest<T>(
  serviceId: ServiceId,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    timeout = DEFAULT_TIMEOUT,
    params,
    instanceId,
    signal: externalSignal,
    baseUrl: pinnedBaseUrl,
    allowTextBody = false,
    ...fetchOptions
  } = options;
  const store = useConfigStore.getState();

  if (store.demoMode) {
    await new Promise((r) => setTimeout(r, 80 + Math.random() * 120));
    // NZBGet dispatches off the JSON-RPC method name in the request body, not
    // the path or query params — pass body through so the demo router can read
    // it. Other services ignore the third arg.
    const body = typeof fetchOptions.body === "string" ? fetchOptions.body : undefined;
    return (getDemoResponse(serviceId, path, params, body, fetchOptions.method) ??
      undefined) as T;
  }

  const targetId = instanceId ?? store.getActiveInstanceId(serviceId);
  if (!targetId) {
    throw new Error(`Service ${serviceId} has no configured instance`);
  }
  const inst = store.getInstance(serviceId, targetId);
  if (!inst) {
    throw new Error(`Instance ${targetId} for ${serviceId} not found`);
  }
  const secrets = store.instanceSecrets[targetId] ?? {};

  if (!inst.enabled) {
    throw new Error(`Service ${serviceId} is not enabled`);
  }

  const baseUrl = pinnedBaseUrl ?? store.getActiveUrl(serviceId, targetId);
  if (!baseUrl) {
    throw new Error(`No URL configured for ${serviceId}`);
  }
  // Fail fast instead of hanging on a host that provably can't answer: a LAN
  // address off WiFi (#106/#185; slot-neutral, so a private address in the
  // Remote URL slot trips it too) or a VPN-only Remote URL with no VPN up
  // (#394).
  const block = urlBlock(baseUrl, inst);
  if (block) throw new UrlBlockedError(serviceId, block);

  const headers = new Headers(fetchOptions.headers);

  // Apply user-supplied custom headers (global + per-instance merged) FIRST so
  // service auth headers below can overwrite on collision. Reverse-proxy
  // headers like CF-Access-Client-Id rarely collide; this just guards the
  // user from accidentally pasting `X-Api-Key` and breaking service auth.
  const customHeaders = store.getMergedHeaders(serviceId, targetId);
  for (const [k, v] of Object.entries(customHeaders)) headers.set(k, v);

  // Query-string auth, collected before the URL is built below. Jellyfin only
  // lands here when a custom Authorization header already owns the header slot
  // it would otherwise use.
  let authParams: Record<string, string> | undefined;

  // Inject auth headers based on service type
  if (serviceId === "qbittorrent") {
    // qBittorrent's Web API calls go through qbRequest, which handles both
    // bearer keys and cookie sessions.
  } else if (
    serviceId === "sabnzbd" ||
    serviceId === "jackett" ||
    serviceId === "nzbhydra2"
  ) {
    // apikey is injected as a query param above — no header needed
  } else if (usesHttpAuth(serviceId)) {
    // HTTP auth mount in front of the API: NZBGet's ControlUsername/Password,
    // Glances' optional server auth, the web server in front of rtorrent's
    // XML-RPC mount. basicAuthHeader sends on EITHER field, matching the probe
    // (a token-in-password setup is valid), and a Digest server rejects Basic
    // so fetchWithDigestRetry answers the challenge below.
    const basic = basicAuthHeader(secrets.username, secrets.password);
    if (basic) headers.set("Authorization", basic);
    // NZBGet is JSON-RPC over POST, so default the content type here and let
    // services/nzbget-api.ts pass the body. rtorrent must NOT get this:
    // services/rtorrent-api.ts sets Content-Type: text/xml itself.
    if (serviceId === "nzbget") headers.set("Content-Type", "application/json");
  } else if (serviceId === "plex") {
    if (secrets.apiKey) {
      headers.set("X-Plex-Token", secrets.apiKey);
      headers.set("Accept", "application/json");
    }
  } else if (serviceId === "jellyfin" || serviceId === "emby") {
    // Jellyfin gates the Emby-era X-Emby-Token header behind the server's
    // EnableLegacyAuthorization flag; applyMediaServerAuth sends the
    // Authorization: MediaBrowser shape that survives it, or hands back the
    // ApiKey query param when a proxy already owns that header (#399).
    authParams = applyMediaServerAuth(headers, serviceId, secrets.apiKey);
  } else if (serviceId === "tracearr") {
    // Tracearr's public API uses a Bearer token (Authorization: Bearer
    // trr_pub_<token>). Image-proxy URLs are public, so only API calls need it.
    if (secrets.apiKey) {
      headers.set("Authorization", `Bearer ${secrets.apiKey}`);
    }
  } else if (serviceId === "autobrr") {
    // Autobrr authenticates with X-API-Token (a ?apikey= query param also
    // works, but the header keeps the key out of logs).
    if (secrets.apiKey) {
      headers.set("X-API-Token", secrets.apiKey);
    }
  } else if (serviceId === "navidrome") {
    // Navidrome speaks THREE auth modes on one host and cannot be expressed as
    // one branch here, so services/navidrome-api.ts builds each call's auth and
    // passes it in: the Subsonic u/t/s/v/c/f pair as `params`, and the native
    // API's `X-ND-Authorization: Bearer <jwt>` as a request header (which the
    // Headers merge above preserves). /auth/login itself is anonymous. There is
    // no API key to inject — upstream does not implement one.
  } else if (serviceId === "pihole") {
    // Pi-hole's credential is a SESSION, not a key: services/pihole-api.ts
    // exchanges the password at POST /api/auth and passes the resulting id in
    // as an `X-FTL-SID` request header, which the Headers merge above carries
    // through. FTL implements no API key at all.
    //
    // This branch is not decorative. Without it a pihole call falls to the
    // X-Api-Key else below, and while `apiKey` is normally undefined for a
    // passwordOnly kind, updateInstanceSecrets MERGES rather than replaces
    // (store/config-store.ts) — so a stale apiKey left on an instance id would
    // be sent to Pi-hole on every request forever.
  } else if (serviceId === "adguard") {
    // AdGuard Home's credential is a cookie session, not a key: like
    // qBittorrent, services/adguard-api.ts owns login and the Cookie header
    // entirely and never routes requests through this generic apiFetch path.
    // This branch exists only so a stale apiKey merged onto a userPass
    // instance (store/config-store.ts's updateInstanceSecrets MERGES rather
    // than replaces) never falls through to the X-Api-Key default below —
    // same reasoning as the Pi-hole branch above.
  } else if (serviceId === "beszel") {
    // Beszel's credential is a PocketBase bearer token, not a key:
    // services/beszel-api.ts owns login and the Authorization header
    // entirely and never routes data requests through this generic path.
    // Same stale-apiKey guard as the Pi-hole/AdGuard branches above.
  } else if (serviceId === "overseerr") {
    if (seerrUsesSession(seerrAuthMode(inst))) {
      // A sign-in mode (#332): the session rides the platform cookie jar,
      // established by ensureSeerrSession below. Two rules, both load-bearing:
      //  - never send X-Api-Key. Seerr's checkUser middleware gives the header
      //    precedence over the session, and in plex mode `secrets.apiKey` is
      //    the plex.tv token, not an API key. updateInstanceSecrets also MERGES
      //    (see the pihole branch above), so keying on mode rather than on
      //    key presence is what keeps a lingering admin key off the wire.
      //  - drop a user-supplied Cookie header, which would clobber the jar's
      //    connect.sid. Same rule as qbLogin in services/qbittorrent-api.ts.
      //  - drop a user-supplied X-Api-Key too: custom headers are merged
      //    first, and one pasted there would authenticate as the admin and
      //    bypass every permission the signed-in account is supposed to have.
      headers.delete("Cookie");
      headers.delete("X-Api-Key");
    } else if (secrets.apiKey) {
      headers.set("X-Api-Key", secrets.apiKey);
    }
  } else {
    // Radarr, Sonarr, Tautulli, Prowlarr, Bazarr, unRAID, Tdarr use
    // X-Api-Key (unRAID/Tdarr document lowercase x-api-key; header names are
    // case-insensitive so this one branch covers it). Tdarr's auth is
    // optional server-side — an empty header value is harmless when unset.
    if (secrets.apiKey) {
      headers.set("X-Api-Key", secrets.apiKey);
    }
  }

  // SABnzbd, Jackett and NZBHydra2 auth live in the query string (?apikey=…),
  // not headers. Merge defaults into the caller-supplied params so service
  // modules don't have to know about either of those parameters. NZBHydra2's
  // stats/history endpoints ALSO need the key in their JSON body (they bind
  // @RequestBody since v7.15.3, which ignores query params) — that copy is
  // added by services/nzbhydra2-api.ts, and sending both keeps older installs,
  // which only read the query param, working too.
  const finalParams =
    serviceId === "sabnzbd"
      ? { ...(params ?? {}), apikey: secrets.apiKey ?? "", output: "json" }
      : serviceId === "jackett" || serviceId === "nzbhydra2"
        ? { ...(params ?? {}), apikey: secrets.apiKey ?? "" }
        : authParams
          ? { ...(params ?? {}), ...authParams }
          : params;

  // FormData bodies (SAB addfile upload) must keep fetch's own multipart
  // Content-Type — the boundary parameter is generated per-request and a
  // manual header would omit it, breaking the upload.
  if (
    !headers.has("Content-Type") &&
    fetchOptions.body &&
    !(fetchOptions.body instanceof FormData)
  ) {
    headers.set("Content-Type", "application/json");
  }

  // No AbortSignal.any on RN/Hermes — compose the external signal with the
  // timeout controller by hand. Double-abort is a spec no-op.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort);
  }

  try {
    const fetchInit = { ...fetchOptions, signal: controller.signal };
    const fetchAtUrl = (url: string) =>
      usesHttpAuth(serviceId)
        ? fetchWithDigestRetry(
            url,
            fetchInit,
            headers,
            secrets.username,
            secrets.password,
            digestSessionKey(targetId, baseUrl),
          )
        : fetch(url, { ...fetchInit, headers });
    const defaultUrl = buildUrl(baseUrl, apiBasePathFor(serviceId, inst.rpcPath), path, finalParams);
    const { url, response } = serviceId === "glances"
      ? await fetchGlances(baseUrl, path, fetchAtUrl, finalParams)
      : { url: defaultUrl, response: await fetchAtUrl(defaultUrl) };

    const contentType = response.headers.get("content-type");

    if (!response.ok) {
      // The body stream can only be read once — clone before trying JSON so
      // we can fall back to text() if the response isn't JSON.
      const clone = response.clone();
      const errorBody = await response
        .json()
        .catch(() => clone.text().catch(() => undefined));
      // A failing status whose body is an HTML login page is an auth proxy in
      // front of the service, not the service itself — surface that.
      if (looksLikeHtml(contentType, errorBody, allowTextBody)) {
        throw new AuthProxyResponseError(
          response.status,
          response.statusText,
          url,
          errorBody,
        );
      }
      throw new HttpError(response.status, response.statusText, url, errorBody);
    }

    // 204/205 carry no body by definition, but some servers (Bazarr's action
    // PATCHes) still stamp them application/json — parsing would throw on a
    // request that succeeded.
    if (response.status === 204 || response.status === 205) {
      return undefined as T;
    }

    if (contentType?.includes("application/json")) {
      return (await response.json()) as T;
    }

    // Not JSON. A 2xx HTML body is almost always an auth-proxy login page
    // returned in place of the API response (issue #239): the request carried
    // the service API key but no proxy session, so the proxy answered with its
    // login page and a 200. Returning that string lets callers run array methods
    // on it and crash with "undefined is not a function"; throw instead. Genuine
    // non-JSON payloads (rtorrent's XML-RPC, which starts with <?xml) pass through.
    const body = await response.text();
    if (looksLikeHtml(contentType, body, allowTextBody)) {
      throw new AuthProxyResponseError(
        response.status,
        response.statusText,
        url,
        body,
      );
    }
    return body as unknown as T;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * Ping a service to check connectivity. Returns response time in ms or null if offline.
 * Pass `urlOverride` to test a specific URL (e.g. unsaved form value) instead of the stored one.
 * Pass `instanceId` to ping a specific instance instead of the active one.
 */
export async function pingService(
  serviceId: ServiceId,
  urlOverride?: string,
  instanceId?: string,
): Promise<number | null> {
  const store = useConfigStore.getState();
  const targetId = instanceId ?? store.getActiveInstanceId(serviceId);
  if (!targetId) return null;
  const inst = store.getInstance(serviceId, targetId);
  if (!inst) return null;
  const secrets = store.instanceSecrets[targetId] ?? {};
  const defaults = SERVICE_DEFAULTS[serviceId];

  const baseUrl = urlOverride ?? store.getActiveUrl(serviceId, targetId);
  if (!baseUrl) return null;
  // Don't hang pinging a LAN address off WiFi, or a VPN-only Remote URL with no
  // VPN up (#394). Skipped only for the stored URL; an explicit urlOverride
  // (form "Test" value) is always attempted so the user can validate a local
  // URL even while away.
  if (!urlOverride && urlBlock(baseUrl, inst)) return null;

  if (serviceId === "truenas") {
    const outcome = await testServiceConnection(serviceId, {
      url: baseUrl,
      username: secrets.username,
      apiKey: secrets.apiKey,
      customHeaders: secrets.customHeaders,
      instanceId: targetId,
    });
    return outcome.kind === "ok" ? outcome.responseTime : null;
  }

  // SAB has no /system endpoint to GET — it advertises version through the
  // single /api?mode=version handler, so we synthesize the ping URL from the
  // mode + apikey params. Jackett's apikey also lives in the query string;
  // t=indexers lists configured indexers without querying any tracker, making
  // it the cheapest apikey-validated GET Jackett has.
  const headers = new Headers();

  // Same custom-then-auth ordering as serviceRequest so the proxy lets the
  // ping through and service auth still wins on collision.
  const customHeaders = store.getMergedHeaders(serviceId, targetId);
  for (const [k, v] of Object.entries(customHeaders)) headers.set(k, v);

  let authParams: Record<string, string> | undefined;

  if (serviceId === "plex") {
    if (secrets.apiKey) headers.set("X-Plex-Token", secrets.apiKey);
    headers.set("Accept", "application/json");
  } else if (serviceId === "jellyfin" || serviceId === "emby") {
    authParams = applyMediaServerAuth(headers, serviceId, secrets.apiKey);
  } else if (usesHttpAuth(serviceId)) {
    // Same credential rule as serviceRequest — the `&&` this used to require
    // left a token-in-password instance pinged anonymously. No Digest retry
    // here on purpose: a ping only asks "is anything answering", and 401 is
    // already < 500 (reachable), so answering the challenge would cost a round
    // trip without changing the verdict. Credential validity is checkInstance-
    // Health's job, and that goes through the full probe.
    const basic = basicAuthHeader(secrets.username, secrets.password);
    if (basic) headers.set("Authorization", basic);
    if (serviceId === "nzbget" || serviceId === "transmission") {
      headers.set("Content-Type", "application/json");
    }
  } else if (
    serviceId === "sabnzbd" ||
    serviceId === "jackett" ||
    serviceId === "nzbhydra2"
  ) {
    // apikey already in query params
  } else if (serviceId === "tracearr") {
    if (secrets.apiKey) headers.set("Authorization", `Bearer ${secrets.apiKey}`);
  } else if (serviceId === "jellystat") {
    if (secrets.apiKey) headers.set("x-api-token", secrets.apiKey);
  } else if (serviceId === "autobrr") {
    // /healthz/liveness is anonymous, but send the real header anyway so the
    // ping's wire shape matches serviceRequest (and survives auth proxies).
    if (secrets.apiKey) headers.set("X-API-Token", secrets.apiKey);
  } else if (serviceId === "navidrome") {
    // pingPath is /rest/getOpenSubsonicExtensions, the one Subsonic route
    // registered outside the auth group (server/subsonic/api.go), so it needs
    // no credentials. Which also means it cannot validate them — that is the
    // probe's job, and the probe uses /rest/ping.
  } else if (serviceId === "pihole") {
    // pingPath is /info/login, which FTL registers auth-not-required
    // (src/api/api.c), so it needs no credentials. Which also means it cannot
    // validate them — that is the probe's job, and the probe uses /auth.
    // Deliberately no X-FTL-SID here: a reachability ping must not depend on,
    // or consume, one of the sixteen available session seats.
  } else if (serviceId === "overseerr" && seerrUsesSession(seerrAuthMode(inst))) {
    // A sign-in mode (#332): pingPath (/status) is anonymous, and the only
    // credential on the instance is a Plex token or a password that must not
    // be sent as X-Api-Key. Reachability only; the probe validates the session.
    headers.delete("X-Api-Key");
  } else if (serviceId === "adguard") {
    // Unlike Pi-hole's dedicated anonymous ping, AGH's /status sits behind the
    // same global auth as every other route (no credential-free reachability
    // endpoint exists), so this generic path can't validate or attach a cookie
    // session anyway — and must not send a stale X-Api-Key. Health for AdGuard
    // Home goes through adguardHealthCheck (services/adguard-api.ts) instead,
    // the same bypass hooks/use-service-health.ts already does for qBittorrent.
  } else if (serviceId === "beszel") {
    // pingPath (/health) is PocketBase's own anonymous route — confirmed live
    // to answer 200 with or without credentials — so it needs, and can
    // validate, no auth. checkInstanceHealth's generic path already covers
    // real credential validation via runConnectionProbe's "beszel" case
    // (a real login POST), so no health-hook bypass is needed here, unlike
    // qBittorrent/AdGuard. Just don't send a stale X-Api-Key.
  } else if (serviceId !== "qbittorrent") {
    if (secrets.apiKey) headers.set("X-Api-Key", secrets.apiKey);
  }

  // SAB has no /system endpoint to GET — it advertises version through the
  // single /api?mode=version handler, so we synthesize the ping URL from the
  // mode + apikey params. Jackett's apikey also lives in the query string;
  // t=indexers lists configured indexers without querying any tracker, making
  // it the cheapest apikey-validated GET Jackett has. authParams carries
  // Jellyfin's ApiKey fallback when a proxy owns the Authorization header.
  const pingParams: Record<string, string> | undefined =
    serviceId === "sabnzbd"
      ? { mode: "version", apikey: secrets.apiKey ?? "", output: "json" }
      : serviceId === "jackett"
        ? { t: "indexers", configured: "true", apikey: secrets.apiKey ?? "" }
        : authParams;

  const url = buildUrl(
    baseUrl,
    apiBasePathFor(serviceId, inst.rpcPath),
    defaults.pingPath,
    pingParams,
  );

  if (useConfigStore.getState().demoMode) return 45;

  const start = Date.now();
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    // Two services have no GET ping endpoint and must POST instead: NZBGet's
    // JSON-RPC `version` lives at /jsonrpc and rejects GET; rtorrent's /RPC2
    // SCGI mount only speaks XML-RPC, so a GET hits nothing (or ruTorrent's
    // HTML, which would read as a false "online").
    const isNzbget = serviceId === "nzbget";
    const isRtorrent = serviceId === "rtorrent";
    const isTransmission = serviceId === "transmission";
    const isUnraid = serviceId === "unraid";
    const isDeluge = serviceId === "deluge";
    let method = "GET";
    let body: string | undefined;
    if (isNzbget) {
      method = "POST";
      body = JSON.stringify({ version: "1.1", method: "version", params: [] });
    } else if (isRtorrent) {
      method = "POST";
      body =
        '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>';
      headers.set("Content-Type", "text/xml");
    } else if (isTransmission) {
      // No GET ping — POST session-get. A 409 (CSRF challenge) is < 500, so it
      // still reads as reachable.
      method = "POST";
      body = JSON.stringify({ method: "session-get" });
      headers.set("Content-Type", "application/json");
    } else if (isDeluge) {
      // GET /json answers 405, so POST. auth.check_session is the cheapest
      // method Deluge has that needs no session (AUTH_LEVEL_NONE): it answers
      // 200 with `false` rather than an error when unauthenticated, which is
      // exactly what a reachability ping wants.
      method = "POST";
      body = JSON.stringify({ method: "auth.check_session", params: [], id: 1 });
      // Bare value — Deluge <= 2.0.5 string-compares this header.
      headers.set("Content-Type", "application/json");
    } else if (isUnraid) {
      // unRAID's /graphql rejects GET — POST the cheapest valid document.
      // `{__typename}` needs no schema knowledge; even an errors[] response
      // (< 500) proves the endpoint is alive.
      method = "POST";
      body = JSON.stringify({ query: "{__typename}" });
      headers.set("Content-Type", "application/json");
    }
    const fetchAtUrl = (url: string) => fetch(url, {
      method,
      body,
      headers,
      signal: controller.signal,
    });
    const response = serviceId === "glances"
      ? (await fetchGlances(baseUrl, defaults.pingPath, fetchAtUrl)).response
      : await fetchAtUrl(url);
    clearTimeout(timeoutId);
    if (serviceId === "glances" && isMissingGlancesRoute(response)) return null;
    // Any HTTP response (even 4xx) means the service is reachable
    return response.status < 500 ? Date.now() - start : null;
  } catch {
    return null;
  }
}

/**
 * Rich connection test that validates BOTH URL reachability AND credentials.
 *
 * Differs from `pingService` in two ways:
 *   - reads credentials from the caller (the in-progress form values), not
 *     the saved SecureStore record, so users can validate before saving
 *   - returns auth_failed separately from unreachable, by probing an
 *     endpoint that genuinely requires authentication on each service.
 *
 * Services without an authenticated `pingPath` (Plex `/identity`, Jellyfin
 * `/System/Info/Public`, Overseerr `/status`) use a different probe path
 * here. Services that always return HTTP 200 for bad credentials (SABnzbd,
 * Tautulli, qBittorrent) inspect the response body to detect auth failure.
 */
export type ConnectionTestResult =
  | { kind: "ok"; responseTime: number }
  | { kind: "auth_failed"; message: string }
  | { kind: "unreachable"; message: string };

export interface ConnectionTestInput {
  url: string;
  apiKey?: string;
  username?: string;
  password?: string;
  // Per-instance custom headers from the editor form. Merged on top of the
  // global headers from the store the same way serviceRequest does, so the
  // probe matches the wire shape of real requests (reverse-proxy headers,
  // overrides, etc.).
  customHeaders?: Record<string, string>;
  // The instance these values belong to, when they came from storage rather
  // than an unsaved form. Only used to key the Digest session cache the same
  // way serviceRequest does, so a health check and the real requests that
  // follow it share one server nonce instead of each paying a 401.
  instanceId?: string;
  // Seerr only (#332): which sign-in the credentials above belong to. The
  // editor passes the form's mode; checkInstanceHealth passes the stored one.
  // Absent means the admin API key.
  seerrAuthMode?: SeerrAuthMode;
  // rTorrent only (#504): the XML-RPC mount path. The editor passes the form's
  // value; checkInstanceHealth passes the stored one. Absent means /RPC2.
  rpcPath?: string;
}

/** Hostname of a probe URL, for naming what we couldn't reach. Null if unparseable. */
function hostOfUrl(url: string): string | null {
  try {
    const host = new URL(normalizeServiceUrl(url)).hostname;
    return host.length > 0 ? host : null;
  } catch {
    return null;
  }
}

/** True when the probe URL resolves to https, i.e. a certificate is involved. */
function isHttpsUrl(url: string): boolean {
  try {
    return new URL(normalizeServiceUrl(url)).protocol === "https:";
  } catch {
    return false;
  }
}

export async function testServiceConnection(
  serviceId: ServiceId,
  input: ConnectionTestInput,
): Promise<ConnectionTestResult> {
  const store = useConfigStore.getState();
  if (store.demoMode) {
    return { kind: "ok", responseTime: 45 };
  }

  const baseUrl = input.url.trim();
  if (!baseUrl) {
    return { kind: "unreachable", message: "No URL configured" };
  }

  const customHeaders: Record<string, string> = {
    ...store.globalCustomHeaders,
    ...(input.customHeaders ?? {}),
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  const start = Date.now();

  try {
    const result = await runConnectionProbe(
      serviceId,
      baseUrl,
      input,
      customHeaders,
      controller.signal,
    );
    if (result.kind === "ok") {
      return { kind: "ok", responseTime: Date.now() - start };
    }
    return result;
  } catch (err) {
    // AbortError = our 8s timeout fired.
    if (isAbortError(err)) {
      return { kind: "unreachable", message: "Request timed out" };
    }
    if (err instanceof TypeError) {
      // Tdarr's most common misconfiguration: pointing Dashboarr at the WebUI
      // port (8265) instead of the REST API server port (8266) — the two are
      // separate processes, and the WebUI port doesn't proxy /api/v2 at all.
      if (serviceId === "tdarr" && /:8265\b/.test(baseUrl)) {
        return {
          kind: "unreachable",
          message:
            "Network error — Tdarr's REST API runs on port 8266, not the WebUI's 8265. Check the URL.",
        };
      }
      // An untrusted certificate reaches JS as the same
      // TypeError("Network request failed") as a refused connection or a DNS
      // miss — React Native does not surface the underlying
      // SSLPeerUnverifiedException / NSURLError — so the cause cannot be
      // proven here. Name the host and mention the certificate on https only,
      // where it is a plausible cause; on http it would be noise. Same
      // treatment the backend path already gets in
      // lib/backend-error.ts (#357), and held to the same 160-char budget:
      // error toasts clamp to 4 lines (LINE_CLAMP in components/ui/toast.tsx)
      // and service-editor prefixes this with "Could not reach X URL: ", so a
      // longer string loses its tail — which is the actionable half.
      const host = hostOfUrl(baseUrl);
      if (host && isHttpsUrl(baseUrl)) {
        return {
          kind: "unreachable",
          message:
            `Can't reach ${host}. Check the URL, or turn on "Allow invalid ` +
            'certificates" (self-signed, private CA, or hostname mismatch).',
        };
      }
      return { kind: "unreachable", message: "Network error — check URL and connectivity" };
    }
    return {
      kind: "unreachable",
      message: err instanceof Error ? err.message : "Network error",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Health-check variant of `testServiceConnection` that reads the stored
 * URL + credentials for the given instance from the config store, rather
 * than taking them from a form. Used by `useServiceHealth` to power the
 * tri-state dots on dashboards/services/settings — same per-service auth
 * probes as the Test Connection button, so the green/orange/red verdicts
 * stay consistent between the two surfaces.
 */
export async function checkInstanceHealth(
  serviceId: ServiceId,
  instanceId: string,
): Promise<ConnectionTestResult> {
  const store = useConfigStore.getState();
  const inst = store.getInstance(serviceId, instanceId);
  if (!inst) {
    return { kind: "unreachable", message: "Instance not found" };
  }
  const url = store.getActiveUrl(serviceId, instanceId);
  if (!url) {
    return { kind: "unreachable", message: "No URL configured" };
  }
  // A LAN URL can't be reached off WiFi — short-circuit instead of probing it.
  // This is the core of the Glances/#106 fix: without it the doomed connect
  // hangs and stalls every other probe in the batch. Same for a VPN-only
  // Remote URL with no VPN up (#394), with a verdict the UI can tell apart
  // from a server that is actually down.
  const block = urlBlock(url, inst);
  if (block) {
    return {
      kind: "unreachable",
      message:
        block.kind === "vpn"
          ? VPN_WAIT_MESSAGE
          : `Private LAN address not reachable off Wi-Fi (${block.reason})`,
    };
  }
  const secrets = store.instanceSecrets[instanceId] ?? {};
  // A Seerr save or import holds its logins suspended for the span of the
  // change (#332); probing now would be answered "unreachable" and flip the
  // dot (and fire an offline push) for a settings edit. Repeat the last
  // verdict; the editor re-keys the health query once the change is in.
  if (serviceId === "overseerr" && seerrLoginsSuspended(instanceId)) {
    return seerrHealthWhileSuspended(instanceId);
  }
  const result = await testServiceConnection(serviceId, {
    url,
    apiKey: secrets.apiKey,
    username: secrets.username,
    password: secrets.password,
    customHeaders: secrets.customHeaders,
    instanceId,
    seerrAuthMode: serviceId === "overseerr" ? seerrAuthMode(inst) : undefined,
    rpcPath: inst.rpcPath,
  });
  if (serviceId === "overseerr") seerrLastHealth.set(instanceId, result);
  return result;
}

/** The last health verdict per Seerr instance, replayed while its logins are suspended. */
const seerrLastHealth = new Map<string, ConnectionTestResult>();

function seerrHealthWhileSuspended(instanceId: string | undefined): ConnectionTestResult {
  const last = instanceId ? seerrLastHealth.get(instanceId) : undefined;
  return last ?? { kind: "unreachable", message: new SeerrLoginSuspendedError().message };
}

type ProbeOutcome =
  | { kind: "ok" }
  | { kind: "auth_failed"; message: string }
  | { kind: "unreachable"; message: string };

/**
 * Turn a 401 into an auth_failed outcome that names the real problem instead of
 * always blaming the password (#352). A Digest challenge we can compute has
 * already been answered and retried by fetchWithDigestRetry before this runs,
 * so anything arriving here is unanswerable, unsupported, or a genuine
 * credential rejection.
 */
function classifyUnauthorized(
  res: Response,
  username: string,
  password: string,
): ProbeOutcome {
  // One parse feeding both views: the header is walked once per 401 instead
  // of once for the Digest challenge and again for the scheme list.
  const challenges = parseAuthChallenges(res.headers.get("www-authenticate") ?? "");
  const digest = parseDigestChallenge(challenges);
  const schemes = listAuthSchemes(challenges);

  // Only complain about an unanswerable Digest challenge when Digest was the
  // server's only offer. A server advertising Basic alongside it already got a
  // Basic attempt from us, so a 401 means the credentials are what failed.
  if (
    digest?.unsupported &&
    !schemes.some((scheme) => scheme.toLowerCase() === "basic")
  ) {
    return {
      kind: "auth_failed",
      message: `Server requires a Digest variant Dashboarr cannot answer: ${digest.unsupported}`,
    };
  }
  if (
    schemes.length > 0 &&
    !schemes.some((scheme) => ["basic", "digest"].includes(scheme.toLowerCase()))
  ) {
    return {
      kind: "auth_failed",
      message: `Server requires ${schemes.join(" or ")} authentication, but Dashboarr only supports HTTP Basic and Digest authentication`,
    };
  }
  // With both fields empty there is no password to be wrong: the server is
  // simply asking for one.
  return {
    kind: "auth_failed",
    message:
      username || password
        ? "Wrong username or password"
        : "Server requires credentials",
  };
}

/**
 * A probe verdict thrown from inside a helper.
 *
 * The Pi-hole case runs its login through a shared de-duplicating promise that
 * can only resolve to a session id, so failures travel out as a throw and are
 * unwrapped by the caller.
 */
class ProbeVerdict extends Error {
  result: ConnectionTestResult;
  constructor(result: ConnectionTestResult) {
    super("probe verdict");
    this.name = "ProbeVerdict";
    this.result = result;
  }
}

// ---------------------------------------------------------------------------
// Seerr sign-in (#332)
// ---------------------------------------------------------------------------
//
// Shared by the probe below and services/overseerr-api.ts, which is why they
// are exported from here rather than living in the API module: the probe
// cannot import services/ (cycle), and the login shape must be identical on
// both paths or the health dot and the Requests screen disagree about whether
// the account works.

/**
 * A classified login failure; `result` is a ready-made probe verdict.
 *
 * `status` is set (401) only for a credential rejection, so the query retry
 * policy in lib/query-client.ts (which stops on 401/403 by duck-typing) does
 * not re-post a refused password twice more with backoff. An unreachable
 * host carries no status and keeps the transient-error retries.
 */
export class SeerrLoginError extends Error {
  result: ConnectionTestResult;
  status?: number;
  constructor(result: { kind: "auth_failed" | "unreachable"; message: string }) {
    super(result.message);
    this.name = "SeerrLoginError";
    this.result = result;
    if (result.kind === "auth_failed") this.status = 401;
  }
}

export interface SeerrLoginInput {
  baseUrl: string;
  mode: SeerrAuthMode;
  apiKey?: string;
  username?: string;
  password?: string;
  customHeaders: Record<string, string>;
  signal?: AbortSignal;
}

const SEERR_API_BASE = SERVICE_DEFAULTS.overseerr.apiBasePath;

/**
 * A fresh /auth/me the probe just read, recorded in the session cache AND
 * handed to the identity query (hooks/use-overseerr.ts useSeerrMe) under its
 * own key. The health poll validates the session every 30 seconds anyway,
 * so a permission the admin changed reaches the UI on the next poll instead
 * of the identity query's own, much slower, refresh.
 */
function publishSeerrMe(instanceId: string, host: string, me: SeerrMe): void {
  setSeerrSession(instanceId, host, me);
  queryClient.setQueryData(["overseerr", instanceId, "me"], me);
}

/**
 * Custom headers first (reverse-proxy credentials), then ours. Two names are
 * dropped on every Seerr session call: a Cookie header would replace the
 * jar's connect.sid (the login would appear to succeed while every later
 * request went out unauthenticated), and an X-Api-Key header would make Seerr
 * authenticate the session calls as the admin, since its checkUser gives the
 * key precedence over the cookie.
 */
export function seerrHeaders(
  customHeaders: Record<string, string>,
  extra: Record<string, string> = {},
): Headers {
  const h = new Headers();
  for (const [k, v] of Object.entries(customHeaders)) {
    const name = k.toLowerCase();
    if (name === "cookie" || name === "x-api-key") continue;
    h.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return h;
}

/** A caller-supplied signal, or a fresh DEFAULT_TIMEOUT one. */
function seerrSignal(signal: AbortSignal | undefined): { signal: AbortSignal; done: () => void } {
  if (signal) return { signal, done: () => undefined };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/**
 * GET /auth/me riding whatever the jar holds (or, in API-key mode, the key).
 * 200 with a user => that account; 401/403 => no session; anything else
 * throws. This is the free validation step: it creates nothing server-side,
 * which is what lets a cold start reuse the 30-day cookie instead of minting
 * a new Seerr session on every launch.
 */
export async function seerrFetchMe(
  baseUrl: string,
  customHeaders: Record<string, string>,
  signal?: AbortSignal,
  apiKey?: string,
): Promise<SeerrMe | null> {
  const url = buildUrl(baseUrl, SEERR_API_BASE, "/auth/me");
  const headers = seerrHeaders(customHeaders, { Accept: "application/json" });
  if (apiKey) headers.set("X-Api-Key", apiKey);
  const { signal: sig, done } = seerrSignal(signal);
  try {
    const res = await fetch(url, { method: "GET", headers, signal: sig });
    if (res.status === 401 || res.status === 403) return null;
    const contentType = res.headers.get("content-type");
    const clone = res.clone();
    const body: unknown = await res.json().catch(() => clone.text().catch(() => undefined));
    if (looksLikeHtml(contentType, body)) {
      throw new AuthProxyResponseError(res.status, res.statusText, url, body);
    }
    if (!res.ok) throw new HttpError(res.status, res.statusText, url, body);
    const me = readSeerrMe(body);
    if (!me) throw new HttpError(res.status, res.statusText, url, body);
    return me;
  } finally {
    done();
  }
}

/**
 * One login round-trip for a session mode. The response is the User object
 * (Seerr answers every login route with `user.filter()`), so no second
 * /auth/me call is needed. Every failure is thrown as a SeerrLoginError whose
 * verdict already went through classifySeerrLoginFailure.
 */
export async function seerrLogin(input: SeerrLoginInput): Promise<SeerrMe> {
  const request = buildSeerrLoginRequest(input.mode, input);
  if (!request) {
    throw new SeerrLoginError({ kind: "unreachable", message: "API-key mode has no sign-in" });
  }
  const url = buildUrl(input.baseUrl, SEERR_API_BASE, request.path);
  const headers = seerrHeaders(input.customHeaders, {
    Accept: "application/json",
    "Content-Type": "application/json",
  });
  const { signal, done } = seerrSignal(input.signal);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(request.body),
      signal,
    });
    const contentType = res.headers.get("content-type");
    const clone = res.clone();
    const body: unknown = await res.json().catch(() => clone.text().catch(() => undefined));
    const text = typeof body === "string" ? body : "";
    if (!res.ok) {
      // Two HTML failure pages come from Seerr itself, not a proxy in front of
      // it, and looksLikeHtml would otherwise misread both: csurf's 403 (its
      // text is the tell) and express's 404 page for a route Overseerr never
      // registered (/auth/jellyfin). Let the classifier name those.
      const csrf = res.status === 403 && /invalid csrf token/i.test(text);
      const missingRoute = res.status === 404 && input.mode === "mediaServer";
      if (!csrf && !missingRoute && looksLikeHtml(contentType, body)) {
        throw new SeerrLoginError({ kind: "unreachable", message: AUTH_PROXY_MESSAGE });
      }
      throw new SeerrLoginError(
        classifySeerrLoginFailure(
          res.status,
          body,
          input.mode,
          seerrHasCredential(input.mode, input),
        ),
      );
    }
    if (looksLikeHtml(contentType, body)) {
      throw new SeerrLoginError({ kind: "unreachable", message: AUTH_PROXY_MESSAGE });
    }
    const me = readSeerrMe(body);
    if (!me) {
      throw new SeerrLoginError({
        kind: "unreachable",
        message: "Unrecognized sign-in response from Seerr",
      });
    }
    return me;
  } finally {
    done();
  }
}

/**
 * Best-effort POST /auth/logout; never throws. For Jellyfin/Emby accounts Seerr
 * also deletes the account's Seerr device on the media server, which is its
 * own web UI's behavior on sign-out and harmless here.
 */
export async function seerrLogout(
  baseUrl: string,
  customHeaders: Record<string, string>,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    await fetch(buildUrl(baseUrl, SEERR_API_BASE, "/auth/logout"), {
      method: "POST",
      headers: seerrHeaders(customHeaders, { Accept: "application/json" }),
      signal: controller.signal,
    });
  } catch {
    // Logging out is a courtesy; the session expires on its own in 30 days.
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The account behind a SAVED instance, establishing the session on demand.
 *
 * Session modes go through lib/seerr-session's shared in-flight promise so the
 * health poll and the Requests screen cannot log in twice on a cold start. The
 * login function validates the jar's cookie first and only posts credentials
 * when that comes back empty. API-key mode just reads /auth/me with the key;
 * it is what makes permissions a uniform source for the UI in every mode.
 */
export function ensureSeerrSession(instanceId: string, pinnedBaseUrl?: string): Promise<SeerrMe> {
  const store = useConfigStore.getState();
  if (store.demoMode) {
    const demo = readSeerrMe(getDemoResponse("overseerr", "/auth/me"));
    return Promise.resolve(demo ?? { id: 1, displayName: "Demo", permissions: 2 });
  }
  const inst = store.getInstance("overseerr", instanceId);
  if (!inst) return Promise.reject(new Error(`Instance ${instanceId} for overseerr not found`));
  if (!inst.enabled) return Promise.reject(new Error("Service overseerr is not enabled"));
  // Callers that go on to send a request pass the URL they will send it to,
  // so the session is established on that exact host (see RequestOptions.baseUrl).
  const baseUrl = pinnedBaseUrl ?? store.getActiveUrl("overseerr", instanceId);
  if (!baseUrl) return Promise.reject(new Error("No URL configured for overseerr"));
  // The same guard serviceRequest applies, and it has to run HERE too: this
  // runs before serviceRequest, and what it would send to a private address
  // off the home network is not an API call but the account's password or
  // Plex token. Local URLs are for the home network only.
  const block = urlBlock(baseUrl, inst);
  if (block) return Promise.reject(new UrlBlockedError("overseerr", block));
  const secrets = store.instanceSecrets[instanceId] ?? {};
  const customHeaders = store.getMergedHeaders("overseerr", instanceId);
  const mode = seerrAuthMode(inst);
  const host = seerrHostOf(baseUrl);

  // The editor refuses this configuration, but an import can still carry it.
  // Failing loudly beats executing one instance's requests as the other.
  const conflict = seerrSessionHostConflict(inst, store.serviceInstances.overseerr ?? []);
  if (conflict) {
    return Promise.reject(
      new Error(
        `Seerr instances "${inst.name}" and "${conflict.name}" are both signed in on the same host and would share one session. Switch one of them to the API key.`,
      ),
    );
  }

  if (!seerrUsesSession(mode)) {
    const cached = getSeerrSessionMe(instanceId);
    if (cached) return Promise.resolve(cached);
    return seerrFetchMe(baseUrl, customHeaders, undefined, secrets.apiKey).then((me) => {
      if (!me) {
        throw new HttpError(403, "Forbidden", buildUrl(baseUrl, SEERR_API_BASE, "/auth/me"), {
          message: "Invalid API key",
        });
      }
      setSeerrSession(instanceId, host, me);
      return me;
    });
  }

  return dedupedSeerrLogin(instanceId, host, async () => {
    // Validate-first reuses the jar's 30-day cookie across launches. Not
    // while this host is marked stale (a credential or URL change happened,
    // possibly before a restart): the jar may hold the previous account's
    // session here, and adopting it is exactly the bug. The mark is per host
    // and lifts only when a credential login succeeds on that host.
    if (!store.isSeerrHostStale(instanceId, host)) {
      const existing = await seerrFetchMe(baseUrl, customHeaders);
      if (existing) return existing;
    }
    const me = await seerrLogin({
      baseUrl,
      mode,
      apiKey: secrets.apiKey,
      username: secrets.username,
      password: secrets.password,
      customHeaders,
    });
    store.clearSeerrStaleHost(instanceId, host);
    return me;
  });
}

async function runConnectionProbe(
  serviceId: ServiceId,
  baseUrl: string,
  input: ConnectionTestInput,
  customHeaders: Record<string, string>,
  signal: AbortSignal,
): Promise<ProbeOutcome> {
  const defaults = SERVICE_DEFAULTS[serviceId];
  const apiKey = input.apiKey ?? "";
  const username = input.username ?? "";
  const password = input.password ?? "";

  const makeHeaders = (extra?: Record<string, string>): Headers => {
    const h = new Headers();
    for (const [k, v] of Object.entries(customHeaders)) h.set(k, v);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) h.set(k, v);
    }
    return h;
  };

  switch (serviceId) {
    case "truenas": {
      try {
        await readTrueNasOverview(baseUrl, username, apiKey, customHeaders, signal);
        return { kind: "ok" };
      } catch (err) {
        if (isAbortError(err)) throw err;
        const message = err instanceof Error ? err.message : "Couldn't connect to TrueNAS.";
        return { kind: err instanceof TrueNasAuthError ? "auth_failed" : "unreachable", message };
      }
    }

    case "qbittorrent": {
      const key = apiKey.trim();
      if (key) {
        const url = buildUrl(baseUrl, defaults.apiBasePath, "/app/version");
        const headers = makeHeaders({ Authorization: `Bearer ${key}` });
        headers.delete("Cookie");
        const res = await fetch(url, { method: "GET", headers, credentials: "omit", signal });
        if (res.status === 401 || res.status === 403) {
          return { kind: "auth_failed", message: "Invalid API key or qBittorrent older than 5.2" };
        }
        if (!res.ok) return { kind: "unreachable", message: `Unexpected status ${res.status}` };
        const version = (await res.text()).trim();
        if (!/^v?\d+\.\d+\.\d+/.test(version)) {
          return { kind: "unreachable", message: "Unexpected qBittorrent version response" };
        }
        if (!versionAtLeast(version, "5.2.0")) {
          return { kind: "auth_failed", message: "API keys require qBittorrent 5.2 or newer" };
        }
        return { kind: "ok" };
      }

      // Cookie-session auth. Older qBittorrent replies 200 with body "Ok." on
      // success and "Fails." on bad creds; qBittorrent 5.2.0+ replies 204 No
      // Content (empty body) on success — changelog "WEBAPI: Send 204 when
      // WebAPI response contains no data". Accept either success shape.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/auth/login");
      const headers = makeHeaders({
        "Content-Type": "application/x-www-form-urlencoded",
      });
      const body = `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
      const res = await fetch(url, { method: "POST", headers, body, signal });
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Wrong username or password" };
      if (res.status === 204) return { kind: "ok" };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      const text = (await res.text()).trim();
      if (text === "Ok.") return { kind: "ok" };
      return { kind: "auth_failed", message: "Wrong username or password" };
    }

    case "sabnzbd": {
      // Bad key returns HTTP 200 with `{ "error": "API Key Incorrect" }`.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "", {
        mode: "version",
        apikey: apiKey,
        output: "json",
      });
      const res = await fetch(url, { method: "GET", headers: makeHeaders(), signal });
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      try {
        const json = (await res.json()) as Record<string, unknown> | null;
        if (json && typeof json.error === "string") {
          return { kind: "auth_failed", message: json.error };
        }
        if (json && typeof json.version === "string") return { kind: "ok" };
        return { kind: "unreachable", message: "Unexpected SABnzbd response" };
      } catch {
        return { kind: "unreachable", message: "Invalid JSON response" };
      }
    }

    case "nzbget": {
      // JSON-RPC POST with Basic auth. Bad creds → 401.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "");
      const extra: Record<string, string> = { "Content-Type": "application/json" };
      const basic = basicAuthHeader(username, password);
      if (basic) extra["Authorization"] = basic;
      const res = await fetchWithDigestRetry(
        url,
        {
          method: "POST",
          body: JSON.stringify({ version: "1.1", method: "version", params: [] }),
          signal,
        },
        makeHeaders(extra),
        username,
        password,
        digestSessionKey(input.instanceId, baseUrl),
      );
      if (res.status === 401) return classifyUnauthorized(res, username, password);
      if (res.status === 403)
        return { kind: "auth_failed", message: "Wrong username or password" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      try {
        const json = (await res.json()) as Record<string, unknown> | null;
        if (json && "result" in json) return { kind: "ok" };
        return { kind: "unreachable", message: "Unexpected JSON-RPC response" };
      } catch {
        return { kind: "unreachable", message: "Invalid JSON response" };
      }
    }

    case "tautulli": {
      // Tautulli returns 200 with `{response:{result:"error",message:...}}` for
      // bad keys. Use cmd=get_server_friendly_name as a cheap authenticated probe.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "", {
        apikey: apiKey,
        cmd: "get_server_friendly_name",
      });
      const res = await fetch(url, { method: "GET", headers: makeHeaders(), signal });
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      try {
        const json = (await res.json()) as { response?: { result?: string; message?: string } } | null;
        const response = json?.response;
        if (response?.result === "success") return { kind: "ok" };
        if (response?.result === "error") {
          return {
            kind: "auth_failed",
            message:
              typeof response.message === "string" && response.message.length > 0
                ? response.message
                : "Invalid API key",
          };
        }
        return { kind: "unreachable", message: "Unexpected Tautulli response" };
      } catch {
        return { kind: "unreachable", message: "Invalid JSON response" };
      }
    }

    case "plex": {
      // /library/sections requires X-Plex-Token; bad token → 401.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/library/sections");
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("X-Plex-Token", apiKey);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid Plex token" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "emby":
    case "jellyfin": {
      // Emby and Jellyfin share this probe. /System/Info validates auth without
      // needing a user-bound token — /Users/Me returns 400 for server-wide API
      // keys because they lack a user context. /System/Info accepts both API
      // keys and user tokens, so it matches every auth shape this app supports.
      const headers = makeHeaders();
      const authParams = applyMediaServerAuth(headers, serviceId, apiKey);
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/System/Info", authParams);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403) {
        const name = serviceId === "emby" ? "Emby" : "Jellyfin";
        // An empty key reaches the server as an anonymous request, which answers
        // with the same 401 a wrong key does, so say which one it was instead of
        // sending the user off to re-check a key they never entered (#399).
        return {
          kind: "auth_failed",
          message: apiKey
            ? `Invalid ${name} token`
            : `No API key set. Create one in ${name}'s Dashboard > API Keys`,
        };
      }
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "overseerr": {
      const mode: SeerrAuthMode = input.seerrAuthMode ?? "apiKey";
      const id = input.instanceId;
      const host = seerrHostOf(baseUrl);
      try {
        if (mode === "apiKey") {
          // /auth/me returns the API key's user; 401/403 for a bad key. The
          // same reader the data layer uses, so an auth proxy's HTML 200 is
          // "unreachable" here too instead of a green dot over a dead key.
          // The user is cached so the permissions hook has data before any
          // screen asks.
          const me = await seerrFetchMe(baseUrl, customHeaders, signal, apiKey);
          if (!me) return { kind: "auth_failed", message: "Invalid API key" };
          if (id) publishSeerrMe(id, host, me);
          return { kind: "ok" };
        }

        // A sign-in mode (#332). Same shape as the Pi-hole case: validate what
        // the jar already holds (free, creates nothing), log in only when that
        // comes back empty, and share the login with the data layer through
        // lib/seerr-session so a cold start yields one session, not two.
        if (!seerrHasCredential(mode, input)) {
          return { kind: "auth_failed", message: SEERR_MISSING_CREDENTIAL_MESSAGE[mode] };
        }
        const login = () =>
          seerrLogin({ baseUrl, mode, apiKey, username, password, customHeaders, signal });
        if (id && isSeerrSessionEstablished(id, host)) {
          const generation = seerrSessionGeneration(id, host);
          const existing = await seerrFetchMe(baseUrl, customHeaders, signal);
          if (existing) {
            publishSeerrMe(id, host, existing);
            return { kind: "ok" };
          }
          // Stale (expired, or the server forgot it). Conditional, so a
          // replacement another caller already published survives.
          invalidateSeerrSession(id, host, generation);
        }
        if (id) {
          // A SAVED instance: join or start the shared login. Its login
          // function re-checks the jar first for the not-yet-established
          // cold-start case, unless this host is marked stale after a
          // credential change, then posts the stored credentials.
          const me = await dedupedSeerrLogin(id, host, async () => {
            const store = useConfigStore.getState();
            if (!store.isSeerrHostStale(id, host)) {
              const existing = await seerrFetchMe(baseUrl, customHeaders, signal);
              if (existing) return existing;
            }
            const me = await login();
            store.clearSeerrStaleHost(id, host);
            return me;
          });
          queryClient.setQueryData(["overseerr", id, "me"], me);
          return { kind: "ok" };
        }
        // Testing an UNSAVED form: the typed credentials are the thing under
        // test, so never trust a cookie some other account left in the jar.
        // (The editor passes the instance id when the form matches what is
        // saved, which takes the branch above and leaves the session alone.)
        await login();
        // The jar's cookie for this HOST now belongs to the typed account,
        // whichever instance's it was. A saved instance that signs in here
        // gets it back through a credential login with its stored secrets
        // on its own URL (marked stale first: validate-first would adopt
        // the typed account), rather than a logout, which in mediaServer
        // mode also deletes a Jellyfin/Emby device and would leave the app
        // to sign in again on its next request anyway. The targets come
        // from the CONFIGURATION, not the session cache: the jar outlives
        // the process, so after a cold start a saved instance can be
        // running on a live cookie the cache has never heard of, and a
        // cache-driven restore would find nothing and log it out. Only
        // with no saved sign-in instance on this host (or none that holds
        // a credential to sign back in with) log out, so no session is
        // left behind for a URL that may never be saved.
        const store = useConfigStore.getState();
        const restore = (store.serviceInstances.overseerr ?? []).filter((inst) => {
          const instMode = seerrAuthMode(inst);
          if (!seerrUsesSession(instMode)) return false;
          if (![inst.localUrl, inst.remoteUrl].some((u) => seerrHostOf(u) === host)) return false;
          return seerrHasCredential(instMode, store.instanceSecrets[inst.id] ?? {});
        });
        invalidateSeerrSessionsOnHost(host);
        if (restore.length === 0) {
          await seerrLogout(baseUrl, customHeaders);
          return { kind: "ok" };
        }
        for (const inst of restore) {
          store.markSeerrHostsStale(inst.id, [host]);
          const ownUrl = [inst.localUrl, inst.remoteUrl].find((u) => seerrHostOf(u) === host);
          await ensureSeerrSession(inst.id, ownUrl ?? baseUrl).catch(() => undefined);
        }
        return { kind: "ok" };
      } catch (err) {
        if (err instanceof SeerrLoginError) return err.result;
        // A save or an import is mid-flight; the answer is whatever it was
        // last time, not "offline" (the health watcher would push a
        // "Service offline" notification for a settings change).
        if (err instanceof SeerrLoginSuspendedError) return seerrHealthWhileSuspended(id);
        if (err instanceof AuthProxyResponseError)
          return { kind: "unreachable", message: AUTH_PROXY_MESSAGE };
        if (err instanceof HttpError)
          return {
            kind: "unreachable",
            message:
              err.status >= 500
                ? `Server error ${err.status}`
                : `Unexpected status ${err.status}`,
          };
        throw err;
      }
    }

    case "glances": {
      // Glances may or may not require auth depending on server config. If the
      // user provided creds and the server still rejects, that's auth failure.
      // If the user provided no creds and the server demands them, surface a
      // more helpful "server requires credentials" message instead.
      const extra: Record<string, string> = {};
      const basic = basicAuthHeader(username, password);
      if (basic) extra["Authorization"] = basic;
      const headers = makeHeaders(extra);
      const { response: res } = await fetchGlances(baseUrl, defaults.pingPath, (url) =>
        fetchWithDigestRetry(
          url,
          { method: "GET", signal },
          headers,
          username,
          password,
          digestSessionKey(input.instanceId, baseUrl),
        ),
      );
      if (res.status === 401 || res.status === 403) {
        return classifyUnauthorized(res, username, password);
      }
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok && isMissingGlancesRoute(res))
        return { kind: "unreachable", message: AUTH_PROXY_MESSAGE };
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "tracearr": {
      // Tracearr's /health endpoint requires the Bearer token, so it doubles
      // as an auth probe: 401/403 → bad key, 2xx → reachable + authenticated.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "jellystat": {
      // JellyStat's authenticate middleware guards /stats: a missing/empty key
      // → 401, a wrong key → 403, and (notably) 404 when the server has no API
      // keys configured at all. getLibraryOverview is a cheap authenticated GET
      // that exercises all of these, so it doubles as the auth probe.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("x-api-token", apiKey);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid or missing API key" };
      if (res.status === 404)
        return {
          kind: "auth_failed",
          message: "No API keys configured in JellyStat — create one in its Settings",
        };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "rtorrent": {
      // rtorrent has no GET endpoint — POST a tiny XML-RPC system.listMethods
      // to the instance's XML-RPC mount (/RPC2 unless overridden, #504). Basic and Digest are both answered, so a 401 that
      // survives the retry gets its challenge inspected before deciding whether
      // credentials or the server's auth scheme need attention. A well-formed
      // <methodResponse> (even a <fault>) means we reached an XML-RPC endpoint
      // and authenticated; an HTML body (e.g. the ruTorrent UI) means the URL
      // points somewhere else.
      const rpcPath = input.rpcPath || RTORRENT_DEFAULT_RPC_PATH;
      const url = buildUrl(
        baseUrl,
        apiBasePathFor(serviceId, input.rpcPath),
        defaults.pingPath,
      );
      const extra: Record<string, string> = { "Content-Type": "text/xml" };
      // basicAuthHeader sends if EITHER field is set (a token-in-password /
      // empty-username setup is valid). A Digest server rejects Basic, and
      // fetchWithDigestRetry answers the challenge.
      const basic = basicAuthHeader(username, password);
      if (basic) extra["Authorization"] = basic;
      const res = await fetchWithDigestRetry(
        url,
        {
          method: "POST",
          body: '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>',
          signal,
        },
        makeHeaders(extra),
        username,
        password,
        digestSessionKey(input.instanceId, baseUrl),
      );
      if (res.status === 401)
        return classifyUnauthorized(res, username, password);
      if (res.status === 403) {
        return {
          kind: "auth_failed",
          message: `RPC access forbidden — check ${rpcPath} server or reverse-proxy access rules`,
        };
      }
      if (res.status === 404) {
        return {
          kind: "unreachable",
          message: `Nothing at ${rpcPath}. If your server mounts XML-RPC elsewhere (e.g. /xmlrpc), set the XML-RPC path`,
        };
      }
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      const text = await res.text();
      if (text.includes("<methodResponse")) return { kind: "ok" };
      return {
        kind: "unreachable",
        message: `Not an XML-RPC endpoint at ${rpcPath}: check the URL and XML-RPC path`,
      };
    }

    case "transmission": {
      // Transmission has no GET endpoint — POST a tiny session-get to
      // /transmission/rpc. HTTP Basic auth (if configured) is checked BEFORE
      // the CSRF layer, so a wrong password → 401/403. A correct (or absent)
      // credential with no CSRF token → 409 carrying X-Transmission-Session-Id,
      // which both proves we reached Transmission AND that auth passed. A rare
      // 200 with result:"success" (server not enforcing CSRF) is also ok.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const extra: Record<string, string> = { "Content-Type": "application/json" };
      const basic = basicAuthHeader(username, password);
      if (basic) extra["Authorization"] = basic;
      const res = await fetchWithDigestRetry(
        url,
        {
          method: "POST",
          body: JSON.stringify({ method: "session-get" }),
          signal,
        },
        makeHeaders(extra),
        username,
        password,
        digestSessionKey(input.instanceId, baseUrl),
      );
      if (res.status === 401) return classifyUnauthorized(res, username, password);
      if (res.status === 403)
        return { kind: "auth_failed", message: "Wrong username or password" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.status === 409 && res.headers.get("x-transmission-session-id"))
        return { kind: "ok" };
      if (res.ok) {
        try {
          const json = (await res.json()) as { result?: string } | null;
          if (json?.result === "success") return { kind: "ok" };
        } catch {
          // fall through
        }
      }
      return {
        kind: "unreachable",
        message: "Not a Transmission RPC endpoint — check the URL points at /transmission/rpc",
      };
    }

    case "deluge": {
      // Deluge answers EVERYTHING with HTTP 200 — a wrong password is
      // `{result: false, error: null}`, not a 401 — so this probe reads the
      // body, the way the qBittorrent case reads "Ok."/"Fails.".
      //
      // It then asks one extra question, because Deluge's most common real
      // failure is not credentials: deluge-web is a proxy to a separate
      // deluged daemon, and while it is detached every core.* call answers
      // "Unknown method" and the Downloads screen is silently empty. Reporting
      // "ok" there would be a false green of exactly the kind the Bindery
      // /health note warns about, so a detached daemon is surfaced instead.
      //
      // Deliberately read-only: it does NOT run web.connect. Attaching the
      // shared deluge-web process to a daemon is a side effect no health poll
      // should have — the API layer does that on the first real request
      // (services/deluge-api.ts), and the next poll then sees it connected.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const rpc = (method: string, id: number) =>
        fetch(url, {
          method: "POST",
          // Bare content type: Deluge <= 2.0.5 string-compares this header and
          // rejects the `; charset=utf-8` most HTTP stacks would append.
          headers: makeHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ method, params: method === "auth.login" ? [password] : [], id }),
          signal,
        });

      const res = await rpc("auth.login", 1);
      // A proxy in front of Deluge can still produce real status codes.
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Wrong password" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      // GET /json is 405 and a wrong base path is 404 — we POST, so a 405 here
      // means something other than Deluge is answering.
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };

      let login: { result?: unknown; error?: { message?: string } | null };
      try {
        login = (await res.json()) as typeof login;
      } catch {
        return {
          kind: "unreachable",
          message: "Not a Deluge JSON-RPC endpoint — check the URL points at the Web UI",
        };
      }
      if (login.error) {
        return {
          kind: "unreachable",
          message: `Deluge rejected the request: ${login.error.message ?? "unknown error"}`,
        };
      }
      if (login.result !== true) {
        return { kind: "auth_failed", message: "Wrong password" };
      }

      // Authenticated. Now the daemon question. The session cookie rides along
      // in the platform jar for this second call on the same connection.
      try {
        const connRes = await rpc("web.connected", 2);
        if (connRes.ok) {
          const conn = (await connRes.json()) as { result?: unknown };
          if (conn.result === false) {
            return {
              kind: "unreachable",
              message:
                "Signed in, but Deluge's Web UI is not connected to the deluged daemon — connect it in the Deluge Web UI",
            };
          }
        }
      } catch {
        // The daemon question is a bonus; a failure to ask it must not turn a
        // good credential into a bad verdict.
      }
      return { kind: "ok" };
    }

    case "radarr":
    case "sonarr":
    case "lidarr":
    case "prowlarr":
    // Bindery is not an *arr, but /api/v1/system/status behaves identically:
    // 200 JSON with a valid X-Api-Key, 401 without. (Its /api/v1/health is on
    // the server's unauthenticated allowlist, which is why SERVICE_DEFAULTS
    // points the probe at /system/status instead.) An install running in
    // "disabled" or "local only" auth mode answers 200 with no key at all;
    // that is a reachable server by any measure, so "ok" is the right verdict.
    case "bindery":
    case "bazarr": {
      // *arr family: /system/status returns 200 with X-Api-Key, 401 without.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("X-Api-Key", apiKey);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) {
        // A 200 that isn't JSON is almost always an auth-proxy login page
        // standing in for the API (issue #239). Reporting "ok" here would light
        // the health dot green and pass Test Connection, then crash the data
        // screen — so flag the proxy instead.
        const ct = res.headers.get("content-type");
        if (ct?.toLowerCase().includes("application/json")) return { kind: "ok" };
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude its API path from the proxy.",
        };
      }
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "jackett": {
      // Jackett's apikey is a query param, and only the results/Torznab routes
      // validate it (the admin REST API wants the admin-password cookie). The
      // Torznab meta endpoint t=indexers is the cheapest authenticated GET —
      // it lists configured indexers without querying any tracker. Bad key →
      // 401; a 200 HTML body means an auth proxy (or the Jackett UI) answered
      // instead of the Torznab endpoint.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath, {
        t: "indexers",
        configured: "true",
        apikey: apiKey,
      });
      const res = await fetch(url, { method: "GET", headers: makeHeaders(), signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      const text = await res.text();
      if (text.includes("<indexers")) return { kind: "ok" };
      // Jackett reports a bad apikey as a Torznab <error> document on some
      // versions instead of a 401 — surface that as an auth failure.
      if (text.includes("<error"))
        return { kind: "auth_failed", message: "Invalid API key" };
      return {
        kind: "unreachable",
        message:
          "Got an HTML page instead of the Torznab API. The service may be behind an auth proxy (Authentik/Authelia) — exclude /api from the proxy.",
      };
    }

    case "unraid": {
      // unRAID's official API is GraphQL-only: POST /graphql with X-Api-Key.
      // Probe with a real authenticated query (array state) so a wrong or
      // permission-less key is distinguished from an unreachable server.
      // GraphQL auth failures can arrive EITHER as HTTP 401/403 OR as HTTP 200
      // with an errors[] array (extensions.code UNAUTHENTICATED / FORBIDDEN) —
      // handle both.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const headers = makeHeaders({
        "Content-Type": "application/json",
        Accept: "application/json",
      });
      if (apiKey) headers.set("X-Api-Key", apiKey);
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ query: "query Probe { array { state } }" }),
        signal,
      });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      const ct = res.headers.get("content-type");
      if (!ct?.toLowerCase().includes("application/json"))
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude /graphql from the proxy.",
        };
      try {
        const json = (await res.json()) as {
          data?: { array?: { state?: string } };
          errors?: Array<{ message?: string; extensions?: { code?: string } }>;
        } | null;
        if (json?.data?.array?.state) return { kind: "ok" };
        const err = json?.errors?.[0];
        if (json?.errors?.length) {
          // errors-without-data has two realistic causes: a bad key
          // (UNAUTHENTICATED) or a key missing the Array read scope
          // (FORBIDDEN) — both are fixed in unRAID's API key settings.
          return {
            kind: "auth_failed",
            message:
              err?.extensions?.code === "FORBIDDEN"
                ? "API key lacks permission to read the array — grant it in unRAID's API key settings"
                : err?.message || "Invalid API key",
          };
        }
        return { kind: "unreachable", message: "Unexpected GraphQL response" };
      } catch {
        return { kind: "unreachable", message: "Invalid JSON response" };
      }
    }

    case "tdarr": {
      // Tdarr auth is optional server-side (set via the server's `auth` config
      // var) — a bad/missing key when auth is required surfaces as 401/403; a
      // server with auth disabled just ignores X-Api-Key entirely, so an empty
      // key still probes "ok". /status is a cheap, always-available GET.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("X-Api-Key", apiKey);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403) {
        return {
          kind: "auth_failed",
          message: apiKey ? "Invalid API key" : "Server requires an API key",
        };
      }
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) {
        const ct = res.headers.get("content-type");
        if (ct?.toLowerCase().includes("application/json")) return { kind: "ok" };
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude its API path from the proxy.",
        };
      }
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "autobrr": {
      // /healthz/liveness is anonymous (it answers 200 with or without a key),
      // so the probe hits /release/stats instead — the cheapest X-API-Token-
      // validated GET: 200 JSON with a valid key, 401 without.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/release/stats");
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("X-API-Token", apiKey);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) {
        // Same auth-proxy guard as the *arr case (issue #239): a 200 that
        // isn't JSON is a login page standing in for the API.
        const ct = res.headers.get("content-type");
        if (ct?.toLowerCase().includes("application/json")) return { kind: "ok" };
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude its API path from the proxy.",
        };
      }
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "navidrome": {
      // Navidrome has no API key: server/subsonic/middlewares.go:validateCredentials
      // accepts only p / t+s / jwt. We send the salted token so the password
      // never travels in the clear, computed exactly as upstream recomputes it.
      //
      // THE trap: every Subsonic error is HTTP 200. sendResponse in
      // server/subsonic/api.go sets no status for failures, so a wrong password
      // arrives as a perfectly healthy 200 whose BODY says status "failed" with
      // error code 40. Keying on res.status alone reports "connected".
      const salt = randomSalt();
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/rest/ping", {
        u: username,
        t: subsonicToken(password, salt),
        s: salt,
        v: SUBSONIC_API_VERSION,
        c: SUBSONIC_CLIENT,
        f: "json",
      });
      const res = await fetch(url, {
        method: "GET",
        headers: makeHeaders({ Accept: "application/json" }),
        signal,
      });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Wrong username or password" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        // A 200 that isn't JSON is an auth proxy's login page, not Navidrome
        // (issue #239) — /rest/ping always answers JSON when f=json.
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude /rest and /api from the proxy.",
        };
      }
      const envelope = readSubsonicEnvelope(body);
      if (!envelope)
        return { kind: "unreachable", message: "Not a Subsonic response" };
      if (envelope.status === "ok") return { kind: "ok" };
      const code = envelope.error?.code ?? 0;
      const message = subsonicErrorMessage(code, envelope.error?.message);
      return isSubsonicAuthError(code)
        ? { kind: "auth_failed", message }
        : { kind: "unreachable", message };
    }

    case "cleanuparr": {
      // The anonymous /health ping can't validate the key, so the probe hits
      // /api/jobs — a tiny (≤6 rows) [Authorize]-guarded GET: 200 JSON with a
      // valid X-Api-Key, 401 without. apiBasePath is empty (root-mounted
      // /health), so the /api prefix is spelled here.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/api/jobs");
      const headers = makeHeaders({ Accept: "application/json" });
      if (apiKey) headers.set("X-Api-Key", apiKey);
      const res = await fetch(url, { method: "GET", headers, signal });
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) {
        // Same auth-proxy guard as the *arr case (issue #239).
        const ct = res.headers.get("content-type");
        if (ct?.toLowerCase().includes("application/json")) return { kind: "ok" };
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude /api from the proxy.",
        };
      }
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "nzbhydra2": {
      // NZBHydra2 answers HTTP 200 for EVERYTHING, errors included: its
      // ExternalApi @ExceptionHandler returns a newznab <error code="100"/>
      // document with the default 200 status, so a wrong key never surfaces as
      // a 401 and the body is the only signal.
      //
      // The pingPath (/actuator/health/ping) is anonymous — it answers 200 with
      // or without a key — so the probe uses the newznab caps endpoint instead.
      // caps is also the only endpoint we call that is NOT behind NZBHydra2's
      // auth.allowApiStats flag, so a user who turned that off still gets a
      // green dot and a working search rather than a bogus "invalid key".
      // apiBasePath is empty, so /api is spelled here.
      const url = buildUrl(baseUrl, defaults.apiBasePath, "/api", {
        t: "caps",
        o: "json",
        apikey: apiKey,
      });
      const headers = makeHeaders({ Accept: "application/json" });
      const res = await fetch(url, { method: "GET", headers, signal });
      // Not reachable on a stock install, but a reverse proxy in front of
      // NZBHydra2 may answer these itself.
      if (res.status === 401 || res.status === 403)
        return { kind: "auth_failed", message: "Invalid API key" };
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (!res.ok)
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      const text = await res.text();
      // Auth-proxy guard (#239): a 200 that is really an HTML login page.
      if (/^\s*<(!doctype\s+html|html)/i.test(text))
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude /api from the proxy.",
        };
      // o=json fixes the format of the SUCCESS path only; the error path still
      // content-negotiates, so a rejected key can come back as XML either way.
      const xmlError = readHydraXmlError(text);
      if (xmlError) return { kind: "auth_failed", message: xmlError };
      try {
        const body = JSON.parse(text);
        // `server` present means real caps — checked before the error probe so
        // a future field named `code` on a good response can't read as failure.
        if (body?.server) return { kind: "ok" };
        const jsonError = readHydraJsonError(body);
        if (jsonError) return { kind: "auth_failed", message: jsonError };
        return { kind: "unreachable", message: "Unrecognized caps response" };
      } catch {
        return { kind: "unreachable", message: "Invalid JSON response" };
      }
    }

    case "pihole": {
      // Pi-hole v6 only. pingPath (/info/login) is registered auth-not-required
      // in FTL's src/api/api.c, so it answers 200 with any password at all —
      // the same false green as Autobrr's /healthz/liveness and NZBHydra2's
      // /actuator/health/ping. The credential is checked at /auth.
      //
      // THE constraint on this case: hooks/use-service-health.ts runs
      // checkInstanceHealth for every enabled instance every 30s, and FTL's
      // webserver.api.max_sessions defaults to 16 with a 30-minute idle TTL. A
      // probe that logged in each cycle would burn every seat in ~8 minutes and
      // lock the user out of their own admin UI. So: VALIDATE an existing
      // session first (free, and it refreshes the idle timer), and only log in
      // when there is none — handing the new SID to the cache the data layer
      // reads, exactly as input.instanceId already keys the Digest nonce cache.
      const authUrl = buildUrl(baseUrl, defaults.apiBasePath, "/auth");
      const cachedSid = input.instanceId ? getPiholeSid(input.instanceId) : null;

      // GET /api/auth is itself auth-not-required, so it doubles as the "is
      // there a v6 API here at all" question — v5 has no /api mount.
      const checkHeaders = makeHeaders({ Accept: "application/json" });
      if (cachedSid) checkHeaders.set(PIHOLE_SID_HEADER, cachedSid);
      const check = await fetch(authUrl, {
        method: "GET",
        headers: checkHeaders,
        signal,
      });

      if (check.status >= 500)
        return { kind: "unreachable", message: `Server error ${check.status}` };

      if (check.status === 404) {
        // Either a v5 host (whose entire API is /admin/api.php) or a URL that
        // is not a Pi-hole. Ask v5's own endpoint so the message is actionable
        // rather than a bare "unexpected status 404".
        const root = baseUrl.replace(/\/+$/, "");
        const v5 = await fetch(`${root}/admin/api.php?status`, {
          method: "GET",
          headers: makeHeaders({ Accept: "application/json" }),
          signal,
        }).catch(() => null);
        if (v5?.ok) {
          const text = await v5.text().catch(() => "");
          if (/"(status|domains_being_blocked)"\s*:/.test(text)) {
            return {
              kind: "unreachable",
              message:
                "This is Pi-hole v5. Dashboarr needs Pi-hole v6 or newer — update Pi-hole, then try again.",
            };
          }
        }
        // The single most common setup mistake, and one the generic auth-proxy
        // message below would misdiagnose: /admin is the URL the web UI shows,
        // but buildUrl turns it into /admin/api/... which 404s.
        return {
          kind: "unreachable",
          message:
            "No Pi-hole v6 API here. Use the web server root (e.g. http://pi.hole), not the /admin page.",
        };
      }

      // Auth-proxy guard (#239): a 200 that is really an HTML login page.
      const checkType = check.headers.get("content-type");
      if (check.ok && !checkType?.toLowerCase().includes("application/json")) {
        return {
          kind: "unreachable",
          message:
            "Got an HTML page instead of the API. The service may be behind an auth proxy (Authentik/Authelia) — exclude /api from the proxy.",
        };
      }
      if (check.ok) {
        const current = (await check.json().catch(() => null)) as
          | PiholeAuthResponse
          | null;
        // valid:true means the cached SID is still live, OR this Pi-hole has no
        // password set at all. Either way there is nothing left to prove, and
        // no new session was created.
        if (current?.session?.valid === true) return { kind: "ok" };
      }

      // The cached SID is stale (or there was none). Clear it BEFORE logging
      // in, or dedupedPiholeLogin below would hand the same dead SID straight
      // back. Conditional, so it cannot clobber a replacement another caller
      // has already published.
      if (input.instanceId && cachedSid) {
        invalidatePiholeSid(input.instanceId, cachedSid);
      }

      // One login attempt, classifying every failure into a probe verdict.
      const attemptLogin = async (): Promise<string> => {
        const login = await fetch(authUrl, {
          method: "POST",
          headers: makeHeaders({
            "Content-Type": "application/json",
            Accept: "application/json",
          }),
          body: JSON.stringify({ password }),
          signal,
        });
        if (login.status >= 500)
          throw new ProbeVerdict({
            kind: "unreachable",
            message: `Server error ${login.status}`,
          });

        const loginBody = await login.json().catch(() => null);
        const ftl = readFtlError(loginBody);

        if (login.status === 401 || login.status === 403 || login.status === 429) {
          // One status, two unrelated problems. Only error.key separates them,
          // and telling someone their password is wrong when the real problem
          // is a full session pool sends them to change a working password —
          // which invalidates every session and makes it worse.
          if (ftl?.key === "api_seats_exceeded")
            throw new ProbeVerdict({
              kind: "unreachable",
              message: SEATS_EXCEEDED_MESSAGE,
            });
          if (login.status === 429)
            throw new ProbeVerdict({
              kind: "auth_failed",
              message:
                ftl?.message ?? "Too many login attempts — Pi-hole is rate-limiting",
            });
          throw new ProbeVerdict({
            kind: "auth_failed",
            message: password
              ? ftl?.message || "Wrong password"
              : "This Pi-hole needs its web password",
          });
        }
        if (!login.ok)
          throw new ProbeVerdict({
            kind: "unreachable",
            message: `Unexpected status ${login.status}`,
          });

        const session = (loginBody as PiholeAuthResponse | null)?.session;
        if (!session?.valid)
          throw new ProbeVerdict({
            kind: "auth_failed",
            message: session?.message || "Wrong password",
          });
        // "" is the no-password-configured case, and is a real session.
        return session.sid ?? "";
      };

      try {
        if (input.instanceId) {
          // A SAVED instance shares the data layer's in-flight login. Without
          // this the health poll and the screen's first query each mint their
          // own session on a cold start — two of sixteen seats, one of them
          // orphaned because only the last writer is cached.
          await dedupedPiholeLogin(input.instanceId, attemptLogin);
          return { kind: "ok" };
        }
        // Testing an UNSAVED form: there is no instance to cache against, so
        // give the seat straight back. Without this, sixteen taps of Test
        // Connection lock the user out for thirty minutes.
        const sid = await attemptLogin();
        if (sid) {
          await fetch(authUrl, {
            method: "DELETE",
            headers: makeHeaders({ [PIHOLE_SID_HEADER]: sid }),
            signal,
          }).catch(() => undefined);
        }
        return { kind: "ok" };
      } catch (err) {
        if (err instanceof ProbeVerdict) return err.result;
        // We joined a login started by the data layer and it failed. Its
        // message already went through piholeErrorMessage, so it is
        // user-facing (a wrong password, or the seat-exhaustion text).
        const message = err instanceof Error ? err.message : undefined;
        if (message === SEATS_EXCEEDED_MESSAGE)
          return { kind: "unreachable", message };
        return {
          kind: "auth_failed",
          message: message || "Pi-hole authentication failed",
        };
      }
    }

    case "maintainerr": {
      // Maintainerr's own API is unauthenticated, so /api/health/live answers
      // 200 on any reachable instance. A 401/403 therefore comes from a reverse
      // proxy in front of it: send optional Basic (upgrading to Digest) and
      // treat a rejection as an auth failure, mirroring Glances.
      const url = buildUrl(baseUrl, defaults.apiBasePath, defaults.pingPath);
      const extra: Record<string, string> = {};
      const basic = basicAuthHeader(username, password);
      if (basic) extra["Authorization"] = basic;
      const res = await fetchWithDigestRetry(
        url,
        { method: "GET", signal },
        makeHeaders(extra),
        username,
        password,
        digestSessionKey(input.instanceId, baseUrl),
      );
      if (res.status === 401 || res.status === 403) {
        return classifyUnauthorized(res, username, password);
      }
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "adguard": {
      // No username/password on the form means the user intends a "userless"
      // instance (AGH's own auth middleware is fully bypassed when zero users
      // are configured server-side — internal/home/auth.go), not an
      // unconfigured one. Probe with a credential-free GET instead of POSTing
      // an empty login, which would 403 against a real (credentialed) AGH.
      if (!username && !password) {
        const res = await fetch(buildUrl(baseUrl, defaults.apiBasePath, "/status"), {
          method: "GET",
          headers: makeHeaders(),
          signal,
        });
        if (res.status >= 500)
          return { kind: "unreachable", message: `Server error ${res.status}` };
        const contentType = res.headers.get("content-type");
        if (res.status === 401 || res.status === 403) {
          const body = await res.text().catch(() => "");
          if (looksLikeHtml(contentType, body)) {
            return { kind: "unreachable", message: AUTH_PROXY_MESSAGE };
          }
          return {
            kind: "auth_failed",
            message:
              "This AdGuard Home requires a username and password — enter the admin credentials you use to sign into its web UI.",
          };
        }
        if (res.ok) {
          const body = await res.text().catch(() => "");
          if (looksLikeHtml(contentType, body)) {
            return { kind: "unreachable", message: AUTH_PROXY_MESSAGE };
          }
          try {
            const parsed = JSON.parse(body) as { version?: unknown } | null;
            if (parsed && typeof parsed === "object" && typeof parsed.version === "string") {
              return { kind: "ok" };
            }
          } catch {
            // Fall through to unexpected response below.
          }
          return {
            kind: "unreachable",
            message: "Unexpected response — check that the URL points to AdGuard Home",
          };
        }
        return { kind: "unreachable", message: `Unexpected status ${res.status}` };
      }

      // Cookie-session auth (the qBittorrent shape): POST /control/login and
      // read the plain-text/empty body, never a JSON envelope like Pi-hole's.
      const res = await fetch(buildUrl(baseUrl, defaults.apiBasePath, "/login"), {
        method: "POST",
        headers: makeHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ name: username, password }),
        signal,
      });
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.status === 429) {
        // Login rate limiter (internal/home/authratelimiter.go) — distinct
        // from a wrong password, same reasoning as Pi-hole's api_seats_exceeded
        // split: telling the user "wrong password" here would send them to
        // change a working one, which does not fix a rate limit.
        const retryAfter = res.headers.get("retry-after");
        return {
          kind: "auth_failed",
          message: retryAfter
            ? `Too many login attempts — AdGuard Home is rate-limiting for ${retryAfter}s`
            : "Too many login attempts — AdGuard Home is rate-limiting",
        };
      }
      const contentType = res.headers.get("content-type");
      if (res.status === 401 || res.status === 403) {
        const body = await res.text().catch(() => "");
        if (looksLikeHtml(contentType, body)) {
          return { kind: "unreachable", message: AUTH_PROXY_MESSAGE };
        }
        return {
          kind: "auth_failed",
          message: body.trim() || "Wrong username or password",
        };
      }
      if (res.ok) {
        const body = await res.text().catch(() => "");
        if (looksLikeHtml(contentType, body)) {
          return { kind: "unreachable", message: AUTH_PROXY_MESSAGE };
        }
        return { kind: "ok" };
      }
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    case "beszel": {
      // PocketBase auth-with-password (the qBittorrent/AdGuard shape: login
      // endpoint + bearer token, never HTTP Basic). Wrong credentials answer
      // 400 with {message}, NOT 401 — confirmed live against a v0.19.0 hub.
      // Try `_superusers` first (the setup-wizard admin account, bypasses
      // per-system sharing rules), falling back to `users` on a 400 since a
      // hub may only grant a non-admin account — see lib/beszel-session.ts.
      const tryLogin = (collection: "_superusers" | "users") =>
        fetch(buildUrl(baseUrl, defaults.apiBasePath, `/collections/${collection}/auth-with-password`), {
          method: "POST",
          headers: makeHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ identity: username, password }),
          signal,
        });

      let res = await tryLogin("_superusers");
      if (res.status >= 500)
        return { kind: "unreachable", message: `Server error ${res.status}` };
      if (res.status === 400) {
        res = await tryLogin("users");
        if (res.status >= 500)
          return { kind: "unreachable", message: `Server error ${res.status}` };
      }
      if (res.status === 400) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        return { kind: "auth_failed", message: body?.message || "Wrong email or password" };
      }
      if (res.ok) return { kind: "ok" };
      return { kind: "unreachable", message: `Unexpected status ${res.status}` };
    }

    default: {
      // Exhaustiveness check — a new ServiceId without a probe case fails here.
      const _exhaustive: never = serviceId;
      return {
        kind: "unreachable",
        message: `Unsupported service: ${String(_exhaustive)}`,
      };
    }
  }
}
