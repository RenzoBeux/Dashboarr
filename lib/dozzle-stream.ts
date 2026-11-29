// Dozzle's UI streams on the same origin. A redirect to an auth portal must
// not forward the configured proxy headers to another host.
export function fetchDozzle(url: string, init: RequestInit = {}): Promise<Response> {
  // Load the native streaming transport only when a Dozzle request uses it.
  const { fetch } = require("expo/fetch") as typeof import("expo/fetch");
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  return fetch(url, {
    body: typeof init.body === "string" ? init.body : undefined,
    headers,
    method: init.method,
    signal: init.signal ?? undefined,
    credentials: "omit",
    redirect: "manual",
  });
}

// expo/fetch exposes the native response stream on iOS and Android. The
// global React Native fetch buffers it and would never display a live tail.
export async function* readDozzleEvents(response: Response, maxFrameSize: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Dozzle returned no event stream");
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;

      buffer += decoder.decode(value, { stream: true });
      let start = 0;
      const delimiter = /\r?\n\r?\n/g;
      for (let end = delimiter.exec(buffer); end; end = delimiter.exec(buffer)) {
        if (end.index - start > maxFrameSize) throw new Error("A Dozzle event exceeded the size limit");
        const frame = buffer.slice(start, end.index);
        start = delimiter.lastIndex;

        let event = "message";
        const data: string[] = [];
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith("event:")) event = line.slice(6).replace(/^ /, "");
          if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (data.length > 0) yield { event, data: data.join("\n") };
      }
      buffer = buffer.slice(start);
      if (buffer.length > maxFrameSize) throw new Error("A Dozzle event exceeded the size limit");
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
