// When the copy of the title row (components/common/quick-return-bar.tsx) shows:
// after scrolling up, until you scroll down or the real one is in view again.

export interface QuickReturnState {
  // Scroll offset the last direction change was measured from.
  anchorY: number;
  visible: boolean;
}

// Ignore movements smaller than this, so a finger resting on the list or the
// end of a fling doesn't flicker the bar.
export const QUICK_RETURN_SLOP = 4;

export const QUICK_RETURN_INITIAL: QuickReturnState = { anchorY: 0, visible: false };

/**
 * The offset below which the bar stays away. Without a search field, that's
 * the end of the real title row. With one, it's where the real field sits
 * exactly behind the bar's: any higher and both would be in view.
 */
export function quickReturnTop(
  titleBottom: number,
  search: { bottom: number; barHeight: number } | null,
): number {
  return search ? Math.max(titleBottom, search.bottom - search.barHeight) : titleBottom;
}

/** `inFlowBottom`: at or above this offset the bar stays away, see quickReturnTop. */
export function nextQuickReturn(
  state: QuickReturnState,
  y: number,
  inFlowBottom: number,
): QuickReturnState {
  if (y <= inFlowBottom) return { anchorY: y, visible: false };
  const dy = y - state.anchorY;
  if (Math.abs(dy) < QUICK_RETURN_SLOP) return state;
  return { anchorY: y, visible: dy < 0 };
}
