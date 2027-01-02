import { healthCheckName } from "./arr-health-names";

describe("healthCheckName", () => {
  it("maps known check classes to plain names", () => {
    expect(healthCheckName("RootFolderCheck")).toBe("Root folders");
    expect(healthCheckName("IndexerLongTermStatusCheck")).toBe(
      "Indexers down for 6+ hours",
    );
    expect(healthCheckName("DownloadClientStatusCheck")).toBe("Download clients");
  });

  it("turns an unknown class into words", () => {
    expect(healthCheckName("FooBarCheck")).toBe("Foo bar");
    expect(healthCheckName("VpnTunnelStatusCheck")).toBe("Vpn tunnel status");
  });

  it("keeps acronyms in an unknown class", () => {
    expect(healthCheckName("NewAPIKeyCheck")).toBe("New API key");
  });

  it("never returns an empty name", () => {
    expect(healthCheckName("")).toBe("Health check");
    expect(healthCheckName("Check")).toBe("Health check");
  });
});
