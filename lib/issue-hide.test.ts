import {
  DAY_MS,
  headerIconState,
  healthIssueKey,
  isHideActive,
  isHideExpired,
  issuePlacement,
  makeHideRule,
  buildIssueView,
  isQueueItemRuleId,
  queueIssueKey,
  queueItemRuleId,
  resolveIssueSettings,
} from "./issue-hide";

const NOW = 1_800_000_000_000;

describe("issue keys", () => {
  it("change with the severity or message", () => {
    const base = { source: "RootFolderCheck", type: "warning", message: "Missing" };
    expect(healthIssueKey(base)).not.toBe(healthIssueKey({ ...base, type: "error" }));
    expect(healthIssueKey(base)).not.toBe(healthIssueKey({ ...base, message: "Gone" }));
    expect(queueIssueKey({ id: 4, severity: "warning", statusLabel: "Import blocked" })).toBe(
      "4|warning|Import blocked",
    );
  });
});

describe("queue item rule ids", () => {
  it("are told apart from banner and check rules", () => {
    expect(isQueueItemRuleId(queueItemRuleId("r1", 7))).toBe(true);
    expect(isQueueItemRuleId("r1:queue")).toBe(false);
    expect(isQueueItemRuleId("r1:health:RootFolderCheck")).toBe(false);
  });
});

describe("hide rules", () => {
  it("'change' holds while no new key appears", () => {
    const rule = makeHideRule("change", ["a", "b", "a"], NOW);
    expect(rule).toEqual({ until: "change", keys: ["a", "b"] });
    expect(isHideActive(rule, ["a", "b"], NOW)).toBe(true);
    // One issue cleared: still hidden.
    expect(isHideActive(rule, ["a"], NOW)).toBe(true);
    // A new one: shown again.
    expect(isHideActive(rule, ["a", "c"], NOW)).toBe(false);
  });

  it("'day' lapses after 24 hours", () => {
    const rule = makeHideRule("day", ["a"], NOW);
    expect(isHideActive(rule, ["a", "new"], NOW + DAY_MS - 1)).toBe(true);
    expect(isHideActive(rule, ["a"], NOW + DAY_MS)).toBe(false);
    expect(isHideExpired(rule, NOW + DAY_MS)).toBe(true);
    expect(isHideExpired(rule, NOW)).toBe(false);
  });

  it("'always' never lapses", () => {
    const rule = makeHideRule("always", [], NOW);
    expect(isHideActive(rule, ["anything"], NOW + 10 * DAY_MS)).toBe(true);
    expect(isHideExpired(rule, NOW + 10 * DAY_MS)).toBe(false);
  });

  it("no rule hides nothing", () => {
    expect(isHideActive(undefined, ["a"], NOW)).toBe(false);
  });
});

describe("resolveIssueSettings", () => {
  const settings = {
    health: "banner" as const,
    queue: "icon" as const,
    warningsAsIcon: false,
    perInstance: { r1: { health: "off" as const, warningsAsIcon: true } },
  };

  it("applies an instance's overrides over the globals", () => {
    expect(resolveIssueSettings(settings, "r1")).toEqual({
      health: "off",
      queue: "icon",
      warningsAsIcon: true,
    });
  });

  it("uses the globals for other instances and none", () => {
    const globals = { health: "banner", queue: "icon", warningsAsIcon: false };
    expect(resolveIssueSettings(settings, "r2")).toEqual(globals);
    expect(resolveIssueSettings(settings, null)).toEqual(globals);
  });
});

describe("issuePlacement", () => {
  const p = (mode: "banner" | "icon" | "off", severity: "warning" | "error", warningsAsIcon = false, hidden = false) =>
    issuePlacement({ mode, severity, warningsAsIcon, hidden });

  it("off wins over everything", () => {
    expect(p("off", "error", true, true)).toBe("off");
  });

  it("icon mode and hidden go to the icon", () => {
    expect(p("icon", "error")).toBe("icon");
    expect(p("banner", "error", false, true)).toBe("icon");
  });

  it("warnings as icon only moves warnings, not errors", () => {
    expect(p("banner", "warning", true)).toBe("icon");
    expect(p("banner", "error", true)).toBe("banner");
  });

  it("is a banner otherwise", () => {
    expect(p("banner", "warning")).toBe("banner");
  });
});

describe("headerIconState", () => {
  it("is null with nothing in it", () => {
    expect(headerIconState([])).toBeNull();
    expect(headerIconState([{ count: 0, severity: "error", acknowledged: false }])).toBeNull();
  });

  it("is muted when everything was hidden on purpose", () => {
    expect(
      headerIconState([
        { count: 2, severity: "error", acknowledged: true },
        { count: 1, severity: "warning", acknowledged: true },
      ]),
    ).toEqual({ count: 3, tone: "muted" });
  });

  it("takes the worst unacknowledged severity", () => {
    expect(
      headerIconState([
        { count: 2, severity: "error", acknowledged: true },
        { count: 1, severity: "warning", acknowledged: false },
      ]),
    ).toEqual({ count: 3, tone: "warning" });
    expect(
      headerIconState([
        { count: 1, severity: "warning", acknowledged: false },
        { count: 1, severity: "error", acknowledged: false },
      ]),
    ).toEqual({ count: 2, tone: "error" });
  });
});

describe("buildIssueView", () => {
  const settings = { health: "banner" as const, queue: "banner" as const, warningsAsIcon: false };
  const rootErr = { source: "RootFolderCheck", type: "error", message: "Missing /movies" };
  const updWarn = { source: "UpdateCheck", type: "warning", message: "New version" };
  const ok = { source: "X", type: "ok", message: "" };
  const stuck = { id: 7, severity: "warning" as const, statusLabel: "Import blocked" };

  const view = (over: Partial<Parameters<typeof buildIssueView>[0]> = {}) =>
    buildIssueView({
      instanceId: "r1",
      settings,
      rules: {},
      now: NOW,
      health: [rootErr, updWarn, ok],
      queue: [stuck],
      ...over,
    });

  it("puts each kind with issues in a banner, worst severity first", () => {
    const v = view();
    expect(v.banners).toEqual([
      { kind: "health", count: 2, severity: "error" },
      { kind: "queue", count: 1, severity: "warning" },
    ]);
    expect(v.iconEntries).toEqual([]);
    expect(v.health?.all).toHaveLength(2);
  });

  it("moves a hidden banner to the icon, still open", () => {
    const v = view({
      rules: { "r1:queue": makeHideRule("change", [queueIssueKey(stuck)], NOW) },
    });
    expect(v.banners.map((b) => b.kind)).toEqual(["health"]);
    expect(v.iconEntries).toEqual([{ count: 1, severity: "warning", acknowledged: false }]);
  });

  it("brings a hidden banner back when a new issue appears", () => {
    const v = view({
      rules: { "r1:queue": makeHideRule("change", [queueIssueKey(stuck)], NOW) },
      queue: [stuck, { id: 8, severity: "error", statusLabel: "Failed" }],
    });
    expect(v.banners.find((b) => b.kind === "queue")).toEqual({
      kind: "queue",
      count: 2,
      severity: "error",
    });
  });

  it("takes a hidden check out of the banner but keeps it under the icon", () => {
    const v = view({ rules: { "r1:health:RootFolderCheck": { until: "always" } } });
    expect(v.banners[0]).toEqual({ kind: "health", count: 1, severity: "warning" });
    expect(v.health?.hiddenOne).toEqual([rootErr]);
    expect(v.iconEntries).toEqual([{ count: 1, severity: "error", acknowledged: true }]);
  });

  it("takes a hidden download out of the banner but keeps it under the icon", () => {
    const failed = { id: 8, severity: "error" as const, statusLabel: "Failed" };
    const v = view({
      queue: [stuck, failed],
      rules: { [queueItemRuleId("r1", 8)]: { until: "always" } },
    });
    expect(v.banners[1]).toEqual({ kind: "queue", count: 1, severity: "warning" });
    expect(v.queue?.hiddenOne).toEqual([failed]);
    expect(v.iconEntries).toEqual([{ count: 1, severity: "error", acknowledged: true }]);
  });

  it("shows a download hidden until it changes once its state changes", () => {
    const rules = { [queueItemRuleId("r1", 7)]: makeHideRule("change", [queueIssueKey(stuck)], NOW) };
    expect(view({ rules }).queue?.shown).toEqual([]);
    const failed = { ...stuck, severity: "error" as const, statusLabel: "Failed" };
    expect(view({ rules, queue: [failed] }).queue?.shown).toEqual([failed]);
  });

  it("drops a kind set to off, hidden checks included", () => {
    const v = view({
      settings: { ...settings, health: "off" },
      rules: { "r1:health:RootFolderCheck": { until: "always" } },
    });
    expect(v.banners.map((b) => b.kind)).toEqual(["queue"]);
    expect(v.iconEntries).toEqual([]);
  });

  it("sends warnings to the icon when warnings are icon only", () => {
    const v = view({ settings: { ...settings, warningsAsIcon: true } });
    expect(v.banners.map((b) => b.kind)).toEqual(["health"]);
    expect(v.iconEntries).toEqual([{ count: 1, severity: "warning", acknowledged: false }]);
  });

  it("skips a kind the screen doesn't have", () => {
    const v = view({ health: null });
    expect(v.health).toBeNull();
    expect(v.banners.map((b) => b.kind)).toEqual(["queue"]);
  });
});
