import { useEffect, useState } from "react";
import { AppState, FlatList, Text, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useLocalSearchParams } from "expo-router";

import { BackHeader } from "@/components/common/back-header";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { TextInput } from "@/components/ui/text-input";
import { useAttachedEnabledInstances } from "@/hooks/use-workspace-instances";
import { HttpError } from "@/lib/http-client";
import { streamDozzleLogs, type DozzleLogLine } from "@/services/dozzle-api";
import { useConfigStore } from "@/store/config-store";

const MAX_LOG_LINES = 500;

export default function DozzleLogs() {
  const { instanceId, host, id, name } = useLocalSearchParams<{
    instanceId?: string; host?: string; id?: string; name?: string;
  }>();
  const baseUrl = useConfigStore((store) => instanceId ? store.getActiveUrl("dozzle", instanceId) : "");
  const enabled = useAttachedEnabledInstances("dozzle").some((instance) => instance.id === instanceId);
  const demoMode = useConfigStore((store) => store.demoMode);
  const available = instanceId && host && id && enabled && (baseUrl || demoMode);

  return (
    <ScreenWrapper scrollable={false}>
      <BackHeader title={name || "Dozzle logs"} />
      {available ? (
        <LogTail key={`${instanceId}:${baseUrl}:${host}:${id}:${demoMode}`}
          instanceId={instanceId} baseUrl={baseUrl} host={host} id={id} demoMode={demoMode} />
      ) : <EmptyState title="Container logs unavailable" />}
    </ScreenWrapper>
  );
}

function LogTail({ instanceId, baseUrl, host, id, demoMode }: {
  instanceId: string; baseUrl: string; host: string; id: string; demoMode: boolean;
}) {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [paused, setPaused] = useState(false);
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<DozzleLogLine[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!focused || !foreground || paused) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = setTimeout(() => {
      setStatus("The log stream timed out. Check the proxy and retry.");
      controller.abort();
    }, 20_000);

    let batch: DozzleLogLine[] = [];
    function flush() {
      if (signal.aborted || batch.length === 0) return;
      const newLines = batch;
      batch = [];
      setLines((previous) => {
        const seen = new Set(previous.map((line) => line.key));
        const unique = newLines.filter((line) => {
          if (seen.has(line.key)) return false;
          seen.add(line.key);
          return true;
        });
        return [...unique.reverse(), ...previous].slice(0, MAX_LOG_LINES);
      });
    }
    const timer = setInterval(flush, 200);
    setStatus("Connecting…");
    void streamDozzleLogs(instanceId, baseUrl, { host, id }, signal, {
      opened: () => {
        clearTimeout(timeout);
        if (!signal.aborted) setStatus(demoMode ? "Demo logs" : "Live");
      },
      line: (line) => {
        if (batch.length >= MAX_LOG_LINES) batch.shift();
        batch.push(line);
      },
    }).then(() => {
      if (!signal.aborted && !demoMode) setStatus("Log stream closed. Tap Reconnect to resume.");
    }).catch((error: unknown) => {
      if (signal.aborted) return;
      const denied = error instanceof HttpError && [401, 403].includes(error.status);
      setStatus(denied ? "Dozzle denied log access. Check Custom Headers." : "Could not load live logs. Check the connection and retry.");
    }).finally(() => {
      clearTimeout(timeout);
      clearInterval(timer);
      flush();
    });

    return () => {
      clearTimeout(timeout);
      clearInterval(timer);
      controller.abort();
    };
  }, [attempt, baseUrl, demoMode, focused, foreground, host, id, instanceId, paused]);

  const needle = search.trim().toLowerCase();
  const filtered = needle ? lines.filter((line) => line.text.toLowerCase().includes(needle)) : lines;

  return (
    <View className="flex-1 gap-3">
      <TextInput label="Filter log lines" value={search} onChangeText={setSearch} />
      <View className="flex-row flex-wrap items-center gap-2">
        <Text accessibilityLiveRegion="polite" className="flex-1 text-zinc-400 text-xs">{paused ? "Paused" : status}</Text>
        <Button label={paused ? "Resume" : "Pause"} size="sm" variant="outline" onPress={() => setPaused((value) => !value)} />
        <Button label="Reconnect" size="sm" variant="outline" disabled={paused} onPress={() => setAttempt((value) => value + 1)} />
      </View>
      <FlatList
        inverted={filtered.length > 0}
        data={filtered}
        keyExtractor={(line) => line.key}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<EmptyState title={needle ? "No matching log lines" : "No log lines yet"} />}
        renderItem={({ item }) => (
          <View className="border-b border-border py-2">
            <Text className="text-zinc-500 text-xs">{new Date(item.time).toLocaleTimeString()}{item.stream ? ` · ${item.stream}` : ""}</Text>
            <Text selectable className={`font-mono text-xs ${item.stream === "stderr" ? "text-amber-400" : "text-zinc-100"}`}>{item.text}</Text>
          </View>
        )}
      />
    </View>
  );
}
