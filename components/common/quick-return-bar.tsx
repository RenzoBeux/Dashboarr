import { useEffect, useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * A copy of the screen's title row (and a library's search field) that slides
 * in over the top of the list when you scroll up (see lib/quick-return.ts).
 * Absolutely positioned: the parent must be the list's own `flex-1` container.
 * With Reduce Motion on it jumps in instead.
 */
export function QuickReturnBar({
  visible,
  onHeight,
  inGutter = true,
  children,
}: {
  visible: boolean;
  onHeight?: (height: number) => void;
  // The container sits inside the screen's px-4 gutter, so the background is
  // stretched to the full width. Off for ScreenWrapper's overlay.
  inGutter?: boolean;
  children: React.ReactNode;
}) {
  const [height, setHeight] = useState(0);
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: 180 });
  }, [visible, shown]);

  const style = useAnimatedStyle(() => ({
    opacity: shown.value > 0 ? 1 : 0,
    transform: [{ translateY: (shown.value - 1) * (height + 8) }],
  }));

  return (
    <Animated.View
      className={`absolute left-0 right-0 top-0 px-4 bg-background border-b border-border ${
        inGutter ? "-mx-4" : ""
      }`}
      style={style}
      pointerEvents={visible ? "box-none" : "none"}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
    >
      <View
        onLayout={(e: LayoutChangeEvent) => {
          setHeight(e.nativeEvent.layout.height);
          onHeight?.(e.nativeEvent.layout.height);
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}
