jest.mock("@/lib/http-client", () => ({ serviceRequest: jest.fn() }));

import { serviceRequest } from "@/lib/http-client";
import {
  SabJobNotQueuedError,
  resolveSabQueueMove,
  sabQueueMoveAvailable,
  sabQueueMoveStatus,
  type SabQueueMove,
} from "@/lib/sab-queue-move";
import type { SabQueueQuery } from "@/lib/sab-queue-snapshot";
import type { SabQueue, SabQueueSlot } from "@/lib/types";
import { moveSabSlot } from "@/services/sabnzbd-api";

const request = serviceRequest as jest.Mock;

describe("sabQueueMoveAvailable", () => {
  it("allows Top and Up below the first job, Down and Bottom above the last", () => {
    expect(["top", "up", "down", "bottom"].map((m) => sabQueueMoveAvailable(m as SabQueueMove, 5, 10)))
      .toEqual([true, true, true, true]);
    expect(sabQueueMoveAvailable("top", 0, 10)).toBe(false);
    expect(sabQueueMoveAvailable("up", 0, 10)).toBe(false);
    expect(sabQueueMoveAvailable("down", 9, 10)).toBe(false);
    expect(sabQueueMoveAvailable("bottom", 9, 10)).toBe(false);
    expect(sabQueueMoveAvailable("down", 0, 1)).toBe(false);
  });
});

describe("sabQueueMoveStatus", () => {
  const order = (readAt: number, failedAt = 0, reading = false) => ({
    readAt,
    failedAt,
    reading,
    error: failedAt ? new Error("Request timed out") : null,
  });

  it("is idle with no move, or once the order was read after it", () => {
    expect(sabQueueMoveStatus(false, undefined, order(1000))).toBe("idle");
    expect(sabQueueMoveStatus(false, 2000, order(2500))).toBe("idle");
    // A failure the good read came after doesn't count.
    expect(sabQueueMoveStatus(false, 2000, order(2500, 2200))).toBe("idle");
  });

  it("waits while the move runs and the order is from before it", () => {
    expect(sabQueueMoveStatus(true, undefined, order(1000))).toBe("moving");
    expect(sabQueueMoveStatus(false, 2000, order(1000, 0, true))).toBe("reading");
    // Failed before the move: the read after it hasn't failed (yet).
    expect(sabQueueMoveStatus(false, 2000, order(1000, 1500))).toBe("reading");
  });

  it("fails once the read after the move failed and none is running", () => {
    expect(sabQueueMoveStatus(false, 2000, order(1000, 2600))).toBe("failed");
    // A retry is running.
    expect(sabQueueMoveStatus(false, 2000, order(1000, 2600, true))).toBe("reading");
  });
});

// A queue of job ids that answers mode=queue windows and mode=switch the way
// SABnzbd 5.1.3 does (NzbQueue.queue_info, NzbQueue.switch).
class FakeQueue {
  reads: SabQueueQuery[] = [];
  // Runs before each read is answered, `n` counting from 0.
  beforeRead?: (n: number) => void;

  constructor(public ids: string[]) {}

  read = async (query: SabQueueQuery): Promise<SabQueue> => {
    this.beforeRead?.(this.reads.length);
    this.reads.push(query);
    const start = query.start ?? 0;
    const window = query.limit ? this.ids.slice(start, start + query.limit) : this.ids;
    return {
      noofslots: this.ids.length,
      noofslots_total: this.ids.length,
      mb: (this.ids.length * 2).toFixed(2),
      slots: window.map((nzo_id, i) => ({ nzo_id, index: start + i }) as SabQueueSlot),
    } as SabQueue;
  };

  // value2 an index into the queue as it is now, or a job's id.
  switch(id: string, value2: string | number): number {
    const target = typeof value2 === "number" ? this.ids[value2] : value2;
    const from = this.ids.indexOf(id);
    const to = target === undefined ? -1 : this.ids.indexOf(target);
    if (from < 0 || to < 0 || from === to) return -1;
    this.ids.splice(from, 1);
    this.ids.splice(to, 0, id);
    return to;
  }

  finish(...ids: string[]) {
    this.ids = this.ids.filter((id) => !ids.includes(id));
  }
}

const jobs = (n: number) => Array.from({ length: n }, (_, k) => `job${k}`);

// Resolves a move from where the job sits now, then lets SAB run it.
async function move(sab: FakeQueue, id: string, m: SabQueueMove, hint = sab.ids.indexOf(id)) {
  const target = await resolveSabQueueMove(sab.read, id, m, {
    position: hint,
    length: sab.ids.length,
  });
  return target === null ? null : sab.switch(id, target);
}

describe("resolveSabQueueMove", () => {
  it("moves a job one up, one down, to the top and to the bottom", async () => {
    const sab = new FakeQueue(["A", "B", "C", "D", "E"]);
    await move(sab, "C", "up");
    expect(sab.ids).toEqual(["A", "C", "B", "D", "E"]);
    await move(sab, "C", "down");
    expect(sab.ids).toEqual(["A", "B", "C", "D", "E"]);
    await move(sab, "C", "down");
    expect(sab.ids).toEqual(["A", "B", "D", "C", "E"]);
    await move(sab, "C", "top");
    expect(sab.ids).toEqual(["C", "A", "B", "D", "E"]);
    await move(sab, "C", "bottom");
    expect(sab.ids).toEqual(["A", "B", "D", "E", "C"]);
  });

  it("never moves Up down when jobs ahead finish before the switch", async () => {
    // The reviewer's case: [A, B, C, D] on screen, Up for C.
    const sab = new FakeQueue(["A", "B", "C", "D"]);
    const hint = { position: 2, length: 4 };

    // A and B finish before the tap: the read finds C at the top.
    sab.finish("A", "B");
    await expect(resolveSabQueueMove(sab.read, "C", "up", hint)).resolves.toBeNull();

    // A and B finish between the read and the switch: the index the old
    // code sent would move C below D; the job it names is gone, so SAB
    // moves nothing.
    sab.ids = ["A", "B", "C", "D"];
    const target = await resolveSabQueueMove(sab.read, "C", "up", hint);
    expect(target).toBe("B");
    sab.finish("A", "B");
    expect(sab.switch("C", target!)).toBe(-1);
    expect(sab.ids).toEqual(["C", "D"]);

    // Only A finishes: C still goes above B.
    sab.ids = ["A", "B", "C", "D"];
    const above = await resolveSabQueueMove(sab.read, "C", "up", hint);
    sab.finish("A");
    sab.switch("C", above!);
    expect(sab.ids).toEqual(["C", "B", "D"]);
  });

  it("reads one window around the job", async () => {
    const sab = new FakeQueue(jobs(2300));
    await move(sab, "job1200", "up");
    expect(sab.ids.slice(1198, 1201)).toEqual(["job1198", "job1200", "job1199"]);
    expect(sab.reads).toEqual([{ start: 1150, limit: 100 }]);
  });

  it("reads around the job again when it moved to the window's edge", async () => {
    const sab = new FakeQueue(jobs(2300));
    // On screen at 1200, now at 1150 after 50 jobs ahead finished.
    sab.finish(...jobs(50));
    await move(sab, "job1200", "up", 1200);
    expect(sab.ids.slice(1148, 1151)).toEqual(["job1198", "job1200", "job1199"]);
    expect(sab.reads).toEqual([
      { start: 1150, limit: 100 },
      { start: 1100, limit: 100 },
    ]);
  });

  it("reads the whole queue when the job left the window", async () => {
    const sab = new FakeQueue(jobs(300));
    sab.finish(...jobs(120));
    await move(sab, "job250", "down", 250);
    expect(sab.ids.slice(129, 132)).toEqual(["job249", "job251", "job250"]);
    expect(sab.reads[0]).toEqual({ start: 200, limit: 100 });
    expect(sab.reads.slice(1).map((r) => r.start)).toEqual([0, 99]);
  });

  it("finds the end again for Bottom when the queue grew", async () => {
    const sab = new FakeQueue(jobs(300));
    const hint = { position: 10, length: 300 };
    sab.ids.push(...Array.from({ length: 100 }, (_, k) => `late${k}`));
    await expect(resolveSabQueueMove(sab.read, "job10", "bottom", hint)).resolves.toBe("late99");
    expect(sab.reads).toEqual([
      { start: 250, limit: 100 },
      { start: 350, limit: 100 },
    ]);
  });

  it("is null when a fresh read finds the job already there", async () => {
    const sab = new FakeQueue(["A", "B", "C"]);
    const stale = { position: 1, length: 3 };
    sab.ids = ["A", "C", "B"];
    sab.finish("A");
    await expect(resolveSabQueueMove(sab.read, "C", "up", stale)).resolves.toBeNull();
    sab.ids = ["A", "B", "C"];
    await expect(resolveSabQueueMove(sab.read, "C", "down", stale)).resolves.toBeNull();
    await expect(resolveSabQueueMove(sab.read, "C", "bottom", stale)).resolves.toBeNull();
  });

  it("names the head by index for Top, with no read", async () => {
    const sab = new FakeQueue(["A", "B", "C"]);
    await expect(
      resolveSabQueueMove(sab.read, "C", "top", { position: 2, length: 3 }),
    ).resolves.toBe(0);
    expect(sab.reads).toEqual([]);
    // Whatever is at the head when SAB gets it.
    sab.finish("A");
    expect(sab.switch("C", 0)).toBe(0);
    expect(sab.ids).toEqual(["C", "B"]);
  });

  it("says so when the job is no longer queued", async () => {
    const sab = new FakeQueue(["A", "B", "C"]);
    sab.finish("C");
    await expect(
      resolveSabQueueMove(sab.read, "C", "up", { position: 2, length: 3 }),
    ).rejects.toBeInstanceOf(SabJobNotQueuedError);
  });
});

describe("moveSabSlot", () => {
  beforeEach(() => request.mockReset());

  it("sends mode=switch with the target and returns SAB's answer", async () => {
    request.mockResolvedValueOnce({ result: { position: 3, priority: 1 } });
    await expect(moveSabSlot("job5", "job3")).resolves.toEqual({ position: 3, priority: 1 });
    expect(request.mock.calls[0][2].params).toEqual({
      mode: "switch",
      value: "job5",
      value2: "job3",
    });
  });

  it("reads a missing result as nothing moved", async () => {
    request.mockResolvedValueOnce({ status: true });
    await expect(moveSabSlot("job5", 0)).resolves.toEqual({ position: -1, priority: 0 });
  });
});
