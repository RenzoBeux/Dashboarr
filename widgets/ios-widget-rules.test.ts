import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The iOS widget's rules (#477) are Swift, so this builds the Foundation-only
// files of targets/widget with the harness next to this file and runs it: date
// keys, the snapshot's window, and what the widget may say (an empty list or a
// zero only after a successful fetch). The app writes Gregorian date keys; a
// device set to another calendar once read them in its own era and dropped
// every release. Each run forces the device calendar through -AppleLocale,
// which only Darwin's Foundation honors, so this runs on macOS with swiftc only.
const canRun =
  process.platform === "darwin" && spawnSync("swiftc", ["--version"]).status === 0;

(canRun ? describe : describe.skip)("iOS widget rules (Swift)", () => {
  let dir: string;
  let bin: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ios-widget-rules-"));
    bin = path.join(dir, "rules-test");
    // Keep the module cache in the temp dir: the default one under the home
    // directory is not writable in every sandbox.
    execFileSync("swiftc", [
      "-parse-as-library",
      "-module-cache-path",
      path.join(dir, "module-cache"),
      "-o",
      bin,
      path.join(__dirname, "../targets/widget/ReleasingSoonSnapshot.swift"),
      path.join(__dirname, "../targets/widget/ReleasingSoonListing.swift"),
      path.join(__dirname, "ReleasingSoonRulesTests.swift"),
    ]);
  }, 120_000);

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["gregorian", "en_US"],
    ["buddhist", "th_TH@calendar=buddhist"],
    ["japanese", "ja_JP@calendar=japanese"],
  ])("passes every case with a %s device calendar", (calendar, locale) => {
    const run = spawnSync(bin, ["-AppleLocale", locale], { encoding: "utf8" });
    expect(run.stdout).toContain(`device calendar: ${calendar}`);
    const failures = run.stdout.split("\n").filter((line) => line.startsWith("FAIL"));
    expect(failures).toEqual([]);
    expect(run.stdout).toContain("all passed");
    expect(run.status).toBe(0);
  });
});
