// The title row that comes back when you scroll up. The real
// title row scrolls with the list as before; a copy slides in over the top
// once you scroll up past it, and slides away when you scroll down again or
// reach the top, where the real one is in view. On a library the bar also
// holds the search field, and leaves when the real field is in view again.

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

/**
 * @param y the new scroll offset
 * @param inFlowBottom at or above this offset the bar stays away, see
 *   quickReturnTop
 */
export function nextQuickReturn(
  state: QuickReturnState,
  y: number,
  inFlowBottom: number,
): QuickReturnState {
  if (y <= inFlowBottom) {
    return state.visible || state.anchorY !== y ? { anchorY: y, visible: false } : state;
  }
  const dy = y - state.anchorY;
  if (Math.abs(dy) < QUICK_RETURN_SLOP) return state;
  return { anchorY: y, visible: dy < 0 };
}
