import { QUICK_RETURN_INITIAL, nextQuickReturn, quickReturnTop } from "./quick-return";

const run = (ys: number[], bottom = 60) =>
  ys.reduce((s, y) => nextQuickReturn(s, y, bottom), QUICK_RETURN_INITIAL);

describe("nextQuickReturn", () => {
  it("stays away while the real title row is in view", () => {
    expect(run([10, 40, 20]).visible).toBe(false);
  });

  it("stays away while scrolling down", () => {
    expect(run([100, 200, 300]).visible).toBe(false);
  });

  it("comes back on scrolling up past the title row", () => {
    expect(run([100, 300, 290]).visible).toBe(true);
  });

  it("ignores tiny movements", () => {
    expect(run([300, 298]).visible).toBe(false);
    expect(run([300, 290, 292]).visible).toBe(true);
  });

  it("leaves again on scrolling down, and at the top", () => {
    expect(run([300, 290, 300]).visible).toBe(false);
    expect(run([300, 290, 30]).visible).toBe(false);
  });

  it("treats a bounce above the top as the top", () => {
    expect(run([300, 290, -20]).visible).toBe(false);
  });
});

describe("quickReturnTop", () => {
  it("is the end of the title row without a search field", () => {
    expect(quickReturnTop(60, null)).toBe(60);
  });

  it("is where the real search field lines up with the bar's", () => {
    expect(quickReturnTop(60, { bottom: 270, barHeight: 115 })).toBe(155);
  });

  it("never brings the bar back while the title row is in view", () => {
    expect(quickReturnTop(60, { bottom: 165, barHeight: 115 })).toBe(60);
  });
});
