import { buildUrl } from "@/lib/url-builder";
import { trueNasUrlError } from "@/lib/url-validation";

const REQUEST_TIMEOUT_MS = 8000;
const LOGIN_ID = 1;
const SYSTEM_ID = 2;
const POOLS_ID = 3;

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function nonNegativeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export interface TrueNasPool {
  id: number;
  name: string;
  status: string;
  warning: boolean;
  size: number | null;
  allocated: number | null;
  free: number | null;
}

export interface TrueNasOverview {
  system: {
    hostname: string;
    version: string;
    model: string;
    uptime: string;
    memory: number | null;
  };
  pools: TrueNasPool[];
}

export class TrueNasAuthError extends Error {}

function readSystem(value: unknown): TrueNasOverview["system"] | undefined {
  const data = object(value);
  if (typeof data?.hostname !== "string" || typeof data.version !== "string") return undefined;
  return {
    hostname: data.hostname,
    version: data.version,
    model: typeof data.model === "string" ? data.model : "",
    uptime: typeof data.uptime === "string" ? data.uptime : "",
    memory: nonNegativeNumber(data.physmem),
  };
}

function readPools(value: unknown): TrueNasPool[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const pools: TrueNasPool[] = [];
  for (const item of value) {
    const pool = object(item);
    if (
      typeof pool?.id !== "number" ||
      typeof pool.name !== "string" ||
      typeof pool.status !== "string"
    ) {
      return undefined;
    }
    pools.push({
      id: pool.id,
      name: pool.name,
      status: pool.status,
      warning: pool.warning === true || pool.healthy === false,
      size: nonNegativeNumber(pool.size),
      allocated: nonNegativeNumber(pool.allocated),
      free: nonNegativeNumber(pool.free),
    });
  }
  return pools;
}

/**
 * Read a snapshot over TrueNAS 25.04+'s versioned API. The authenticated
 * session belongs to this socket and ends when it closes. Only the identity
 * fields displayed by the app are carried into the query cache.
 */
export async function readTrueNasOverview(
  baseUrl: string,
  username: string,
  apiKey: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<TrueNasOverview> {
  const urlError = trueNasUrlError(baseUrl);
  if (urlError) throw new Error(urlError);
  const user = username.trim();
  const key = apiKey.trim();
  if (!user || !key) throw new TrueNasAuthError("Enter the TrueNAS username and API key.");
  if (signal?.aborted) throw abortError();

  const url = buildUrl(baseUrl.trim().replace(/^https:/i, "wss:"), "/api/current", "");
  return new Promise((resolve, reject) => {
    // React Native accepts handshake headers as the third argument. The
    // browser WebSocket type used by TypeScript omits this native extension.
    const NativeWebSocket = WebSocket as typeof WebSocket & {
      new (address: string, protocols: undefined, options: { headers: Record<string, string> }): WebSocket;
    };
    const socket = new NativeWebSocket(url, undefined, { headers });
    let settled = false;
    let authenticated = false;
    let system: TrueNasOverview["system"] | undefined;
    let pools: TrueNasPool[] | undefined;

    function finish() {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      // Android's native module only tracks the socket after it has opened.
      // If our deadline fired during the handshake, close on a late open, too.
      const close = () => {
        socket.onopen = null;
        socket.close();
      };
      if (socket.readyState === WebSocket.CONNECTING) {
        socket.onopen = close;
      } else {
        close();
      }
    }

    function fail(error: Error) {
      if (settled) return;
      finish();
      reject(error);
    }

    function abort() {
      fail(abortError());
    }

    function send(id: number, method: string, params: unknown[] = []) {
      socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    }

    const timer = setTimeout(() => fail(new Error("TrueNAS request timed out.")), REQUEST_TIMEOUT_MS);
    signal?.addEventListener("abort", abort);

    socket.onopen = () => {
      try {
        send(LOGIN_ID, "auth.login_ex", [{
          mechanism: "API_KEY_PLAIN",
          username: user,
          api_key: key,
          login_options: { user_info: false },
        }]);
      } catch {
        fail(new Error("Couldn't send the TrueNAS authentication request."));
      }
    };
    socket.onerror = () =>
      fail(new Error("Couldn't connect to TrueNAS. Check the HTTPS URL and certificate."));
    socket.onclose = () => fail(new Error("TrueNAS closed the connection before replying."));

    socket.onmessage = ({ data }) => {
      try {
        const message = typeof data === "string" ? object(JSON.parse(data)) : undefined;
        if (message?.jsonrpc !== "2.0") throw new Error("Unexpected TrueNAS API response.");
        const { id, result } = message;
        if (id !== LOGIN_ID && id !== SYSTEM_ID && id !== POOLS_ID) return;
        const rpcError = object(message.error);
        if (rpcError) {
          if (rpcError.code === -32601) {
            throw new Error("This endpoint needs the TrueNAS 25.04 or newer JSON-RPC API.");
          }
          const reason = object(rpcError.data)?.errname;
          if (reason === "EACCES" || reason === "EPERM" || reason === "ENOTAUTHENTICATED") {
            throw new TrueNasAuthError("The TrueNAS API key needs read access to system and pool information.");
          }
          // Avoid displaying the server's raw error, which may include the
          // credentials it just received or a middleware traceback.
          throw new Error("TrueNAS couldn't complete the API request.");
        }
        if (id === LOGIN_ID && !authenticated) {
          if (object(result)?.response_type !== "SUCCESS") {
            throw new TrueNasAuthError("TrueNAS rejected the username or API key.");
          }
          authenticated = true;
          send(SYSTEM_ID, "system.info");
          send(POOLS_ID, "pool.query", [[], {
            select: ["id", "name", "status", "warning", "healthy", "size", "allocated", "free"],
          }]);
        } else if (id === SYSTEM_ID && authenticated) {
          system = readSystem(result);
          if (!system) throw new Error("Unexpected TrueNAS system information.");
        } else if (id === POOLS_ID && authenticated) {
          pools = readPools(result);
          if (!pools) throw new Error("Unexpected TrueNAS storage pools response.");
        }
        if (system && pools) {
          finish();
          resolve({ system, pools });
        }
      } catch (error) {
        fail(error instanceof SyntaxError || !(error instanceof Error)
          ? new Error("Unexpected TrueNAS API response.")
          : error);
      }
    };
  });
}

function abortError(): Error {
  const error = new Error("TrueNAS request cancelled.");
  error.name = "AbortError";
  return error;
}
