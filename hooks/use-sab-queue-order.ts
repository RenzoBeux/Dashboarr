import { moveSabSlot } from "@/services/sabnzbd-api";
import { useServiceMutation } from "@/hooks/use-service-query";

// A move refetches the queue at once (useServiceMutation invalidates the
// instance's slice, the queue snapshot included).
export function useMoveSabSlot(instanceId?: string) {
  return useServiceMutation(
    "sabnzbd",
    ({ nzoId, position }: { nzoId: string; position: number }, id) =>
      moveSabSlot(nzoId, position, id),
    instanceId,
  );
}
