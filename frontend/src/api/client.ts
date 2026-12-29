export class ApiError extends Error {
  constructor(
    public status: number,
    public body: any,
  ) {
    super(body?.error?.message || `请求失败（HTTP ${status}）`);
  }
  get details() {
    return this.body?.error?.details;
  }
  get retryable() {
    return !!(this.body?.error?.retryable || this.details?.retryable);
  }
  get code() {
    return this.body?.error?.code;
  }
  get traceId() {
    return this.body?.error?.trace_id;
  }
}
let identity = "";
let generation = 0;
const active = new Set<AbortController>();
export function setIdentity(id: string) {
  generation++;
  for (const c of active) c.abort();
  active.clear();
  identity = id;
}
export function errorText(e: unknown) {
  return e instanceof ApiError
    ? `${e.message}${e.traceId ? `（追踪 ${e.traceId}）` : ""}`
    : e instanceof Error
      ? e.message
      : String(e);
}
export const key = () => crypto.randomUUID();
export async function request(
  path: string,
  method = "GET",
  body?: unknown,
  intent?: string,
  onEvent?: (e: any) => void,
  externalSignal?: AbortSignal,
): Promise<any> {
  const controller = new AbortController(),
    epoch = generation;
  let externallyAborted = false;
  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) onExternalAbort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  active.add(controller);
  const timer = setTimeout(() => controller.abort(), onEvent ? 180000 : 60000);
  try {
    const headers: Record<string, string> = {};
    if (identity) headers["X-Demo-User"] = identity;
    if (intent) headers["Idempotency-Key"] = intent;
    if (body !== undefined && !(body instanceof FormData))
      headers["Content-Type"] = "application/json";
    if (onEvent) headers.Accept = "text/event-stream";
    const r = await fetch("/api" + path, {
      method,
      headers,
      body:
        body instanceof FormData
          ? body
          : body === undefined
            ? undefined
            : JSON.stringify(body),
      signal: controller.signal,
    });
    if (!r.ok) {
      const data = await r
        .json()
        .catch(() => ({
          error: {
            message: "后端服务暂不可用",
            trace_id: r.headers.get("X-Trace-Id"),
          },
        }));
      throw new ApiError(r.status, data);
    }
    let result: any;
    if (onEvent) {
      if (!r.headers.get("content-type")?.includes("text/event-stream"))
        throw new Error("服务未返回事件流");
      const { readStream } = await import("./stream");
      result = await readStream(r.body!, onEvent);
    } else result = await r.json();
    if (epoch !== generation)
      throw new DOMException("身份已切换", "AbortError");
    return result;
  } catch (e) {
    if (externallyAborted)
      throw new DOMException("已停止生成", "AbortError");
    if (controller.signal.aborted && epoch === generation)
      throw Error("请求超时，请刷新核实结果");
    if (e instanceof TypeError)
      throw new Error("无法连接后端；写入结果未知，请刷新核实后再操作。");
    throw e;
  } finally {
    clearTimeout(timer);
    if (externalSignal)
      externalSignal.removeEventListener("abort", onExternalAbort);
    active.delete(controller);
  }
}
export const api = {
  get: (p: string) => request(p),
  post: (p: string, b?: unknown, k?: string) => request(p, "POST", b, k),
  patch: (p: string, b: unknown) => request(p, "PATCH", b),
  put: (p: string, b: unknown) => request(p, "PUT", b),
  del: (p: string) => request(p, "DELETE"),
  stream: (p: string, b: unknown, k: string, fn: (e: any) => void, signal?: AbortSignal) =>
    request(p, "POST", b, k, fn, signal),
};
