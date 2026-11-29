import { AuthProxyResponseError, HttpError, resolveReachableUrl } from "@/lib/http-client";
import { fetchDozzle, readDozzleEvents } from "@/lib/dozzle-stream";
import { SERVICE_DEFAULTS } from "@/lib/constants";
import { buildUrl } from "@/lib/url-builder";
import { useConfigStore } from "@/store/config-store";

export interface DozzleContainer {
  id: string;
  host: string;
  name: string;
  image: string;
  state: string;
  health?: string;
  labels?: Record<string, string>;
}

interface DozzleHost {
  id: string;
  name: string;
  actionsDisabled?: boolean;
}

export interface DozzleCapabilities {
  mode?: string;
  enableActions?: boolean;
  enableUpdates?: boolean;
  hosts?: DozzleHost[];
  selfContainerId?: string;
}

export type DozzleAction = "start" | "stop" | "restart" | "update";
type UpdateStatus = "pulling" | "recreating" | "verifying" | "done" | "up-to-date" | "rolled-back" | "error";
type UpdateResult = Extract<UpdateStatus, "done" | "up-to-date">;

const demoContainer: DozzleContainer = {
  id: "demo", host: "demo", name: "Media server", image: "example/media:latest", state: "running",
};
const apiPrefix = SERVICE_DEFAULTS.dozzle.apiBasePath;

async function request(
  instanceId: string,
  path: string,
  signal: AbortSignal,
  options: { method?: "POST"; accept?: string; baseUrl?: string; params?: Record<string, string> } = {},
) {
  const store = useConfigStore.getState();
  if (!store.getInstance("dozzle", instanceId)?.enabled) throw new Error("Dozzle is disabled");

  const baseUrl = resolveReachableUrl("dozzle", instanceId);
  if (!baseUrl) throw new Error("Configure a Dozzle URL first");
  if (options.baseUrl !== undefined && options.baseUrl !== baseUrl) {
    throw new Error("The active Dozzle URL changed. Refresh before trying again.");
  }
  const url = buildUrl(baseUrl, "", path, options.params);
  const headers = new Headers(store.getMergedHeaders("dozzle", instanceId));
  if (options.accept) headers.set("Accept", options.accept);
  if (options.method === "POST") headers.set("Content-Type", "application/json");

  const response = await fetchDozzle(url, { method: options.method, headers, signal });
  if (response.status === 0 || (response.status >= 300 && response.status < 400 && response.status !== 304)) {
    throw new AuthProxyResponseError(response.status, response.statusText, url);
  }
  if (!response.ok) {
    if (response.headers.get("content-type")?.includes("text/html")) {
      throw new AuthProxyResponseError(response.status, response.statusText, url);
    }
    throw new HttpError(response.status, response.statusText, url);
  }
  if (options.accept && !response.headers.get("content-type")?.includes(options.accept)) {
    if (response.headers.get("content-type")?.includes("text/html")) {
      throw new AuthProxyResponseError(response.status, response.statusText, url);
    }
    throw new Error("Dozzle returned an unexpected response");
  }
  return response;
}

async function withDeadline<T>(timeout: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function getDozzleContainers(instanceId: string, baseUrl: string): Promise<DozzleContainer[]> {
  if (useConfigStore.getState().demoMode) return [demoContainer];
  return withDeadline(25_000, async (signal) => {
    const response = await request(instanceId, `${apiPrefix}/events/stream`, signal, {
      accept: "text/event-stream",
      baseUrl,
    });
    // The first snapshot includes every host. Subsequent snapshots can be
    // scoped to a single host, so close the subscription after the first one.
    for await (const { event, data } of readDozzleEvents(response, 48 * 1024 * 1024)) {
      if (event !== "containers-changed") continue;
      const containers = JSON.parse(data) as DozzleContainer[] | null;
      if (containers === null) return [];
      if (!Array.isArray(containers)) throw new Error("Dozzle returned an invalid container list");
      return containers.map(({ id, host, name, image, state, health, labels }) => ({
        id, host, name, image, state, health, labels,
      }));
    }
    throw new Error("The Dozzle stream closed before sending a container list");
  });
}

export async function getDozzleCapabilities(instanceId: string, baseUrl: string): Promise<DozzleCapabilities> {
  if (useConfigStore.getState().demoMode) return { mode: "server", enableActions: true, enableUpdates: true };
  return withDeadline(15_000, async (signal) => {
    const response = await request(instanceId, "/", signal, { baseUrl });
    const html = await response.text();
    // Dozzle v11.5 exposes the caller's effective permissions in the same
    // config block its UI reads. Missing capabilities leave controls hidden.
    const config = html.match(/<script\b[^>]*\bid=["']config__json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!config) return {};
    const { mode, enableActions, enableUpdates, hosts, selfContainerId } = JSON.parse(config[1]) as DozzleCapabilities;
    return { mode, enableActions, enableUpdates, hosts, selfContainerId };
  });
}

export function dozzleActions(container: DozzleContainer, config?: DozzleCapabilities): DozzleAction[] {
  if (config?.enableActions !== true || config.mode === "k8s" ||
      config.hosts?.some((host) => host.id === container.host && host.actionsDisabled) ||
      container.labels?.["com.docker.swarm.task.id"]) return [];

  if (["created", "exited", "dead"].includes(container.state)) return ["start"];
  if (container.state !== "running") return [];

  const actions: DozzleAction[] = ["restart", "stop"];
  if (config.enableUpdates !== false && container.labels?.["dev.dozzle.update"]?.trim().toLowerCase() !== "check" &&
      !config.selfContainerId?.startsWith(container.id)) actions.splice(1, 0, "update");
  return actions;
}

function actionPath({ host, id }: DozzleContainer, action: DozzleAction) {
  return `${apiPrefix}/hosts/${encodeURIComponent(host)}/containers/${encodeURIComponent(id)}/actions/${action}`;
}

export async function runDozzleAction(
  instanceId: string,
  baseUrl: string,
  container: DozzleContainer,
  action: DozzleAction,
  onProgress: (status: UpdateStatus) => void,
): Promise<UpdateResult | undefined> {
  if (useConfigStore.getState().demoMode) return action === "update" ? "done" : undefined;

  return withDeadline(action === "update" ? 600_000 : 60_000, async (signal) => {
    const response = await request(instanceId, actionPath(container, action), signal, {
      method: "POST",
      baseUrl,
      accept: action === "update" ? "text/event-stream" : undefined,
    });
    if (action !== "update") {
      if (response.status !== 204) throw new Error("Dozzle did not confirm the container action. Refresh its status.");
      return;
    }

    for await (const { event, data } of readDozzleEvents(response, 65_536)) {
      if (event !== "update-progress" && event !== "message") continue;
      const { status } = JSON.parse(data) as { status: UpdateStatus };
      if (status === "done" || status === "up-to-date") return status;
      if (status === "rolled-back") throw new Error("Dozzle rolled back the update to the previous image.");
      if (status === "error") throw new Error("Dozzle reported an update failure. Check its logs for details.");
      onProgress(status);
    }
    throw new Error("Dozzle closed the update stream before confirming the result. Refresh the container list.");
  });
}

export interface DozzleLogLine {
  key: string;
  time: number;
  text: string;
  stream?: string;
}

const logEntities: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&#34;": '"', "&#39;": "'",
};

function plainLogText(text: string) {
  return text.replace(/<\/?mark>|<a\b[^>]*>|<\/a>/gi, "")
    .replace(/&(?:amp|lt|gt|#34|#39);/g, (entity) => logEntities[entity]);
}

function parseLogLine(data: string): DozzleLogLine {
  const { m, rm, ts, id, s } = JSON.parse(data) as {
    m?: unknown; rm?: string; ts: number; id?: number; s?: string;
  };
  const message = typeof m === "string" ? m : Array.isArray(m)
    ? m.map((part) => typeof part?.m === "string" ? part.m : JSON.stringify(part)).join("\n")
    : JSON.stringify(m) ?? "";
  const text = (rm ?? plainLogText(message)).slice(0, 8000);
  return { key: `${ts}:${s ?? ""}:${id ?? text}`, time: ts, text, stream: s };
}

export async function streamDozzleLogs(
  instanceId: string,
  baseUrl: string,
  container: Pick<DozzleContainer, "host" | "id">,
  signal: AbortSignal,
  callbacks: { opened: () => void; line: (line: DozzleLogLine) => void },
) {
  if (useConfigStore.getState().demoMode) {
    callbacks.opened();
    callbacks.line({ key: "demo", time: Date.now(), text: "Media server started", stream: "stdout" });
    return;
  }

  const response = await request(instanceId, `${apiPrefix}/containers/logs/stream`, signal, {
    accept: "text/event-stream",
    baseUrl,
    params: { container: `${container.host}/${container.id}`, stdout: "1", stderr: "1" },
  });
  callbacks.opened();
  for await (const { event, data } of readDozzleEvents(response, 8 * 1024 * 1024)) {
    if (event === "message") callbacks.line(parseLogLine(data));
  }
}
