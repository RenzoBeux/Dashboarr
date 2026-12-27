import { createHealthConfirmer, MAX_FAILURE_GAP_MS } from "./health-confirm";
import type { ServiceInstanceHealthStatus } from "@/lib/types";

const base = { instanceId: "r1", instanceName: "Radarr" };
const ok: ServiceInstanceHealthStatus = { ...base, online: true, status: "ok", responseTime: 90 };
const down: ServiceInstanceHealthStatus = { ...base, online: false, status: "offline" };
const auth: ServiceInstanceHealthStatus = { ...base, online: true, status: "auth_failed" };

function setup() {
  const c = createHealthConfirmer();
  return {
    c,
    check: (r: ServiceInstanceHealthStatus, final?: boolean, now?: number) =>
      c.confirm(c.begin("home"), "r1", r, final, now),
  };
}

describe("createHealthConfirmer", () => {
  it("holds the last good verdict for two failures, then reports offline", () => {
    const { check } = setup();
    check(ok);
    expect(check(down)).toEqual({ ...ok, unconfirmed: true });
    expect(check(down)).toEqual({ ...ok, unconfirmed: true });
    expect(check(down)).toEqual(down);
    expect(check(down)).toEqual(down);
  });

  it("starts over after a success", () => {
    const { check } = setup();
    check(ok);
    check(down);
    check(down);
    expect(check(ok)).toEqual(ok);
    expect(check(down)).toEqual({ ...ok, unconfirmed: true });
  });

  it("doesn't count failures from before a long break", () => {
    const { check } = setup();
    const at = (r: ServiceInstanceHealthStatus, now: number) => check(r, false, now);
    at(ok, 0);
    at(down, 1000);
    at(down, 2000);
    const woke = 2000 + MAX_FAILURE_GAP_MS + 1;
    expect(at(down, woke)).toEqual({ ...ok, unconfirmed: true });
    expect(at(down, woke + 1000)).toEqual({ ...ok, unconfirmed: true });
    expect(at(down, woke + 2000)).toEqual(down);
    // Once confirmed, a break doesn't reopen the question.
    expect(at(down, woke + 2 * MAX_FAILURE_GAP_MS)).toEqual(down);
  });

  it("shows a first failure at once, unconfirmed", () => {
    const { check } = setup();
    expect(check(down)).toEqual({ ...down, unconfirmed: true });
  });

  it("passes a rejected login and a skipped check straight through", () => {
    const { check } = setup();
    check(ok);
    expect(check(auth)).toEqual(auth);
    expect(check(down, true)).toEqual(down);
    // Nothing left to hold after a skipped check.
    expect(check(down)).toEqual({ ...down, unconfirmed: true });
  });

  it("never holds a verdict from another network, nor counts a late one", () => {
    const { c, check } = setup();
    check(ok);
    const home = c.begin("home");
    const away = c.begin("away");
    expect(c.confirm(home, "r1", down)).toEqual({ ...down, unconfirmed: true });
    expect(c.confirm(away, "r1", down)).toEqual({ ...down, unconfirmed: true });
  });

  it("counts one failure when refreshes overlap", () => {
    const { c, check } = setup();
    check(ok);
    const rounds = [c.begin("home"), c.begin("home"), c.begin("home")];
    for (const round of rounds) c.confirm(round, "r1", down);
    expect(check(down)).toEqual({ ...ok, unconfirmed: true });
    expect(check(down)).toEqual(down);
  });
});
