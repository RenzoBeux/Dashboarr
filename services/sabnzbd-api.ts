import { serviceRequest } from "@/lib/http-client";
import type { SabHistory, SabQueue } from "@/lib/types";
import type { SabQueueQuery } from "@/lib/sab-queue-snapshot";

// SABnzbd has a single endpoint at /api?mode=<command>; this module just maps
// each call we care about to the right `mode` + params. Auth (apikey + output)
// is injected by serviceRequest's sabnzbd branch.
//
// Per-instance routing: every function takes an optional `instanceId` that
// scopes the request to a specific SABnzbd instance. When omitted, the user's
// active SAB instance is used (legacy single-instance behavior).

interface SabQueueEnvelope {
  queue: SabQueue;
}

interface SabHistoryEnvelope {
  history: SabHistory;
}

interface SabStatusEnvelope {
  status: boolean;
  error?: string;
}

// --- Queue ---

// mode=queue, whole or sliced (see SabQueueQuery). Unsliced, a few thousand
// jobs come to over a megabyte (#514).
export async function getSabQueue(
  instanceId?: string,
  query: SabQueueQuery = {},
): Promise<SabQueue> {
  const params: Record<string, string | number> = { mode: "queue" };
  if (query.start) params.start = query.start;
  if (query.limit) params.limit = query.limit;
  if (query.status?.length) params.status = query.status.join(",");
  if (query.nzoIds?.length) params.nzo_ids = query.nzoIds.join(",");
  const env = await serviceRequest<SabQueueEnvelope>("sabnzbd", "", {
    params,
    instanceId,
  });
  return env.queue;
}

// The queue's header fields (speed, size left, pause state, speed limit) with a
// single job, for callers that never read the job list. SAB computes the header
// over the whole queue regardless of the window.
export function getSabQueueSummary(instanceId?: string): Promise<SabQueue> {
  return getSabQueue(instanceId, { limit: 1 });
}

export async function getSabHistory(
  limit = 50,
  instanceId?: string,
): Promise<SabHistory> {
  const env = await serviceRequest<SabHistoryEnvelope>("sabnzbd", "", {
    params: { mode: "history", limit },
    instanceId,
  });
  return env.history;
}

// --- Global pause/resume ---

export async function pauseSabAll(instanceId?: string): Promise<void> {
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", {
    params: { mode: "pause" },
    instanceId,
  });
}

export async function resumeSabAll(instanceId?: string): Promise<void> {
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", {
    params: { mode: "resume" },
    instanceId,
  });
}

// --- Speed limit ---

// SAB's `config&name=speedlimit&value=X` treats a bare number as a *percentage*
// of the user's configured max line speed. Appending `K` makes it an absolute
// KB/s limit, which is what we expose (works even when no line speed is set and
// matches how qBittorrent's limit reads). `value=0` clears the limit. The
// current absolute limit comes back on the queue as `speedlimit_abs` (bytes/s).
export async function setSabSpeedLimit(
  kbPerSec: number,
  instanceId?: string,
): Promise<void> {
  const value = kbPerSec > 0 ? `${Math.round(kbPerSec)}K` : "0";
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", {
    params: { mode: "config", name: "speedlimit", value },
    instanceId,
  });
}

// --- Per-slot actions ---

export async function pauseSabSlot(
  nzoId: string,
  instanceId?: string,
): Promise<void> {
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", {
    params: { mode: "queue", name: "pause", value: nzoId },
    instanceId,
  });
}

export async function resumeSabSlot(
  nzoId: string,
  instanceId?: string,
): Promise<void> {
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", {
    params: { mode: "queue", name: "resume", value: nzoId },
    instanceId,
  });
}

export async function deleteSabSlot(
  nzoId: string,
  deleteFiles = false,
  instanceId?: string,
): Promise<void> {
  const params: Record<string, string | number | boolean> = {
    mode: "queue",
    name: "delete",
    value: nzoId,
  };
  if (deleteFiles) {
    params.del_files = 1;
  }
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", { params, instanceId });
}

// --- Queue order (#515) ---

export interface SabMoveResult {
  // The job's new index, -1 when SAB moved nothing (a job gone, same slot).
  position: number;
  // SAB's numeric priority after the move (see moveSabSlot).
  priority: number;
}

// mode=switch: SAB takes the job out and puts it in the slot of `target`
// (NzbQueue.switch), a job's nzo_id or an index into the queue as SAB holds it
// then (resolveSabQueueMove picks which). SAB keeps the queue grouped by
// priority: moving among jobs of another priority can give the job theirs,
// which is why the answer carries the priority too.
export async function moveSabSlot(
  nzoId: string,
  target: string | number,
  instanceId?: string,
): Promise<SabMoveResult> {
  const env = await serviceRequest<{ result?: SabMoveResult }>("sabnzbd", "", {
    params: { mode: "switch", value: nzoId, value2: target },
    instanceId,
  });
  return env.result ?? { position: -1, priority: 0 };
}

export async function deleteSabHistorySlot(
  nzoId: string,
  deleteFiles = false,
  instanceId?: string,
): Promise<void> {
  // SAB's default behavior on history delete is to *move* the row into the
  // Archive view rather than remove it. That doesn't match what users expect
  // when they tap "Delete" on a history entry, so always pass `archive=0` to
  // make the delete final. See https://sabnzbd.org/wiki/configuration/4.5/api.
  const params: Record<string, string | number | boolean> = {
    mode: "history",
    name: "delete",
    value: nzoId,
    archive: 0,
  };
  if (deleteFiles) {
    params.del_files = 1;
  }
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", { params, instanceId });
}

// --- Add NZB by URL ---

export async function addSabUrl(
  url: string,
  category?: string,
  instanceId?: string,
): Promise<void> {
  const params: Record<string, string | number | boolean> = {
    mode: "addurl",
    name: url,
  };
  if (category) params.cat = category;
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", { params, instanceId });
}

// --- Add NZB by file upload ---

export async function addSabFile(
  fileUri: string,
  fileName: string,
  category?: string,
  instanceId?: string,
): Promise<void> {
  // mode=addfile takes the .nzb as a multipart/form-data part named "name".
  // React Native's fetch uploads a { uri, name, type } descriptor as a file
  // part and sets the multipart Content-Type (with boundary) itself —
  // serviceRequest skips its JSON default for FormData bodies.
  const form = new FormData();
  form.append("name", {
    uri: fileUri,
    name: fileName,
    type: "application/x-nzb",
  } as unknown as Blob);
  const params: Record<string, string | number | boolean> = {
    mode: "addfile",
  };
  if (category) params.cat = category;
  await serviceRequest<SabStatusEnvelope>("sabnzbd", "", {
    method: "POST",
    body: form,
    params,
    instanceId,
  });
}
