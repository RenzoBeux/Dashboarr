import { Pressable, Text, View } from "react-native";
import { AlertTriangle } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { ICON } from "@/lib/constants";
import { lightHaptic } from "@/lib/haptics";
import type { HeaderIconState } from "@/lib/issue-hide";

const ICON_COLOR = { error: "#f87171", warning: "#fbbf24", muted: "#a1a1aa" } as const;
// Solid fills keep white text in every theme; zinc-500 is the one neutral
// shade the light theme leaves alone.
const BADGE_BG = { error: "bg-red-600", warning: "bg-amber-600", muted: "bg-zinc-500" } as const;

/**
 * The header's issues icon: everything not on screen as a banner (hidden, set
 * to show as an icon, or scrolled away), with a count. Red or amber while it
 * holds any open issue; grey once all it holds are health checks hidden one
 * by one.
 * `toolbar` matches LibraryToolbar's square buttons, `plain` the bare icon
 * buttons of the Lidarr, Bindery and Prowlarr headers.
 */
export function IssuesHeaderButton({
  state,
  onPress,
  variant = "toolbar",
}: {
  state: HeaderIconState;
  onPress: () => void;
  variant?: "toolbar" | "plain";
}) {
  const label =
    state.count === 1 ? "1 issue not shown as a banner" : `${state.count} issues not shown as banners`;
  return (
    <Pressable
      onPress={() => {
        lightHaptic();
        onPress();
      }}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={
        variant === "toolbar"
          ? "w-9 h-9 rounded-xl items-center justify-center active:opacity-70 mb-2 bg-surface"
          : "p-2 active:opacity-70"
      }
    >
      <View>
        <Icon
          icon={AlertTriangle}
          size={variant === "toolbar" ? 18 : ICON.LG}
          color={ICON_COLOR[state.tone]}
        />
        <View
          className={`absolute -top-1.5 -right-2 min-w-[1rem] h-4 px-1 rounded-full items-center justify-center ${BADGE_BG[state.tone]}`}
        >
          <Text className="text-white text-[0.65rem] font-bold">
            {state.count > 99 ? "99+" : state.count}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}
