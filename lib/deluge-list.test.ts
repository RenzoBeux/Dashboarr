import { changedHashes, isBusy, matchesStateCounts, mergeTorrents } from "@/lib/deluge-list";
import type { TorrentStatus, UnifiedTorrent } from "@/lib/torrent-adapter";

function torrent(
  hash: string,
  status: TorrentStatus,
  statusLabel: string,
  rest: Partial<UnifiedTorrent> = {},
): UnifiedTorrent {
  return { hash, status, statusLabel, dlSpeed: 0, upSpeed: 0, ...rest } as UnifiedTorrent;
}

const seeding = torrent("a", "seeding", "Seeding");
const paused = torrent("b", "paused", "Paused");
const stalled = torrent("c", "stalled", "Downloading");
// The label of an errored torrent is its message.
const errored = torrent("d", "errored", "No space left on device");

describe("isBusy", () => {
  it("is true for transfers and for states that move on by themselves", () => {
    expect(isBusy({ ...seeding, upSpeed: 1 })).toBe(true);
    expect(isBusy(stalled)).toBe(true);
    expect(isBusy(torrent("e", "checking", "Checking"))).toBe(true);
    expect(isBusy(torrent("f", "other", "Moving"))).toBe(true);
  });

  it("is false for idle torrents", () => {
    expect([seeding, paused, errored, torrent("g", "queued", "Queued")].some(isBusy)).toBe(false);
  });
});

describe("matchesStateCounts", () => {
  const list = [seeding, paused, stalled, errored];

  it("compares every state and the total, but not Active", () => {
    const counts: [string, number][] = [
      ["All", 4],
      ["Active", 3],
      ["Downloading", 1],
      ["Seeding", 1],
      ["Paused", 1],
      ["Error", 1],
      ["Queued", 0],
    ];
    expect(matchesStateCounts(list, counts)).toBe(true);
    expect(matchesStateCounts(list.slice(1), counts)).toBe(false);
    expect(matchesStateCounts([paused, paused, stalled, errored], counts)).toBe(false);
  });

  it("never matches without counts", () => {
    expect(matchesStateCounts([], undefined)).toBe(false);
  });
});

describe("changedHashes", () => {
  it("returns new torrents and those in another state", () => {
    const states = {
      a: { state: "Paused" },
      b: { state: "Paused" },
      d: { state: "Error" },
      e: { state: "Queued" },
    };
    expect(changedHashes([seeding, paused, errored], states)).toEqual(["a", "e"]);
  });
});

describe("mergeTorrents", () => {
  it("replaces in place, appends new ones and drops those asked for but missing", () => {
    const done = { ...stalled, status: "seeding" as const };
    const added = torrent("z", "stalled", "Downloading");
    expect(mergeTorrents([stalled, seeding, paused], [added, done], ["b", "c"])).toEqual([
      done,
      seeding,
      added,
    ]);
  });
});
