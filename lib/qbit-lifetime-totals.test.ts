import {
  advanceLifetimeBase,
  LIFETIME_REFRESH_MS,
  makeLifetimeBase,
  needsFullAnswer,
} from "./qbit-lifetime-totals";

const NOW = 1_800_000_000_000;
const full = { alltime_dl: 1000, alltime_ul: 5000, dl_info_data: 100, up_info_data: 500 };
const total = (b: ReturnType<typeof makeLifetimeBase>) => ({
  dl: b.dl + b.sessionDl,
  ul: b.ul + b.sessionUl,
});

describe("qBittorrent lifetime totals", () => {
  it("adds what the session moved since the full answer", () => {
    const base = advanceLifetimeBase(makeLifetimeBase(full, NOW), {
      dl_info_data: 150,
      up_info_data: 800,
    });
    expect(total(base)).toEqual({ dl: 1050, ul: 5300 });
    expect(needsFullAnswer(base, NOW + 1000)).toBe(false);
  });

  it("keeps the total across a restart and asks for a full answer", () => {
    const base = advanceLifetimeBase(makeLifetimeBase(full, NOW), {
      dl_info_data: 10,
      up_info_data: 20,
    });
    expect(total(base)).toEqual({ dl: 1010, ul: 5020 });
    expect(needsFullAnswer(base, NOW + 1000)).toBe(true);
  });

  it("asks for a full answer without a base, after a day, or after the clock was set back", () => {
    const base = makeLifetimeBase(full, NOW);
    expect(needsFullAnswer(null, NOW)).toBe(true);
    expect(needsFullAnswer(base, NOW + LIFETIME_REFRESH_MS + 1)).toBe(true);
    expect(needsFullAnswer(base, NOW - 1)).toBe(true);
  });
});
