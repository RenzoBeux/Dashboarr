import assert from "node:assert/strict";
import { test } from "node:test";
import type { StoredServiceConfig } from "../db/repos/config.js";
import { getGlancesCpu, getGlancesFs, getGlancesMem } from "./glances.js";
import { pingService } from "./http.js";

const config: StoredServiceConfig = {
  id: "glances",
  enabled: true,
  name: "Glances",
  localUrl: "http://server.local/glances/",
  remoteUrl: "",
  useRemote: false,
  apiKey: null,
  username: null,
  password: null,
  wolMac: null,
  pollMs: null,
  rpcPath: null,
  updatedAt: 0,
};

const disks = [{ mnt_point: "/", percent: 42 }];

test("Glances health discovers v5 and polling reuses it behind a proxy", async (t) => {
  const paths: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const path = new URL(url).pathname;
    paths.push(path);
    switch (path) {
      case "/glances/api/5/cpu": return Response.json({ total: 10 });
      case "/glances/api/5/mem": return Response.json({ percent: 20 });
      case "/glances/api/5/fs": return Response.json({ data: disks, time_since_update: 1 });
      default: return new Response(null, { status: 404 });
    }
  });

  assert.equal(await pingService(config), true);
  assert.ok(paths.includes("/glances/api/5/cpu"));
  paths.length = 0;
  const stats = await Promise.all([getGlancesCpu(config), getGlancesMem(config), getGlancesFs(config)]);
  assert.deepEqual(stats, [{ total: 10 }, { percent: 20 }, disks]);
  assert.deepEqual(paths.sort(), ["/glances/api/5/cpu", "/glances/api/5/fs", "/glances/api/5/mem"]);
});

test("Glances v4 and v5 can coexist on different paths of the same host", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    switch (new URL(url).pathname) {
      case "/legacy/api/4/fs": return Response.json(disks);
      case "/modern/api/5/fs": return Response.json(null);
      default: return new Response("<html/>", { headers: { "Content-Type": "text/html" } });
    }
  });

  const legacy = { ...config, localUrl: "http://server.local/legacy" };
  const modern = { ...config, localUrl: "http://server.local/modern" };
  assert.deepEqual(await getGlancesFs(legacy), disks);
  assert.deepEqual(await getGlancesFs(modern), []);
  assert.deepEqual(await getGlancesFs(legacy), disks);
});
