import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { KeyboardEvents } from "react-native-keyboard-controller";
import {
  QUICK_RETURN_INITIAL,
  nextQuickReturn,
  quickReturnTop,
  type QuickReturnState,
} from "@/lib/quick-return";
import { useUiScale } from "@/hooks/use-ui-scale";

export type ScrollHandler = (e: NativeSyntheticEvent<NativeScrollEvent>) => void;

// A screen's scroll listener, for lists nested a few components deep
// (MonitoredLibraryGrid → LibraryCollection) so it doesn't have to be threaded
// through every one of them. A list that renders the screen's header attaches
// it with `useScreenScrollProps()`.
const ScreenScrollContext = createContext<ScrollHandler | null>(null);

export const ScreenScrollProvider = ScreenScrollContext.Provider;

/** `onScroll` + throttle for the screen's list, or nothing outside a provider. */
export function useScreenScrollProps(): {
  onScroll?: ScrollHandler;
  scrollEventThrottle?: number;
} {
  const onScroll = useContext(ScreenScrollContext);
  return onScroll ? { onScroll, scrollEventThrottle: 16 } : {};
}

/**
 * Tracks one screen's scroll for the title row that comes back on scroll up
 * and for banners scrolled out of view. Re-renders only when one of those
 * flips, not on every scroll event.
 *
 * `listKey` names the list on screen: another one starts at the top again.
 * `hasSearch`: the bar shows the library search field too. Wrap the real one
 * in `InListSearch`.
 */
export function useScreenScroll({
  listKey = "",
  hasSearch = false,
}: { listKey?: string; hasSearch?: boolean } = {}) {
  const uiScale = useUiScale();
  const state = useRef<QuickReturnState>(QUICK_RETURN_INITIAL);
  const titleBottom = useRef(0);
  const searchBottom = useRef(0);
  const barHeight = useRef(0);
  const bannersBottom = useRef<number | null>(null);
  const [titleVisible, setTitleVisible] = useState(false);
  const [bannersOut, setBannersOut] = useState(false);
  // Typing in the bar's field keeps the bar: the matches can be so few that
  // the list jumps to the top, which would take the field away mid-word.
  const [typingInBar, setTypingInBar] = useState(false);
  const lastY = useRef(0);

  const update = useCallback((y: number) => {
    lastY.current = y;
    const top = quickReturnTop(
      titleBottom.current,
      hasSearch ? { bottom: searchBottom.current, barHeight: barHeight.current } : null,
    );
    const next = nextQuickReturn(state.current, y, top);
    state.current = next;
    setTitleVisible(next.visible);
    const bottom = bannersBottom.current;
    setBannersOut(bottom != null && bottom > 0 && y >= bottom);
  }, [hasSearch]);

  const onScroll = useCallback<ScrollHandler>(
    (e) => {
      const { contentOffset, contentSize, contentInset, layoutMeasurement } = e.nativeEvent;
      // iOS bounces past the end and back, which is no scroll up.
      const end = contentSize.height + (contentInset?.bottom ?? 0) - layoutMeasurement.height;
      update(Math.min(contentOffset.y, Math.max(0, end)));
    },
    [update],
  );

  // Where the real title row ends, from a wrapper around it in the list header.
  const onTitleLayout = useCallback((e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    titleBottom.current = y + height;
  }, []);

  const onSearchLayout = useCallback((e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    searchBottom.current = y + height;
  }, []);

  const onBarHeight = useCallback((height: number) => {
    barHeight.current = height;
  }, []);

  // Android's back button closes the keyboard but leaves the field focused,
  // which would keep the bar over the top of a short list.
  useEffect(() => {
    if (!typingInBar) return;
    const sub = KeyboardEvents.addListener("keyboardDidHide", () => Keyboard.dismiss());
    return () => sub.remove();
  }, [typingInBar]);

  // Where the banners end, so the header icon can count them once they've
  // scrolled away. null when there are none.
  const setBannersBottom = useCallback(
    (bottom: number | null) => {
      bannersBottom.current = bottom;
      update(lastY.current);
    },
    [update],
  );

  // In the cleanup, so it runs when the list changes but not when the screen
  // opens, where Keyboard.dismiss() could close another screen's keyboard. The
  // UI scale sets a grid's column count, and a new count is a new list.
  useEffect(
    () => () => {
      state.current = QUICK_RETURN_INITIAL;
      lastY.current = 0;
      setTitleVisible(false);
      setBannersOut(false);
      setTypingInBar(false);
      Keyboard.dismiss();
    },
    [listKey, uiScale],
  );

  return {
    onScroll,
    onTitleLayout,
    onSearchLayout,
    onBarHeight,
    titleVisible: titleVisible || typingInBar,
    typingInBar,
    setTypingInBar,
    bannersOut,
    setBannersBottom,
  };
}

export type ScreenScroll = ReturnType<typeof useScreenScroll>;

/**
 * The search field in the list header of a screen whose bar has one too.
 * Invisible while you type in the bar's, which then stays even at the top of
 * the list, so there are never two fields on screen. Keeps its space, so the
 * results don't jump.
 */
export function InListSearch({
  scroll,
  children,
}: {
  scroll: ScreenScroll;
  children: React.ReactNode;
}) {
  const hidden = scroll.typingInBar;
  return (
    <View
      onLayout={scroll.onSearchLayout}
      style={{ opacity: hidden ? 0 : 1 }}
      pointerEvents={hidden ? "none" : "auto"}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
    >
      {children}
    </View>
  );
}
