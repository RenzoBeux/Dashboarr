import { serviceRequest, HttpError } from "@/lib/http-client";
import type {
  MaintainerrBulkMediaResponse,
  MaintainerrCollection,
  MaintainerrCollectionMediaPage,
  MaintainerrHealth,
  MaintainerrMediaData,
  MaintainerrVersion,
} from "@/lib/types";

// Maintainerr API notes:
//   - Maintainerr ships no auth on its own API (it expects reverse-proxy
//     protection), so Dashboarr registers it as userPass + httpAuth: any
//     Basic/Digest credentials ride along, and nothing is sent on an open LAN.
//   - apiBasePath is "" (the anonymous /api/health/live ping is root-mounted),
//     so every path here carries its own /api prefix (the Cleanuparr pattern).
//   - GET /api/app/status and /api/collections/media/count answer with a
//     text/html content type: upstream returns a JSON.stringify'd string (a
//     bare number for the count), which Express res.send stamps as text/html.
//     Both pass allowTextBody so the transport does not mistake the payload for
//     a proxy login page; the status body is single-encoded JSON that
//     parseVersionStatus parses.
// Per-instance routing: every function takes an optional `instanceId`. When
// omitted, the user's active Maintainerr instance is used.

export async function getHealth(instanceId?: string): Promise<MaintainerrHealth> {
  try {
    return await serviceRequest<MaintainerrHealth>("maintainerr", "/api/health", { instanceId });
  } catch (err) {
    // GET /api/health mirrors upstream /ready, which throws HttpException(body,
    // 503) when the database is unreachable, exactly the state this call exists
    // to surface. The 503 body IS the degraded HealthResponse, so return it
    // rather than let the query reject (which would leave the banner dead).
    if (err instanceof HttpError && err.status === 503 && isMaintainerrHealth(err.body)) {
      return err.body;
    }
    throw err;
  }
}

function isMaintainerrHealth(body: unknown): body is MaintainerrHealth {
  if (typeof body !== "object" || body === null) return false;
  // Require both fields to be strings, not merely present, so a proxy's JSON
  // error body cannot be mistaken for a health payload just by carrying the keys.
  const b = body as Record<string, unknown>;
  return typeof b.status === "string" && typeof b.database === "string";
}

export async function getVersion(instanceId?: string): Promise<MaintainerrVersion> {
  const raw = await serviceRequest<MaintainerrVersion | string>(
    "maintainerr",
    "/api/app/status",
    { instanceId, allowTextBody: true },
  );
  return parseVersionStatus(raw);
}

export function getCollections(instanceId?: string): Promise<MaintainerrCollection[]> {
  return serviceRequest<MaintainerrCollection[]>("maintainerr", "/api/collections", { instanceId });
}

/**
 * Total media across all collections (all collection membership, not just the
 * scheduled subset that summarizeCollections counts), or within one collection
 * when `collectionId` is given (GET /api/collections/media/count).
 */
export async function getMediaCount(collectionId?: number, instanceId?: string): Promise<number> {
  const raw = await serviceRequest<number | string>("maintainerr", "/api/collections/media/count", {
    params: collectionId != null ? { collectionId } : undefined,
    instanceId,
    allowTextBody: true,
  });
  // A bare number goes through Express res.send as a text/html string ("42"),
  // so allowTextBody hands it back as a string; coerce it to the number.
  return typeof raw === "string" ? Number(raw) : raw;
}

/**
 * One page of a collection's members (GET /api/collections/media/:id/content/:page,
 * 1-based). Unlike the `media` array GET /api/collections embeds, each item here
 * carries `mediaData` (title, year) from the media server.
 */
export function getCollectionMedia(
  collectionId: number,
  page: number,
  size: number,
  instanceId?: string,
): Promise<MaintainerrCollectionMediaPage> {
  return serviceRequest<MaintainerrCollectionMediaPage>(
    "maintainerr",
    `/api/collections/media/${collectionId}/content/${page}`,
    { params: { size }, instanceId },
  );
}

/**
 * Excludes one item from a collection's rule group, the collection page's
 * "Exclude" action. Goes through POST /api/rules/exclusions/bulk (Maintainerr
 * 3.22+) rather than the singular POST /api/rules/exclusion: only the bulk route
 * also drops the item from the collection, so the singular one would leave it
 * listed (and still scheduled) until the next rule run. The route answers 201
 * with per-item results, so a refused exclusion arrives as code 0 in the body
 * and is rethrown here; a 409 means a rule or collection run held the lock.
 */
export async function excludeFromCollection(
  collectionId: number,
  mediaServerId: string,
  instanceId?: string,
): Promise<void> {
  const response = await serviceRequest<MaintainerrBulkMediaResponse>(
    "maintainerr",
    "/api/rules/exclusions/bulk",
    {
      method: "POST",
      body: JSON.stringify({ mediaIds: [mediaServerId], collectionId, action: 0 }),
      instanceId,
    },
  );
  const failure = bulkFailureMessage(response, mediaServerId);
  if (failure) throw new Error(failure);
}

// An *arr delete plus a media-server rescan can run long, so the default 15s
// serviceRequest timeout is too short.
const HANDLE_TIMEOUT = 120_000;

/**
 * Runs the collection's configured action on a single item immediately,
 * ignoring the retention window. POST /api/collections/media/handle answers
 * 201 with an empty body, so the response (and the countdown) are discarded.
 * `collectionId` must stay a JSON number — upstream's z.number().int() rejects
 * a converted string; `mediaId` is the row's mediaServerId string.
 * Errors: 409 (rule or collection run holds the lock, the action failed, or the
 * action is "do nothing") and 404 (collection or item not found), both with a
 * message body that toastError shows.
 */
export async function runCollectionAction(
  collectionId: number,
  mediaServerId: string,
  instanceId?: string,
): Promise<void> {
  await serviceRequest("maintainerr", "/api/collections/media/handle", {
    method: "POST",
    body: JSON.stringify({ collectionId, mediaId: mediaServerId }),
    instanceId,
    timeout: HANDLE_TIMEOUT,
  });
}

// --- Pure helpers (unit-tested) ---

/**
 * A collection member's display title. Seasons and episodes carry only their
 * own title ("Season 2", an episode name), so a season or episode collection
 * would list rows that can't be told apart; the show is prefixed from
 * parentTitle (season) or grandparentTitle (episode). Null when the media
 * server could not resolve the item.
 */
export function maintainerrMediaTitle(media: MaintainerrMediaData | undefined): string | null {
  if (!media?.title) return null;
  if (media.type === "season" && media.parentTitle) {
    return `${media.parentTitle}, ${media.title}`;
  }
  if (media.type === "episode" && media.grandparentTitle) {
    if (media.parentIndex != null && media.index != null) {
      return `${media.grandparentTitle} S${media.parentIndex}E${media.index}`;
    }
    return `${media.grandparentTitle}, ${media.title}`;
  }
  return media.title;
}

/**
 * The reason a bulk media action failed for `mediaId`, or null when it
 * succeeded. Maintainerr prefixes its own failure messages with "Failed - ",
 * which reads twice inside the app's "Couldn't exclude …" toast, so it is
 * stripped. A missing result counts as a failure: the server answered without
 * confirming the item.
 */
export function bulkFailureMessage(
  response: MaintainerrBulkMediaResponse | null | undefined,
  mediaId: string,
): string | null {
  const result = response?.results?.find((r) => r.mediaId === mediaId);
  if (!result) return "Maintainerr did not confirm the change";
  if (result.code === 1) return null;
  const message = result.message?.replace(/^Failed - /, "").trim();
  return message || "Maintainerr refused the change";
}

/**
 * The date Maintainerr's worker acts on a collection member: its addDate plus
 * the collection's retention window. Null when the collection will not act on
 * it (same predicate as the row label), or for an immediate action, which has
 * no window.
 */
export function maintainerrActionDate(
  addDate: string,
  arrAction: number,
  deleteAfterDays: number | null,
): Date | null {
  if (!maintainerrWillAct(arrAction, deleteAfterDays) || deleteAfterDays == null) return null;
  const added = new Date(addDate).getTime();
  if (Number.isNaN(added)) return null;
  return new Date(added + deleteAfterDays * 86_400_000);
}

/**
 * Normalizes GET /api/app/status. Upstream returns JSON.stringify(status) with a
 * text/html content type, so the transport (allowTextBody) hands us the raw
 * single-encoded JSON string; parse it. If a proxied setup ever labels it
 * application/json, the transport has already parsed it, so an object is
 * returned as-is.
 */
export function parseVersionStatus(raw: MaintainerrVersion | string): MaintainerrVersion {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as MaintainerrVersion;
    } catch {
      // Not valid JSON — fall through and return the raw value below.
    }
  }
  return raw as MaintainerrVersion;
}

// Maintainerr's ServarrAction.DO_NOTHING (enum index 4): the collection keeps
// its members but the worker never deletes or unmonitors them.
const MAINTAINERR_DO_NOTHING = 4;
// ServarrAction.CHANGE_QUALITY_PROFILE (enum index 7) runs immediately, so
// Maintainerr clears its retention window (deleteAfterDays is null) even though
// the worker does act on the collection.
const MAINTAINERR_CHANGE_QUALITY_PROFILE = 7;

/**
 * Whether Maintainerr's worker will act on a collection's members, so its media
 * counts toward the scheduled total and the row shows an action label. True for
 * an immediate action (change quality profile, whose window is cleared) or a
 * retention window with an action other than DO_NOTHING. summarizeCollections
 * and maintainerrActionLabel both gate on this so the count and the label cannot
 * drift (the #392 review bug was exactly that drift).
 */
function maintainerrWillAct(arrAction: number, deleteAfterDays: number | null): boolean {
  if (arrAction === MAINTAINERR_CHANGE_QUALITY_PROFILE) return true;
  return deleteAfterDays != null && arrAction !== MAINTAINERR_DO_NOTHING;
}

/** Rolls a collections list into the two headline dashboard numbers. */
export function summarizeCollections(collections: MaintainerrCollection[]): {
  activeCollections: number;
  totalScheduled: number;
} {
  let activeCollections = 0;
  let totalScheduled = 0;
  for (const c of collections) {
    if (c.isActive) activeCollections += 1;
    // Only media the worker will actually act on counts as "scheduled" (same
    // predicate that decides whether the row gets an action label, so the two
    // cannot drift). Inactive collections are counted separately, not here.
    if (c.isActive && maintainerrWillAct(c.arrAction, c.deleteAfterDays)) {
      totalScheduled += c.mediaCount ?? 0;
    }
  }
  return { activeCollections, totalScheduled };
}

/** The glyph a collection row shows next to its action label. The UI maps each
 *  to a lucide icon; keeping it here (not in the component) means the icon and
 *  the wording are decided together and cannot drift apart. */
export type MaintainerrActionIcon = "delete" | "unmonitor" | "quality" | "none";

export interface MaintainerrAction {
  label: string;
  icon: MaintainerrActionIcon;
}

/**
 * Human wording (and a matching row icon) for what a collection does to its
 * members. Maintainerr's action is not always deletion (it can unmonitor,
 * change a quality profile, or do nothing), so the UI must not promise deletion
 * for every collection (#392 review). CHANGE_QUALITY_PROFILE runs immediately
 * and carries no retention window; every other acting label is "<verb> after N
 * days". When there is nothing to say (no window for the windowed actions, or
 * DO_NOTHING) it returns the neutral "No automatic action" / "none" pair, so the
 * row always has both a label and an icon that agree.
 */
export function maintainerrActionLabel(
  arrAction: number,
  deleteAfterDays: number | null,
): MaintainerrAction {
  if (!maintainerrWillAct(arrAction, deleteAfterDays)) {
    return { label: "No automatic action", icon: "none" };
  }
  // Immediate action carries no retention window (Maintainerr clears it).
  if (arrAction === MAINTAINERR_CHANGE_QUALITY_PROFILE) {
    return { label: "Changes quality profile immediately", icon: "quality" };
  }
  const days = `${deleteAfterDays} day${deleteAfterDays === 1 ? "" : "s"}`;
  // ServarrAction enum indices, from Maintainerr's contracts.
  switch (arrAction) {
    case 0: // DELETE
    case 5: // DELETE_SHOW_IF_EMPTY
      return { label: `Auto-deletes after ${days}`, icon: "delete" };
    case 1: // UNMONITOR_DELETE_ALL
    case 2: // UNMONITOR_DELETE_EXISTING
      return { label: `Unmonitors and deletes after ${days}`, icon: "delete" };
    case 3: // UNMONITOR
    case 6: // UNMONITOR_SHOW_IF_EMPTY
      return { label: `Unmonitors after ${days}`, icon: "unmonitor" };
    default:
      return { label: `Handled after ${days}`, icon: "unmonitor" };
  }
}

// The actions with a hand-run verb below. DO_NOTHING (4) never acts, and an
// action this app doesn't know yet is left out too: it can't say what it does,
// and it could delete.
const RUNNABLE_ACTIONS: ReadonlySet<number> = new Set([0, 1, 2, 3, 5, 6, 7]);

/** Whether a collection's configured action can be run by hand on one item. */
export function maintainerrCanRunAction(arrAction: number): boolean {
  return RUNNABLE_ACTIONS.has(arrAction);
}

export interface MaintainerrActionVerb {
  /** Verb used in the confirm dialog and the toast ("Delete", "Unmonitor", ...). */
  verb: string;
  /** True when the action deletes files (danger tone). */
  destructive: boolean;
  icon: Exclude<MaintainerrActionIcon, "none">;
}

/**
 * Wording, danger flag and icon for the per-item "run action now" button.
 * Delete and unmonitor-and-delete are destructive (danger confirm); unmonitor
 * and the immediate quality-profile change are not. `type` is the collection's
 * media type: Maintainerr runs UNMONITOR_DELETE_EXISTING (2) on a movie
 * collection as a plain Delete (effectiveArrAction in its contracts), since
 * Radarr has nothing else to unmonitor.
 */
export function maintainerrActionVerb(arrAction: number, type?: string): MaintainerrActionVerb {
  switch (arrAction) {
    case 0: // DELETE
    case 5: // DELETE_SHOW_IF_EMPTY
      return { verb: "Delete", destructive: true, icon: "delete" };
    case 2: // UNMONITOR_DELETE_EXISTING
      if (type === "movie") return { verb: "Delete", destructive: true, icon: "delete" };
      return { verb: "Unmonitor and delete", destructive: true, icon: "delete" };
    case 1: // UNMONITOR_DELETE_ALL
      return { verb: "Unmonitor and delete", destructive: true, icon: "delete" };
    case 3: // UNMONITOR
    case 6: // UNMONITOR_SHOW_IF_EMPTY
      return { verb: "Unmonitor", destructive: false, icon: "unmonitor" };
    case 7: // CHANGE_QUALITY_PROFILE
      return { verb: "Change quality profile", destructive: false, icon: "quality" };
    default:
      // Not offered (maintainerrCanRunAction), but assume the worst if it ever is.
      return { verb: "Run the action", destructive: true, icon: "delete" };
  }
}

/** Maps a health payload to the status tone used by the dashboard dots. */
export function maintainerrHealthTone(
  health: MaintainerrHealth | null | undefined,
): "ok" | "degraded" | "down" {
  if (!health) return "down";
  if (health.status === "ok" && health.database === "ok") return "ok";
  return "degraded";
}
