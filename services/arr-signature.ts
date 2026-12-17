import { serviceRequest } from "@/lib/http-client";

type ArrServiceId = "radarr" | "sonarr" | "lidarr";

// A check that hangs must not hold up the read that waits for it.
const CHECK_TIMEOUT_MS = 5000;

/**
 * The newest history entry and the number of entries, in one request of about
 * 1 KB: either changes whenever the service grabs, imports, deletes or renames
 * something. Deleting a title drops its entries, so that shows as well. A title
 * added, edited or rescanned from disk leaves no entry.
 */
export function getArrHistoryHead(
  serviceId: ArrServiceId,
  instanceId?: string,
): Promise<{ records: { id: number }[]; totalRecords: number }> {
  return serviceRequest(serviceId, "/history", {
    params: { page: 1, pageSize: 1, sortKey: "date", sortDirection: "descending" },
    timeout: CHECK_TIMEOUT_MS,
    instanceId,
  });
}

/** The history head as one comparable value. */
export async function getArrHistorySignature(
  serviceId: ArrServiceId,
  instanceId?: string,
): Promise<string> {
  const { records, totalRecords } = await getArrHistoryHead(serviceId, instanceId);
  return `${totalRecords}:${records[0]?.id ?? ""}`;
}
