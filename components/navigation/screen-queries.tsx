import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { useIsFocused } from "expo-router";
import { QueryClientContext, useQueryClient } from "@tanstack/react-query";
import { createScreenQueryClient } from "@/lib/screen-query-client";

/**
 * Stops the polling of one screen's queries while another tab or a pushed
 * screen covers it (lib/screen-query-client.ts). Modals don't change focus, so
 * the screen behind one keeps polling.
 */
function ScreenQueries({ children }: { children: ReactNode }) {
  const parent = useQueryClient();
  const focused = useIsFocused();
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
