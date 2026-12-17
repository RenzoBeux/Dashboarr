import {
  applyChanges,
  canRequestChanges,
  type TransmissionListTorrent,
  type TransmissionTorrentList,
} from "@/lib/transmission-list";

const torrent = (
  id: number,
  patch: Partial<TransmissionListTorrent> = {},
): TransmissionListTorrent => ({
  id,
  hash: `hash-${id}`,
  name: `Torrent ${id}`,
  sizeBytes: 100,
  progress: 0.5,
  dlSpeed: 0,
  upSpeed: 0,
  eta: -1,
  ratio: 0,
  status: "stalled",
  statusLabel: "Stalled",
  label: "",
  tags: "",
  addedOn: 0,
  savePath: "/data",
  amountLeft: 50,
  downloaded: 50,
  uploaded: 0,
  ...patch,
});

const NOW = 1_000_000;
const list = (patch: Partial<TransmissionTorrentList> = {}): TransmissionTorrentList => ({
  torrents: [torrent(1), torrent(2), torrent(3)],
  sessionId: "a",
  requestedAt: NOW,
  fullListAt: NOW,
  ...patch,
});

describe("canRequestChanges", () => {
  it("allows it for a recent list from a known server", () => {
    expect(canRequestChanges(list(), NOW + 15_000)).toBe(true);
  });

  it("refuses when the last answer is close to the 60 s the server looks back", () => {
    expect(canRequestChanges(list(), NOW + 50_000)).toBe(false);
  });

  it("refuses when the last full list is too old, however recent the last poll", () => {
    expect(canRequestChanges(list({ requestedAt: NOW + 295_000 }), NOW + 299_000)).toBe(true);
    expect(canRequestChanges(list({ requestedAt: NOW + 295_000 }), NOW + 300_000)).toBe(false);
  });

  it("refuses without a session id or when the clock jumped back", () => {
    expect(canRequestChanges(list({ sessionId: undefined }), NOW + 5_000)).toBe(false);
    expect(canRequestChanges(list(), NOW - 1)).toBe(false);
  });
});

describe("applyChanges", () => {
  const apply = (
    base: TransmissionTorrentList,
    changes: Partial<Parameters<typeof applyChanges>[1]>,
    arrivedAt = NOW + 5_100,
  ) =>
    applyChanges(
      base,
      { torrents: [], removed: [], sessionId: "a", ...changes },
      NOW + 5_000,
      arrivedAt,
    );

  it("updates, adds and removes torrents and keeps the others as they are", () => {
    const base = list();
    const finished = torrent(2, { status: "seeding", progress: 1 });
    const added = torrent(4);
    const result = apply(base, { torrents: [finished, added], removed: [3] });
    expect(result?.torrents).toEqual([torrent(1), finished, added]);
    expect(result?.torrents[0]).toBe(base.torrents[0]);
    expect(base.torrents).toHaveLength(3);
  });

  it("moves the last poll forward but not the last full list", () => {
    expect(apply(list(), {})).toMatchObject({ requestedAt: NOW + 5_000, fullListAt: NOW });
  });

  it("keeps a torrent that was removed and added again, under its new id", () => {
    const again = torrent(9, { hash: "hash-2" });
    const result = apply(list(), { torrents: [again], removed: [2] });
    expect(result?.torrents.filter((t) => t.hash === "hash-2")).toEqual([again]);
  });

  it("ignores removed ids it never knew", () => {
    expect(apply(list(), { removed: [77] })?.torrents).toHaveLength(3);
  });

  it("rejects an answer from a restarted server, where ids mean other torrents", () => {
    expect(apply(list(), { torrents: [torrent(1)], sessionId: "b" })).toBeNull();
  });

  it("rejects an answer without a removed list", () => {
    expect(apply(list(), { removed: undefined })).toBeNull();
  });

  it("rejects an answer that took too long to still reach back to the list", () => {
    expect(apply(list(), {}, NOW + 50_000)).toBeNull();
  });
});
