import {
  SAB_QUEUE_PAGE_SIZE,
  readSabQueueSnapshot,
  type SabQueueOrderRead,
  type SabQueueQuery,
} from "@/lib/sab-queue-snapshot";
import type { SabQueue, SabQueueSlot } from "@/lib/types";

export type SabQueueMove = "top" | "up" | "down" | "bottom";

/**
 * Whether a move would take the job anywhere, going by the position on
 * screen: Top and Up need a job above it, Down and Bottom one below.
 */
export function sabQueueMoveAvailable(
  move: SabQueueMove,
  position: number,
  length: number,
): boolean {
  return move === "top" || move === "up" ? position > 0 : position < length - 1;
}

/**
 * Where the queue position card stands after a move:
 * - moving: the move is being resolved and sent;
 * - reading: SAB answered, and the order on screen is still from before;
 * - failed: the read after the move failed and none is running, so the card
 *   says so and offers a retry (it is also retried on its own, on the
 *   snapshot's schedule);
 * - idle: the order on screen was read after the last move, or there was none.
 * The buttons wait in every state but idle: the position they go by is old.
 */
export type SabQueueMoveStatus = "idle" | "moving" | "reading" | "failed";

export function sabQueueMoveStatus(
  moving: boolean,
  // When SAB answered the last move (SabMoveOutcome.at).
  movedAt: number | undefined,
  order: SabQueueOrderRead,
): SabQueueMoveStatus {
  if (moving) return "moving";
  if (movedAt === undefined || order.readAt >= movedAt) return "idle";
  return order.failedAt > movedAt && !order.reading ? "failed" : "reading";
}

// The job left the queue (finished, failed or deleted) before it could move.
export class SabJobNotQueuedError extends Error {
  constructor() {
    super("This download is no longer in the queue.");
    this.name = "SabJobNotQueuedError";
  }
}

// What mode=switch's value2 gets: the job to move next to, or an index.
export type SabQueueMoveTarget = string | number;

/**
 * The target, from `slots` read as one window starting at `start` of a queue
 * of `length` jobs: a job's id, null when the job is already there, or
 * undefined when the window doesn't reach the job or the neighbour needed.
 */
function targetInWindow(
  slots: SabQueueSlot[],
  start: number,
  length: number,
  nzoId: string,
  move: Exclude<SabQueueMove, "top">,
): string | null | undefined {
  if (move === "bottom") {
    const last = slots[slots.length - 1];
    if (!last || start + slots.length < length) return undefined;
    return last.nzo_id === nzoId ? null : last.nzo_id;
  }
  const at = slots.findIndex((s) => s.nzo_id === nzoId);
  if (at < 0) return undefined;
  if (move === "up") {
    if (start + at === 0) return null;
    return at > 0 ? slots[at - 1].nzo_id : undefined;
  }
  if (start + at === length - 1) return null;
  return at + 1 < slots.length ? slots[at + 1].nzo_id : undefined;
}

/**
 * What to hand mode=switch for a move, read when the button is tapped (#515).
 *
 * An index is applied to the queue SAB holds when the request lands, not the
 * one on screen: with [A, B, C, D] shown, Up for C is index 1, and if A and B
 * finish first SAB applies it to [C, D] and moves C down. So Up, Down and
 * Bottom name a job instead, which is SAB's documented form, taken from a
 * fresh read: the one just above, the one just below, or the last.
 * NzbQueue.switch takes the job out and puts it in that job's slot, which
 * lands it just above that job when it was higher up and just below it when
 * it was lower. Jobs finishing elsewhere don't change that, and a target that
 * leaves between the read and the switch makes SAB answer -1 instead of
 * moving. Top stays index 0: SAB resolves it under its queue lock, so it is
 * always the head at that moment, and moves the job up or not at all.
 *
 * What's left is the one request between the read and the switch. If another
 * client reorders the queue in it, SAB moves the job to the named job's slot
 * wherever that is now, so Up can end lower; a job added in it stays below
 * the one Bottom named. SAB can't rule that out: switch has no condition to
 * check first (api.py _api_switch), it is the only call that moves one job,
 * and its answer is the new position, not where the job came from, so the
 * app can't tell from it which way the job went.
 *
 * The read is one window of the queue around where the job was last seen
 * (`hint`), or around the end for Bottom, and once more around where that
 * read found it, or found the end. When neither settles it, the whole queue is
 * read, with the snapshot's consistency checks.
 *
 * null when the job is already there. Throws SabJobNotQueuedError when the job
 * is no longer queued.
 */
export async function resolveSabQueueMove(
  read: (query: SabQueueQuery) => Promise<SabQueue>,
  nzoId: string,
  move: SabQueueMove,
  hint: { position: number; length: number },
): Promise<SabQueueMoveTarget | null> {
  if (move === "top") return 0;
  let around = move === "bottom" ? hint.length : hint.position;
  for (let attempt = 0; attempt < 2; attempt++) {
    const start = Math.max(0, around - SAB_QUEUE_PAGE_SIZE / 2);
    const window = await read({ start, limit: SAB_QUEUE_PAGE_SIZE });
    const slots = window.slots ?? [];
    const length = Number(window.noofslots) || 0;
    const target = targetInWindow(slots, start, length, nzoId, move);
    if (target !== undefined) return target;
    const at = slots.findIndex((s) => s.nzo_id === nzoId);
    if (move !== "bottom" && at < 0) break;
    around = move === "bottom" ? length : start + at;
  }
  const whole = await readSabQueueSnapshot(read, undefined);
  if (!whole.slots.some((s) => s.nzo_id === nzoId)) throw new SabJobNotQueuedError();
  return targetInWindow(whole.slots, 0, whole.slots.length, nzoId, move) ?? null;
}
