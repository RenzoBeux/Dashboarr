import { useEffect, useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * A copy of the screen's title row (and a library's search field) that slides in over the top of the list
 * when you scroll up, and away when you scroll down or reach the top (where
 * the real one is in view). Absolutely positioned: the parent must be the
 * list's own `flex-1` container. With Reduce Motion on it fades instead.
 */
export function QuickReturnBar({
  visible,
  onHeight,
  inGutter = true,
  children,
}: {
  visible: boolean;
  onHeight?: (height: number) => void;
  // The container already sits inside the screen's px-4 gutter (a library
  // list's), rather than spanning the full width (ScreenWrapper's overlay).
  inGutter?: boolean;
  children: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [height, setHeight] = useState(0);
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: 180 });
  }, [visible, shown]);

  const style = useAnimatedStyle(() =>
    reduceMotion
      ? { opacity: shown.value }
      : {
          opacity: shown.value > 0 ? 1 : 0,
          transform: [{ translateY: (shown.value - 1) * (height + 8) }],
        },
  );

  return (
    <Animated.View
      // In the gutter, -mx-4 stretches the background to the full width.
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
