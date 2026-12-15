import { createContext, useCallback, useContext, useRef, useState } from "react";
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";
import {
  QUICK_RETURN_INITIAL,
  nextQuickReturn,
  type QuickReturnState,
} from "@/lib/quick-return";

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
 */
export function useScreenScroll() {
  const state = useRef<QuickReturnState>(QUICK_RETURN_INITIAL);
  const titleBottom = useRef(0);
  const bannersBottom = useRef<number | null>(null);
  const [titleVisible, setTitleVisible] = useState(false);
  const [bannersOut, setBannersOut] = useState(false);
  const lastY = useRef(0);

  const update = useCallback((y: number) => {
    lastY.current = y;
    const next = nextQuickReturn(state.current, y, titleBottom.current);
    state.current = next;
    setTitleVisible(next.visible);
    const bottom = bannersBottom.current;
    setBannersOut(bottom != null && bottom > 0 && y >= bottom);
  }, []);

  const onScroll = useCallback<ScrollHandler>(
    (e) => update(e.nativeEvent.contentOffset.y),
    [update],
  );

  // Where the real title row ends, from a wrapper around it in the list header.
  const onTitleLayout = useCallback((e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    titleBottom.current = y + height;
  }, []);

  // Where the banners end, so the header icon can count them once they've
  // scrolled away. null when there are none.
  const setBannersBottom = useCallback(
    (bottom: number | null) => {
      bannersBottom.current = bottom;
      update(lastY.current);
    },
    [update],
  );

  // A different list took over (a tab switch): start again from the top.
  const reset = useCallback(() => {
    state.current = QUICK_RETURN_INITIAL;
    lastY.current = 0;
    setTitleVisible(false);
    setBannersOut(false);
  }, []);

  return { onScroll, onTitleLayout, titleVisible, bannersOut, setBannersBottom, reset };
}

export type ScreenScroll = ReturnType<typeof useScreenScroll>;
