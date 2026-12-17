import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { requestWidgetUpdate } from "react-native-android-widget";
import { focusManager } from "@tanstack/react-query";
import { POLLING_INTERVALS } from "@/lib/constants";
import { useConfigStore } from "@/store/config-store";
import { queryClient } from "@/lib/query-client";
import { fetchAgenda } from "@/widgets/fetch-agenda";
import { CalendarWidget } from "@/widgets/calendar-widget";
import { resolveScheme } from "@/widgets/widget-task-handler";
import { WIDGET_NAME } from "@/widgets/widget-config";
import { subscribeToWidgetSources } from "@/widgets/widget-sources";
import { publishIosWidgetSnapshot } from "@/widgets/ios-widget";

// Keeps any placed home-screen widget fresh while the app is used: pushes an
// update on foreground and shortly after the in-app calendar queries settle.
//
// Android: this is the *reliable* refresh path (the OS 30-min
// updatePeriodMillis is best-effort and OEM battery savers suppress it).
// requestWidgetUpdate only invokes renderWidget when a widget is actually on
// the home screen, so fetchAgenda doesn't run otherwise.
//
// iOS (#477): the only refresh path. The WidgetKit extension can't run this
// JS, so the app writes the agenda into the App Group and the widget renders
// that snapshot. There is no cheap "is a widget placed" check, so pushes are
// throttled to IOS_MIN_INTERVAL_MS; a skipped push is deferred, not dropped.

const DEBOUNCE_MS = 2000;
const IOS_MIN_INTERVAL_MS = 60_000;
// Longer than a visible calendar's own poll needs to trigger a push.
const OVERDUE_MS = 1.5 * POLLING_INTERVALS.calendar;

function isCalendarQueryKey(key: readonly unknown[]): boolean {
  return (
    (key[0] === "sonarr" || key[0] === "radarr") && key.includes("calendar")
  );
}

export function useWidgetRefresh() {
  const hydrated = useConfigStore((s) => s.hydrated);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPush = useRef(0);

  useEffect(() => {
    if ((Platform.OS !== "android" && Platform.OS !== "ios") || !hydrated) return;

    const pushAndroid = () => {
      void requestWidgetUpdate({
        widgetName: WIDGET_NAME,
        renderWidget: async () => {
          const vm = await fetchAgenda();
          return <CalendarWidget {...vm} scheme={resolveScheme()} />;
        },
        widgetNotFound: () => {},
      }).catch(() => {});
    };

    const pushIos = () => {
      void fetchAgenda()
        .then((vm) => publishIosWidgetSnapshot(vm, resolveScheme()))
        .catch(() => {});
    };

    const pushUpdate = () => {
      lastPush.current = Date.now();
      if (Platform.OS === "ios") pushIos();
      else pushAndroid();
    };

    const minInterval = Platform.OS === "ios" ? IOS_MIN_INTERVAL_MS : 0;
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      const throttle = lastPush.current + minInterval - Date.now();
      timer.current = setTimeout(pushUpdate, Math.max(DEBOUNCE_MS, throttle));
    };

    // Initial push so opening the app refreshes any placed widget.
    schedule();

    const unsub = queryClient.getQueryCache().subscribe((event) => {
      const key = event?.query?.queryKey;
      if (Array.isArray(key) && isCalendarQueryKey(key)) schedule();
    });

    // A hidden screen doesn't poll (lib/screen-query-client.ts), so while the
    // calendar is open on one, nothing settles and the widget would fall behind.
    const keepUp = setInterval(() => {
      if (!focusManager.isFocused() || Date.now() - lastPush.current < OVERDUE_MS) return;
      const calendars = queryClient.getQueryCache().findAll({ type: "active" });
      if (calendars.some((query) => isCalendarQueryKey(query.queryKey))) schedule();
    }, POLLING_INTERVALS.calendar);

    const unsubscribeSources = subscribeToWidgetSources(schedule);

    const appStateSub = AppState.addEventListener("change", (status) => {
      // Debounce covers the concurrent evaluateHomeNetwork() on resume, so the
      // pushed data reflects the correct home/away URL posture.
      if (status === "active") schedule();
    });

    return () => {
      unsub();
      clearInterval(keepUp);
      unsubscribeSources();
      appStateSub.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [hydrated]);
}
