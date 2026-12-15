import { useEffect, useRef, useState } from "react";
import { usePreventRemove } from "expo-router/react-navigation";
import * as Haptics from "expo-haptics";
import { useModalFlow } from "@/hooks/use-modal-flow";

/**
 * Unsaved-changes guard for screens that keep edits in local state until
 * Save. While `dirty`, any removal of the screen is intercepted and a
 * "Discard changes?" confirm is opened: the Android hardware back, the iOS
 * swipe back and, now that screens live in per-tab stacks (#330), the tab
 * re-tap that pops the stack to its root.
 *
 * `onLeave` is what the header back arrow does when there is nothing to
 * keep, or once the user confirms discarding: `router.back()` for a pushed
 * screen, or a "back to the list" state change for an in-screen form.
 *
 * Every confirmed leave turns the prevention off before it navigates:
 * `repeat()` for an intercepted action, `disablePrevention()` before
 * `onLeave`. Expo Router blocks any action that removes a route still marked
 * as prevented, so replaying the intercepted action with the guard on only
 * trips it again and traps the user on the screen (#578).
 *
 * Usage: `<BackHeader onBack={guard.leave} />`,
 * `<ConfirmModal {...guard.discardModalProps} onConfirm={guard.confirmDiscard} ... />`
 * (the modal must be mounted whenever `dirty` can be true), and
 * `guard.leaveAfterSave()` when a successful Save also closes the screen.
 */
export function useUnsavedChangesGuard(dirty: boolean, onLeave: () => void) {
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;
  // Set once a confirmed leave starts. The ref turns a second tap on Save or
  // Discard, landing before the re-render, into a no-op instead of a second
  // pop. The state drops the guard on the next render, so a draft that still
  // compares as dirty after Save cannot re-arm it while the screen leaves.
  const leavingRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  // The intercepted navigation's `repeat` rides as the step payload; null
  // means the header back (onLeave).
  const flow = useModalFlow<{ discard: (() => void) | null }>();

  const disablePrevention = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    Haptics.selectionAsync();
    flow.open("discard", repeat);
  });

  // An in-screen onLeave (form -> list) keeps the screen mounted: re-arm the
  // guard once it is clean, so the next edit is protected again.
  useEffect(() => {
    if (dirty) return;
    leavingRef.current = false;
    setLeaving(false);
  }, [dirty]);

  const exit = (repeat: (() => void) | null) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    if (repeat) {
      repeat();
      return;
    }
    disablePrevention();
    onLeaveRef.current();
  };

  /** ConfirmModal `onConfirm`: leaves once the confirm has fully closed. */
  const confirmDiscard = () => {
    const repeat = flow.payload("discard") ?? null;
    flow.whenClear(() => exit(repeat));
  };

  /** Header back: asks first when dirty, otherwise leaves right away. */
  const leave = () => {
    if (leavingRef.current) return;
    if (dirty) {
      Haptics.selectionAsync();
      flow.open("discard", null);
      return;
    }
    onLeaveRef.current();
  };

  /** Leaves without asking, for a Save that also closes the screen. */
  const leaveAfterSave = () => flow.whenClear(() => exit(null));

  return {
    leave,
    leaveAfterSave,
    confirmDiscard,
    discardModalProps: flow.bind("discard"),
    /** True once a confirmed leave is under way (e.g. to disable Save). */
    leaving,
  };
}
