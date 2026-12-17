import { canReadChanges, mergeRtorrentChanges, type RtorrentList } from "@/lib/rtorrent-list";
import type { TorrentStatus, UnifiedTorrent } from "@/lib/torrent-adapter";

function torrent(
  hash: string,
  status: TorrentStatus,
  extra: Partial<UnifiedTorrent> = {},
): UnifiedTorrent {
  return {
    hash,
    name: hash,
    sizeBytes: 100,
    progress: 1,
    dlSpeed: 0,
    upSpeed: 0,
    eta: -1,
    ratio: 0,
    status,
    statusLabel: status,
    label: "",
    tags: "",
    addedOn: 0,
    savePath: "",
    amountLeft: 0,
    downloaded: 100,
    uploaded: 0,
    ...extra,
  };
}

describe("mergeRtorrentChanges", () => {
  const idle = torrent("IDLE", "seeding");
  const paused = torrent("PAUSED", "paused");

  it("keeps untouched rows as they are and replaces changed ones in place", () => {
    const dl = torrent("DL", "downloading", { progress: 0.1, dlSpeed: 5 });
    const dlNow = torrent("DL", "downloading", { progress: 0.2, dlSpeed: 9 });
    const out = mergeRtorrentChanges([idle, dl, paused], [dlNow], 3);
    expect(out).toEqual([idle, dlNow, paused]);
    expect(out![0]).toBe(idle);
  });

  it("clears the speed of a seeding or paused torrent that went quiet", () => {
    const busy = torrent("UP", "seeding", { upSpeed: 50, uploaded: 7 });
    expect(mergeRtorrentChanges([busy], [], 1)).toEqual([{ ...busy, upSpeed: 0 }]);
    const stopped = torrent("ST", "paused", { dlSpeed: 50, eta: 12 });
    expect(mergeRtorrentChanges([stopped], [], 1)).toEqual([{ ...stopped, dlSpeed: 0, eta: -1 }]);
  });

  it("appends an added torrent", () => {
    const added = torrent("NEW", "downloading", { progress: 0 });
    expect(mergeRtorrentChanges([idle], [added], 2)).toEqual([idle, added]);
  });

  it("asks for a full read when a torrent was removed", () => {
    expect(mergeRtorrentChanges([idle, paused], [], 1)).toBeNull();
  });

  it("asks for a full read when one was removed and another added", () => {
    expect(mergeRtorrentChanges([idle, paused], [torrent("NEW", "seeding")], 2)).toBeNull();
  });

  it.each<TorrentStatus>(["downloading", "stalled", "errored", "checking"])(
    "asks for a full read when a %s torrent is missing from the answer",
    (status) => {
      expect(mergeRtorrentChanges([idle, torrent("X", status)], [], 2)).toBeNull();
    },
  );
});

describe("canReadChanges", () => {
  const list: RtorrentList = {
    torrents: [],
    source: "a",
    readAt: 400_000,
    fullAt: 380_000,
    fullOnly: false,
  };

  it("allows the small read on a normal poll", () => {
    expect(canReadChanges(list, "a", 405_000)).toBe(true);
  });

  it.each<[string, Partial<RtorrentList>, string, number]>([
    ["the server or login changed", {}, "b", 405_000],
    ["the last read is too old", {}, "a", 425_000],
    ["the last full read is five minutes old", { fullAt: 105_000 }, "a", 405_000],
    ["the phone's clock went back", {}, "a", 399_000],
    ["the server can't do it", { fullOnly: true }, "a", 405_000],
  ])("needs a full read when %s", (_why, patch, source, now) => {
    expect(canReadChanges({ ...list, ...patch }, source, now)).toBe(false);
  });
});
