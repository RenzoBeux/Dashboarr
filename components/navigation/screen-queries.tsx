import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { useIsFocused } from "expo-router";
import { QueryClientContext, useQueryClient } from "@tanstack/react-query";
import { createScreenQueryClient } from "@/lib/screen-query-client";

/**
 * Stops the polling of one screen's queries while another tab or a pushed
 * screen covers it (lib/screen-query-client.ts). Modals don't change focus, so
 * the screen behind one keeps polling. `visible`: for a part of a screen that can
 * itself be out of view, like a page of the Library pager.
 */
export function ScreenQueries({
  visible = true,
  children,
}: {
  visible?: boolean;
  children: ReactNode;
}) {
  const parent = useQueryClient();
  const focused = useIsFocused() && visible;
  const [{ client, setFocused }] = useState(() => createScreenQueryClient(parent, focused));

  useEffect(() => setFocused(focused), [setFocused, focused]);

  // Not QueryClientProvider: the root one already connects the shared cache to
  // app focus and network changes.
  return <QueryClientContext.Provider value={client}>{children}</QueryClientContext.Provider>;
}

/** `screenLayout` of every tab's stack. */
export function screenQueriesLayout({ children }: { children: ReactElement }) {
  return <ScreenQueries>{children}</ScreenQueries>;
}
