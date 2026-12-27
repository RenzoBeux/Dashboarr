export interface OfflineInstance {
  serviceId: string;
  instanceId: string;
  instanceName: string;
}

/**
 * The notification for everything one round of checks found newly offline.
 * Several at once usually share one cause (the phone's connection, the server
 * they all run on), so they share one notification too.
 */
export function offlineAlert(offline: OfflineInstance[]) {
  if (offline.length === 0) return null;
  if (offline.length === 1) {
    const { serviceId, instanceId, instanceName } = offline[0];
    return {
      title: "Service offline",
      body: `${instanceName} is unreachable`,
      data: { type: "health", serviceId, instanceId },
    };
  }
  return {
    title: `${offline.length} services are unreachable`,
    body: offline.map((o) => o.instanceName).join(", "),
    // No instance: tapping opens Services without switching the dashboard.
    data: { type: "health" },
  };
}
