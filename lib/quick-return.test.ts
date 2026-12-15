import { QUICK_RETURN_INITIAL, nextQuickReturn } from "./quick-return";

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
