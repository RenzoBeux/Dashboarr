import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { AlertTriangle, ChevronRight, X } from "lucide-react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { Icon } from "@/components/ui/icon";
import { useUiScale } from "@/hooks/use-ui-scale";
import { lightHaptic, mediumHaptic } from "@/lib/haptics";
import type { IssueSeverity } from "@/lib/issue-hide";

// How far a sideways swipe must travel (or how fast it must be) to hide the
// banner instead of springing back.
const SWIPE_DISTANCE = 90;
const SWIPE_VELOCITY = 800;

/**
 * One slim line for a kind of issue on an *arr screen: "2 health issues".
 * Tap opens the list; ×, a sideways swipe or "Hide" for screen readers hide
 * it; press and hold opens the hide choices.
 */
export function IssueBanner({
  label,
  severity,
  onPress,
  onHide,
  onHideMenu,
  className = "",
}: {
  label: string;
  severity: IssueSeverity;
  onPress: () => void;
  // × and swipe: hide until something changes.
  onHide: () => void;
  // Press and hold: the three hide choices.
  onHideMenu: () => void;
  className?: string;
}) {
  const isError = severity === "error";
  const uiScale = useUiScale();
  const { width } = useWindowDimensions();
  const tx = useSharedValue(0);
  const distance = SWIPE_DISTANCE * uiScale;

  const hide = () => {
    lightHaptic();
    onHide();
  };

  const pan = Gesture.Pan()
    // Sideways only: a vertical drag stays with the list's scroll.
    .activeOffsetX([-12, 12])
    .failOffsetY([-8, 8])
    .onUpdate((e) => {
      tx.value = e.translationX;
    })
    .onEnd((e) => {
      if (Math.abs(e.translationX) > distance || Math.abs(e.velocityX) > SWIPE_VELOCITY) {
        const dir = (e.translationX || e.velocityX) < 0 ? -1 : 1;
        tx.value = withTiming(dir * width, { duration: 160 }, (finished) => {
          if (finished) runOnJS(hide)();
        });
      } else {
        tx.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }],
    opacity: 1 - Math.min(Math.abs(tx.value) / width, 1) * 0.7,
  }));

  const tone = isError
    ? "border-red-600/40 bg-red-600/10"
    : "border-amber-500/40 bg-amber-500/10";
  const fg = isError ? "#fca5a5" : "#fcd34d";

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={style} className={className}>
        <View className={`flex-row items-center rounded-xl border ${tone}`}>
          <Pressable
            onPress={() => {
              lightHaptic();
              onPress();
            }}
            onLongPress={() => {
              mediumHaptic();
              onHideMenu();
            }}
            delayLongPress={450}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint="Opens the list. Swipe sideways to hide."
            accessibilityActions={[{ name: "hide", label: "Hide" }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === "hide") onHideMenu();
            }}
            className="flex-1 flex-row items-center gap-2.5 pl-3 py-2.5 active:opacity-70"
          >
            <Icon icon={AlertTriangle} size={16} color={isError ? "#f87171" : "#fbbf24"} />
            <Text
              className={`flex-1 text-sm font-semibold ${
                isError ? "text-red-300" : "text-amber-200"
              }`}
              numberOfLines={1}
            >
              {label}
            </Text>
            <Icon icon={ChevronRight} size={16} color={fg} />
          </Pressable>
          <Pressable
            onPress={hide}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Hide ${label}`}
            className="px-3 py-2.5 active:opacity-60"
          >
            <Icon icon={X} size={16} color={fg} />
          </Pressable>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}
