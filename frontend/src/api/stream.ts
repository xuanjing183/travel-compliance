export async function readStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (e: any) => void,
) {
  const reader = body.getReader(),
    decoder = new TextDecoder(),
    seen = new Set<string>();
  let buffer = "",
    terminal: any;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const data = frame
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (!data) continue;
        const e = JSON.parse(data);
        if (e.event_id && seen.has(e.event_id)) continue;
        if (e.event_id) seen.add(e.event_id);
        onEvent(e);
        if (["done", "error"].includes(e.type)) {
          terminal = e;
          return terminal;
        }
      }
      if (done) break;
    }
    throw new Error("连接在完成前中断，请回读申请状态；不要重复建单。");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
