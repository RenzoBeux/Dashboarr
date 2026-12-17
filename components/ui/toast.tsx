import { useEffect, useRef, useCallback, useState } from "react";
import { Animated, Text, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CheckCircle, AlertTriangle, X, Info, Copy, Check } from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import { Icon } from "@/components/ui/icon";
import { create } from "zustand";
import { successHaptic, errorHaptic, brrrHaptic } from "@/lib/haptics";
import { formatErrorForCopy, getHttpErrorMessage } from "@/lib/http-client";

type ToastType = "success" | "error" | "info";

interface Toast {
  id: number;
  message: string;
  type: ToastType;
  // What the in-toast Copy button puts on the clipboard. When omitted the
  // visible `message` is copied. Errors set this to the full HTTP body / stack
  // so users can share the real failure, not the friendly summary.
  copyText?: string;
  // A text button beside the message, e.g. Undo after hiding a banner. Tapping
  // it runs `onPress` and closes the toast.
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  onPress: () => void;
}

interface ToastStore {
  toasts: Toast[];
  nextId: number;
  // Stack of mounted <ToastOverlay> hosts (one per open Modal). The root
  // <ToastContainer> lives in the app's view hierarchy, which every RN Modal
  // covers — a separate UIViewController on iOS, a separate Dialog window on
  // Android — so a toast fired from inside a sheet renders *behind* it and is
  // never seen. Toasts therefore render in the topmost host, falling back to
  // the root when none is mounted.
  hosts: number[];
  addToast: (
    message: string,
    type?: ToastType,
    copyText?: string,
    action?: ToastAction,
  ) => void;
  removeToast: (id: number) => void;
  pushHost: (id: number) => void;
  popHost: (id: number) => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  nextId: 1,
  hosts: [],
  addToast: (message, type = "success", copyText, action) =>
    set((state) => ({
      toasts: [...state.toasts, { id: state.nextId, message, type, copyText, action }],
      nextId: state.nextId + 1,
    })),
  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
  pushHost: (id) =>
    set((state) =>
      state.hosts.includes(id) ? state : { hosts: [...state.hosts, id] },
    ),
  popHost: (id) =>
    set((state) => ({ hosts: state.hosts.filter((h) => h !== id) })),
}));

export function toast(
  message: string,
  type: ToastType = "success",
  copyText?: string,
) {
  useToastStore.getState().addToast(message, type, copyText);
  if (type === "success") successHaptic();
  else if (type === "error") errorHaptic();
}

// A toast with one action button (Undo, …). Stays up a little longer than a
// plain success toast so there is time to reach the button.
export function toastWithAction(message: string, action: ToastAction) {
  useToastStore.getState().addToast(message, "info", undefined, action);
}

// Display an error toast with the best-available message AND wire the Copy
// button to the verbose, debuggable error. Prefer this over `toast(msg,"error")`
// whenever the caller has the original error in scope.
//   - Display: server's `{ message }` body → err.message → fallback string
//   - Copy:    HTTP status + URL + body, or Error.name/message/stack
//
// `refine` gets the message we were about to show and may replace it, for the
// cases where a server's own wording is actively wrong (see
// lib/download-client-error.ts). Returning undefined keeps the original. The
// Copy button always carries the untouched error either way.
export function toastError(
  fallback: string,
  err?: unknown,
  refine?: (message: string) => string | undefined,
) {
  const serverMsg = err ? getHttpErrorMessage(err) : undefined;
  const errorMsg =
    err instanceof Error && err.message ? err.message : undefined;
  const message = serverMsg ?? errorMsg ?? fallback;
  const copyText = err !== undefined ? formatErrorForCopy(err) : undefined;
  toast(refine?.(message) ?? message, "error", copyText);
}

const ICON_MAP: Record<ToastType, React.ComponentType<any>> = {
  success: CheckCircle,
  error: AlertTriangle,
  info: Info,
};

const COLOR_MAP: Record<ToastType, string> = {
  success: "#22c55e",
  error: "#ef4444",
  info: "#3b82f6",
};

const BG_MAP: Record<ToastType, string> = {
  success: "bg-green-950",
  error: "bg-red-950",
  info: "bg-blue-950",
};

// Errors get more dwell time + lines because users often want to read the full
// server message and (optionally) copy it. Success/info stay snappy.
const DISMISS_MS: Record<ToastType, number> = {
  success: 3000,
  info: 3000,
  error: 6000,
};

const ACTION_DISMISS_MS = 5000;

const LINE_CLAMP: Record<ToastType, number> = {
  success: 2,
  info: 2,
  error: 4,
};

function ToastItem({ toast: t, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const translateY = useRef(new Animated.Value(-80)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -80,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => onDismiss());
  }, [onDismiss, translateY, opacity]);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        tension: 80,
        friction: 12,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();

    dismissTimerRef.current = setTimeout(() => {
      dismiss();
    }, t.action ? ACTION_DISMISS_MS : DISMISS_MS[t.type]);

    return () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    // Prefer the verbose copyText (HTTP body, stack, etc.) when set. Falls
    // back to the visible message for callers that didn't pass a richer
    // payload — better than nothing.
    await Clipboard.setStringAsync(t.copyText ?? t.message);
    brrrHaptic();
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    // Give the user extra time to verify the copy before auto-dismiss.
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    dismissTimerRef.current = setTimeout(dismiss, 4000);
  }, [t.copyText, t.message, dismiss]);

  const ToastIcon = ICON_MAP[t.type];
  const canCopy = t.type === "error";

  return (
    <Animated.View
      style={{ transform: [{ translateY }], opacity }}
      className={`mx-4 mb-2 rounded-xl px-4 py-3 flex-row items-center gap-3 border border-border/50 ${BG_MAP[t.type]}`}
    >
      <Icon icon={ToastIcon} size={18} color={COLOR_MAP[t.type]} />
      <Text
        className="text-zinc-200 text-sm flex-1"
        // The action button takes width from the message.
        numberOfLines={t.action ? 4 : LINE_CLAMP[t.type]}
      >
        {t.message}
      </Text>
      {t.action ? (
        <Pressable
          onPress={() => {
            t.action?.onPress();
            dismiss();
          }}
          hitSlop={8}
          accessibilityRole="button"
          className="active:opacity-60"
        >
          <Text className="text-primary text-sm font-semibold">{t.action.label}</Text>
        </Pressable>
      ) : null}
      {canCopy ? (
        <Pressable
          onPress={handleCopy}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={copied ? "Copied" : "Copy error message"}
          className="active:opacity-60"
        >
          <Icon
            icon={copied ? Check : Copy}
            size={16}
            color={copied ? "#4ade80" : "#a1a1aa"}
          />
        </Pressable>
      ) : null}
      <Pressable onPress={dismiss} hitSlop={8} accessibilityLabel="Dismiss">
        <Icon icon={X} size={16} color="#71717a" />
      </Pressable>
    </Animated.View>
  );
}

// The (up to three) most recent toasts. Shared by both hosts so they render
// identically wherever they land.
function ToastStack() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);
  return (
    <>
      {toasts.slice(-3).map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => removeToast(t.id)} />
      ))}
    </>
  );
}

// Root host, mounted once in app/_layout.tsx. Stands down while a modal host is
// mounted, since the modal covers it and would show a clipped duplicate through
// the strip an iOS pageSheet leaves uncovered.
export function ToastContainer() {
  const insets = useSafeAreaInsets();
  const hasModalHost = useToastStore((s) => s.hosts.length > 0);
  const isEmpty = useToastStore((s) => s.toasts.length === 0);

  if (hasModalHost || isEmpty) return null;

  return (
    <View
      style={{ top: insets.top + 8 }}
      className="absolute left-0 right-0 z-50"
      pointerEvents="box-none"
    >
      <ToastStack />
    </View>
  );
}

let nextHostId = 1;

/**
 * In-modal toast host. Drop it inside any `Modal` whose content can fire a
 * toast — without it the toast renders behind the modal and the user never
 * sees the result of what they just did (#268 on the *arr health sheet).
 *
 * Position it relative to a container *below* the sheet header (a `flex-1`
 * wrapper around the sheet's scroll view is the usual spot); it deliberately
 * ignores safe-area insets because the header already consumed them, and an
 * iOS pageSheet starts below the unsafe region anyway.
 *
 * Registers itself as the topmost host while mounted. RN's `Modal` unmounts its
 * children once hidden (on iOS, after the dismissal completes), so the handoff
 * back to the root container needs no extra plumbing.
 */
export function ToastOverlay() {
  const idRef = useRef(0);
  if (idRef.current === 0) idRef.current = nextHostId++;
  const id = idRef.current;

  const pushHost = useToastStore((s) => s.pushHost);
  const popHost = useToastStore((s) => s.popHost);
  useEffect(() => {
    pushHost(id);
    return () => popHost(id);
  }, [id, pushHost, popHost]);

  const isTopHost = useToastStore((s) => s.hosts[s.hosts.length - 1] === id);
  const isEmpty = useToastStore((s) => s.toasts.length === 0);

  if (!isTopHost || isEmpty) return null;

  return (
    <View
      className="absolute left-0 right-0 top-2 z-50"
      pointerEvents="box-none"
    >
      <ToastStack />
    </View>
  );
}
