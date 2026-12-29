import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { App } from "antd";
import dayjs from "dayjs";
import { api, errorText, key } from "../../api/client";
import { useDesk, go } from "../../desk";
import "./chat.css";

type Citation = { clause?: string; locator?: string; quote?: string };
type TraceRecord = {
  elapsedMs: number;
  version?: string;
  answerable?: boolean;
  needsClarification?: boolean;
  retrievalMode?: string;
  agentMode?: string;
  toolCalls?: number;
  queries: string[];
  paths: string[];
  chunks: { clause: string; rows: string }[];
  supplements: { clause: string; rows: string; reason?: string }[];
  citations: { clause: string; rows: string }[];
  progress: string[];
  memoryMode?: string;
};
type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  streaming?: boolean;
  thinking?: boolean;
  thinkOpen?: boolean;
  deep?: boolean;
  think?: { steps: string[]; duration?: string };
  citations?: Citation[];
  record?: TraceRecord;
  traceOpen?: boolean;
  error?: boolean;
};
type ChatThread = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  messages: ChatMessage[];
};

const questions = [
  "上海出差住宿上限是多少？",
  "什么情况可以自动审批？",
  "机票需要提前几天预订？",
  "伙食补贴每天多少钱？",
  "高铁可以坐一等座吗？",
  "一次出差最多几天？",
];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatLocator(locator?: string | null) {
  if (!locator) return "";
  const m = String(locator).match(/^line:(\d+)(?:-(\d+))?$/);
  if (m) return m[2] ? `第 ${m[1]}-${m[2]} 行` : `第 ${m[1]} 行`;
  return String(locator);
}

function supplementReason(reason?: string | null) {
  if (!reason) return "补充依据";
  if (reason === "rule_dependency") return "规则依赖补充";
  if (/^[a-z0-9_]+$/i.test(reason)) return "补充依据";
  return reason;
}

function retrievalModeLabel(mode?: string | null) {
  if (!mode) return "未返回";
  const m = String(mode).toLowerCase();
  if (m.includes("hybrid")) return "混合检索";
  if (m.includes("vector")) return "语义检索";
  if (m.includes("bm25")) return "关键词检索";
  if (m === "fallback") return "基础检索";
  return String(mode);
}

function agentModeLabel(mode?: string | null) {
  if (!mode) return "未返回";
  if (mode === "react") return "增强问答";
  if (mode === "fallback") return "测试替身回退";
  return mode;
}

function isoNow() {
  return Date.now();
}

function loadThreads(storageKey: string, legacy?: { modeKey: string; who: string; version: string }): ChatThread[] {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    const parsed = sanitizeThreads(raw);
    if (parsed.length || !legacy) return parsed;
  } catch {
    if (!legacy) return [];
  }
  const legacyThreads = legacy ? migrateLegacy(legacy.modeKey, legacy.who, legacy.version) : [];
  if (legacyThreads.length) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(legacyThreads));
    } catch {
      /* ignore quota */
    }
  }
  return legacyThreads;
}

function sanitizeThreads(raw: any): ChatThread[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatThread[] = [];
  raw.forEach((t: any) => {
    if (!t || typeof t.id !== "string" || !Array.isArray(t.messages)) return;
    const now = Date.now();
    const messages: ChatMessage[] = t.messages.map((m: any) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      text: typeof m.text === "string" ? m.text : "",
      deep: !!m.deep,
      think: m.think && Array.isArray(m.think.steps) ? { steps: m.think.steps.filter((s: any) => typeof s === "string"), duration: typeof m.think.duration === "string" ? m.think.duration : undefined } : undefined,
      thinkOpen: !!m.thinkOpen,
      citations: Array.isArray(m.citations) ? m.citations : [],
      record: m.record || undefined,
      traceOpen: !!m.traceOpen,
      error: !!m.error,
    }));
    out.push({
      id: t.id,
      title: typeof t.title === "string" && t.title ? t.title : "新对话",
      createdAt: typeof t.createdAt === "number" ? t.createdAt : now,
      updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : now,
      pinned: !!t.pinned,
      messages,
    });
  });
  return out;
}

function migrateLegacy(modeKey: string, who: string, version: string): ChatThread[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(`desk.ask.${modeKey}.${who}.${version}`) || "null");
    if (!Array.isArray(raw)) return [];
    const now = Date.now();
    const out: ChatThread[] = [];
    raw.forEach((t: any, ti: number) => {
      if (!t || !Array.isArray(t.messages) || !t.messages.length) return;
      const messages: ChatMessage[] = [];
      let pendingUser: string | null = null;
      t.messages.forEach((m: any) => {
        if (typeof m === "string") {
          pendingUser = m;
          return;
        }
        if (!m || typeof m !== "object") return;
        if (pendingUser != null) {
          messages.push({ role: "user", text: pendingUser });
          pendingUser = null;
        }
        const citations = normalizeCitations(m.citations);
        const progress: string[] = Array.isArray(m.progress) ? m.progress.filter((s: any) => typeof s === "string") : [];
        const record = m.kind === "answer"
          ? buildRecord(
              {
                version: m.version,
                answerable: m.answerable,
                needs_clarification: m.needsClarification,
                citations: m.citations,
                retrieval: m.retrieval,
                agent: m.agent,
                memory_mode: m.memoryMode,
              },
              typeof m.elapsedMs === "number" ? m.elapsedMs : 0,
              progress,
            )
          : undefined;
        messages.push({
          role: "assistant",
          text: typeof m.text === "string" ? m.text : "",
          citations,
          record,
          deep: progress.length > 0,
          think: progress.length
            ? {
                steps: progress,
                duration: typeof m.elapsedMs === "number" ? Math.max(0.1, m.elapsedMs / 1000).toFixed(1) + " 秒" : undefined,
              }
            : undefined,
          error: !!m.error,
        });
      });
      if (pendingUser != null) messages.push({ role: "user", text: pendingUser });
      if (!messages.length) return;
      const firstUser = messages.find((m) => m.role === "user")?.text || "新对话";
      const ts = now - (raw.length - ti) * 60000;
      out.push({
        id: typeof t.key === "string" && /^[0-9a-f-]{36}$/.test(t.key) ? t.key : key(),
        title: typeof t.label === "string" && t.label !== "新对话" ? t.label : firstUser.slice(0, 22),
        createdAt: ts,
        updatedAt: ts,
        pinned: false,
        messages,
      });
    });
    return out;
  } catch {
    return [];
  }
}

function groupLabel(ts: number) {
  const today = dayjs().startOf("day");
  const d = dayjs(ts);
  if (!d.isBefore(today)) return "今天";
  if (!d.isBefore(today.subtract(1, "day"))) return "昨天";
  if (!d.isBefore(today.subtract(7, "day"))) return "7 天内";
  if (!d.isBefore(today.subtract(30, "day"))) return "30 天内";
  return "更早";
}

const CURSOR = "\uE000ASK_CURSOR\uE000";

function unflattenMarkdown(text: string) {
  let s = String(text || "").replace(/\r\n?/g, "\n");
  if (s.trim().includes("\n")) return s;
  s = s.replace(/\s+(#{1,6})\s+/g, "\n\n$1 ");
  s = s.replace(/\s+(?:---+|\*\*\*+|___+)\s+/g, "\n\n---\n\n");
  s = s.replace(/\s+([-*+])\s+/g, "\n$1 ");
  s = s.replace(/\s+(\d+)[.)]\s+/g, "\n$1. ");
  const lines = s.split("\n");
  const out: string[] = [];
  lines.forEach((line) => {
    const hm = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (!hm) {
      out.push(line);
      return;
    }
    const content = hm[2].trim();
    if (content.length <= 24) {
      out.push(hm[1] + " " + content);
      return;
    }
    let title = content;
    let rest = "";
    const num = content.match(/^([一二三四五六七八九十百]+、|\d+[.、])\s*/);
    if (num) {
      const after = content.slice(num[0].length);
      const sp = after.indexOf(" ");
      if (sp > 0) {
        title = num[0].trimEnd() + " " + after.slice(0, sp).trim();
        rest = after.slice(sp + 1).trim();
      }
    } else {
      const sp = content.indexOf(" ");
      if (sp > 0) {
        title = content.slice(0, sp).trim();
        rest = content.slice(sp + 1).trim();
      }
    }
    out.push(hm[1] + " " + title);
    if (rest) out.push("", rest, "");
  });
  return out.join("\n");
}

function isWordChar(ch?: string) {
  return !!ch && /[A-Za-z0-9]/.test(ch);
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let i = 0;
  let buf = "";
  let key = 0;
  const flush = () => {
    if (buf) {
      nodes.push(<Fragment key={"t" + key++}>{buf}</Fragment>);
      buf = "";
    }
  };
  while (i < text.length) {
    if (text.startsWith(CURSOR, i)) {
      flush();
      nodes.push(<span key={"c" + key++} className="think-cursor" />);
      i += CURSOR.length;
      continue;
    }
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      buf += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        nodes.push(<code key={"code" + key++}>{text.slice(i + 1, end)}</code>);
        i = end + 1;
        continue;
      }
    }
    const strongMark = text.startsWith("**", i)
      ? "**"
      : text.startsWith("__", i) && !isWordChar(text[i - 1])
        ? "__"
        : null;
    if (strongMark) {
      const end = text.indexOf(strongMark, i + 2);
      if (end > i + 1) {
        flush();
        nodes.push(
          <strong key={"b" + key++}>
            {renderInline(text.slice(i + 2, end))}
          </strong>,
        );
        i = end + 2;
        continue;
      }
    }
    if (text.startsWith("~~", i)) {
      const end = text.indexOf("~~", i + 2);
      if (end > i + 1) {
        flush();
        nodes.push(<del key={"d" + key++}>{renderInline(text.slice(i + 2, end))}</del>);
        i = end + 2;
        continue;
      }
    }
    if (
      ch === "*" ||
      (ch === "_" && !isWordChar(text[i - 1]) && !isWordChar(text[i + 1]))
    ) {
      if (text[i + 1] !== ch && text[i + 1] && !/\s/.test(text[i + 1])) {
        const end = text.indexOf(ch, i + 1);
        if (
          end > i + 1 &&
          !/\s/.test(text[end - 1]) &&
          !(ch === "_" && isWordChar(text[end + 1]))
        ) {
          flush();
          nodes.push(
            <em key={"i" + key++}>{renderInline(text.slice(i + 1, end))}</em>,
          );
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === "[") {
      const close = text.indexOf("](", i + 1);
      if (close > i) {
        const urlEnd = text.indexOf(")", close + 2);
        if (urlEnd > close + 2) {
          const label = text.slice(i + 1, close);
          const url = text.slice(close + 2, urlEnd).trim().split(/\s+/)[0];
          if (/^(https?:\/\/|mailto:)/i.test(url)) {
            flush();
            nodes.push(
              <a key={"a" + key++} href={url} target="_blank" rel="noopener noreferrer">
                {renderInline(label)}
              </a>,
            );
            i = urlEnd + 1;
            continue;
          }
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return nodes;
}

function renderMarkdown(source: string): ReactNode[] {
  const lines = unflattenMarkdown(source).split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const nextKey = (p: string) => p + key++;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s*```/.test(line)) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      let code = codeLines.join("\n");
      let cursor = false;
      if (code.includes(CURSOR)) {
        cursor = true;
        code = code.split(CURSOR).join("");
      }
      blocks.push(
        <pre key={nextKey("pre")}>
          <code>
            {code}
            {cursor ? <span className="think-cursor" /> : null}
          </code>
        </pre>,
      );
      continue;
    }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      blocks.push(<hr key={nextKey("hr")} />);
      i++;
      continue;
    }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = Math.min(heading[1].length, 4);
      const Tag = ("h" + level) as "h1" | "h2" | "h3" | "h4";
      blocks.push(<Tag key={nextKey("h")}>{renderInline(heading[2])}</Tag>);
      i++;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const qlines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qlines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote key={nextKey("bq")}>
          {qlines.map((l, idx) => (
            <Fragment key={idx}>
              {idx > 0 ? <br /> : null}
              {renderInline(l)}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const splitRow = (row: string) =>
        row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push(
        <div className="md-table-wrap" key={nextKey("tbl")}>
          <table>
            <thead>
              <tr>{headers.map((h, hi) => <th key={hi}>{renderInline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{r.map((cell, ci) => <td key={ci}>{renderInline(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (listMatch) {
      const baseIndent = listMatch[1].length;
      const startOrdered = /\d/.test(listMatch[2]);
      const items: { indent: number; text: string; ordered: boolean }[] = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!m) {
          const leading = lines[i].match(/^\s*/)?.[0].length || 0;
          if (
            lines[i].trim() &&
            items.length &&
            !/^\s*(?:```|---|#{1,6}\s|>)/.test(lines[i]) &&
            leading > baseIndent
          ) {
            items[items.length - 1].text += "\n" + lines[i].trim();
            i++;
            continue;
          }
          break;
        }
        const indent = m[1].length;
        if (indent < baseIndent) break;
        items.push({ indent: Math.max(0, indent - baseIndent), text: m[3], ordered: /\d/.test(m[2]) });
        i++;
      }
      const ListTag = startOrdered ? "ol" : "ul";
      blocks.push(
        <ListTag key={nextKey("list")}>
          {items.map((it, idx) => (
            <li
              key={idx}
              style={{
                ...(it.indent ? { marginLeft: Math.min(it.indent, 8) * 12 } : {}),
                ...(it.ordered !== startOrdered
                  ? { listStyleType: it.ordered ? "decimal" : "disc" }
                  : {}),
              }}
            >
              {it.text.split("\n").map((part, pi) => (
                <Fragment key={pi}>
                  {pi > 0 ? <br /> : null}
                  {renderInline(part)}
                </Fragment>
              ))}
            </li>
          ))}
        </ListTag>,
      );
      continue;
    }
    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== "") {
      const l = lines[i];
      if (
        paraLines.length > 0 &&
        (/^\s*```/.test(l) ||
          /^\s{0,3}#{1,6}\s+/.test(l) ||
          /^\s*>\s?/.test(l) ||
          /^\s*([-*+]|\d+[.)])\s+/.test(l) ||
          /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(l))
      ) {
        break;
      }
      paraLines.push(l);
      i++;
    }
    if (paraLines.length) {
      blocks.push(
        <p key={nextKey("p")}>
          {paraLines.map((l, idx) => (
            <Fragment key={idx}>
              {idx > 0 ? <br /> : null}
              {renderInline(l)}
            </Fragment>
          ))}
        </p>,
      );
    } else {
      i++;
    }
  }
  return blocks;
}

function MarkdownView({ text, cursor }: { text: string; cursor?: boolean }) {
  const source = cursor ? (text || "") + CURSOR : text || "";
  return <div className="md">{renderMarkdown(source)}</div>;
}

function progressStep(e: any): string | null {
  if (!e || e.type !== "progress") return null;
  if (e.stage === "search_start") return e.query ? `开始检索：${e.query}` : "开始检索制度条款";
  if (e.stage === "query_plan") {
    const list = (e.queries || []).filter(Boolean);
    return list.length ? `检索路径：${list.join("；")}` : "规划检索路径";
  }
  if (e.stage === "search_result") {
    const list = (e.chunks || []).map((c: any) => `${c.clause || ""} ${formatLocator(c.locator)}${c.kind === "supplement" ? "（补充）" : ""}`.trim()).filter(Boolean);
    return list.length ? `命中条款：${list.join("；")}` : "检索未命中相关条款";
  }
  if (e.stage === "citation_check") {
    if (e.downgraded) return "引用校验未通过，已按无依据处理";
    if (e.dropped_count) return `引用校验：丢弃 ${e.dropped_count} 条无效引用`;
    if (e.citation_count) return `引用校验：保留 ${e.citation_count} 条制度引用`;
    return "未提供制度引用";
  }
  return null;
}

function fallbackSteps(r: any): string[] {
  const steps: string[] = [];
  const paths: string[] = r?.agent?.paths?.length ? r.agent.paths : (r?.agent?.queries || []);
  if (paths.length) steps.push(`检索路径：${paths.join("；")}`);
  const chunks = r?.retrieval?.chunks || [];
  if (chunks.length) steps.push(`命中条款：${chunks.map((c: any) => `${c.clause || ""} ${formatLocator(c.locator)}`.trim()).join("；")}`);
  else steps.push("检索未命中相关条款");
  const supplements = r?.retrieval?.supplements || [];
  if (supplements.length) steps.push(`补充依据：${supplements.map((c: any) => `${c.clause || ""} ${formatLocator(c.locator)}`.trim()).join("；")}`);
  if (r?.citations?.length) steps.push(`引用校验：保留 ${r.citations.length} 条制度引用`);
  else steps.push("未提供制度引用");
  steps.push("综合条款生成回答");
  return steps;
}

function normalizeCitations(list: any[]): Citation[] {
  return (list || []).map((c: any) => ({ clause: c.clause, locator: c.locator, quote: c.quote }));
}

function buildRecord(r: any, elapsedMs: number, progress: string[]): TraceRecord {
  const citations = normalizeCitations(r?.citations);
  return {
    elapsedMs,
    version: r?.version,
    answerable: r?.answerable,
    needsClarification: r?.needs_clarification,
    retrievalMode: r?.retrieval?.mode,
    agentMode: r?.agent?.mode,
    toolCalls: typeof r?.agent?.tool_calls === "number" ? r.agent.tool_calls : undefined,
    queries: r?.agent?.queries || [],
    paths: r?.agent?.paths || [],
    chunks: (r?.retrieval?.chunks || []).map((c: any) => ({ clause: c.clause || "", rows: formatLocator(c.locator) })),
    supplements: (r?.retrieval?.supplements || []).map((c: any) => ({ clause: c.clause || "", rows: formatLocator(c.locator), reason: supplementReason(c.reason) })),
    citations: citations.map((c) => ({ clause: c.clause || "", rows: formatLocator(c.locator) })),
    progress,
    memoryMode: r?.memory_mode,
  };
}

function isAbortError(e: unknown) {
  return !!(e && typeof e === "object" && ((e as any).name === "AbortError" || /已停止生成/.test(String((e as any).message || ""))));
}

function AskSprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <symbol id="ask-i-whale" viewBox="0 0 48 48">
        <path d="M7 25.5C7 16.9 13.8 10 22.5 10c5.4 0 10 2.3 13 6 2.2-1.7 4.9-2.4 7.5-2-.9 2.2-2.6 4-4.6 5 1.4 2 2.2 4.4 2.2 6.5 0 8.6-7.2 15.5-16.2 15.5C13.8 41 7 34.1 7 25.5Z" />
        <circle cx="18.5" cy="22" r="2.2" fill="#fff" />
        <path d="M10 20c-2.2-1.6-4.4-2-6.5-1.2 1.1 2.3 2.8 3.9 5 4.6Z" />
        <path d="M33 30c2.6 1.8 5.6 2 8.4.6-1.5-2.2-3.6-3.5-6.2-4Z" />
      </symbol>
      <symbol id="ask-i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></symbol>
      <symbol id="ask-i-panel" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" /></symbol>
      <symbol id="ask-i-multi" viewBox="0 0 24 24"><path d="M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h11" /></symbol>
      <symbol id="ask-i-plus-circle" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></symbol>
      <symbol id="ask-i-pin" viewBox="0 0 24 24"><path d="M9 4h6l-.8 5.2 2.8 2.8H7l2.8-2.8L9 4Z" /><path d="M12 12v8" /></symbol>
      <symbol id="ask-i-check" viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7" /></symbol>
      <symbol id="ask-i-arrow-up" viewBox="0 0 24 24"><path d="M12 19V6" /><path d="m6 12 6-6 6 6" /></symbol>
      <symbol id="ask-i-stop" viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2" /></symbol>
      <symbol id="ask-i-atom" viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.1" /><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(45 12 12)" /><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-45 12 12)" /></symbol>
      <symbol id="ask-i-db" viewBox="0 0 24 24"><ellipse cx="12" cy="5.5" rx="7" ry="3" /><path d="M5 5.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /><path d="M5 11.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></symbol>
      <symbol id="ask-i-chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></symbol>
      <symbol id="ask-i-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></symbol>
      <symbol id="ask-i-doc" viewBox="0 0 24 24"><path d="M7 4h7l4 4v12H7z" /><path d="M14 4v4h4" /><path d="M10 12h5M10 15h5" /></symbol>
    </svg>
  );
}

function Icon({ name, size, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg
      className={"ic" + (className ? " " + className : "")}
      width={size || 16}
      height={size || 16}
      aria-hidden="true"
    >
      <use href={"#ask-i-" + name} />
    </svg>
  );
}

function Logo({ size }: { size?: number }) {
  return (
    <svg className="logo" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      <use href="#ask-i-whale" />
    </svg>
  );
}

export default function Chat() {
  const { message } = App.useApp();
  const { who, user, versions, published, health } = useDesk();
  const versionOptions = useMemo(
    () => (versions || []).filter((v: any) => v.status !== "草稿"),
    [versions],
  );
  const initialVersion = published || versionOptions[0]?.version || "";
  const [version, setVersion] = useState(initialVersion);
  const modeKey = (health && health.llm_mode) || "unknown";
  const storageFor = (v: string) => `desk.ask.v2.${modeKey}.${who}.${v}`;
  const [threads, setThreads] = useState<ChatThread[]>(() =>
    loadThreads(storageFor(initialVersion), { modeKey, who, version: initialVersion }),
  );
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState(() => questions[Number(location.hash.split("/")[2])] || "");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [think, setThink] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [versionOpen, setVersionOpen] = useState(false);
  const [confirmCount, setConfirmCount] = useState(0);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stopRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const versionWrapRef = useRef<HTMLDivElement | null>(null);

  const activeThread = threads.find((t) => t.id === activeId) || null;
  const storageKey = storageFor(version);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = threads.filter((t) => {
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.messages.some((m) => (m.text || "").toLowerCase().includes(q))
      );
    });
    const byTime = (a: ChatThread, b: ChatThread) => b.updatedAt - a.updatedAt;
    const groups: { name: string; pin?: boolean; items: ChatThread[] }[] = [];
    const pinned = items.filter((t) => t.pinned).sort(byTime);
    if (pinned.length) groups.push({ name: "置顶", pin: true, items: pinned });
    ["今天", "昨天", "7 天内", "30 天内", "更早"].forEach((g) => {
      const arr = items.filter((t) => !t.pinned && groupLabel(t.updatedAt) === g).sort(byTime);
      if (arr.length) groups.push({ name: g, items: arr });
    });
    return groups;
  }, [threads, query]);

  function setBusySafe(v: boolean) {
    busyRef.current = v;
    setBusy(v);
  }
  function showToast(text: string) {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2200);
  }
  function isMobile() {
    return window.matchMedia("(max-width: 860px)").matches;
  }
  function autoResize() {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }
  function scrollBottom() {
    window.requestAnimationFrame(() => {
      const el = chatScrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
  function durationSince(started: number) {
    return Math.max(0.1, (performance.now() - started) / 1000).toFixed(1) + " 秒";
  }
  function patchAssistant(threadId: string, idx: number, patch: (m: ChatMessage) => ChatMessage) {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? { ...t, messages: t.messages.map((m, i) => (i === idx ? patch(m) : m)) }
          : t,
      ),
    );
  }

  useEffect(() => {
    if (busy) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(threads));
    } catch {
      /* ignore quota */
    }
  }, [threads, storageKey, busy]);
  useEffect(() => {
    autoResize();
  }, [input]);
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (versionWrapRef.current && !versionWrapRef.current.contains(e.target as Node)) {
        setVersionOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (confirmCount > 0) {
        setConfirmCount(0);
        return;
      }
      if (versionOpen) {
        setVersionOpen(false);
        return;
      }
      if (searchOpen) {
        setSearchOpen(false);
        setQuery("");
        return;
      }
      if (mobileOpen) setMobileOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmCount, versionOpen, searchOpen, mobileOpen]);
  useEffect(() => {
    function onResize() {
      if (!isMobile()) setMobileOpen(false);
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function newChat() {
    setActiveId(null);
    setMulti(false);
    setSelected({});
    setMobileOpen(false);
    if (!isMobile()) window.setTimeout(() => inputRef.current?.focus(), 0);
  }
  function openThread(id: string) {
    if (multi) return;
    setActiveId(id);
    setMobileOpen(false);
    scrollBottom();
    if (!isMobile()) window.setTimeout(() => inputRef.current?.focus(), 0);
  }
  function togglePin(id: string) {
    const target = threads.find((t) => t.id === id);
    if (!target) return;
    const nextPinned = !target.pinned;
    setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, pinned: nextPinned } : t)));
    showToast(nextPinned ? "已置顶对话" : "已取消置顶");
  }
  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });
  }
  function setMultiMode(on: boolean) {
    setMulti(on);
    setSelected({});
    if (on) {
      setSearchOpen(false);
      setQuery("");
      setVersionOpen(false);
    }
  }
  function deleteSelected() {
    const ids = Object.keys(selected);
    if (!ids.length) {
      setConfirmCount(0);
      return;
    }
    setThreads((prev) => prev.filter((t) => !selected[t.id]));
    if (activeId && selected[activeId]) setActiveId(null);
    setMulti(false);
    setSelected({});
    setConfirmCount(0);
    showToast(`已删除 ${ids.length} 个对话`);
  }
  function switchVersion(v: string) {
    if (busy || v === version) {
      setVersionOpen(false);
      return;
    }
    setVersion(v);
    setThreads(loadThreads(storageFor(v), { modeKey, who, version: v }));
    setActiveId(null);
    setInput("");
    setMulti(false);
    setSelected({});
    setSearchOpen(false);
    setQuery("");
    setVersionOpen(false);
    showToast("已切换至制度 " + v);
  }
  function copyText(text: string) {
    const done = () => showToast("已复制回答");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text: string, done: () => void) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      done();
    } catch {
      showToast("复制失败，请手动选择");
    }
    document.body.removeChild(ta);
  }
  function stopGenerating() {
    stopRef.current = true;
    abortRef.current?.abort();
  }
  function finalizeStopped(threadId: string, idx: number, started: number) {
    patchAssistant(threadId, idx, (m) => ({
      ...m,
      streaming: false,
      thinking: false,
      thinkOpen: false,
      text: m.text ? m.text + "\n\n（已停止生成）" : "（已停止生成）",
      citations: [],
      think: m.think
        ? { ...m.think, duration: m.think.duration || durationSince(started) }
        : m.think,
    }));
  }
  function failAssistant(threadId: string, idx: number, reason: string) {
    patchAssistant(threadId, idx, (m) => ({
      ...m,
      streaming: false,
      thinking: false,
      thinkOpen: false,
      error: true,
      text: "本次问题未能完成：" + reason,
      citations: [],
    }));
  }

  async function send(rawText?: string) {
    const question = (rawText != null ? rawText : input).trim();
    if (!question || busyRef.current) return;
    const existing = threadsRef.current.find((t) => t.id === activeId) || null;
    const threadId = existing ? existing.id : key();
    const msgIndex = existing
      ? existing.messages.length + 1
      : 1;
    const now = isoNow();
    const assistantMsg: ChatMessage = {
      role: "assistant",
      text: "",
      streaming: true,
      deep: think,
      citations: [],
      ...(think
        ? { thinking: true, thinkOpen: true, think: { steps: [], duration: "" } }
        : {}),
    };
    if (existing) {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                updatedAt: now,
                messages: [
                  ...t.messages,
                  { role: "user" as const, text: question },
                  assistantMsg,
                ],
              }
            : t,
        ),
      );
    } else {
      const newThread: ChatThread = {
        id: threadId,
        title: question.length > 22 ? question.slice(0, 22) + "…" : question,
        createdAt: now,
        updatedAt: now,
        pinned: false,
        messages: [{ role: "user", text: question }, assistantMsg],
      };
      setThreads((prev) => [newThread, ...prev]);
      setActiveId(threadId);
    }
    setInput("");
    stopRef.current = false;
    setBusySafe(true);
    scrollBottom();
    const started = performance.now();
    try {
      if (think) {
        const ac = new AbortController();
        abortRef.current = ac;
        const steps: string[] = [];
        let gotDelta = false;
        const terminal = await api.stream(
          "/policy/ask-agent/stream",
          { question, version, conversation_id: threadId },
          key(),
          (e: any) => {
            if (e.type === "answer_delta" && typeof e.text === "string") {
              if (!gotDelta) {
                gotDelta = true;
                const dur = durationSince(started);
                patchAssistant(threadId, msgIndex, (m) => ({
                  ...m,
                  thinking: false,
                  thinkOpen: false,
                  think: { ...(m.think || { steps: [] }), duration: dur },
                }));
              }
              patchAssistant(threadId, msgIndex, (m) => ({ ...m, text: m.text + e.text }));
              scrollBottom();
              return;
            }
            if (e.type !== "progress") return;
            const line = progressStep(e);
            if (line && steps[steps.length - 1] !== line) {
              steps.push(line);
              patchAssistant(threadId, msgIndex, (m) => ({
                ...m,
                think: { ...(m.think || { steps: [] }), steps: steps.slice() },
              }));
              scrollBottom();
            }
          },
          ac.signal,
        );
        if (stopRef.current || isAbortError(terminal)) {
          finalizeStopped(threadId, msgIndex, started);
        } else {
          if (terminal?.type === "error") throw new Error(terminal.message || "回答失败");
          const r = terminal?.response;
          if (!r) throw new Error("回答未完成");
          const allSteps = steps.length ? steps : fallbackSteps(r);
          const citations = normalizeCitations(r.citations);
          const record = buildRecord(r, Math.round(performance.now() - started), allSteps);
          const dur = durationSince(started);
          patchAssistant(threadId, msgIndex, (m) => ({
            ...m,
            streaming: false,
            thinking: false,
            thinkOpen: false,
            text: m.text || r.answer || "未找到依据",
            citations,
            record,
            think: m.deep
              ? { steps: allSteps, duration: (m.think && m.think.duration) || dur }
              : m.think,
          }));
        }
      } else {
        const r = await api.post("/policy/ask", { question, version });
        if (stopRef.current) {
          finalizeStopped(threadId, msgIndex, started);
          return;
        }
        const citations = normalizeCitations(r.citations);
        const record = buildRecord(r, Math.round(performance.now() - started), []);
        const text = r.answer || "未找到依据";
        const chars = Array.from(text);
        const chunkSize = Math.max(2, Math.ceil(chars.length / 80));
        let revealed = "";
        for (let p = 0; p < chars.length; p += chunkSize) {
          if (stopRef.current) break;
          revealed += chars.slice(p, p + chunkSize).join("");
          patchAssistant(threadId, msgIndex, (m) => ({ ...m, text: revealed }));
          scrollBottom();
          await sleep(12);
        }
        if (stopRef.current) {
          finalizeStopped(threadId, msgIndex, started);
          return;
        }
        patchAssistant(threadId, msgIndex, (m) => ({
          ...m,
          text,
          streaming: false,
          citations,
          record,
        }));
      }
    } catch (e) {
      if (isAbortError(e) || stopRef.current) {
        finalizeStopped(threadId, msgIndex, started);
      } else {
        const reason = errorText(e);
        message.error(reason);
        failAssistant(threadId, msgIndex, reason);
      }
    } finally {
      abortRef.current = null;
      setBusySafe(false);
      scrollBottom();
    }
  }

  function toggleThink(idx: number) {
    if (!activeId) return;
    const threadId = activeId;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m, i) =>
                i === idx && !m.thinking ? { ...m, thinkOpen: !m.thinkOpen } : m,
              ),
            }
          : t,
      ),
    );
  }
  function toggleTrace(idx: number) {
    if (!activeId) return;
    const threadId = activeId;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m, i) =>
                i === idx ? { ...m, traceOpen: !m.traceOpen } : m,
              ),
            }
          : t,
      ),
    );
  }
  function renderTrace(m: ChatMessage): ReactNode {
    const r = m.record;
    if (!m.traceOpen || !r) return null;
    const stateLabel = m.error
      ? "请求失败"
      : r.needsClarification
        ? "需要补充信息"
        : r.answerable === false
          ? "未能给出答案"
          : "已返回回答";
    return (
      <div className="trace-panel">
        <p>
          <strong>结果：</strong>{stateLabel}；<strong>总耗时：</strong>{(r.elapsedMs / 1000).toFixed(1)} 秒
        </p>
        <p>
          <strong>制度版本：</strong>{r.version || "未返回"}；<strong>检索方式：</strong>{retrievalModeLabel(r.retrievalMode)}
        </p>
        {r.agentMode ? (
          <p>
            <strong>执行方式：</strong>{agentModeLabel(r.agentMode)}；<strong>检索工具调用次数：</strong>{r.toolCalls != null ? r.toolCalls : "未返回"}
          </p>
        ) : null}
        <h5>工具接收的问题</h5>
        {r.queries.length ? <ul>{r.queries.map((q, i) => <li key={i}>{q}</li>)}</ul> : <p>无</p>}
        <h5>检索查询路径</h5>
        {r.paths.length ? <ul>{r.paths.map((q, i) => <li key={i}>{q}</li>)}</ul> : <p>未返回</p>}
        <h5>检索命中（按本次工具汇总）</h5>
        {r.chunks.length ? <p>{r.chunks.map((c) => `${c.clause} ${c.rows}`).join("；")}</p> : <p>无</p>}
        <h5>依赖补充条款</h5>
        {r.supplements.length ? <p>{r.supplements.map((c) => `${c.clause} ${c.rows}${c.reason ? "（" + c.reason + "）" : ""}`).join("；")}</p> : <p>无</p>}
        <h5>最终引用</h5>
        {r.citations.length ? <p>{r.citations.map((c) => `${c.clause} ${c.rows}`).join("；")}</p> : <p>无</p>}
        <p style={{ color: "#98a1af", marginTop: 6 }}>
          本记录来自接口返回的工具和检索结果，不能单独证明回答语义正确。
        </p>
      </div>
    );
  }
  function renderMessage(m: ChatMessage, idx: number) {
    if (m.role === "user") {
      return (
        <div className="msg user" key={idx}>
          <div className="user-bubble">{m.text}</div>
        </div>
      );
    }
    const isThinking = !!m.thinking;
    const thinkOpen = isThinking || !!m.thinkOpen;
    let thinkNode: ReactNode = null;
    if (m.think) {
      const label = isThinking
        ? "正在深度思考…"
        : m.think.duration
          ? `已深度思考（用时 ${m.think.duration}）`
          : "已深度思考";
      const stepEls = (m.think.steps || []).map((s, i) => (
        <div
          key={i}
          className={
            "think-step" +
            (isThinking && i === m.think!.steps.length - 1 ? " cur" : "")
          }
        >
          {s}
        </div>
      ));
      const content = isThinking ? (
        stepEls.length ? (
          <>
            {stepEls}
            <div className="think-step cur">继续核对条款与引用…</div>
          </>
        ) : (
          <div className="think-step cur">正在理解问题并检索制度…</div>
        )
      ) : (
        stepEls
      );
      thinkNode = (
        <div
          className={
            "think-box" + (thinkOpen ? " open" : "") + (isThinking ? " live" : "")
          }
        >
          <button type="button" className="think-toggle" onClick={() => toggleThink(idx)}>
            <Icon name="atom" className="spark" />
            <span>{label}</span>
            <Icon name="chev" className="chev" />
          </button>
          <div className="think-content">{content}</div>
        </div>
      );
    }
    const citationsNode =
      m.citations && m.citations.length ? (
        <div className="citations">
          <div className="citations-head">
            <Icon name="doc" />
            <span>制度依据</span>
          </div>
          {m.citations.map((c, i) => (
            <div className="cite-card" key={i}>
              <div className="cite-top">
                <span>{c.clause}</span>
                <span className="loc">{formatLocator(c.locator)}</span>
              </div>
              <div className="cite-quote">{renderInline(c.quote || "")}</div>
            </div>
          ))}
        </div>
      ) : null;
    return (
      <div className={"msg assistant" + (m.error ? " msg-error" : "")} data-msg={idx} key={idx}>
        <div className="assistant-main">
          <div className="ai-avatar"><Logo /></div>
          <div className="assistant-body">
            {thinkNode}
            <div className="msg-text">
              <MarkdownView text={m.text} cursor={!!m.streaming && !m.thinking} />
            </div>
            {citationsNode}
            {renderTrace(m)}
            {!m.streaming ? (
              <div className="msg-actions">
                <button type="button" onClick={() => copyText(m.text)}>
                  <Icon name="copy" />
                  <span>复制</span>
                </button>
                {m.record ? (
                  <button
                    type="button"
                    className={m.traceOpen ? "trace-open" : ""}
                    onClick={() => toggleTrace(idx)}
                  >
                    <Icon name="doc" />
                    <span>{m.traceOpen ? "收起执行记录" : "执行记录"}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  const selectedCount = Object.keys(selected).length;
  const rootClass =
    "ask-page" +
    (collapsed ? " side-collapsed" : "") +
    (mobileOpen ? " mobile-side-open" : "") +
    (multi ? " is-multi" : "");

  return (
    <div className={rootClass}>
      <AskSprite />
      <aside className="sidebar">
        <div className="side-inner">
          <div className="side-top">
            <button
              type="button"
              className="brand"
              title="返回工作台"
              onClick={() => go("/home")}
            >
              <Logo />
              <span>制度助手</span>
            </button>
            <div className="side-tools">
              <button
                type="button"
                className={"icon-btn" + (searchOpen ? " active" : "")}
                title="搜索对话"
                aria-label="搜索对话"
                onClick={() => {
                  if (searchOpen) {
                    setSearchOpen(false);
                    setQuery("");
                  } else {
                    setSearchOpen(true);
                  }
                }}
              >
                <Icon name="search" />
              </button>
              <button
                type="button"
                className={"icon-btn" + (multi ? " active" : "")}
                title="多选对话"
                aria-label="多选对话"
                onClick={() => setMultiMode(!multi)}
              >
                <Icon name="multi" />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="收起侧边栏"
                aria-label="收起侧边栏"
                onClick={() => {
                  if (isMobile()) setMobileOpen(false);
                  else setCollapsed(true);
                }}
              >
                <Icon name="panel" />
              </button>
            </div>
          </div>
          {searchOpen ? (
            <div className="search-wrap">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索对话标题"
                aria-label="搜索对话"
                autoFocus
              />
            </div>
          ) : null}
          {multi ? (
            <div className="multi-bar">
              <span>
                已选 <b>{selectedCount}</b> 项
              </span>
              <div className="m-actions">
                <button type="button" onClick={() => setMultiMode(false)}>取消</button>
                <button
                  type="button"
                  className="danger"
                  disabled={!selectedCount}
                  onClick={() => setConfirmCount(selectedCount)}
                >
                  删除
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="new-chat" onClick={newChat}>
              <Icon name="plus-circle" />
              <span>开启新对话</span>
            </button>
          )}
          <div className="history">
            {grouped.length ? (
              grouped.map((g) => (
                <div className="group" key={g.name}>
                  <div className="group-title">
                    {g.pin ? <Icon name="pin" size={13} /> : null}
                    <span>{g.name}</span>
                  </div>
                  {g.items.map((t) =>
                    multi ? (
                      <div
                        key={t.id}
                        className={"chat-item" + (selected[t.id] ? " selected" : "")}
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleSelect(t.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleSelect(t.id);
                          }
                        }}
                      >
                        <span className="cbx"><Icon name="check" size={11} /></span>
                        <span className="title">{t.title}</span>
                      </div>
                    ) : (
                      <div
                        key={t.id}
                        className={"chat-item" + (t.id === activeId ? " active" : "")}
                        role="button"
                        tabIndex={0}
                        onClick={() => openThread(t.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openThread(t.id);
                          }
                        }}
                      >
                        <span className="title">{t.title}</span>
                        <span className="item-actions">
                          <button
                            type="button"
                            className={t.pinned ? "on" : ""}
                            title={t.pinned ? "取消置顶" : "置顶对话"}
                            aria-label={t.pinned ? "取消置顶" : "置顶对话"}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePin(t.id);
                            }}
                          >
                            <Icon name="pin" />
                          </button>
                        </span>
                      </div>
                    ),
                  )}
                </div>
              ))
            ) : (
              <div className="empty-search">
                {query.trim() ? "没有找到匹配的对话" : "还没有对话，点击上方开启新对话"}
              </div>
            )}
          </div>
          <div className="side-user">
            <div className="avatar">{(user?.name || "我").slice(0, 1)}</div>
            <div>
              <div className="user-name">{user?.name || "当前用户"}</div>
              <div className="user-sub">
                {[user?.role, user?.dept].filter(Boolean).join(" · ")}
              </div>
            </div>
          </div>
        </div>
      </aside>
      <div className="side-scrim" onClick={() => setMobileOpen(false)} />

      <main className={"main" + (!activeThread ? " is-landing" : "")}>
        <div className="main-top">
          <button
            type="button"
            className="btn-open"
            title="展开侧边栏"
            aria-label="展开侧边栏"
            onClick={() => {
              if (isMobile()) setMobileOpen(true);
              else setCollapsed(false);
            }}
          >
            <Icon name="panel" />
          </button>
        </div>
        <div className="chat-scroll" ref={chatScrollRef}>
          {!activeThread ? (
            <div className="landing">
              <div className="greet">
                <Logo />
                <h1>你好，有什么我能帮你的吗？</h1>
              </div>
            </div>
          ) : (
            <div className="messages">
              {activeThread.messages.map((m, idx) => renderMessage(m, idx))}
            </div>
          )}
        </div>
        <div className="composer-wrap">
          <div className="composer">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (busy) return;
                  void send();
                }
              }}
              rows={1}
              placeholder="给制度助手发送消息"
              aria-label="输入制度问题"
            />
            <div className="composer-bar">
              <div className="pills">
                <button
                  type="button"
                  className={"pill" + (think ? " on" : "")}
                  aria-pressed={think}
                  title={
                    think
                      ? "深度思考已开启（增强问答），点击切换为普通问答"
                      : "当前为普通问答，点击开启深度思考（增强问答）"
                  }
                  onClick={() => {
                    const next = !think;
                    setThink(next);
                    showToast(next ? "已开启深度思考 · 增强问答" : "已切换为普通问答");
                  }}
                >
                  <Icon name="atom" />
                  <span>深度思考</span>
                </button>
                <div className="version-wrap" ref={versionWrapRef}>
                  <button
                    type="button"
                    className="pill"
                    disabled={busy}
                    aria-expanded={versionOpen}
                    title="切换制度版本"
                    onClick={(e) => {
                      e.stopPropagation();
                      setVersionOpen((v) => !v);
                    }}
                  >
                    <Icon name="db" />
                    <span>制度 {version || "—"}</span>
                  </button>
                  {versionOpen ? (
                    <div className="version-pop">
                      {versionOptions.length ? (
                        versionOptions.map((v: any) => (
                          <button
                            key={v.version}
                            type="button"
                            className={"version-opt" + (v.version === version ? " on" : "")}
                            disabled={busy}
                            onClick={() => switchVersion(v.version)}
                          >
                            {v.version}{" "}
                            <small>
                              {v.status}
                              {v.version === published ? " · 当前发布" : ""}
                            </small>
                          </button>
                        ))
                      ) : (
                        <div className="empty-search">暂无可选制度版本</div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className={"send" + (busy ? " stop" : "")}
                disabled={!busy && !input.trim()}
                title={busy ? "停止生成" : "发送"}
                aria-label={busy ? "停止生成" : "发送"}
                onClick={() => {
                  if (busy) stopGenerating();
                  else void send();
                }}
              >
                <Icon name={busy ? "stop" : "arrow-up"} size={18} />
              </button>
            </div>
          </div>
          <div className="composer-note">内容由 AI 生成，请以制度原文为准</div>
        </div>
      </main>

      {confirmCount > 0 ? (
        <div
          className="confirm-mask"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfirmCount(0);
          }}
        >
          <div className="confirm-card" role="dialog" aria-modal="true" aria-label="删除对话">
            <h3>删除对话？</h3>
            <p>将删除选中的 {confirmCount} 个对话，删除后不可恢复。</p>
            <div className="confirm-actions">
              <button type="button" className="btn-ghost" onClick={() => setConfirmCount(0)}>
                取消
              </button>
              <button type="button" className="btn-danger" onClick={deleteSelected}>
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <div className={"toast" + (toast ? " show" : "")} role="status">
        {toast}
      </div>
    </div>
  );
}
