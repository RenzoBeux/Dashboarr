import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Appearance, AppState, View } from "react-native";
import type { AppStateStatus } from "react-native";
import * as Notifications from "expo-notifications";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { rem, vars } from "nativewind";
import { hexToRgbChannels, paletteVars } from "@/lib/theme-palette";
import { useAppTheme } from "@/hooks/use-app-theme";
import { BASE_REM } from "@/hooks/use-ui-scale";
import { useStackScreenOptions } from "@/hooks/use-stack-screen-options";
import { useConfigStore } from "@/store/config-store";
import { useBackendStore } from "@/store/backend-store";
import { RestorePendingError } from "@/store/storage";
import { useSortStore } from "@/store/sort-store";
import { useGlancesUiStore } from "@/store/glances-ui-store";
import { useUnraidUiStore } from "@/store/unraid-ui-store";
import { useReleaseFilterStore } from "@/store/releases-filter-store";
import { useLibraryTagFilterStore } from "@/store/library-tag-filter-store";
import { useAddDefaultsStore } from "@/store/add-defaults-store";
import { useIntroStore } from "@/store/intro-store";
import { queryClient } from "@/lib/query-client";
import { configureNotifications } from "@/lib/notifications";
import "@/lib/wifi"; // side-effect: NetInfo.configure({ shouldFetchWiFiSSID: true })
import "@/lib/expo-image-nativewind"; // side-effect: cssInterop on expo-image's Image
import { NotificationWatchers } from "@/hooks/use-notification-watchers";
import { useBackendHealth } from "@/hooks/use-backend-health";
import { useNetworkAutoSwitch } from "@/hooks/use-network";
import { useWidgetRefresh } from "@/hooks/use-widget-refresh";
import { evaluateHomeNetwork } from "@/lib/network";
import { pushConfigSnapshot } from "@/services/backend-api";
import {
  cancelScheduledConfigBackup,
  flushPendingConfigBackup,
  loadBackupStatus,
  scheduleConfigBackup,
  uploadConfigBackup,
} from "@/services/backend-backup";
import { checkWebSlot, loadWebSlotStatus } from "@/services/web-slot-watch";
import { syncInsecureHosts } from "@/lib/insecure-tls";
import { ErrorBoundary, SilentErrorBoundary } from "@/components/common/error-boundary";
import { AppStack } from "@/components/navigation/app-stack";
import { AnimatedSplash } from "@/components/common/animated-splash";
import { RestorePendingScreen } from "@/components/common/restore-pending-screen";
import { AppUpdateChecker } from "@/components/common/app-update-checker";
import { ToastContainer } from "@/components/ui/toast";
import { WorkspaceIntroOverlay } from "@/components/onboarding/workspace-intro-overlay";
import { DASHBOARD_STACK_PREFIX } from "@/lib/tab-routes";
import "../global.css";
import { useLibraryViewStore } from "@/store/library-view-store";
import { useIssueHideStore } from "@/store/issue-hide-store";

// Keep the native splash up while stores hydrate; AnimatedSplash then takes
// over with an identical frame and animates the reveal. Failure to prevent is
// harmless (splash just auto-hides and the overlay still plays).
SplashScreen.preventAutoHideAsync().catch(() => {});

// Navigating to (tabs) while a root screen (dashboard-edit) is on top pops
// back to the tab navigator instead of pushing a second one; the editor's
// unsaved-changes guard still intercepts the pop. See lib/stack-router-rules.ts.
const ROOT_POP_TO_ROOT: ReadonlySet<string> = new Set(["(tabs)"]);

// Pause/resume polling based on app state
function onAppStateChange(status: AppStateStatus) {
  focusManager.setFocused(status === "active");
  if (status === "active") {
    // A config change made while backgrounded skipped its backup upload.
    flushPendingConfigBackup();
    // Anything edited on the backend's web UI since we last looked?
    void checkWebSlot();
    // The network may have changed while we were backgrounded — walked out the
    // door, or toggled a VPN like Tailscale (whose interface changes don't
    // deliver NetInfo events to a suspended JS runtime). Re-evaluate the home
    // network so URLs and health dots reflect reality on resume (#161). Shares
    // the evaluator's in-flight gate; with auto-switch off it still refreshes
    // the isVpnActive flag the LAN guard reads (#185), then no-ops.
    void evaluateHomeNetwork();
  }
}

// Notification payloads come from a paired backend. The backend is trusted,
// but "trusted" is a posture — if a user is ever tricked into re-pairing to
// a rogue server, these IDs flow straight into router.push. Validate format
// so a malformed payload can't inject path traversal or crash the router.
const POSITIVE_INT = /^\d+$/;
const TORRENT_HASH = /^[a-f0-9]{40}$/i;
// SABnzbd nzo_id format: "SABnzbd_nzo_<random>", letters/digits/underscores only.
const SAB_NZO_ID = /^[A-Za-z0-9_-]{1,64}$/;
const INSTANCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asPositiveIntId(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return String(value);
  }
  if (typeof value === "string" && POSITIVE_INT.test(value) && value !== "0") {
    return value;
  }
  return null;
}

function asTorrentHash(value: unknown): string | null {
  return typeof value === "string" && TORRENT_HASH.test(value) ? value.toLowerCase() : null;
}

function asSabNzoId(value: unknown): string | null {
  return typeof value === "string" && SAB_NZO_ID.test(value) ? value : null;
}

// Instance ids are UUIDs we generated (lib/uuid.ts). Validated for the same
// reason the other ids are: this one reaches router.push as a query param.
function asInstanceId(value: unknown): string | null {
  return typeof value === "string" && INSTANCE_ID.test(value) ? value : null;
}

// Detail route for a torrent-client alert. Every torrent payload names its
// source instance, so pin it rather than letting the detail screen fall back to
// whichever instance of that kind is active: activateDashboardForInstance above
// only switches workspace, and one workspace can hold several servers of the
// same kind. The path segment is a literal per call site, never derived from
// the payload.
function torrentDetailRoute(
  base: "torrent" | "transmission" | "deluge",
  hash: string,
  rawInstanceId: unknown,
): string {
  const source = asInstanceId(rawInstanceId);
  const path = `${DASHBOARD_STACK_PREFIX}/${base}/${hash}`;
  return source ? `${path}?instanceId=${encodeURIComponent(source)}` : path;
}

// NZBGet's NZBID is a positive integer; accept either number or string forms
// from the notification payload and normalize to string for the route.
function asNzbgetId(value: unknown): string | null {
  return asPositiveIntId(value);
}

function NotificationRouter() {
  const router = useRouter();

  useEffect(() => {
    function handleNotificationData(data: Record<string, unknown> | undefined) {
      if (!data?.type) return;

      // Notifications are global (you're alerted about every instance, on any
      // workspace). So before routing, switch to the first workspace that has
      // this alert's instance attached — otherwise the destination screen would
      // resolve to "not attached here" and look empty. No-op when the active
      // workspace already includes it (or none does).
      const instanceId =
        typeof data.instanceId === "string" ? data.instanceId : null;
      if (instanceId) {
        useConfigStore.getState().activateDashboardForInstance(instanceId);
      }

      // Detail screens live inside the tab stacks (#330). This component has
      // no tab context, so pin them to the Dashboard stack; `withAnchor`
      // inserts the Dashboard root underneath when that stack has not
      // mounted yet, so back always has somewhere to go.
      const pushDetail = (href: string) => router.push(href, { withAnchor: true });

      switch (data.type) {
        case "radarr": {
          const id = asPositiveIntId(data.movieId);
          if (id) pushDetail(`${DASHBOARD_STACK_PREFIX}/movie/${id}`);
          break;
        }
        case "sonarr": {
          const id = asPositiveIntId(data.seriesId);
          if (id) pushDetail(`${DASHBOARD_STACK_PREFIX}/series/${id}`);
          break;
        }
        case "torrent": {
          const hash = asTorrentHash(data.hash);
          if (hash) pushDetail(torrentDetailRoute("torrent", hash, data.instanceId));
          break;
        }
        case "transmission": {
          const hash = asTorrentHash(data.hash);
          if (hash) {
            pushDetail(torrentDetailRoute("transmission", hash, data.instanceId));
          }
          break;
        }
        case "deluge": {
          const hash = asTorrentHash(data.hash);
          if (hash) pushDetail(torrentDetailRoute("deluge", hash, data.instanceId));
          break;
        }
        case "sabnzbd": {
          const nzoId = asSabNzoId(data.nzoId);
          if (nzoId) pushDetail(`${DASHBOARD_STACK_PREFIX}/sab/${nzoId}`);
          break;
        }
        case "nzbget": {
          const nzbId = asNzbgetId(data.nzbId);
          if (nzbId) pushDetail(`${DASHBOARD_STACK_PREFIX}/nzb/${nzbId}`);
          break;
        }
        case "overseerr":
          router.push("/(tabs)/requests");
          break;
        case "tracearr":
          // All Tracearr webhook events (streams + alerts) surface in Activity.
          router.push("/(tabs)/activity");
          break;
        case "cleanuparr":
          // Removals and cleanups are listed in the Cleanuparr events feed.
          // The tab follows the selected instance, so select the one that
          // sent the push (a no-op when it is not enabled or attached).
          if (instanceId) {
            useConfigStore.getState().setActiveInstance("cleanuparr", instanceId);
          }
          router.push("/(tabs)/cleanuparr");
          break;
        case "health":
          router.push("/(tabs)/services");
          break;
      }
    }

    // Handle tap when app was killed (cold start)
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) {
        handleNotificationData(
          response.notification.request.content.data as Record<string, unknown> | undefined,
        );
      }
    });

    // Handle tap when app is in background or foreground
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      handleNotificationData(
        response.notification.request.content.data as Record<string, unknown> | undefined,
      );
    });

    return () => subscription.remove();
  }, [router]);

  return null;
}

function BackendHealthPoller() {
  useBackendHealth();
  return null;
}

function WidgetRefreshBridge() {
  useWidgetRefresh();
  return null;
}

function NetworkAutoSwitcher() {
  useNetworkAutoSwitch();
  return null;
}

const CONFIG_SYNC_DEBOUNCE_MS = 2000;

/**
 * Subscribes to config + notification stores and debounces a PUT /config to
 * the paired backend after any change. Only active while the backend is
 * paired (has a shared secret) — unpairing unsubscribes automatically.
 */
// NativeWind's `rem` is a global reactive observable; styles that resolve in
// rem units (every Tailwind text-* size, padding, gap, rounded radius, etc.)
// re-evaluate when it changes. Multiplying its base of 14 by uiScale gives us
// app-wide accessibility scaling without touching individual components.
function UiScaleBridge() {
  const uiScale = useConfigStore((s) => s.uiScale);
  useEffect(() => {
    rem.set(BASE_REM * uiScale);
  }, [uiScale]);
  return null;
}

// Applies the selected app theme by overriding the chrome-token CSS variables
// (see tailwind.config.ts / global.css). vars() propagates through React
// context, so everything below — Stack screens, overlays, toasts, and Modal
// content (Modals stay in the React tree) — re-resolves bg-background /
// bg-surface / bg-surface-light / border-border against the active theme.
// The palette variables (text-zinc-*, text-red-400, ...) are set here for
// every theme, dark ones included: they have no global.css default, and a
// light-scheme theme mirrors them (lib/theme-palette.ts, #450).
function ThemeRoot({ children }: { children: ReactNode }) {
  const theme = useAppTheme();
  const themeVars = useMemo(
    () =>
      vars({
        ...paletteVars(theme.scheme),
        "--color-background": hexToRgbChannels(theme.background),
        "--color-surface": hexToRgbChannels(theme.surface),
        "--color-surface-light": hexToRgbChannels(theme.surfaceLight),
        "--color-border": hexToRgbChannels(theme.border),
      }),
    [theme],
  );
  // Native chrome (keyboard, Liquid Glass, scroll indicators, in-app browser)
  // follows the OS interface style, which app.config.ts pins to dark at
  // launch. Override it to match the theme; explicit "dark" rather than
  // "unspecified" so a light-mode phone doesn't lighten the dark themes.
  useEffect(() => {
    Appearance.setColorScheme(theme.scheme);
  }, [theme.scheme]);
  return (
    <View style={[{ flex: 1 }, themeVars]}>
      <StatusBar style={theme.scheme === "light" ? "dark" : "light"} />
      {children}
    </View>
  );
}

// Keeps the native TLS-bypass allowlist in lockstep with which hosts the user
// opted out of certificate validation for. Pushes once on hydrate and again on
// every change to either source (the sync itself dedupes, so unrelated changes
// are cheap). Without this the native module would never learn the allowlist
// and every connection would validate certs normally.
//
// Two sources: per-instance `ignoreCertErrors` in the config store, and the
// backend's own flag in the backend store (#357). The effect stays gated on
// `configHydrated` alone — coupling it to the backend store's hydrate would let
// a SecureStore failure there revoke the allowlist for every service host too.
// The backend store's `hydrate()` calls `set()`, which fires this subscription,
// so the two parallel hydrates need no ordering between them.
function InsecureTlsBridge() {
  const configHydrated = useConfigStore((s) => s.hydrated);

  useEffect(() => {
    if (!configHydrated) return;
    syncInsecureHosts();
    const unsubConfig = useConfigStore.subscribe(syncInsecureHosts);
    const unsubBackend = useBackendStore.subscribe(syncInsecureHosts);
    return () => {
      unsubConfig();
      unsubBackend();
    };
  }, [configHydrated]);

  return null;
}

function ConfigSyncBridge() {
  const sharedSecret = useBackendStore((s) => s.sharedSecret);
  const backendHydrated = useBackendStore((s) => s.hydrated);
  const backupEnabled = useBackendStore((s) => s.backupEnabled);
  const configHydrated = useConfigStore((s) => s.hydrated);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Encrypted config backup (Refs #385): same trigger, its own longer
  // debounce and an unchanged-payload check inside the service, so ephemeral
  // store writes cost a hash, not an upload.
  useEffect(() => {
    if (!sharedSecret || !backendHydrated || !configHydrated) return;
    loadBackupStatus();
    loadWebSlotStatus();
    void checkWebSlot({ force: true });
    if (!backupEnabled) return;
    // Reconcile once at startup: a change made in the last seconds before the
    // app was killed never got past the debounce. Hash-checked, so a config
    // that is already backed up costs nothing.
    void uploadConfigBackup().catch((err) => {
      console.warn("[backend-backup] startup upload failed", err);
    });
    const unsub = useConfigStore.subscribe(scheduleConfigBackup);
    return () => {
      unsub();
      cancelScheduledConfigBackup();
    };
  }, [sharedSecret, backendHydrated, configHydrated, backupEnabled]);

  useEffect(() => {
    if (!sharedSecret || !backendHydrated || !configHydrated) {
      return;
    }

    const schedule = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void pushConfigSnapshot().catch((err) => {
          console.warn("[backend-sync] pushConfigSnapshot failed", err);
        });
      }, CONFIG_SYNC_DEBOUNCE_MS);
    };

    const unsubConfig = useConfigStore.subscribe(schedule);

    return () => {
      unsubConfig();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [sharedSecret, backendHydrated, configHydrated]);

  return null;
}

export default function RootLayout() {
  const hydrate = useConfigStore((s) => s.hydrate);
  const hydrated = useConfigStore((s) => s.hydrated);
  const demoMode = useConfigStore((s) => s.demoMode);
  const hydrateBackend = useBackendStore((s) => s.hydrate);
  const hydrateSort = useSortStore((s) => s.hydrate);
  const hydrateGlancesUi = useGlancesUiStore((s) => s.hydrate);
  const hydrateUnraidUi = useUnraidUiStore((s) => s.hydrate);
  const hydrateReleaseFilters = useReleaseFilterStore((s) => s.hydrate);
  const hydrateLibraryTagFilters = useLibraryTagFilterStore((s) => s.hydrate);
  const hydrateLibraryViews = useLibraryViewStore((s) => s.hydrate);
  const hydrateIssueHide = useIssueHideStore((s) => s.hydrate);
  const hydrateAddDefaults = useAddDefaultsStore((s) => s.hydrate);
  const hydrateIntro = useIntroStore((s) => s.hydrate);
  const introHydrated = useIntroStore((s) => s.hydrated);
  const introSeen = useIntroStore((s) => s.workspaceIntroSeen);
  const introReplayVersion = useIntroStore((s) => s.showRequestVersion);
  const markIntroSeen = useIntroStore((s) => s.markWorkspaceIntroSeen);
  const stackScreenOptions = useStackScreenOptions();
  const [splashDone, setSplashDone] = useState(false);
  const [restorePending, setRestorePending] = useState(false);

  // Backstop: if hydration ever hangs, don't leave the native splash stuck
  // on screen forever — hideAsync is idempotent with the overlay's own hide.
  useEffect(() => {
    const timer = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 4000);
    return () => clearTimeout(timer);
  }, []);

  // The config store finishes or undoes an interrupted restore before it loads
  // anything. The backend store reads the keychain too, so it goes second.
  const boot = useCallback(async () => {
    try {
      await hydrate();
    } catch (error) {
      if (error instanceof RestorePendingError) {
        setRestorePending(true);
        SplashScreen.hideAsync().catch(() => {});
      } else {
        console.warn("Could not load the saved settings", error);
      }
      return;
    }
    setRestorePending(false);
    void hydrateBackend();
  }, [hydrate, hydrateBackend]);

  useEffect(() => {
    void boot();
    configureNotifications();
  }, [boot]);

  // The keychain may only have been locked, so retry whenever the app comes
  // back to the foreground.
  useEffect(() => {
    if (!restorePending) return;
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") void boot();
    });
    return () => subscription.remove();
  }, [restorePending, boot]);

  // Sort prefs read sync from the storage cache, which is populated by
  // useConfigStore.hydrate(). Wait for that before reading.
  useEffect(() => {
    if (hydrated) {
      hydrateSort();
      hydrateGlancesUi();
      hydrateUnraidUi();
      hydrateReleaseFilters();
      hydrateLibraryTagFilters();
      hydrateLibraryViews();
      hydrateIssueHide();
      hydrateAddDefaults();
      hydrateIntro();
    }
  }, [
    hydrated,
    hydrateSort,
    hydrateGlancesUi,
    hydrateUnraidUi,
    hydrateReleaseFilters,
    hydrateLibraryTagFilters,
    hydrateLibraryViews,
    hydrateIssueHide,
    hydrateAddDefaults,
    hydrateIntro,
  ]);

  // Intro overlay visibility: never auto-open during Demo Mode (user is
  // exploring fake data; an overlay on top would be noise). Re-mounts when
  // `replayWorkspaceIntro()` bumps the version, so Settings → "Show
  // workspace tour" can replay without restarting the app.
  const showIntro =
    introHydrated && !introSeen && !demoMode;
  // introReplayVersion is intentionally read above to subscribe; the visible
  // flag toggles via introSeen which the replay action also clears.
  void introReplayVersion;

  useEffect(() => {
    const subscription = AppState.addEventListener("change", onAppStateChange);
    return () => subscription.remove();
  }, []);

  if (!hydrated) {
    if (!restorePending) return null;
    return (
      <ThemeRoot>
        <RestorePendingScreen onRetry={boot} />
      </ThemeRoot>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeRoot>
        <KeyboardProvider>
          <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            <QueryClientProvider client={queryClient}>
              <ErrorBoundary>
                {/* Invisible root subscribers — isolated so a single failing
                    watcher (e.g. a service returning an unexpected payload) can't
                    unmount the navigator and trap the user on the fallback. */}
                <SilentErrorBoundary label="notification-watchers">
                  <NotificationWatchers />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="notification-router">
                  <NotificationRouter />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="backend-health">
                  <BackendHealthPoller />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="network-auto-switch">
                  <NetworkAutoSwitcher />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="config-sync">
                  <ConfigSyncBridge />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="insecure-tls">
                  <InsecureTlsBridge />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="widget-refresh">
                  <WidgetRefreshBridge />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="ui-scale">
                  <UiScaleBridge />
                </SilentErrorBoundary>
                <SilentErrorBoundary label="app-update-checker">
                  <AppUpdateChecker />
                </SilentErrorBoundary>
                <AppStack
                  popToRootNames={ROOT_POP_TO_ROOT}
                  screenOptions={stackScreenOptions}
                />
                <WorkspaceIntroOverlay
                  visible={showIntro}
                  onDismiss={markIntroSeen}
                />
                <ToastContainer />
                {!splashDone && (
                  <SilentErrorBoundary label="animated-splash">
                    <AnimatedSplash onDone={() => setSplashDone(true)} />
                  </SilentErrorBoundary>
                )}
              </ErrorBoundary>
            </QueryClientProvider>
          </SafeAreaProvider>
        </KeyboardProvider>
      </ThemeRoot>
    </GestureHandlerRootView>
  );
}
