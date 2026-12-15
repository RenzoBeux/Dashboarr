import { useMemo } from "react";
import { useConfigStore } from "@/store/config-store";
import { hiddenChecks, useIssueHideStore } from "@/store/issue-hide-store";

/**
 * The health checks hidden on this phone, grouped by instance (in the order
 * the instances are configured). `instanceId` narrows it to one. Rules for an
 * instance that no longer exists (a Demo Mode leftover) are left out.
 */
export function useHiddenCheckGroups(instanceId?: string) {
  const rules = useIssueHideStore((s) => s.rules);
  const serviceInstances = useConfigStore((s) => s.serviceInstances);

  return useMemo(() => {
    const checks = hiddenChecks(rules, instanceId);
    const groups: {
      instanceId: string;
      instanceName: string;
      checks: ReturnType<typeof hiddenChecks>;
    }[] = [];
    for (const list of Object.values(serviceInstances)) {
      for (const inst of list ?? []) {
        const own = checks.filter((c) => c.instanceId === inst.id);
        if (own.length > 0) groups.push({ instanceId: inst.id, instanceName: inst.name, checks: own });
      }
    }
    return groups;
  }, [rules, serviceInstances, instanceId]);
}

/** "None", or "2 hidden on Radarr and Sonarr 4K". */
export function hiddenChecksSummary(
  groups: { instanceName: string; checks: unknown[] }[],
): string {
  const count = groups.reduce((n, g) => n + g.checks.length, 0);
  if (count === 0) return "None";
  const names = groups.map((g) => g.instanceName);
  const where =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${count} hidden on ${where}`;
}
