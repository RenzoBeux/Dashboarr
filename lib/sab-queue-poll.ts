import type { QueryClient } from "@tanstack/react-query";
import type { SabQueue, SabQueueSlot } from "@/lib/types";
import {
  SAB_QUEUE_PAGE_SIZE,
  SAB_SNAPSHOT_MAX_AGE_PER_PAGE_MS,
  SabQueueChangedError,
  isSabSlotActive,
  readSabQueueSnapshot,
  sabQueuePageRequest,
  sabQueueSnapshotKey,
  sabWindowAgrees,
  withSabQueueEtas,
  type SabQueueQuery,
  type SabQueueSnapshot,
} from "@/lib/sab-queue-snapshot";

// Jobs per poll while the queue stays as it was last read.
export const SAB_QUEUE_POLL_SIZE = 10;

// SAB downloads from the first job that isn't paused, so that's where values
// move. A short queue is covered whole.
function pollWindow(slots: readonly SabQueueSlot[]): { start: number; limit: number } {
  const active = slots.findIndex((slot) => isSabSlotActive(slot, false));
  const lastStart = Math.max(0, slots.length - SAB_QUEUE_POLL_SIZE);
  return { start: Math.min(Math.max(active, 0), lastStart), limit: SAB_QUEUE_POLL_SIZE };
}

/**
 * The whole queue for the dashboard card, which sorts, filters and counts every
 * job. SAB can't sort a read and its status filter doesn't match the statuses
 * shown, so a plain limit would hide jobs. Instead each poll reads a few jobs
 * and puts them into the last whole read, the one the Downloads list uses too.
 *
 * The whole queue is read again as soon as the poll shows a change (the counts,
 * the total size, or the order or status of the polled jobs), after any SAB
 * mutation, and at the Downloads list's max age for what no poll shows: a
 * rename, or a move further down.
 */
export async function pollSabQueue(
  client: QueryClient,
  instanceId: string,
  read: (query: SabQueueQuery) => Promise<SabQueue>,
  signal: AbortSignal,
): Promise<SabQueue> {
  const snapshotKey = sabQueueSnapshotKey(instanceId, undefined);
  const state = client.getQueryState<SabQueueSnapshot>(snapshotKey);
  const held = state?.isInvalidated ? undefined : state?.data;
  let head: SabQueue | undefined;
  if (held) {
    const pages = Math.max(1, Math.ceil(held.slots.length / SAB_QUEUE_PAGE_SIZE));
    if (Date.now() - state!.dataUpdatedAt < pages * SAB_SNAPSHOT_MAX_AGE_PER_PAGE_MS) {
      const { start, limit } = pollWindow(held.slots);
      const polled = await read({ start, limit });
      const live = new Map((polled.slots ?? []).map((slot) => [slot.nzo_id, slot]));
      const slots = held.slots.map((slot, index) => ({ ...(live.get(slot.nzo_id) ?? slot), index }));
      if (
        sabWindowAgrees(held, polled, start, limit) &&
        slots.every((slot, i) => slot.status === held.slots[i].status)
      ) {
        return { ...polled, slots: withSabQueueEtas(slots, polled) };
      }
      // Fewer jobs than asked for, from the top: the poll is the whole queue.
      if (start === 0 && live.size < limit) head = polled;
    }
  }

  head ??= await read(sabQueuePageRequest(0));
  try {
    const snapshot = await readSabQueueSnapshot(read, undefined, head, signal);
    // A move cancels the poll: this may be the order from before it.
    if (!signal.aborted) client.setQueryData(snapshotKey, snapshot);
    return { ...head, slots: withSabQueueEtas(snapshot.slots, head) };
  } catch (error) {
    // Too busy to read page by page. One request for everything can't disagree.
    if (error instanceof SabQueueChangedError) return read({});
    throw error;
  }
}
