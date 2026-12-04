import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Tv, Film, Check, Clock, Download, ChevronDown, ChevronUp, type LucideIcon } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { StatusFill } from "@/components/ui/status-fill";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { useServiceImage } from "@/hooks/use-service-image";
import { useUiScale } from "@/hooks/use-ui-scale";
import { useAppTheme } from "@/hooks/use-app-theme";
import { useThemeColor } from "@/hooks/use-theme-color";
import { useBackdropScrim } from "@/hooks/use-backdrop-scrim";
import {
  downloadIndicator,
  DOWNLOAD_INDICATOR_COLOR,
} from "@/lib/arr-poster-status";

interface PosterImage {
  coverType: string;
  url: string;
  remoteUrl: string;
}

// Row geometry (dp at scale 1.0; multiplied by uiScale at render). Matches the
// backdrop-row proportions the dashboard used before.
const ROW_HEIGHT = 64;
const POSTER_W = 44;
const POSTER_H = 56;

const SERVICE_FALLBACK: Record<"sonarr" | "radarr", LucideIcon> = {
  sonarr: Tv,
  radarr: Film,
};

export interface CalendarEventRowProps {
  images: PosterImage[];
  service: "sonarr" | "radarr";
  title: string;
  subtitle: string;
  /** Optional pill above the title, e.g. the "New Season" marker (#354). */
  badge?: { label: string; variant?: BadgeVariant };
  /** Drives the status indicators: green when downloaded, gray when missing. */
  hasFile: boolean;
  /**
   * Whether the episode/movie is currently in the *arr download queue. Takes
   * priority over `hasFile` and turns the badge purple (issue #207).
   */
  downloading?: boolean;
  /**
   * Every queue record for this item is one the *arr is still holding (delay
   * profile / client unavailable, issue #484): the spine goes dashed and the
   * badge shows a clock, Sonarr/Radarr's own "Pending" icon. Only read
   * together with `downloading`.
   */
  held?: boolean;
  /**
   * Explicit left-spine color, so the row matches the poster grid's bar for the
   * same item (red = missing, blue = upcoming, etc. via radarr/sonarr bar kinds
   * — issue #217). When omitted the spine falls back to the green/purple/gray
   * download indicator.
   */
  barColor?: string;
  /** Expandable rows show a chevron and announce their expanded state. */
  expanded?: boolean;
  onPress: () => void;
  /** Optional long-press (e.g. the TV calendar opens an episode action sheet). */
  onLongPress?: () => void;
  /**
   * Optional trailing action button. When set it replaces the static status
   * badge (e.g. the Still Pending widget puts a per-row search trigger there —
   * every row is missing, so the badge would be redundant).
   */
  action?: { icon: LucideIcon; onPress: () => void; loading?: boolean };
}

/**
 * Shared "releasing soon" row used by both the Calendar tab (SelectedDayList)
 * and the dashboard "Releasing Soon" card so they stay visually in lockstep.
 *
 * The backdrop (fanart) fills the row behind a left→right scrim; a colored left
 * spine plus a status badge make it scannable at a glance: green check when the
 * episode/movie is downloaded, a neutral download glyph when it still isn't.
 */
export function CalendarEventRow({
  images,
  service,
  title,
  subtitle,
  badge,
  hasFile,
  downloading = false,
  held = false,
  barColor,
  expanded,
  onPress,
  onLongPress,
  action,
}: CalendarEventRowProps) {
  const scale = useUiScale();
  const isLight = useAppTheme().scheme === "light";
  const tc = useThemeColor();
  const scrim = useBackdropScrim([0.94, 0.78, 0.5]);
  const rowHeight = Math.round(ROW_HEIGHT * scale);
  const posterW = Math.round(POSTER_W * scale);
  const posterH = Math.round(POSTER_H * scale);

  const poster = images.find((i) => i.coverType === "poster");
  const fanart = images.find((i) => i.coverType === "fanart");
  const { src: posterSrc, onError: onPosterError } = useServiceImage(poster, service);
  const { src: backdropSrc, onError: onBackdropError } = useServiceImage(fanart, service);

  const FallbackIcon = SERVICE_FALLBACK[service];
  const indicator = downloadIndicator(hasFile, downloading);
  // Spine mirrors the poster grid's bar (issue #217) when the caller passes a
  // kind color; otherwise it falls back to the 3-state download indicator.
  const statusColor = barColor ?? DOWNLOAD_INDICATOR_COLOR[indicator];
  // Trailing badge tracks the SAME color as the spine (a missing item now reads
  // red on both, not red spine + gray badge). Check when downloaded, download
  // glyph otherwise, or a clock while the *arr holds the release (#484).
  // `+ "33"` = ~20% alpha (8-digit hex) for the tinted pill.
  const isHeld = downloading && held;
  const BadgeIcon = isHeld ? Clock : hasFile ? Check : Download;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={expanded === undefined ? undefined : "button"}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      className="active:opacity-80 overflow-hidden rounded-xl bg-surface-light"
      style={{ height: rowHeight }}
    >
      {backdropSrc ? (
        <Image
          source={{ uri: backdropSrc }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          recyclingKey={backdropSrc}
          onError={onBackdropError}
        />
      ) : null}

      {/* Left→right scrim so the title stays legible over any backdrop. */}
      <LinearGradient
        colors={scrim}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />

      {/* Status spine — quick scan cue down the list. */}
      <StatusFill
        className="absolute left-0 top-0 bottom-0 w-1"
        color={statusColor}
        held={isHeld}
        vertical
      />

      <View className="flex-row items-center h-full pl-3 pr-3 gap-3">
        <View
          className="rounded-md overflow-hidden bg-surface"
          style={{ width: posterW, height: posterH }}
        >
          {posterSrc ? (
            <Image
              source={{ uri: posterSrc }}
              style={{ width: "100%", height: "100%" }}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={200}
              recyclingKey={posterSrc}
              onError={onPosterError}
            />
          ) : (
            <View className="w-full h-full items-center justify-center">
              <Icon icon={FallbackIcon} size={18} color="#71717a" />
            </View>
          )}
        </View>

        <View className="flex-1">
          {/* Eyebrow line, not a pill beside the title: the badge is a View
              (flexShrink 0 in RN), so sharing the title's row let it claim its
              full width first and truncated short titles like "South Park" to
              "South…" inside the narrow dashboard card at uiScale 1.3 (issue
              #417). The row has the vertical slack for a third line at every
              scale — 64/74/83dp of row against a ~51/58/66dp text block — so
              the badge gets its own, and the title keeps the full width.
              `self-start` because a View child of this column would otherwise
              stretch the pill edge to edge. */}
          {badge ? (
            <Badge
              label={badge.label}
              variant={badge.variant}
              className="self-start mb-0.5"
            />
          ) : null}
          <Text className="text-zinc-50 text-sm font-semibold" numberOfLines={1}>
            {title}
          </Text>
          <Text className="text-zinc-300 text-xs" numberOfLines={1}>
            {subtitle}
          </Text>
        </View>

        {action ? (
          <Pressable
            onPress={action.loading ? undefined : action.onPress}
            hitSlop={8}
            className="w-7 h-7 rounded-full items-center justify-center active:opacity-70"
            style={{
              backgroundColor: isLight
                ? "rgba(0, 0, 0, 0.08)"
                : "rgba(255, 255, 255, 0.12)",
            }}
          >
            {action.loading ? (
              <ActivityIndicator size="small" color={tc("#d4d4d8")} />
            ) : (
              <Icon icon={action.icon} size={14} color="#d4d4d8" />
            )}
          </Pressable>
        ) : (
          <View className="flex-row items-center gap-2">
            <View
              className="w-7 h-7 rounded-full items-center justify-center"
              style={{ backgroundColor: statusColor + "33" }}
            >
              <Icon icon={BadgeIcon} size={14} color={statusColor} />
            </View>
            {expanded !== undefined ? (
              <Icon icon={expanded ? ChevronUp : ChevronDown} size={18} color="#a1a1aa" />
            ) : null}
          </View>
        )}
      </View>
    </Pressable>
  );
}
