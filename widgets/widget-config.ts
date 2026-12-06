import type { RadarrReleaseType } from "@/lib/calendar-agenda";

// Defaults shared by the iOS and Android home-screen widgets.

// Widget name — MUST match the `name` in the app.config.ts plugin block and the
// widgetName passed to requestWidgetUpdate.
export const WIDGET_NAME = "Calendar";

export const DAYS_AHEAD = 7;
export const RADARR_RELEASE_TYPE: RadarrReleaseType = "any";
export const INCLUDE_UNMONITORED = false;

// RemoteViews has a hard limit on view count / nesting depth, and every rendered
// bitmap counts against the ~1MB binder payload — keep the agenda compact.
export const MAX_ITEMS = 8;

// Last successfully-built agenda, rendered on a transient fetch failure so a
// network blip doesn't blank the widget.
export const LAST_AGENDA_KEY = "widget.calendar.lastScopedAgenda";
