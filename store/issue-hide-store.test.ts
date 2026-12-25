// Mock the native storage modules before importing the store (see
// library-tag-filter-store.test.ts for why).
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
    getAllKeys: jest.fn(async () => []),
    multiGet: jest.fn(async () => []),
    multiSet: jest.fn(async () => {}),
    multiRemove: jest.fn(async () => {}),
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

import { describeHideRule, hiddenChecks, useIssueHideStore } from "./issue-hide-store";
import { getJSON, setJSON } from "./storage";

const STORAGE_KEY = "ui.issueHide";

beforeEach(() => {
  useIssueHideStore.setState({ rules: {} });
  setJSON(STORAGE_KEY, {});
});

describe("issue hide store", () => {
  it("persists a hide and a show", () => {
    useIssueHideStore.getState().hide("r1:health", { until: "always" });
    expect(getJSON(STORAGE_KEY)).toEqual({ rules: { "r1:health": { until: "always" } } });
    useIssueHideStore.getState().show("r1:health");
    expect(useIssueHideStore.getState().rules).toEqual({});
    expect(getJSON(STORAGE_KEY)).toEqual({ rules: {} });
  });

  it("hydrates valid rules and drops invalid or lapsed ones", () => {
    setJSON(STORAGE_KEY, {
      rules: {
        "r1:health": { until: "change", keys: ["a"] },
        "r1:queue": { until: Date.now() - 1 },
        "r1:health:UpdateCheck": { until: Date.now() + 60_000 },
        bad: { until: "sometime" },
        worse: 3,
      },
    });
    useIssueHideStore.getState().hydrate();
    expect(Object.keys(useIssueHideStore.getState().rules).sort()).toEqual([
      "r1:health",
      "r1:health:UpdateCheck",
    ]);
    expect(Object.keys((getJSON(STORAGE_KEY) as any).rules)).toHaveLength(2);
  });

  it("keeps only the newest rules of single downloads", () => {
    const { hide } = useIssueHideStore.getState();
    hide("r1:health:RootFolderCheck", { until: "always" });
    for (let id = 1; id <= 52; id++) hide(`r1:queue:${id}`, { until: "always" });
    const ids = Object.keys(useIssueHideStore.getState().rules);
    expect(ids).toHaveLength(51);
    expect(ids).toContain("r1:health:RootFolderCheck");
    expect(ids).not.toContain("r1:queue:2");
    expect(ids).toContain("r1:queue:3");
  });

  it("forgets every rule of a removed instance", () => {
    const { hide } = useIssueHideStore.getState();
    hide("r1:health", { until: "always" });
    hide("r1:health:RootFolderCheck", { until: "always" });
    hide("r2:queue", { until: "always" });
    useIssueHideStore.getState().forgetInstance("r1");
    expect(Object.keys(useIssueHideStore.getState().rules)).toEqual(["r2:queue"]);
  });
});

describe("hiddenChecks", () => {
  it("lists check rules only, optionally for one instance", () => {
    const rules = {
      "r1:health": { until: "always" as const },
      "r1:health:RootFolderCheck": { until: "always" as const },
      "r2:health:UpdateCheck": { until: 5 },
      "r2:queue:7": { until: "always" as const },
    };
    expect(hiddenChecks(rules).map((c) => c.source)).toEqual(["RootFolderCheck", "UpdateCheck"]);
    expect(hiddenChecks(rules, "r2")).toEqual([
      { id: "r2:health:UpdateCheck", instanceId: "r2", source: "UpdateCheck", rule: { until: 5 } },
    ]);
  });
});

describe("describeHideRule", () => {
  const now = new Date(2026, 11, 15, 21, 0);
  it("names each kind of rule", () => {
    expect(describeHideRule({ until: "always" }, now)).toBe("Always");
    expect(describeHideRule({ until: "change", keys: [] }, now)).toBe("Until it changes");
    expect(describeHideRule({ until: new Date(2026, 11, 15, 22, 30).getTime() }, now)).toMatch(/^Until \d/);
    expect(describeHideRule({ until: new Date(2026, 11, 16, 21, 0).getTime() }, now)).toMatch(
      /^Until tomorrow, /,
    );
  });
});
