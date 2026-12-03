import { serviceRequest } from "@/lib/http-client";

export interface ProfilarrDatabase {
  id: number;
  name: string;
  enabled: boolean;
  lastSyncedAt: string | null;
}

interface SyncSection {
  status: string;
  lastSyncedAt: string | null;
}

export interface ProfilarrStatus {
  version: string;
  databases: ProfilarrDatabase[];
  arrs: {
    id: number;
    name: string;
    type: "radarr" | "sonarr";
    enabled: boolean;
    sync: {
      qualityProfiles: SyncSection;
      delayProfiles: SyncSection & { configured: boolean };
      mediaManagement: SyncSection & { configured: boolean };
    };
  }[];
}

interface ProfilarrJob {
  status: "queued" | "running" | "success" | "failed" | "cancelled";
  result: {
    status: "success" | "failure" | "skipped" | "cancelled";
    output: string | null;
  } | null;
}

export function getProfilarrStatus(instanceId?: string) {
  return serviceRequest<ProfilarrStatus>("profilarr", "/status", { instanceId });
}

export function startProfilarrSync(databaseId: number, instanceId?: string) {
  return serviceRequest<{ jobId: number }>("profilarr", `/databases/${databaseId}/sync`, {
    instanceId,
    method: "POST",
  });
}

export function getProfilarrJob(jobId: number, instanceId?: string) {
  return serviceRequest<ProfilarrJob>("profilarr", `/jobs/${jobId}`, { instanceId });
}
