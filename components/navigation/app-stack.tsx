import { useMemo, type ComponentProps } from "react";
import { Stack } from "expo-router";
import { withPopToRootRule } from "@/lib/stack-router-rules";

type StackProps = ComponentProps<typeof Stack>;

type AppStackProps = Omit<StackProps, "UNSTABLE_router"> & {
  /**
   * Route names that are roots of this stack. Navigating to one of them while
   * it is already in the stack pops back to it instead of pushing a duplicate
   * (lib/stack-router-rules.ts). Pass a module-level constant: the navigator
   * reads its router once.
   */
  popToRootNames: ReadonlySet<string>;
};

/**
 * expo-router's <Stack> plus the pop-to-root rule. Since expo-router 58 the
 * singular-screen logic lives in <Stack>'s own StackRouter and <Stack> no
 * longer sets `UNSTABLE_router` itself, so the rule is passed straight
 * through and applied over that router. Everything else is <Stack>'s own:
 * tab re-tap pops to top, router.back(), the modal flows in
 * hooks/use-modal-flow.ts.
 */
export function AppStack({ popToRootNames, ...props }: AppStackProps) {
  const router = useMemo(() => withPopToRootRule(popToRootNames), [popToRootNames]);
  return <Stack {...props} UNSTABLE_router={router} />;
}

AppStack.Screen = Stack.Screen;
