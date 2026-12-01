// Profile selection in release-ios.js (#477): the release must sign with a
// profile that carries the App Group even when an older one without it, under
// the same name, is still installed.

interface Profile {
  name: string;
  uuid: string;
  teamId: string;
  appId: string;
  appStore: boolean;
  appGroups: string[];
  created: number;
  expires: number;
}

const { parseProfile, pickAppStoreProfile } = require("./release-ios") as {
  parseProfile: (xml: string, file: string) => Profile | null;
  pickAppStoreProfile: (
    profiles: Profile[],
    opts: { teamId: string; bundleId: string; appGroup: string; now: number },
  ) => { profile: Profile | null; candidates: Profile[] };
};

const TEAM = "AB12CD34EF";
const GROUP = "group.com.dashboarr.app";
const NOW = Date.parse("2026-11-30T12:00:00Z");

// What `security cms -D` prints for a profile, trimmed to the keys the script reads.
function profileXml(opts: {
  uuid: string;
  name?: string;
  bundleId?: string;
  team?: string;
  groups?: string[];
  devices?: boolean;
  created?: string;
  expires?: string;
}): string {
  const team = opts.team ?? TEAM;
  const groups = opts.groups
    ? `<key>com.apple.security.application-groups</key>
      <array>${opts.groups.map((g) => `<string>${g}</string>`).join("")}</array>`
    : "";
  const devices = opts.devices
    ? "<key>ProvisionedDevices</key><array><string>00008110-000000000000001E</string></array>"
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CreationDate</key>
  <date>${opts.created ?? "2026-05-15T15:40:41Z"}</date>
  <key>Entitlements</key>
  <dict>
    <key>application-identifier</key>
    <string>${team}.${opts.bundleId ?? "com.dashboarr.app"}</string>
    ${groups}
  </dict>
  <key>ExpirationDate</key>
  <date>${opts.expires ?? "2027-05-14T14:56:57Z"}</date>
  <key>Name</key>
  <string>${opts.name ?? "Dashboarr App Store Profile"}</string>
  ${devices}
  <key>TeamIdentifier</key>
  <array>
    <string>${team}</string>
  </array>
  <key>UUID</key>
  <string>${opts.uuid}</string>
</dict>
</plist>`;
}

const parse = (opts: Parameters<typeof profileXml>[0]) => {
  const profile = parseProfile(profileXml(opts), `/profiles/${opts.uuid}.mobileprovision`);
  if (!profile) throw new Error(`fixture ${opts.uuid} did not parse`);
  return profile;
};

const pick = (profiles: Profile[], bundleId = "com.dashboarr.app") =>
  pickAppStoreProfile(profiles, { teamId: TEAM, bundleId, appGroup: GROUP, now: NOW });

const OLD = parse({ uuid: "old-uuid" });
const REGENERATED = parse({
  uuid: "new-uuid",
  groups: [GROUP],
  created: "2026-11-29T10:00:00Z",
  expires: "2027-11-29T10:00:00Z",
});

describe("parseProfile", () => {
  it("reads the UUID from the plist, not the file name", () => {
    const profile = parseProfile(
      profileXml({ uuid: "plist-uuid", groups: [GROUP] }),
      "/downloads/Dashboarr_App_Store.mobileprovision",
    );
    expect(profile).toMatchObject({
      name: "Dashboarr App Store Profile",
      uuid: "plist-uuid",
      teamId: TEAM,
      appId: `${TEAM}.com.dashboarr.app`,
      appStore: true,
      appGroups: [GROUP],
      created: Date.parse("2026-05-15T15:40:41Z"),
      expires: Date.parse("2027-05-14T14:56:57Z"),
    });
  });

  it("marks a profile that lists devices as not App Store", () => {
    expect(parse({ uuid: "dev", devices: true }).appStore).toBe(false);
  });

  it("returns null without the keys the release needs", () => {
    expect(parseProfile("<plist><dict></dict></plist>", "x.mobileprovision")).toBeNull();
  });
});

describe("pickAppStoreProfile", () => {
  it("picks the regenerated profile whichever order they're listed in", () => {
    expect(pick([OLD, REGENERATED]).profile?.uuid).toBe("new-uuid");
    expect(pick([REGENERATED, OLD]).profile?.uuid).toBe("new-uuid");
  });

  it("finds nothing usable when only the old profile is installed", () => {
    const { profile, candidates } = pick([OLD]);
    expect(profile).toBeNull();
    expect(candidates.map((p) => p.uuid)).toEqual(["old-uuid"]);
  });

  it("prefers the newest of several profiles with the App Group", () => {
    const older = parse({ uuid: "older", groups: [GROUP], created: "2026-11-01T00:00:00Z" });
    expect(pick([older, REGENERATED]).profile?.uuid).toBe("new-uuid");
  });

  it("skips an expired profile", () => {
    const expired = parse({
      uuid: "expired",
      groups: [GROUP],
      created: "2026-11-30T00:00:00Z",
      expires: "2026-11-30T06:00:00Z",
    });
    expect(pick([expired, REGENERATED]).profile?.uuid).toBe("new-uuid");
    expect(pick([expired]).profile).toBeNull();
  });

  it("ignores development profiles, other teams and other bundle ids", () => {
    const profiles = [
      parse({ uuid: "dev", groups: [GROUP], devices: true }),
      parse({ uuid: "other-team", groups: [GROUP], team: "ZZ99ZZ99ZZ" }),
      parse({ uuid: "widget", groups: [GROUP], bundleId: "com.dashboarr.app.widget" }),
    ];
    const { profile, candidates } = pick(profiles);
    expect(profile).toBeNull();
    expect(candidates).toEqual([]);
    expect(pick(profiles, "com.dashboarr.app.widget").profile?.uuid).toBe("widget");
  });
});
