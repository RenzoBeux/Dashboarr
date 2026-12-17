import { offlineAlert } from "./offline-alert";

const radarr = { serviceId: "radarr", instanceId: "r1", instanceName: "Radarr" };
const bazarr = { serviceId: "bazarr", instanceId: "b1", instanceName: "Bazarr" };

describe("offlineAlert", () => {
  it("sends nothing when nothing went offline", () => {
    expect(offlineAlert([])).toBeNull();
  });

  it("names a single service and links to its instance", () => {
    expect(offlineAlert([radarr])).toEqual({
      title: "Service offline",
      body: "Radarr is unreachable",
      data: { type: "health", serviceId: "radarr", instanceId: "r1" },
    });
  });

  it("merges several into one, listing their names", () => {
    expect(offlineAlert([radarr, bazarr])).toEqual({
      title: "2 services are unreachable",
      body: "Radarr, Bazarr",
      data: { type: "health" },
    });
  });
});
