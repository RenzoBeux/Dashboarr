import { serviceRequest } from "@/lib/http-client";

/**
 * Changes whenever Radarr, Sonarr or Lidarr grabs, imports, deletes or renames
 * something: the newest history entry plus their number, in one request of about
 * 1 KB. Deleting a title drops its entries, so that shows as well. A title added,
 * edited or rescanned from disk leaves no entry.
 */
export async function getArrHistorySignature(
  serviceId: "radarr" | "sonarr" | "lidarr",
  instanceId?: string,
): Promise<string> {
  const { records, totalRecords } = await serviceRequest<{
    records: { id: number }[];
    totalRecords: number;
  }>(serviceId, "/history", {
    params: { page: 1, pageSize: 1, sortKey: "date", sortDirection: "descending" },
    instanceId,
  });
  return `${totalRecords}:${records[0]?.id ?? ""}`;
}
