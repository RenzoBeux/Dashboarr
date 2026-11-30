import { useQueryClient } from "@tanstack/react-query";
import { getSabQueue, moveSabSlot, type SabMoveResult } from "@/services/sabnzbd-api";
import { resolveSabQueueMove, type SabQueueMove } from "@/lib/sab-queue-move";
import { useServiceMutation } from "@/hooks/use-service-query";

export interface SabMoveArgs {
  nzoId: string;
  move: SabQueueMove;
  // Where the job is on screen, to know where to look for it.
  position: number;
  length: number;
}

export interface SabMoveOutcome {
  // SAB's answer, or null when a fresh read found the job already there.
  result: SabMoveResult | null;
  // When SAB answered: a read of the queue's order from before then doesn't
  // show this move.
  at: number;
}

// Moves a job up or down SABnzbd's queue (#515). The target comes from a read
// made now (resolveSabQueueMove), and on success the instance's queries,
// the queue snapshot among them, are read again.
export function useMoveSabSlot(instanceId?: string) {
  const queryClient = useQueryClient();
  return useServiceMutation(
    "sabnzbd",
    async ({ nzoId, move, position, length }: SabMoveArgs, id): Promise<SabMoveOutcome> => {
      const target = await resolveSabQueueMove(
        (query) => getSabQueue(id, query),
        nzoId,
        move,
        { position, length },
      );
      const result = target === null ? null : await moveSabSlot(nzoId, target, id);
      // Queue reads still running began before the move. The invalidation
      // that follows restarts those with data but lets a first read finish,
      // which would land after `at` with the old order.
      await queryClient.cancelQueries({ queryKey: ["sabnzbd", id, "queue"] });
      return { result, at: Date.now() };
    },
    instanceId,
  );
}
