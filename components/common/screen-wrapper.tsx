import { useContext } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { RefreshControl, Platform, StyleSheet, View } from "react-native";
import type { ViewProps } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { cssInterop } from "nativewind";
import { LinearGradient } from "expo-linear-gradient";
import { BottomTabBarHeightContext } from "expo-router/js-tabs";
import { DemoBanner } from "@/components/common/demo-banner";
import type { ScrollHandler } from "@/components/common/screen-scroll";
import { HAS_GLASS_TAB_BAR } from "@/lib/glass";
import { useAppTheme } from "@/hooks/use-app-theme";

cssInterop(KeyboardAwareScrollView, {
  className: "style",
  contentContainerClassName: "contentContainerStyle",
});

const SCROLL_BOTTOM_PADDING = 24;

type Edge = "top" | "left" | "right" | "bottom";

/**
 * Bottom padding (in dp) that a screen-level scroll container needs so its
 * content clears the tab bar. Matches the value ScreenWrapper uses
 * internally — use this from custom scroll containers (e.g. a FlatList that
 * replaces ScreenWrapper as the screen scroller) so behavior stays in sync
 * with the iOS 26 floating-glass tab bar.
 */
export function useScreenBottomPadding(): number {
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  const usesFloatingTabBar = HAS_GLASS_TAB_BAR && tabBarHeight !== undefined;
  return SCROLL_BOTTOM_PADDING + (usesFloatingTabBar ? tabBarHeight : 0);
}

/**
 * Safe-area edges for a screen-level SafeAreaView. The bottom edge is dropped
 * whenever the screen is inside a tab navigator — the tab bar (non-absolute on
 * Android / absolute glass on iOS 26) already consumes the bottom inset, so
 * re-applying it here leaves a dead gap above the bar (#212). Pushed/non-tab
 * screens (no BottomTabBarHeightContext) keep the bottom edge. Use this from
 * any custom scene-level SafeAreaView so the behavior stays in one place.
 */
export function useScreenSafeAreaEdges(edgeToEdge = false): readonly Edge[] {
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  const insideTabNavigator = tabBarHeight !== undefined;
  if (edgeToEdge) return ["left", "right"];
  return insideTabNavigator
    ? ["top", "left", "right"]
    : ["top", "left", "right", "bottom"];
}

interface ScreenWrapperProps extends ViewProps {
  scrollable?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  // When true, content extends behind the status bar and the scroll view
  // drops its default `px-4 pt-2`. Callers handle their own padding.
  // Used for media detail screens that render a full-bleed hero.
  edgeToEdge?: boolean;
  // Scrollable only: a listener for the scroll view, and something drawn over
  // its top edge (the title bar that comes back on scroll up).
  onScroll?: ScrollHandler;
  overlay?: React.ReactNode;
}

export function ScreenWrapper({
  scrollable = true,
  refreshing = false,
  onRefresh,
  edgeToEdge = false,
  onScroll,
  overlay,
  children,
  className = "",
  ...props
}: ScreenWrapperProps) {
  // When the tab bar is rendered as a floating glass surface (iOS 26+),
  // it's absolutely positioned and screen content scrolls behind it.
  // Compensate by extending content past the bottom inset (handled by the
  // tab bar itself) and padding the scroll view by the full tab bar height.
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  // Padding keys on the floating glass bar (content scrolls *behind* it, so it
  // needs +tabBarHeight); the bottom *edge* keys on being inside a tab
  // navigator at all (the bar already owns that inset — see hook).
  const usesFloatingTabBar = HAS_GLASS_TAB_BAR && tabBarHeight !== undefined;
  const safeAreaEdges = useScreenSafeAreaEdges(edgeToEdge);
  const scrollPaddingBottom = useScreenBottomPadding();
  const theme = useAppTheme();

  // Full-bleed theme backdrop: a soft top glow fading into the flat
  // background color. SafeAreaView is padding-based, so absoluteFill covers
  // the status-bar region too; pointerEvents="none" keeps scroll and
  // pull-to-refresh untouched.
  //
  // Edge-to-edge (media detail) screens get the flat background instead. Their
  // hero covers the top where the glow would show, and its bottom fade ends in
  // theme.background; over this fixed gradient that end color never matches
  // what's behind the scrolling hero, leaving a visible band on every theme
  // whose glow differs from its background (Midnight, Ember, Light, ...).
  const backdrop = edgeToEdge ? (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]}
      pointerEvents="none"
    />
  ) : (
    <LinearGradient
      colors={theme.gradient}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );

  if (scrollable) {
    return (
      <SafeAreaView
        edges={safeAreaEdges}
        className={`flex-1 ${className}`}
        {...props}
      >
        {backdrop}
        <DemoBanner />
        <View className="flex-1">
          <KeyboardAwareScrollView
            onScroll={onScroll}
            scrollEventThrottle={onScroll ? 16 : undefined}
            className="flex-1"
            contentContainerClassName={edgeToEdge ? "" : "px-4 pt-2"}
            contentContainerStyle={{ paddingBottom: scrollPaddingBottom }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
            bottomOffset={20}
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor="#3b82f6"
                  colors={["#3b82f6"]}
                  progressBackgroundColor={theme.surface}
                />
              ) : undefined
            }
          >
            {children}
          </KeyboardAwareScrollView>
          {overlay}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={safeAreaEdges}
      style={usesFloatingTabBar ? { paddingBottom: tabBarHeight } : undefined}
      className={`flex-1 ${edgeToEdge ? "" : "px-4"} ${className}`}
      {...props}
    >
      {backdrop}
      <DemoBanner />
      {children}
    </SafeAreaView>
  );
}
