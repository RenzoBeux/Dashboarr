import { QueryClient } from "@tanstack/react-query";
import { SAB_QUEUE_POLL_SIZE, pollSabQueue } from "@/lib/sab-queue-poll";
import {
  SAB_QUEUE_PAGE_SIZE,
  sabQueueSnapshotKey,
  type SabQueueQuery,
} from "@/lib/sab-queue-snapshot";
import type { SabQueue, SabQueueSlot } from "@/lib/types";

interface Job {
  id: string;
  mb: number;
  left: number;
  paused?: boolean;
}

// mode=queue as SABnzbd answers it: start/limit cut the slots, the header always
// counts the whole queue (NzbQueue.queue_info, checked against 5.2.0 and 3.3.1).
class FakeSab {
  calls: SabQueueQuery[] = [];
  paused = false;
  beforeRead?: () => void;

  constructor(public jobs: Job[]) {}

  read = async (query: SabQueueQuery): Promise<SabQueue> => {
    this.beforeRead?.();
    this.calls.push(query);
    return this.answer(query);
  };

  answer({ start = 0, limit = 0 }: SabQueueQuery): SabQueue {
    const counted = this.jobs.filter((j) => !j.paused);
    let running = 0;
    const slots = this.jobs.map((j, index) => {
      const active = !j.paused && !this.paused;
      if (active) running += j.left;
      return {
        index,
        nzo_id: j.id,
        status: j.paused ? "Paused" : this.paused ? "Queued" : "Downloading",
        priority: "Normal",
        mb: j.mb.toFixed(2),
        mbleft: j.left.toFixed(2),
        percentage: String(Math.floor(((j.mb - j.left) / j.mb) * 100)),
        // 1 MiB/s, and never more than a minute in these tests' queues.
        timeleft: active ? `0:${pad(Math.floor(running / 60))}:${pad(running % 60)}` : "0:00:00",
      } as unknown as SabQueueSlot;
    });
    return {
      paused: this.paused,
      noofslots: this.jobs.length,
      noofslots_total: counted.length,
      mb: counted.reduce((sum, j) => sum + j.mb, 0).toFixed(2),
      kbpersec: "1024.00",
      slots: limit ? slots.slice(start, start + limit) : slots,
    } as unknown as SabQueue;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");
const jobs = (n: number): Job[] =>
  Array.from({ length: n }, (_, k) => ({ id: `job${k}`, mb: 4, left: 4 }));

let client: QueryClient;
let now = 1_000_000;

beforeEach(() => {
  client = new QueryClient();
  jest.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
});

const poll = (sab: FakeSab, signal = new AbortController().signal) => {
  now += 5000;
  sab.calls = [];
  return pollSabQueue(client, "sab", sab.read, signal);
};
// The result must be what one request for the whole queue would have given.
const expectWhole = async (sab: FakeSab) => {
  const queue = await poll(sab);
  expect(queue).toEqual(sab.answer({}));
  return queue;
};

describe("the dashboard's queue poll", () => {
  it("asks for a few jobs while nothing changes, and still returns every job", async () => {
    const sab = new FakeSab(jobs(250));
    await expectWhole(sab);
    expect(sab.calls.every((c) => c.limit === SAB_QUEUE_PAGE_SIZE)).toBe(true);
    sab.jobs[0].left = 1;
    sab.jobs[1].left = 3;
    await expectWhole(sab);
    expect(sab.calls).toEqual([{ start: 0, limit: SAB_QUEUE_POLL_SIZE }]);
  });

  it("follows the running job when paused jobs are ahead of it", async () => {
    const sab = new FakeSab(jobs(250));
    for (const job of sab.jobs.slice(0, 120)) job.paused = true;
    await expectWhole(sab);
    sab.jobs[120].left = 1;
    await expectWhole(sab);
    expect(sab.calls).toEqual([{ start: 120, limit: SAB_QUEUE_POLL_SIZE }]);
    // Only the last job runs: the window stays full.
    for (const job of sab.jobs.slice(0, 249)) job.paused = true;
    await expectWhole(sab);
    await expectWhole(sab);
    expect(sab.calls).toEqual([{ start: 240, limit: SAB_QUEUE_POLL_SIZE }]);
  });

  it.each<[string, (sab: FakeSab) => void]>([
    ["a finished job", (sab) => sab.jobs.shift()],
    ["a job deleted far down", (sab) => sab.jobs.splice(200, 1)],
    ["a job paused far down", (sab) => (sab.jobs[200].paused = true)],
    ["a new job at the end", (sab) => sab.jobs.push({ id: "new", mb: 9, left: 9 })],
    ["one job replaced by another far down", (sab) => (sab.jobs[200] = { id: "new", mb: 9, left: 9 })],
    ["a job moved to the top", (sab) => sab.jobs.unshift(...sab.jobs.splice(200, 1))],
    ["the downloader paused", (sab) => (sab.paused = true)],
  ])("shows %s in the very next poll", async (_name, change) => {
    const sab = new FakeSab(jobs(250));
    await expectWhole(sab);
    change(sab);
    await expectWhole(sab);
  });

  it("finds what no poll shows at the max age, 10 s per 100 jobs", async () => {
    const sab = new FakeSab(jobs(250));
    await poll(sab);
    [sab.jobs[180], sab.jobs[200]] = [sab.jobs[200], sab.jobs[180]];
    for (let i = 0; i < 5; i++) {
      await poll(sab);
      expect(sab.calls).toHaveLength(1);
    }
    await expectWhole(sab);
  });

  it("reads the whole queue again after a mutation invalidated it", async () => {
    const sab = new FakeSab(jobs(250));
    await poll(sab);
    [sab.jobs[180], sab.jobs[200]] = [sab.jobs[200], sab.jobs[180]];
    await client.invalidateQueries({ queryKey: ["sabnzbd", "sab"] });
    await expectWhole(sab);
  });

  it("makes one request per poll for a short queue, even when it changes", async () => {
    const sab = new FakeSab(jobs(8));
    await expectWhole(sab);
    expect(sab.calls).toHaveLength(1);
    sab.jobs.shift();
    await expectWhole(sab);
    expect(sab.calls).toHaveLength(1);
    sab.jobs = [];
    await expectWhole(sab);
    await expectWhole(sab);
    expect(sab.calls).toHaveLength(1);
  });

  it("falls back to one full request when the queue changes between all pages", async () => {
    const sab = new FakeSab(jobs(250));
    let added = 0;
    sab.beforeRead = () => sab.jobs.push({ id: `new${added++}`, mb: 4, left: 4 });
    const queue = await poll(sab);
    expect(sab.calls.at(-1)).toEqual({});
    expect(queue.slots).toHaveLength(sab.jobs.length);
  });

  it("keeps nothing from a poll that was cancelled", async () => {
    const sab = new FakeSab(jobs(50));
    const controller = new AbortController();
    sab.beforeRead = () => controller.abort();
    await poll(sab, controller.signal);
    expect(client.getQueryData(sabQueueSnapshotKey("sab", undefined))).toBeUndefined();
  });
});
