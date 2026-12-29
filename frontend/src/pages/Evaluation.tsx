import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { App } from "antd";
import dayjs from "dayjs";
import { api, ApiError, errorText } from "../api/client";
import "./Evaluation.css";

type Stage = "issues" | "sources" | "review" | "sets" | "runs";
type Filter = "pending" | "approved" | "rejected";

const CATEGORIES: Record<string, string> = { direct: "直接提问", paraphrase: "口语改写", multi_clause: "跨条款", no_basis: "缺少依据", clarification: "需要澄清" };
const BEHAVIORS: Record<string, string> = { answer: "回答", refuse: "拒答", clarify: "澄清" };
const REASONS: Record<string, { label: string; short: string; desc: string; tone: string }> = {
  no_hits: { label: "制度中查不到", short: "查无依据", desc: "检索没有找到与问题相关的制度条款。", tone: "gray" },
  unanswerable: { label: "助手无法回答", short: "无法回答", desc: "找到了相近条款，但现有依据不足以回答这个问题。", tone: "orange" },
  citation_downgraded: { label: "引用被降级", short: "引用降级", desc: "回答给出的引用没有通过核对，已按无依据处理。", tone: "red" }
};
const CAND_STATUS: Record<string, string> = { pending: "待审核", approved: "已通过", rejected: "已拒绝" };
const CAND_TONE: Record<string, string> = { pending: "blue", approved: "green", rejected: "red" };
const RUN_STATUS: Record<string, string> = { running: "运行中", completed: "已完成", stopped: "已停止", interrupted: "已中断" };
const CHECK_KEYS = ["retrieval_hit", "retrieval_with_supplements", "citation_hit", "behavior_ok", "number_literal_present"];
const CHECK_LABELS: Record<string, string> = {
  retrieval_hit: "首轮检索命中",
  retrieval_with_supplements: "补充依据后命中",
  citation_hit: "引用了预期条款",
  behavior_ok: "回答方式符合预期",
  number_literal_present: "预期数值出现"
};
const CHECK_FAIL_LABELS: Record<string, string> = {
  retrieval_hit: "首轮检索未命中",
  retrieval_with_supplements: "补充依据后仍未命中",
  citation_hit: "未引用预期条款",
  behavior_ok: "回答方式不符合预期",
  number_literal_present: "预期数值未出现"
};

const ICON_PATHS: Record<string, string> = {
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  xCircle: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
  listChecks: '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  sparkles: '<path d="M12 3l1.8 5.5L19.5 10l-5.7 1.5L12 17l-1.8-5.5L4.5 10l5.7-1.5Z"/><path d="M19 3v3"/><path d="M20.5 4.5h-3"/><path d="M5 17v2"/><path d="M6 18H4"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  play: '<path d="M6 3l14 9-14 9Z"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  loop: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  sliders: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M2 14h4"/><path d="M10 8h4"/><path d="M18 16h4"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>'
};

const STAGES: Record<Stage, { icon: string; title: string }> = {
  issues: { icon: "inbox", title: "未解决问题" },
  sources: { icon: "layers", title: "选择制度片段" },
  review: { icon: "listChecks", title: "审核候选题" },
  sets: { icon: "archive", title: "已保存的回归集" },
  runs: { icon: "history", title: "评测记录" }
};

function Ico({ name, size = 14 }: { name: string; size?: number }) {
  return (
    <svg
      className="ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] || "" }}
    />
  );
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function errMsg(e: unknown) {
  if (e instanceof ApiError) {
    const checks = Array.isArray(e.details?.checks) ? (e.details.checks as string[]) : [];
    const base = e.message + (checks.length ? "：" + checks.join("；") : "");
    return base + (e.traceId ? `（追踪 ${e.traceId}）` : "");
  }
  return errorText(e);
}

function fmtTime(iso?: string | null) {
  if (!iso) return "";
  const d = dayjs(iso);
  if (!d.isValid()) return String(iso);
  return d.isSame(dayjs(), "day") ? "今天 " + d.format("HH:mm") : d.format("MM-DD HH:mm");
}

function fmtDuration(start?: string | null, end?: string | null, status?: string) {
  if (status === "running") return "进行中";
  if (!start || !end) return "—";
  const a = dayjs(start);
  const b = dayjs(end);
  if (!a.isValid() || !b.isValid()) return "—";
  const sec = Math.max(0, Math.round(b.diff(a, "second", true)));
  if (sec >= 60) return `${Math.floor(sec / 60)} 分 ${sec % 60} 秒`;
  return `约 ${sec} 秒`;
}

function fmtLatency(ms?: number | null) {
  if (ms == null || Number.isNaN(Number(ms))) return "—";
  return (Number(ms) / 1000).toFixed(1) + " 秒";
}

function formatLocator(locator?: string | null) {
  if (!locator) return "";
  const m = String(locator).match(/^line:(\d+)(?:-(\d+))?$/);
  if (m) return m[2] ? `第 ${m[1]}-${m[2]} 行` : `第 ${m[1]} 行`;
  return String(locator);
}

function shortHash(hash?: string | null) {
  if (!hash) return "—";
  return String(hash).slice(0, 8) + "…";
}

function cleanAnswer(text?: string | null) {
  return String(text || "").replace(/\*\*/g, "");
}

function supplementReason(reason?: string | null) {
  if (!reason) return "补充依据";
  if (reason === "rule_dependency") return "规则依赖补充";
  if (/^[a-z0-9_]+$/i.test(reason)) return "补充依据";
  return reason;
}

function uniqueClauses(chunks: any[]) {
  const out: string[] = [];
  chunks.forEach((c: any) => {
    if (c?.clause && !out.includes(c.clause)) out.push(c.clause);
  });
  return out;
}

function rowChecks(row: any) {
  const applicable: { key: string; pass: boolean }[] = [];
  const failed: string[] = [];
  CHECK_KEYS.forEach((k) => {
    const v = row?.checks?.[k];
    if (v === true || v === false) {
      applicable.push({ key: k, pass: v });
      if (v === false) failed.push(k);
    }
  });
  return { applicable, failed };
}

function rowState(row: any, report: any) {
  if (row.status === "needs_review") return "done";
  if (row.status === "error") return "error";
  if (report.status === "running") return "waiting";
  return "not_run";
}

function actualBehaviorPhrase(answer: any) {
  if (!answer) return "实际回答";
  if (answer.needs_clarification) return "实际澄清";
  if (answer.answerable === false) return "实际拒答";
  return "实际回答";
}

type StudioValue = {
  question: string;
  category: string;
  behavior: string;
  expected: string;
  basis: string;
  clauses: string[];
  numbers: string[];
};

function studioValid(v: StudioValue) {
  const okE = v.expected.trim().length > 0;
  const ok2 = v.behavior === "answer" ? v.clauses.length > 0 : v.basis.trim().length > 0;
  return { okE, ok2, all: okE && ok2 };
}

function buildPayload(v: StudioValue) {
  const isAnswer = v.behavior === "answer";
  return {
    question: v.question.trim(),
    category: v.category,
    expected_behavior: v.behavior,
    expected_answer: v.expected.trim(),
    expected_clauses: isAnswer ? v.clauses : [],
    expected_numbers: isAnswer ? v.numbers : [],
    review_basis: isAnswer ? "" : v.basis.trim()
  };
}

function ModalShell({ title, onClose, foot, children }: { title: string; onClose: () => void; foot?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div className="ev-scope ev-modal-portal">
      <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
          <div className="modal-head">
            <div className="modal-title">{title}</div>
            <button type="button" className="icon-btn modal-x" aria-label="关闭" onClick={onClose}><Ico name="x" size={16} /></button>
          </div>
          <div className="modal-body">{children}</div>
          {foot ? <div className="modal-foot">{foot}</div> : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

let activeHintCloser: (() => void) | null = null;

function HintTip({ text, tone, className }: { text: string; tone?: "warn"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, below: false });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const hideTimer = useRef<number | null>(null);
  const closeRef = useRef<() => void>(() => undefined);

  function clearHide() {
    if (hideTimer.current) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }
  closeRef.current = () => {
    clearHide();
    setOpen(false);
    if (activeHintCloser === closeRef.current) activeHintCloser = null;
  };
  function place() {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = 280;
    let left = r.left + r.width / 2 - width / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
    const below = r.top < 96;
    setPos({ left, top: below ? r.bottom + 8 : r.top - 8, below });
  }
  function show() {
    clearHide();
    if (activeHintCloser && activeHintCloser !== closeRef.current) activeHintCloser();
    activeHintCloser = closeRef.current;
    place();
    setOpen(true);
  }
  function scheduleHide() {
    clearHide();
    hideTimer.current = window.setTimeout(() => closeRef.current(), 140);
  }
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) closeRef.current();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeRef.current();
    }
    function dismiss() {
      closeRef.current();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);
  useEffect(
    () => () => {
      if (activeHintCloser === closeRef.current) activeHintCloser = null;
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    },
    [],
  );
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={"hint-tip" + (tone ? " " + tone : "") + (className ? " " + className : "")}
        aria-label={"查看说明：" + text}
        aria-expanded={open}
        onMouseEnter={show}
        onMouseLeave={scheduleHide}
        onFocus={show}
        onBlur={scheduleHide}
        onClick={(e) => {
          e.stopPropagation();
          if (open) closeRef.current();
          else show();
        }}
      >
        ?
      </button>
      {open
        ? createPortal(
            <div
              className={"hint-pop" + (pos.below ? " below" : "")}
              style={{ left: pos.left, top: pos.top, transform: pos.below ? undefined : "translateY(-100%)" }}
              role="tooltip"
              onMouseEnter={clearHide}
              onMouseLeave={scheduleHide}
            >
              {text}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function NumberTags({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { message } = App.useApp();
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  function add() {
    const raw = text.trim().replace(/[,，]$/, "");
    if (!raw) return;
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
      message.warning("预期数值应为阿拉伯数字，例如 500 或 3.5");
      setText("");
      return;
    }
    if (!value.includes(raw)) onChange([...value, raw]);
    setText("");
  }
  return (
    <div className="tag-field" data-tags onClick={(e) => { if (e.target === e.currentTarget) inputRef.current?.focus(); }}>
      {value.map((v, i) => (
        <span key={v + i} className="tag-chip">
          <span>{v}</span>
          <button type="button" aria-label={"移除 " + v} onClick={(e) => { e.stopPropagation(); onChange(value.filter((_, j) => j !== i)); }}>
            <Ico name="x" size={11} />
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "," || e.key === "，") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={add}
        placeholder="输入数值后按回车添加，例如 500"
        aria-label="预期数值"
      />
    </div>
  );
}

function SourceQuotes({ source }: { source: any[] }) {
  const quotes = (source || []).filter(Boolean);
  if (!quotes.length) {
    return <div className="sf-nosrc"><Ico name="info" size={14} /><span>没有引用制度片段（拒答或澄清题），请对照完整制度人工核实。</span></div>;
  }
  return (
    <div className="sf-quotes">
      {quotes.map((q: any, i: number) => (
        <div className="sf-quote" key={q.id || i}>
          <span className="sf-quote-tag">{q.clause} · {formatLocator(q.locator)}</span>
          {q.quote}
        </div>
      ))}
    </div>
  );
}

function StudioFields({ value, onChange, clausesAvailable, questionLocked, heroMeta, hint, missing }: {
  value: StudioValue;
  onChange: (v: StudioValue) => void;
  clausesAvailable: string[];
  questionLocked: boolean;
  heroMeta: ReactNode;
  hint?: ReactNode;
  missing: { expected: boolean; second: boolean };
}) {
  const ok = studioValid(value);
  const isAnswer = value.behavior === "answer";
  function set(patch: Partial<StudioValue>) {
    onChange({ ...value, ...patch });
  }
  return (
    <>
      <div className={"sf-prog" + (ok.all ? " all-on" : "")} aria-hidden="true">
        <span className={"sf-prog-seg" + (ok.okE ? " on" : "") + (missing.expected ? " pulse" : "")} />
        <span className={"sf-prog-seg" + (ok.ok2 ? " on" : "") + (missing.second ? " pulse" : "")} />
      </div>
      <div className="sf-hero">
        {questionLocked ? (
          <div className="sf-hero-q">{value.question}</div>
        ) : (
          <textarea className="sf-qinput" data-field="question" rows={1} aria-label="问题" value={value.question} onChange={(e) => set({ question: e.target.value })} />
        )}
        <div className="sf-hero-meta">{heroMeta}</div>
      </div>
      {hint}
      <div className="sf-grid">
        <div className="sf-field">
          <div className="sf-label">题型</div>
          <div className="sf-pills" role="group" aria-label="题型">
            {Object.entries(CATEGORIES).map(([k, label]) => (
              <button key={k} type="button" className={"sf-pill-btn" + (value.category === k ? " on" : "")} aria-pressed={value.category === k} onClick={() => set({ category: k })}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="sf-field">
          <div className="sf-label">预期行为</div>
          <div className="sf-seg" role="group" aria-label="预期行为">
            {Object.entries(BEHAVIORS).map(([k, label]) => (
              <button key={k} type="button" className={"sf-seg-btn" + (value.behavior === k ? " on" : "")} aria-pressed={value.behavior === k} onClick={() => set({ behavior: k })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className={"sf-field" + (ok.okE ? " filled" : "") + (missing.expected ? " miss" : "")} data-sf-field="expected">
        <div className="sf-label"><span className="sf-dot" /><span>预期结果</span></div>
        <textarea className="sf-textarea" data-field="expected_answer" rows={3} placeholder="用业务语言写出理想回答" value={value.expected} onChange={(e) => set({ expected: e.target.value })} />
        <div className="sf-err"><Ico name="alert" size={12} /><span>写一句预期结果</span></div>
      </div>
      {isAnswer ? (
        <>
          <div className={"sf-field" + (value.clauses.length ? " filled" : "") + (missing.second ? " miss" : "")} data-sf-field="clauses">
            <div className="sf-label"><span className="sf-dot" /><span>预期条款</span></div>
            <div className="sf-clauses">
              {clausesAvailable.map((c) => {
                const on = value.clauses.includes(c);
                return (
                  <button key={c} type="button" className={"sf-clause" + (on ? " on" : "")} data-val={c} aria-pressed={on} onClick={() => set({ clauses: on ? value.clauses.filter((x) => x !== c) : [...value.clauses, c] })}>
                    <span className="sf-cl-check"><Ico name="check" size={11} /></span>
                    <span>{c}</span>
                  </button>
                );
              })}
            </div>
            <div className="sf-err"><Ico name="alert" size={12} /><span>至少选一条预期条款</span></div>
          </div>
          <div className={"sf-field" + (value.numbers.length ? " filled" : "")} data-sf-field="numbers">
            <div className="sf-label"><span>预期数值</span></div>
            <NumberTags value={value.numbers} onChange={(numbers) => set({ numbers })} />
          </div>
        </>
      ) : (
        <div className={"sf-field" + (value.basis.trim() ? " filled" : "") + (missing.second ? " miss" : "")} data-sf-field="basis">
          <div className="sf-label"><span className="sf-dot" /><span>审核依据</span></div>
          <textarea className="sf-textarea" data-field="review_basis" rows={3} placeholder="说明拒答或澄清的判断依据" value={value.basis} onChange={(e) => set({ basis: e.target.value })} />
          <div className="sf-err"><Ico name="alert" size={12} /><span>补充拒答或澄清的依据</span></div>
        </div>
      )}
    </>
  );
}

function Ring({ passed, total, bad }: { passed: number; total: number; bad: boolean }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const ratio = total ? passed / total : 0;
  const dash = (ratio * c).toFixed(1);
  return (
    <svg className="ms-ring" width="42" height="42" viewBox="0 0 42 42" aria-hidden="true">
      <circle cx="21" cy="21" r={r} fill="none" stroke={bad ? "#ffd8d6" : "#d9f7be"} strokeWidth="4" />
      {ratio > 0 && (
        <circle cx="21" cy="21" r={r} fill="none" stroke={bad ? "#ff7875" : "#52c41a"} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${dash} ${c.toFixed(1)}`} transform="rotate(-90 21 21)" />
      )}
      <text x="21" y="25" textAnchor="middle" fontSize="10.5" fontWeight="600" fill={bad ? "#a8071a" : "#237804"}>{passed}/{total}</text>
    </svg>
  );
}

function CitationNet({ vizRows, onJump }: { vizRows: { row: any; idx: number }[]; onJump: (idx: number) => void }) {
  const W = 420, leftX = 8, leftW = 172, rightW = 112, rightX = W - 8 - rightW;
  const n = vizRows.length;
  const H = Math.max(n * 58 + 24, 116);
  const centers: number[] = [];
  if (n === 1) centers.push(H / 2);
  else for (let i = 0; i < n; i++) centers.push(28 + (H - 56) * i / (n - 1));
  const groups: { clause: string; rows: string; uncited: boolean }[] = [];
  const groupKey: Record<string, { clause: string; rows: string; uncited: boolean }> = {};
  vizRows.forEach((x) => {
    const cits = x.row.answer?.citations || [];
    if (!cits.length) {
      if (!groupKey.__none__) {
        const refused = x.row.answer && x.row.answer.answerable === false && !x.row.answer.needs_clarification;
        groupKey.__none__ = { clause: "未引用条款", rows: refused ? "拒答" : "无引用", uncited: true };
        groups.push(groupKey.__none__);
      }
      return;
    }
    cits.forEach((ct: any) => {
      const key = ct.clause + "|" + ct.locator;
      if (!groupKey[key]) {
        groupKey[key] = { clause: ct.clause, rows: formatLocator(ct.locator), uncited: false };
        groups.push(groupKey[key]);
      }
    });
  });
  function clauseCenter(i: number) {
    if (groups.length === 1) return H / 2;
    return 30 + (H - 60) * i / (groups.length - 1);
  }
  function edgePath(x1: number, y1: number, x2: number, y2: number) {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  }
  function shorten(text: string) {
    const t = text || "";
    if (t.length <= 24) return [t.slice(0, 12), t.slice(12)].filter(Boolean);
    return [t.slice(0, 12), t.slice(12, 23) + "…"];
  }
  const edgeEls: ReactNode[] = [];
  vizRows.forEach((x, qi) => {
    const cy = centers[qi];
    const cits = x.row.answer?.citations || [];
    if (!cits.length) {
      const gi = groups.indexOf(groupKey.__none__);
      edgeEls.push(<path key={"e" + qi} className="ms-net-edge uncited" d={edgePath(leftX + leftW, cy, rightX, clauseCenter(gi))} />);
      return;
    }
    cits.forEach((ct: any, ci: number) => {
      const g = groupKey[ct.clause + "|" + ct.locator];
      const gi = groups.indexOf(g);
      edgeEls.push(<path key={"e" + qi + "-" + ci} className="ms-net-edge" d={edgePath(leftX + leftW, cy, rightX, clauseCenter(gi))} />);
    });
  });
  return (
    <div className="ms-viz-card">
      <div className="ms-viz-head">
        <span className="ms-viz-title"><Ico name="layers" size={13} /><span>引用关系</span><HintTip text="点击左侧题目可跳到对应结果" /></span>
        <span className="ms-viz-note">连线表示回答引用了该条款</span>
      </div>
      <div className="ms-net-scroll">
        <svg className="ms-net" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="题目与引用条款关系图">
          {edgeEls}
          {groups.map((g, gi) => {
            const cy = clauseCenter(gi);
            return (
              <g className="ms-net-clause" key={"c" + gi}>
                <rect x={rightX} y={cy - 17} width={rightW} height="34" rx="9" fill="#fff" stroke={g.uncited ? "#ffe7ba" : "#e8eef7"} strokeDasharray={g.uncited ? "4 3" : undefined} />
                <text x={rightX + rightW / 2} y={cy - 1} textAnchor="middle" fontSize="11" fontWeight="500" fill={g.uncited ? "#ad6800" : "#1f1f1f"}>{g.clause}</text>
                <text x={rightX + rightW / 2} y={cy + 12} textAnchor="middle" fontSize="10" fill={g.uncited ? "#d48806" : "#8c8c8c"}>{g.rows}</text>
              </g>
            );
          })}
          {vizRows.map((x, qi) => {
            const cy = centers[qi];
            const fail = rowChecks(x.row).failed.length > 0;
            const lines = shorten(x.row.question || "");
            return (
              <g className="ms-net-node" key={"q" + x.idx} data-idx={x.idx} onClick={() => onJump(x.idx)}>
                <title>{x.row.question || ""}</title>
                <rect x={leftX} y={cy - 20} width={leftW} height="40" rx="10" fill={fail ? "#fff2f0" : "#f7fbff"} stroke={fail ? "#ffccc7" : "#d6e4ff"} />
                <circle cx={leftX + leftW} cy={cy} r="2.5" fill={fail ? "#ff7875" : "#91caff"} />
                {lines[1] ? (
                  <>
                    <text x={leftX + 12} y={cy - 3} fontSize="11" fill="#1f1f1f">{lines[0]}</text>
                    <text x={leftX + 12} y={cy + 12} fontSize="11" fill="#1f1f1f">{lines[1]}</text>
                  </>
                ) : (
                  <text x={leftX + 12} y={cy + 4} fontSize="11" fill="#1f1f1f">{lines[0] || ""}</text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function CreateIssueModal({ issue, clausesAvailable, onClose, onDone }: {
  issue: any;
  clausesAvailable: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [val, setVal] = useState<StudioValue>({ question: issue.question, category: "direct", behavior: "answer", expected: "", basis: "", clauses: [], numbers: [] });
  const [showErr, setShowErr] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = studioValid(val);
  function update(next: StudioValue) {
    setVal(next);
    setShowErr(false);
    setError("");
  }
  async function submit() {
    if (!ok.all) {
      setShowErr(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post(`/policy-issues/${issue.id}/candidate`, buildPayload(val));
      onDone();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalShell
      title="从问题创建待审核题"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary" data-act="submit" disabled={busy} onClick={submit}>{busy ? "正在创建…" : "创建待审核题"}</button>
        </>
      }
    >
      <div className="sf" data-sf-root>
        {error ? <div className="form-error-box" data-form-error><Ico name="alert" size={14} /><span>{error}</span></div> : null}
        <StudioFields
          value={val}
          onChange={update}
          clausesAvailable={clausesAvailable}
          questionLocked={true}
          heroMeta={<><span className="sf-pill"><Ico name="inbox" size={12} />来自未解决问题</span><span className="sf-lock"><Ico name="lock" size={12} />问题原文保持不变</span></>}
          missing={{ expected: showErr && !ok.okE, second: showErr && !ok.ok2 }}
        />
      </div>
    </ModalShell>
  );
}

function ReviewModal({ cand, clausesAvailable, linkedQuestion, onClose, onDone }: {
  cand: any;
  clausesAvailable: string[];
  linkedQuestion: string | null;
  onClose: () => void;
  onDone: (decision: string) => void;
}) {
  const ca = cand.candidate;
  const locked = linkedQuestion != null;
  const [val, setVal] = useState<StudioValue>({
    question: locked ? linkedQuestion! : ca.question,
    category: ca.category,
    behavior: ca.expected_behavior,
    expected: ca.expected_answer || "",
    basis: ca.review_basis || "",
    clauses: ca.expected_clauses || [],
    numbers: ca.expected_numbers || []
  });
  const [showErr, setShowErr] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const ok = studioValid(val);
  function update(next: StudioValue) {
    setVal(next);
    setShowErr(false);
    setError("");
  }
  async function submit(decision: "approved" | "rejected") {
    if (busy) return;
    if (!ok.all) {
      setShowErr(true);
      return;
    }
    setBusy(decision);
    setError("");
    try {
      await api.post(`/evaluation/candidates/${cand.id}/review`, { candidate: buildPayload(val), decision });
      onDone(decision);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }
  const hint = cand.checks && cand.checks.length
    ? <div className="sf-check-hint"><Ico name="alert" size={14} /><span>检查提示</span><HintTip tone="warn" text={cand.checks.join("；")} /></div>
    : null;
  return (
    <ModalShell
      title="审核候选题"
      onClose={onClose}
      foot={
        <>
          <div className="foot-left"><HintTip text="自动检查只核验字面，语义需人工核实" /></div>
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-danger-text" data-act="reject" disabled={!!busy} onClick={() => submit("rejected")}>拒绝</button>
          <button type="button" className="btn btn-primary" data-act="approve" disabled={!!busy} onClick={() => submit("approved")}>{busy === "approved" ? "正在保存…" : "通过"}</button>
        </>
      }
    >
      <div className="sf" data-sf-root>
        {error ? <div className="form-error-box" data-form-error><Ico name="alert" size={14} /><span>{error}</span></div> : null}
        <StudioFields
          value={val}
          onChange={update}
          clausesAvailable={clausesAvailable}
          questionLocked={locked}
          heroMeta={locked
            ? <><span className="sf-pill"><Ico name="inbox" size={12} />来自未解决问题</span><span className="sf-lock"><Ico name="lock" size={12} />问题原文保持不变</span></>
            : <span className="sf-lock"><Ico name="edit" size={12} />问题表述可直接修改</span>}
          hint={hint}
          missing={{ expected: showErr && !ok.okE, second: showErr && !ok.ok2 }}
        />
        <div className="sf-source">
          <div className="sf-label">依据原文</div>
          <SourceQuotes source={cand.source || []} />
        </div>
      </div>
    </ModalShell>
  );
}

function ViewModal({ cand, users, sources, onClose, onGoReview }: {
  cand: any;
  users: Record<string, string>;
  sources: any;
  onClose: () => void;
  onGoReview: (id: string) => void;
}) {
  const ca = cand.candidate;
  const userName = (id?: string | null) => id ? (users[id] || (id === "u-wangwu" ? "王五" : "演示用户")) : "";
  const source = cand.source || [];
  const sourceSummary = source.length
    ? "来源片段 " + source.map((s: any) => `${s.clause} ${formatLocator(s.locator)}`).join("、")
    : "无引用片段";
  const traces = ["生成于 " + fmtTime(cand.created_at)];
  if (cand.source_question) traces.push("来自问题「" + cand.source_question + "」");
  traces.push(sourceSummary);
  if (cand.status !== "pending") traces.push("审核于 " + (fmtTime(cand.reviewed_at) || "—") + " · " + (userName(cand.reviewed_by) || "管理员"));
  void sources;
  return (
    <ModalShell
      title="查看候选题"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" data-act="modal-close" onClick={onClose}>关闭</button>
          {cand.status === "pending" && (
            <button type="button" className="btn btn-primary" data-act="modal-goto-review" onClick={() => onGoReview(cand.id)}>
              <Ico name="edit" size={13} /><span>去审核</span>
            </button>
          )}
        </>
      }
    >
      <div className="sf" data-sv-root>
        {cand.checks && cand.checks.length ? (
          <div className="sf-check-hint"><Ico name="alert" size={14} /><span>检查提示</span><HintTip tone="warn" text={cand.checks.join("；")} /></div>
        ) : null}
        <div className="sf-hero">
          <div className="sf-hero-q">{ca.question}</div>
          <div className="sv-chips">
            <span className={"tag tag-" + (CAND_TONE[cand.status] || "blue")}><i className="tag-dot" />{CAND_STATUS[cand.status] || "待审核"}</span>
            <span className="tag tag-plain">{CATEGORIES[ca.category] || ""}</span>
            <span className="tag tag-blue">预期{BEHAVIORS[ca.expected_behavior] || ""}</span>
            {(ca.expected_clauses || []).map((cl: string) => <span className="chip chip-blue" key={cl}>{cl}</span>)}
            {(ca.expected_numbers || []).map((n: string) => <span className="chip" key={n}>数值 {n}</span>)}
          </div>
        </div>
        <div className="sv-rows">
          <div className="sv-row"><div className="sv-k">预期结果</div><div className="sv-v">{ca.expected_answer}</div></div>
          {ca.review_basis ? <div className="sv-row"><div className="sv-k">审核依据</div><div className="sv-v">{ca.review_basis}</div></div> : null}
          <div className="sv-row"><div className="sv-k">依据原文</div><div className="sv-v"><SourceQuotes source={source} /></div></div>
        </div>
        <div className="sv-trace">
          <span className="sv-trace-title"><Ico name="clock" size={12} /><span>溯源</span></span>
          {traces.map((t, i) => <span className="sv-trace-item" key={i}>{t}</span>)}
        </div>
      </div>
    </ModalShell>
  );
}

function ResolveModal({ issue, linkedCand, runs, sets, reports, setNameById, users, onClose, onDone }: {
  issue: any;
  linkedCand: any | null;
  runs: any[];
  sets: any[];
  reports: Record<string, any>;
  setNameById: Record<string, string>;
  users: Record<string, string>;
  onClose: () => void;
  onDone: () => void;
}) {
  const completed = runs.filter((r) => r.status === "completed");
  function setOf(runId: string) {
    return sets.find((s) => s.id === runs.find((r) => r.id === runId)?.set_id);
  }
  const eligible = completed.find((r) => {
    const rep = reports[r.id];
    if (!rep) return false;
    const row = (rep.rows || []).find((x: any) => x.id === issue.candidate_id);
    return !!row && row.question === issue.question && row.status === "needs_review"
      && !Object.values(row.checks || {}).some((v) => v === false)
      && rep.config?.version === issue.version;
  });
  const withCand = completed.find((r) => {
    const set = setOf(r.id);
    return set?.content?.questions?.some((q: any) => q.id === issue.candidate_id);
  });
  const initialRun = eligible || withCand || completed[0];
  const [kind, setKind] = useState<"regression" | "policy_changed">("regression");
  const [runId, setRunId] = useState(initialRun ? initialRun.id : "");
  const [note, setNote] = useState("");
  const [showErr, setShowErr] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  void linkedCand;
  void users;
  const completedOptions = completed.map((r) => {
    const set = setOf(r.id);
    const count = set?.content?.questions?.length;
    return {
      id: r.id,
      label: `${fmtTime(r.started_at)} · ${setNameById[r.set_id] || "回归集"}${count != null ? " · " + count + " 题" : ""}`
    };
  });
  const okRun = !!runId;
  const okNote = note.trim().length > 0;
  function touch() {
    setShowErr(false);
    setError("");
  }
  async function submit() {
    if (!okRun || !okNote) {
      setShowErr(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post(`/policy-issues/${issue.id}/resolve`, { kind, note: note.trim(), run_id: runId });
      onDone();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalShell
      title="记录处理结果"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary" data-act="submit" disabled={busy} onClick={submit}>{busy ? "正在保存…" : "保存处理结果"}</button>
        </>
      }
    >
      <div className="sf" data-sf-root>
        {error ? <div className="form-error-box" data-form-error><Ico name="alert" size={14} /><span>{error}</span></div> : null}
        <div className={"sf-prog" + (okRun && okNote ? " all-on" : "")} aria-hidden="true">
          <span className={"sf-prog-seg" + (okRun ? " on" : "") + (showErr && !okRun ? " pulse" : "")} />
          <span className={"sf-prog-seg" + (okNote ? " on" : "") + (showErr && !okNote ? " pulse" : "")} />
        </div>
        <div className="sf-hero">
          <div className="sf-hero-q">{issue.question}</div>
          <div className="sf-hero-meta">
            <span className="sf-pill"><Ico name="inbox" size={12} />来自未解决问题</span>
            <span className="sf-lock"><Ico name="lock" size={12} />问题原文保持不变</span>
          </div>
        </div>
        <div className="sf-field">
          <div className="sf-label">处理方式 <HintTip text={`制度已更新需要先发布比 ${issue.version} 更新的制度版本，并在新版本下完成回归评测。`} /></div>
          <div className="sf-seg" role="group" aria-label="处理方式">
            <button type="button" className={"sf-seg-btn" + (kind === "regression" ? " on" : "")} aria-pressed={kind === "regression"} onClick={() => { setKind("regression"); touch(); }}>回归评测已覆盖</button>
            <button type="button" className={"sf-seg-btn" + (kind === "policy_changed" ? " on" : "")} aria-pressed={kind === "policy_changed"} onClick={() => { setKind("policy_changed"); touch(); }}>制度已更新</button>
          </div>
        </div>
        <div className={"sf-field" + (okRun ? " filled" : "") + (showErr && !okRun ? " miss" : "")} data-sf-field="run">
          <div className="sf-label"><span className="sf-dot" /><span>评测运行</span></div>
          <select className="select" value={runId} onChange={(e) => { setRunId(e.target.value); touch(); }}>
            <option value="">请选择已完成的评测</option>
            {completedOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <div className="sf-err"><Ico name="alert" size={12} /><span>选择一次已完成的评测</span></div>
        </div>
        <div className={"sf-field" + (okNote ? " filled" : "") + (showErr && !okNote ? " miss" : "")} data-sf-field="note">
          <div className="sf-label"><span className="sf-dot" /><span>处理说明</span></div>
          <textarea className="sf-textarea" data-field="note" rows={3} placeholder="写明核实结论与处理依据" value={note} onChange={(e) => { setNote(e.target.value); touch(); }} />
          <div className="sf-err"><Ico name="alert" size={12} /><span>写明处理说明</span></div>
        </div>
      </div>
    </ModalShell>
  );
}

export default function Evaluation() {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sources, setSources] = useState<any>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [sets, setSets] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [issues, setIssues] = useState<any[]>([]);
  const [users, setUsers] = useState<Record<string, string>>({});
  const [stage, setStage] = useState<Stage>("issues");
  const [issueId, setIssueId] = useState<string | null>(null);
  const [clueOpen, setClueOpen] = useState<Record<string, boolean>>({});
  const [selectedChunks, setSelectedChunks] = useState<string[]>([]);
  const [sourceQuestion, setSourceQuestion] = useState("");
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<{ count: number } | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [selectedCands, setSelectedCands] = useState<Record<string, boolean>>({});
  const [expandedSets, setExpandedSets] = useState<Record<string, boolean>>({});
  const [runHistoryOpen, setRunHistoryOpen] = useState<Record<string, boolean>>({});
  const [viewRunId, setViewRunId] = useState<string | null>(null);
  const [reports, setReports] = useState<Record<string, any>>({});
  const reportsRef = useRef<Record<string, any>>({});
  const loadedOnceRef = useRef(false);
  const [reportLoadingId, setReportLoadingId] = useState<string | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const activeRunRef = useRef<string | null>(null);
  const [runBusy, setRunBusy] = useState(false);
  const [configOpen, setConfigOpen] = useState<Record<string, boolean>>({});
  const [openDetails, setOpenDetails] = useState<Record<string, boolean>>({});
  const [flashCandId, setFlashCandId] = useState<string | null>(null);
  const [flashTick, setFlashTick] = useState(0);
  const [viewCandId, setViewCandId] = useState<string | null>(null);
  const [reviewCandId, setReviewCandId] = useState<string | null>(null);
  const [createIssueId, setCreateIssueId] = useState<string | null>(null);
  const [resolveIssueId, setResolveIssueId] = useState<string | null>(null);
  const [deleteIssueId, setDeleteIssueId] = useState<string | null>(null);
  const [deleteSetId, setDeleteSetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingSetId, setDownloadingSetId] = useState<string | null>(null);
  void reportLoadingId;

  const clausesAvailable = useMemo(() => uniqueClauses(sources?.chunks || []), [sources]);
  const setNameById = useMemo(() => {
    const map: Record<string, string> = {};
    sets.forEach((s) => {
      if (typeof s.set_no === "number" && s.set_no > 0) {
        map[s.id] = "回归集 #" + pad2(s.set_no);
      }
    });
    const ordered = [...sets].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    ordered.forEach((s, idx) => {
      if (!map[s.id]) map[s.id] = "回归集 #" + pad2(idx + 1);
    });
    return map;
  }, [sets]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { pending: 0, approved: 0, rejected: 0 };
    candidates.forEach((x) => { if (c[x.status as Filter] !== undefined) c[x.status as Filter]++; });
    return c;
  }, [candidates]);
  const selectedIds = useMemo(
    () => Object.keys(selectedCands).filter((id) => candidates.find((c) => c.id === id)?.status === "approved"),
    [selectedCands, candidates]
  );
  const anyRunning = !!activeRunId || runs.some((r) => r.status === "running") || Object.values(reports).some((r: any) => r.status === "running");
  const runGroups = useMemo(() => {
    const groups: { setId: string; runs: any[] }[] = [];
    const idx: Record<string, number> = {};
    runs.forEach((r) => {
      if (idx[r.set_id] === undefined) {
        idx[r.set_id] = groups.length;
        groups.push({ setId: r.set_id, runs: [] });
      }
      groups[idx[r.set_id]].runs.push(r);
    });
    return groups;
  }, [runs]);
  const curIssue = issues.find((i) => i.id === issueId) || issues[0] || null;
  const curLinked = curIssue?.candidate_id ? candidates.find((c) => c.id === curIssue.candidate_id) || null : null;

  function userName(id?: string | null) {
    if (!id) return "";
    return users[id] || (id === "u-wangwu" ? "王五" : "演示用户");
  }
  function markActive(id: string | null) {
    activeRunRef.current = id;
    setActiveRunId(id);
  }
  function cacheReport(rep: any) {
    reportsRef.current[rep.id] = rep;
    setReports((prev) => ({ ...prev, [rep.id]: rep }));
    return rep;
  }
  async function loadReport(runId: string, force = false) {
    if (!force && reportsRef.current[runId]) return reportsRef.current[runId];
    setReportLoadingId(runId);
    try {
      const rep = await api.get("/evaluation/runs/" + runId);
      return cacheReport(rep);
    } finally {
      setReportLoadingId((prev) => (prev === runId ? null : prev));
    }
  }
  async function refresh(showError = true) {
    try {
      const [s, c, t, r, i, u] = await Promise.all([
        api.get("/evaluation/sources"),
        api.get("/evaluation/candidates"),
        api.get("/evaluation/sets"),
        api.get("/evaluation/runs"),
        api.get("/policy-issues"),
        api.get("/users").catch(() => null)
      ]);
      const rawSets = t.sets || [];
      const detailed = await Promise.all(rawSets.map(async (set: any) => {
        try {
          const d = await api.get("/evaluation/sets/" + set.id);
          return { ...set, content: d.content };
        } catch {
          return { ...set, content: null };
        }
      }));
      setSources(s);
      setCandidates(c.candidates || []);
      setSets(detailed);
      setRuns(r.runs || []);
      setIssues(i.issues || []);
      if (u?.users) {
        const map: Record<string, string> = {};
        u.users.forEach((x: any) => { map[x.id] = x.name; });
        setUsers(map);
      }
      const issueList = i.issues || [];
      setIssueId((prev) => (prev && issueList.some((x: any) => x.id === prev) ? prev : (issueList.find((x: any) => x.status === "open")?.id || issueList[0]?.id || null)));
      const runList = r.runs || [];
      setViewRunId((prev) => (prev && runList.some((x: any) => x.id === prev) ? prev : (runList[0]?.id || null)));
      loadedOnceRef.current = true;
      setLoadError("");
    } catch (e) {
      if (showError) message.error(errorText(e));
      if (!loadedOnceRef.current) setLoadError(errorText(e));
    } finally {
      setLoading(false);
    }
  }
  function copyText(text?: string | null, label?: string) {
    if (!text) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => message.success("已复制" + (label || "")),
        () => message.warning("复制失败，请手动选择")
      );
    } else {
      message.warning("当前环境不支持自动复制");
    }
  }
  function jumpToCandidate(id: string) {
    const c = candidates.find((x) => x.id === id);
    if (!c) return;
    setNotice(null);
    setStage("review");
    setFilter(c.status as Filter);
    setFlashCandId(id);
    setFlashTick((t) => t + 1);
  }
  function hasResolvableRun(issue: any, cand: any) {
    if (!issue || !cand) return false;
    const setIds = new Set(sets.filter((s) => s.content?.questions?.some((q: any) => q.id === cand.id)).map((s) => s.id));
    return runs.some((r) => {
      if (r.status !== "completed" || !setIds.has(r.set_id)) return false;
      const rep = reports[r.id];
      if (!rep) return false;
      const row = (rep.rows || []).find((x: any) => x.id === cand.id);
      return !!row && row.question === issue.question && row.status === "needs_review"
        && !Object.values(row.checks || {}).some((v) => v === false)
        && rep.config?.version === issue.version;
    });
  }
  async function generate() {
    if (!selectedChunks.length) {
      message.warning("请先选择制度片段");
      return;
    }
    setGenerating(true);
    try {
      const res = await api.post("/evaluation/generate", { chunk_ids: selectedChunks, user_question: sourceQuestion, count: 4 });
      const added = res?.candidates?.length || 0;
      setSelectedChunks([]);
      setSourceQuestion("");
      setNotice({ count: added });
      await refresh(false);
      message.success("已生成 " + added + " 道候选题");
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setGenerating(false);
    }
  }
  async function startRun(setId: string) {
    if (anyRunning) {
      message.warning("已有评测正在进行，请稍候");
      return;
    }
    setRunBusy(true);
    try {
      const run = await api.post("/evaluation/runs", { set_id: setId });
      markActive(run.id);
      setViewRunId(run.id);
      setStage("runs");
      setNotice(null);
      let finishedFast = false;
      try {
        const rep = await loadReport(run.id, true);
        if (rep && rep.status !== "running") {
          markActive(null);
          finishedFast = true;
        }
      } catch { /* polling will retry */ }
      await refresh(false);
      if (finishedFast) message.success("评测已完成，可查看逐题结果");
      else message.info("已开始运行评测");
    } catch (e) {
      message.error(errMsg(e));
      await refresh(false);
    } finally {
      setRunBusy(false);
    }
  }
  async function saveAndRun() {
    if (anyRunning) {
      message.warning("已有评测正在进行，请稍候");
      return;
    }
    if (!selectedIds.length) return;
    setRunBusy(true);
    let created: any = null;
    try {
      created = await api.post("/evaluation/sets", { ids: selectedIds });
    } catch (e) {
      message.error(errMsg(e));
      setRunBusy(false);
      return;
    }
    setSelectedCands({});
    try {
      const run = await api.post("/evaluation/runs", { set_id: created.id });
      markActive(run.id);
      setViewRunId(run.id);
      setStage("runs");
      setNotice(null);
      let finishedFast = false;
      try {
        const rep = await loadReport(run.id, true);
        if (rep && rep.status !== "running") {
          markActive(null);
          finishedFast = true;
        }
      } catch { /* polling will retry */ }
      await refresh(false);
      if (finishedFast) message.success("已保存回归集，评测已完成");
      else message.success("已保存回归集并开始评测");
    } catch (e) {
      message.error("已保存回归集，但开始评测失败：" + errMsg(e));
      setStage("sets");
      await refresh(false);
    } finally {
      setRunBusy(false);
    }
  }
  function selectRun(id: string) {
    setViewRunId(id);
    if (!reportsRef.current[id]) void loadReport(id).catch((e) => message.error(errorText(e)));
  }
  function jumpToResult(runId: string, idx: number) {
    const el = document.querySelector(`.ev-scope .result-card[data-run="${runId}"][data-idx="${idx}"]`);
    if (!el) return;
    el.classList.add("flash");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => el.classList.remove("flash"), 1650);
  }
  async function downloadSet(s: any) {
    if (downloadingSetId) return;
    setDownloadingSetId(s.id);
    try {
      const d = await api.get("/evaluation/sets/" + s.id);
      const blob = new Blob([JSON.stringify(d.content, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const name = setNameById[s.id] || "回归集";
      a.download = "eval-regression-" + name.replace(/^回归集 #/, "") + ".json";
      a.click();
      URL.revokeObjectURL(url);
      message.success("已开始下载 " + name + " 的题目文件");
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setDownloadingSetId(null);
    }
  }

  async function deleteIssueNow(id: string) {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.del("/policy-issues/" + id);
      setDeleteIssueId(null);
      await refresh(false);
      message.success("已删除该未解决问题");
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setDeleting(false);
    }
  }
  async function deleteSetNow(s: any) {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await api.del("/evaluation/sets/" + s.id);
      const label = setNameById[s.id] || "回归集";
      setDeleteSetId(null);
      setExpandedSets((prev) => {
        const next = { ...prev };
        delete next[s.id];
        return next;
      });
      await refresh(false);
      const removed = Number(res?.runs_deleted || 0);
      message.success("已删除" + label + (removed ? "，同时删除 " + removed + " 条评测记录" : ""));
    } catch (e) {
      message.error(errMsg(e));
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (!flashCandId) return;
    const row = document.querySelector(`.ev-scope .cand-row[data-cand-id="${flashCandId}"]`);
    if (row) row.scrollIntoView({ behavior: "smooth", block: "center" });
    const timer = window.setTimeout(() => setFlashCandId(null), 3300);
    return () => window.clearTimeout(timer);
  }, [flashCandId, flashTick, stage, filter]);
  useEffect(() => {
    const needed = new Set<string>();
    issues.forEach((i) => {
      if (i.status !== "open" || !i.candidate_id) return;
      const cand = candidates.find((c) => c.id === i.candidate_id);
      if (!cand || cand.status !== "approved") return;
      const setIds = new Set(sets.filter((s) => s.content?.questions?.some((q: any) => q.id === cand.id)).map((s) => s.id));
      runs.forEach((r) => {
        if (r.status === "completed" && setIds.has(r.set_id) && !reportsRef.current[r.id]) needed.add(r.id);
      });
    });
    needed.forEach((id) => { void loadReport(id).catch(() => undefined); });
  }, [issues, candidates, sets, runs]);
  useEffect(() => {
    if (stage !== "runs" || !viewRunId) return;
    if (reportsRef.current[viewRunId]) return;
    void loadReport(viewRunId).catch((e) => message.error(errorText(e)));
  }, [stage, viewRunId]);
  useEffect(() => {
    if (stage !== "runs" || !viewRunId) return;
    if (activeRunRef.current !== viewRunId) return;
    const rep = reports[viewRunId];
    if (rep && rep.status !== "running") {
      markActive(null);
      void refresh(false);
    }
  }, [stage, viewRunId, reports]);
  useEffect(() => {
    if (stage !== "runs" || !viewRunId) return;
    const rep = reports[viewRunId];
    if (!rep || rep.status !== "running") return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      try {
        const data = await api.get("/evaluation/runs/" + viewRunId);
        if (stopped) return;
        cacheReport(data);
        if (data.status !== "running") {
          window.clearInterval(timer);
          if (activeRunRef.current === viewRunId) {
            markActive(null);
            message.success("评测已完成，可查看逐题结果");
          }
          void refresh(false);
        }
      } catch (e) {
        if (!stopped) {
          message.error(errorText(e));
          window.clearInterval(timer);
        }
      }
    }, 1500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [stage, viewRunId, viewRunId ? reports[viewRunId]?.status : undefined]);

  function emptyBox(text: string) {
    return <div className="empty-box"><Ico name="inbox" size={22} /><span>{text}</span></div>;
  }
  function noticeBar() {
    if (!notice) return null;
    return (
      <div className="notice-bar info">
        <Ico name="sparkles" size={15} />
        <span>已生成 {notice.count} 道候选题，已送入「审核候选题」等待人工审核。</span>
        <span className="notice-spacer" />
        <button type="button" className="btn btn-sm btn-soft" data-act="go-review" onClick={() => { setNotice(null); setFilter("pending"); setStage("review"); }}>去审核</button>
        <button type="button" className="text-btn" aria-label="关闭提示" onClick={() => setNotice(null)}><Ico name="x" size={13} /></button>
      </div>
    );
  }
  function flowNode(key: Stage, icon: string, title: string, sub: string, active: boolean) {
    return (
      <button type="button" className={"flow-node" + (active ? " active" : "")} aria-pressed={active} onClick={() => setStage(key)}>
        <span className="flow-node-ico"><Ico name={icon} size={17} /></span>
        <span className="flow-node-main">
          <span className="flow-node-title">{title}</span>
          <span className="flow-node-sub">{sub}</span>
        </span>
      </button>
    );
  }
  function flowCard() {
    const openCount = issues.filter((i) => i.status === "open").length;
    const runningNow = runs.filter((r) => r.status === "running").length;
    const runsSub = runs.length + " 次评测" + (runningNow ? " · " + runningNow + " 次运行中" : "");
    return (
      <div className="card flow-card">
        <div className="flow-scroll">
          <div className="flow-map">
            <div className="flow-sources">
              {flowNode("issues", "inbox", "未解决问题", openCount + " 个待处理 · " + (issues.length - openCount) + " 个已处理", stage === "issues")}
              {flowNode("sources", "layers", "选择制度片段", "制度 " + (sources?.version || "—") + " · " + (sources?.chunks?.length || 0) + " 个原文片段", stage === "sources")}
            </div>
            <div className="flow-merge-wrap" aria-hidden="true">
              <svg viewBox="0 0 46 120" width="46" height="120" fill="none">
                <path d="M4 24 C 28 24, 20 60, 40 60" stroke="#91caff" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />
                <path d="M4 96 C 28 96, 20 60, 40 60" stroke="#91caff" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />
                <path d="M34 55 L41 60 L34 65" stroke="#69b1ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            {flowNode("review", "listChecks", "审核候选题", counts.pending + " 待审核 · " + counts.approved + " 已通过", stage === "review")}
            <div className="flow-link" aria-hidden="true"><span className="flow-link-label">通过后<br />组成题集</span><span className="flow-link-line"><Ico name="arrowRight" size={13} /></span></div>
            {flowNode("sets", "archive", "已保存的回归集", sets.length + " 个回归集", stage === "sets")}
            <div className="flow-link" aria-hidden="true"><span className="flow-link-label">运行<br />回归评测</span><span className="flow-link-line"><Ico name="arrowRight" size={13} /></span></div>
            {flowNode("runs", "history", "评测记录", runsSub, stage === "runs")}
          </div>
        </div>
        <button type="button" className="flow-loop" aria-label="回到未解决问题" onClick={() => setStage("issues")}>
          <Ico name="loop" size={15} />
          <span>评测中的自动检查通过后，可回到「未解决问题」记录处理并结案</span>
          <span className="flow-loop-go"><Ico name="arrowLeft" size={13} /></span>
        </button>
      </div>
    );
  }
  function evidenceChips(list: any[], tone?: "drop") {
    return list.map((c, idx) => (
      <span key={idx} className={"ev-chip" + (tone === "drop" ? " drop" : "")}>
        {c.rank ? <span className="ev-rank">{c.rank}</span> : <span className={"ev-dot" + (tone === "drop" ? " red" : "")} />}
        <b>{c.clause}</b>
        <span className={tone === "drop" ? "" : "muted"}>{formatLocator(c.locator)}</span>
      </span>
    ));
  }
  function renderIssues() {
    if (!issues.length) return emptyBox("暂时没有待处理的问题");
    const issue = curIssue;
    if (!issue) return null;
    const evidence = issue.evidence || {};
    const retrieved = evidence.retrieved || [];
    const cited = evidence.cited || [];
    const supplements = evidence.supplements || [];
    const dropped = (evidence.dropped_citation_ids || [])
      .map((id: string) => (sources?.chunks || []).find((ch: any) => ch.id === id))
      .filter(Boolean)
      .map((ch: any) => ({ clause: ch.clause, locator: ch.locator }));
    const downgraded = !!evidence.downgraded;
    const open = !!clueOpen[issue.id];
    const linked = curLinked;
    const r = REASONS[issue.reason] || REASONS.unanswerable;
    const clueCount = retrieved.length + cited.length + supplements.length + dropped.length + (downgraded && !dropped.length ? 1 : 0);
    let action: ReactNode = null;
    if (issue.status === "open") {
      if (!linked) {
        action = <button type="button" className="btn btn-primary" data-act="issue-candidate" onClick={() => setCreateIssueId(issue.id)}><Ico name="edit" size={14} /><span>创建候选题</span></button>;
      } else if (linked.status === "pending") {
        action = <button type="button" className="btn btn-primary" data-act="cand-jump" onClick={() => jumpToCandidate(linked.id)}><Ico name="edit" size={14} /><span>去审核</span></button>;
      } else if (linked.status === "rejected") {
        action = <button type="button" className="btn btn-primary" data-act="issue-candidate" onClick={() => setCreateIssueId(issue.id)}><Ico name="edit" size={14} /><span>重新创建候选题</span></button>;
      } else {
        const ready = hasResolvableRun(issue, linked);
        action = (
          <>
            <button type="button" className="btn btn-primary" data-act="issue-resolve" disabled={!ready} onClick={() => setResolveIssueId(issue.id)}><Ico name="checkCircle" size={14} /><span>记录处理</span></button>
            {!ready && <HintTip text="候选题完成回归评测后可记录处理" />}
          </>
        );
      }
    }
    const res = issue.resolution;
    const resRun = res?.run_id ? runs.find((x) => x.id === res.run_id) : null;
    const resMeta = res
      ? [resRun ? setNameById[resRun.set_id] : "", resRun ? fmtTime(resRun.started_at) : "", issue.resolved_by ? `${userName(issue.resolved_by)} 于 ${fmtTime(issue.resolved_at)} 记录` : fmtTime(issue.resolved_at)].filter(Boolean).join(" · ")
      : "";
    return (
      <div className="issue-layout">
        <div className="issue-list">
          {issues.map((i) => {
            const rr = REASONS[i.reason] || REASONS.unanswerable;
            return (
              <button key={i.id} type="button" className={"issue-row" + (i.id === issue.id ? " selected" : "")} aria-pressed={i.id === issue.id} onClick={() => setIssueId(i.id)}>
                <span className="issue-row-q">{i.question}</span>
                <span className="issue-row-meta">
                  <span className={"tag tag-" + rr.tone + " tag-tiny"}><i className="tag-dot" />{rr.short}</span>
                  {i.status === "resolved" && <span className="tag tag-green tag-tiny">已处理</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="issue-detail">
          <div className="detail-head">
            <h3 className="detail-q">{issue.question}</h3>
            <button type="button" className="btn btn-sm btn-danger-text issue-delete" data-act="issue-delete" onClick={() => setDeleteIssueId(issue.id)}><Ico name="trash" size={13} /><span>删除</span></button>
          </div>
          <div className="detail-reason"><span className={"tag tag-" + r.tone}><i className="tag-dot" />{r.label}</span><HintTip text={r.desc} /></div>
          {clueCount > 0 && (
            <>
              <button type="button" className={"clue-toggle" + (open ? " open" : "")} aria-expanded={open} onClick={() => setClueOpen((p) => ({ ...p, [issue.id]: !p[issue.id] }))}>
                <Ico name="search" size={14} /><span>检索线索</span>
                <span className="clue-count">{clueCount} 个片段</span>
                <span className="clue-chev"><Ico name="chevronDown" size={13} /></span>
              </button>
              {open && (
                <div className="clue-panel">
                  <div className="clue-group">
                    <div className="clue-group-title">检索命中的片段</div>
                    {retrieved.length ? <div className="ev-list">{evidenceChips(retrieved)}</div> : <div className="clue-none">没有检索到相关制度片段</div>}
                  </div>
                  {cited.length > 0 && <div className="clue-group"><div className="clue-group-title">回答引用的片段</div><div className="ev-list">{evidenceChips(cited)}</div></div>}
                  {supplements.length > 0 && <div className="clue-group"><div className="clue-group-title">补充依据</div><div className="ev-list">{evidenceChips(supplements)}</div></div>}
                  {(dropped.length > 0 || downgraded) && (
                    <div className="clue-group">
                      <div className="clue-group-title">被降级的引用</div>
                      {dropped.length ? <div className="ev-list">{evidenceChips(dropped, "drop")}</div> : <div className="clue-none">引用未通过核对，已按无依据处理</div>}
                    </div>
                  )}
                  <div className="clue-trace">提问于 {fmtTime(issue.created_at)} · 提问人 {userName(issue.actor_id)} · 制度 {issue.version}</div>
                </div>
              )}
            </>
          )}
          {linked && (
            <div className="linked-card">
              <span className="linked-label"><Ico name="listChecks" size={14} /><span>关联候选题</span></span>
              <span className={"tag tag-" + (CAND_TONE[linked.status] || "blue")}><i className="tag-dot" />{CAND_STATUS[linked.status] || "待审核"}</span>
              {linked.status !== "pending" && <button type="button" className="text-btn" data-act="cand-view" onClick={() => setViewCandId(linked.id)}>查看</button>}
            </div>
          )}
          {issue.status === "resolved" && res && (
            <div className="resolution-box">
              <div className="res-title"><Ico name="checkCircle" size={15} /><span>处理结果 · {res.kind === "policy_changed" ? "制度已更新" : "回归评测已覆盖"}</span></div>
              <div>{res.note}</div>
              <div className="res-meta">{resMeta}</div>
            </div>
          )}
          {issue.status === "open" && <div className="detail-actions">{action}</div>}
        </div>
      </div>
    );
  }
  function renderSources() {
    const atLimit = selectedChunks.length >= 5;
    const chunks = sources?.chunks || [];
    const sideChips = selectedChunks.length
      ? selectedChunks.map((id) => {
          const ch = chunks.find((c: any) => c.id === id);
          if (!ch) return null;
          return (
            <span className="tag-chip" key={id}>
              <span>{ch.clause} · {formatLocator(ch.locator)}</span>
              <button type="button" aria-label={"移除 " + ch.clause + " " + formatLocator(ch.locator)} disabled={generating} onClick={() => setSelectedChunks((prev) => prev.filter((x) => x !== id))}>
                <Ico name="x" size={11} />
              </button>
            </span>
          );
        })
      : <span className="muted" style={{ fontSize: 12.5 }}>从左侧点选 1–5 个制度片段</span>;
    return (
      <div className="sources-layout">
        <div className="chunk-list">
          {chunks.map((ch: any) => {
            const on = selectedChunks.includes(ch.id);
            const blocked = !on && atLimit;
            return (
              <button
                key={ch.id}
                type="button"
                className={"chunk-card" + (on ? " selected" : "") + (blocked ? " disabled" : "")}
                aria-pressed={on}
                onClick={() => {
                  if (generating) return;
                  if (on) setSelectedChunks((prev) => prev.filter((x) => x !== ch.id));
                  else if (atLimit) message.warning("最多选择 5 个制度片段");
                  else setSelectedChunks((prev) => [...prev, ch.id]);
                }}
              >
                <span className={"cbx" + (on ? " on" : "") + (blocked ? " disabled" : "")}><Ico name="check" size={12} /></span>
                <span className="chunk-main">
                  <span className="chunk-top"><span className="chip chip-blue">{ch.clause}</span><span className="chip">{formatLocator(ch.locator)}</span></span>
                  <span className="chunk-quote">{ch.quote}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="source-side">
          <div className="side-title">
            <span><Ico name="sparkles" size={15} /> 出题设置</span>
            <span className={"count-pill " + (selectedChunks.length ? "blue" : "gray")}>{selectedChunks.length} / 5</span>
          </div>
          <div className="side-selected">{sideChips}</div>
          <div className="field">
            <div className="field-label">参考业务问题 <small>选填</small></div>
            <textarea className="textarea" data-role="source-question" maxLength={500} placeholder="用户实际是怎么问的？例如：去上海出差住宿能报多少？" value={sourceQuestion} onChange={(e) => setSourceQuestion(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary side-generate" data-act="source-generate" disabled={!selectedChunks.length || generating} onClick={generate}>
            {generating ? <><span className="spin white" /><span>正在生成候选题…</span></> : <><Ico name="sparkles" size={14} /><span>生成候选题</span></>}
          </button>
        </div>
      </div>
    );
  }
  function renderReview() {
    const list = candidates.filter((c) => c.status === filter);
    const approved = filter === "approved";
    return (
      <>
        {approved && (
          <div className="bulk-bar">
            <span className="bulk-info">已勾选 <b>{selectedIds.length}</b> 题</span>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn btn-primary" data-act="save-run" disabled={!selectedIds.length || anyRunning || runBusy} title={anyRunning ? "已有评测正在进行" : undefined} onClick={saveAndRun}>
              {runBusy ? <span className="spin white" /> : <Ico name="play" size={12} />}
              <span>保存并运行评测</span>
            </button>
          </div>
        )}
        {list.length ? (
          <div className="cand-list">
            {list.map((c) => {
              const ca = c.candidate;
              const isApproved = c.status === "approved";
              const checked = isApproved && !!selectedCands[c.id];
              const isPending = c.status === "pending";
              return (
                <div key={c.id} className={"cand-row" + (checked ? " selected" : "") + (flashCandId === c.id ? " flash" : "")} data-cand-id={c.id}>
                  {isApproved && (
                    <button type="button" className={"cbx" + (checked ? " on" : "")} role="checkbox" aria-checked={checked} aria-label={"选择保存：" + ca.question} onClick={() => setSelectedCands((p) => ({ ...p, [c.id]: !p[c.id] }))}>
                      <Ico name="check" size={12} />
                    </button>
                  )}
                  <div className="cand-main">
                    <div className="cand-q">{ca.question}</div>
                    <div className="cand-tags">
                      <span className="tag tag-plain">{CATEGORIES[ca.category] || ""}</span>
                      <span className="tag tag-blue">预期{BEHAVIORS[ca.expected_behavior] || ""}</span>
                      {(ca.expected_clauses || []).map((cl: string) => <span className="chip chip-blue" key={cl}>{cl}</span>)}
                      {(ca.expected_numbers || []).map((n: string) => <span className="chip" key={n}>数值 {n}</span>)}
                    </div>
                    {c.checks && c.checks.length > 0 && (
                      <div className="cand-check"><Ico name="alert" size={13} /><span>检查提示</span><HintTip tone="warn" text={c.checks.join("；")} /></div>
                    )}
                  </div>
                  <div className="cand-side">
                    <button type="button" className="btn btn-sm" data-act="cand-view" onClick={() => setViewCandId(c.id)}><Ico name="eye" size={13} /><span>查看</span></button>
                    {isPending && <button type="button" className="btn btn-sm btn-soft" data-act="review-open" onClick={() => setReviewCandId(c.id)}><Ico name="edit" size={13} /><span>审核</span></button>}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          emptyBox(filter === "pending" ? "没有待审核的候选题" : (filter === "approved" ? "还没有已通过的候选题" : "还没有被拒绝的候选题"))
        )}
      </>
    );
  }

  function renderSets() {
    if (!sets.length) return emptyBox("还没有保存过回归集");
    return (
      <div className="set-list">
        {sets.map((s) => {
          const expanded = !!expandedSets[s.id];
          const qs = s.content?.questions || [];
          const count = s.content ? qs.length : null;
          const running = runs.some((r) => r.set_id === s.id && r.status === "running");
          return (
            <div className="set-card" key={s.id} data-set-id={s.id}>
              <div className="set-row">
                <div className="set-main">
                  <div className="set-name">
                    <Ico name="archive" size={15} />
                    <span>{setNameById[s.id]}</span>
                    <span className="count-pill blue">{count != null ? count + " 题" : "—"}</span>
                  </div>
                </div>
                <div className="set-actions">
                  <button type="button" className="btn btn-sm btn-ghost" data-act="set-expand" aria-expanded={expanded} onClick={() => setExpandedSets((p) => ({ ...p, [s.id]: !p[s.id] }))}>
                    <Ico name="listChecks" size={13} /><span>包含题目</span><Ico name={expanded ? "chevronDown" : "chevronRight"} size={12} />
                  </button>
                  <button type="button" className="btn btn-sm" data-act="download-set" disabled={downloadingSetId === s.id} onClick={() => downloadSet(s)}>
                    <Ico name="download" size={13} /><span>下载</span>
                  </button>
                  <button type="button" className="btn btn-sm btn-primary" data-act="set-run" disabled={anyRunning || runBusy} title={anyRunning ? "已有评测正在进行" : undefined} onClick={() => startRun(s.id)}>
                    {running ? <><span className="spin white" /><span>运行中…</span></> : <><Ico name="play" size={12} /><span>运行评测</span></>}
                  </button>
                  <button type="button" className="btn btn-sm btn-danger-text" data-act="set-delete" disabled={running} title={running ? "该回归集正在评测中" : "删除回归集及评测记录"} onClick={() => setDeleteSetId(s.id)}>
                    <Ico name="trash" size={13} /><span>删除</span>
                  </button>
                </div>
              </div>
              {expanded && (
                <div className="set-questions">
                  <HintTip className="sq-tip" text="点击题目，可跳转到「审核候选题」中对应位置" />
                  {qs.map((q: any) => (
                    <button key={q.id} type="button" className="sq-link" data-id={q.id} title="点击跳转到该题目" onClick={() => jumpToCandidate(q.id)}>
                      <span>{q.candidate?.question}</span><Ico name="chevronRight" size={13} />
                    </button>
                  ))}
                  {!s.content && <div className="clue-none">题集内容暂未读取，可点击「下载」重试。</div>}
                  <div className="set-foot">
                    <span>{fmtTime(s.created_at)} · {userName(s.created_by)} 保存 · 制度 {s.version}</span>
                    <span>校验码 {shortHash(s.sha256)} <button type="button" className="text-btn" onClick={() => copyText(s.sha256, "校验码")}><Ico name="copy" size={12} />复制</button></span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }
  function renderRuns() {
    if (!runs.length) return emptyBox("还没有评测记录");
    const curRep = viewRunId ? reports[viewRunId] : null;
    return (
      <div className="runs-layout">
        <div className="run-list">
          {runGroups.map((g) => {
            const latest = g.runs[0];
            const older = g.runs.slice(1);
            const open = !!runHistoryOpen[g.setId];
            const set = sets.find((s) => s.id === g.setId);
            const count = set?.content?.questions?.length;
            function rowNode(r: any, subitem: boolean) {
              const tag = r.status === "running"
                ? <span className="tag tag-blue tag-tiny"><span className="pulse" style={{ width: 5, height: 5 }} />运行中</span>
                : (r.status !== "completed" ? <span className="tag tag-gray tag-tiny">{RUN_STATUS[r.status] || "已结束"}</span> : null);
              if (subitem) {
                return (
                  <button key={r.id} type="button" className={"run-row run-row-subitem" + (r.id === viewRunId ? " selected" : "")} aria-pressed={r.id === viewRunId} onClick={() => selectRun(r.id)}>
                    <span className="run-row-top"><span>{fmtTime(r.started_at)}</span>{tag}</span>
                    <span className="run-row-sub">{count != null ? count + " 题" : "—"}</span>
                  </button>
                );
              }
              return (
                <button key={r.id} type="button" className={"run-row" + (r.id === viewRunId ? " selected" : "")} aria-pressed={r.id === viewRunId} onClick={() => selectRun(r.id)}>
                  <span className="run-row-top"><span>{setNameById[g.setId] || "回归集"}</span>{tag}</span>
                  <span className="run-row-sub">{fmtTime(r.started_at)}{count != null ? " · " + count + " 题" : ""}</span>
                </button>
              );
            }
            return (
              <div className="run-group" key={g.setId} data-set-id={g.setId}>
                {rowNode(latest, false)}
                {older.length > 0 && (
                  <>
                    <button type="button" className="run-history-btn" data-id={g.setId} aria-expanded={open} onClick={() => setRunHistoryOpen((p) => ({ ...p, [g.setId]: !p[g.setId] }))}>
                      <Ico name={open ? "chevronDown" : "chevronRight"} size={12} /><span>历史 {older.length} 次</span>
                    </button>
                    {open && older.map((r) => rowNode(r, true))}
                  </>
                )}
              </div>
            );
          })}
        </div>
        {viewRunId && (
          <div className="run-report-host">
            {curRep ? renderReport(curRep) : <div className="waiting-box"><span className="spin" /><span>正在读取评测结果…</span></div>}
          </div>
        )}
      </div>
    );
  }
  function renderReport(report: any) {
    const rows: any[] = report.rows || [];
    const running = report.status === "running";
    const cfgOpen = !!configOpen[report.id];
    const cfg = report.config || {};
    const setName = setNameById[report.set_id] || "回归集";
    const reviewed = rows.filter((r) => r.status === "needs_review");
    const modeLabel = cfg.llm_mode === "real" ? "真实模式" : cfg.llm_mode === "fake" ? "替身模式" : (cfg.llm_mode || "—");
    const retrievalLabel = [
      cfg.retrieval_mode === "hybrid" ? "混合检索（关键词 + 语义）" : cfg.retrieval_mode === "vector" ? "语义检索" : cfg.retrieval_mode === "fallback" ? "基础检索" : (cfg.retrieval_mode || ""),
      cfg.rewrite_model ? "多路改写" : "",
      cfg.rerank_model ? "重排" : ""
    ].filter(Boolean).join(" · ") || "—";
    const sub = [fmtTime(report.started_at), rows.length + " 题", running ? "进行中" : "用时 " + fmtDuration(report.started_at, report.ended_at, report.status)].join(" · ");
    let verdict: ReactNode;
    if (running) {
      verdict = (
        <div className="ms-verdict running">
          <span className="spin" />
          <div className="ms-verdict-main"><b>正在逐题评测</b><span>已完成 {reviewed.length} / {rows.length} 题</span></div>
        </div>
      );
    } else {
      const failedRows: any[] = [];
      const labels: string[] = [];
      reviewed.forEach((row) => {
        const ck = rowChecks(row);
        if (ck.failed.length) {
          failedRows.push(row);
          ck.failed.forEach((k) => {
            const label = CHECK_LABELS[k];
            if (!labels.includes(label)) labels.push(label);
          });
        }
      });
      const errorCount = rows.filter((r) => r.status === "error").length;
      if (errorCount && !labels.includes("调用失败")) labels.push("调用失败");
      const badCount = failedRows.length + errorCount;
      const passed = reviewed.length - failedRows.length;
      const total = reviewed.length;
      const note = <span className="ms-verdict-tip"><HintTip text="自动检查只核验字面，语义仍需要人工核实" /></span>;
      verdict = badCount === 0 ? (
        <div className="ms-verdict ok">
          <Ring passed={passed} total={total} bad={false} />
          <div className="ms-verdict-main"><b>自动检查全部通过</b><span>共 {total} 题</span></div>
          {note}
        </div>
      ) : (
        <div className="ms-verdict bad">
          <Ring passed={passed} total={total} bad />
          <div className="ms-verdict-main"><b>{badCount} 题未通过自动检查</b><span>未通过项：{labels.join("、")}</span></div>
          {note}
        </div>
      );
    }
    const vizRows = rows.map((row, idx) => ({ row, idx })).filter((x) => x.row.status === "needs_review");
    const totalLat = vizRows.reduce((sum, x) => sum + (Number(x.row.latency_ms) || 0), 0);
    return (
      <div className="report ms-report">
        <div className="report-top">
          <div>
            <div className="report-title">{setName} · 评测结果</div>
            <div className="report-sub">{sub}</div>
          </div>
          <div className="ms-report-tools">
            {report.status === "running" ? (
              <span className="tag tag-blue tag-tiny"><span className="pulse" style={{ width: 5, height: 5 }} />运行中</span>
            ) : report.status !== "completed" ? (
              <span className="tag tag-gray tag-tiny">{RUN_STATUS[report.status] || "已结束"}</span>
            ) : null}
            <button type="button" className="text-btn" aria-expanded={cfgOpen} onClick={() => setConfigOpen((p) => ({ ...p, [report.id]: !p[report.id] }))}>
              <Ico name="sliders" size={13} /><span>运行配置</span>
              <span className="cfg-chev" style={{ display: "inline-flex", transition: "transform .16s", transform: cfgOpen ? "rotate(180deg)" : undefined }}><Ico name="chevronDown" size={12} /></span>
            </button>
          </div>
        </div>
        <div className={"report-config" + (cfgOpen ? " open" : "")}>
          <div><b>回答模型</b> {cfg.model || "—"} · <b>回答模式</b> {modeLabel}</div>
          <div><b>检索方式</b> {retrievalLabel}</div>
          <div>
            <b>制度版本</b> {cfg.version || "—"} · <b>题集校验码</b> <span className="checksum">{shortHash(cfg.set_sha256)}</span>{" "}
            <button type="button" className="text-btn" onClick={() => copyText(cfg.set_sha256, "校验码")}><Ico name="copy" size={12} />复制</button>
          </div>
        </div>
        {verdict}
        {!running && vizRows.length > 0 && (
          <div className="ms-viz">
            <div className="ms-viz-card">
              <div className="ms-viz-head">
                <span className="ms-viz-title"><Ico name="clock" size={13} /><span>回答用时</span><HintTip text="点击任意题目可跳到对应结果" /></span>
                <span className="ms-viz-note">评测总用时 {fmtDuration(report.started_at, report.ended_at, report.status)}</span>
              </div>
              <div className="ms-bars">
                {vizRows.map((x) => {
                  const fail = rowChecks(x.row).failed.length > 0;
                  const lat = Number(x.row.latency_ms) || 0;
                  const pct = totalLat ? Math.max(4, Math.round(lat / totalLat * 100)) : 0;
                  return (
                    <button key={x.idx} type="button" className="ms-bar-row" data-idx={x.idx} title="点击查看该题" onClick={() => jumpToResult(report.id, x.idx)}>
                      <span className={"ms-bar-dot " + (fail ? "fail" : "pass")} />
                      <span className="ms-bar-main">
                        <span className="ms-bar-label">{x.row.question}</span>
                        <span className="ms-bar-track"><span className={"ms-bar-fill" + (fail ? " fail" : "")} style={{ width: pct + "%" }} /></span>
                      </span>
                      <span className="ms-bar-val">{fmtLatency(x.row.latency_ms)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <CitationNet vizRows={vizRows} onJump={(idx) => jumpToResult(report.id, idx)} />
          </div>
        )}
        <div className="result-list">
          {rows.map((row, idx) => renderResultCard(report, row, idx))}
        </div>
      </div>
    );
  }

  function renderResultCard(report: any, row: any, idx: number) {
    const key = report.id + "#" + idx;
    const open = !!openDetails[key];
    const state = rowState(row, report);
    const behavior = row.expected?.expected_behavior || "";
    const category = row.category || row.expected?.category || "";
    const tags = (
      <>
        <span className="tag tag-plain tag-tiny">{CATEGORIES[category] || ""}</span>
        <span className="tag tag-blue tag-tiny">预期{BEHAVIORS[behavior] || ""}</span>
      </>
    );
    const head = (flag?: ReactNode) => (
      <div className="result-head">
        <div className="result-head-left">
          {flag}
          <span className="result-q">{row.question}</span>
          <span className="result-tags">{tags}</span>
        </div>
      </div>
    );
    if (state === "waiting") {
      return (
        <div className="result-card" data-idx={idx} data-run={report.id} key={key}>
          {head()}
          <div className="result-body"><div className="waiting-box"><span className="spin" /><span>助手正在作答…</span></div></div>
        </div>
      );
    }
    if (state === "error" || state === "not_run") {
      const msg = state === "error" ? "本题调用失败，未获得回答。" : "本题未执行。";
      return (
        <div className="result-card" data-idx={idx} data-run={report.id} key={key}>
          {head()}
          <div className="result-body"><div className="result-warn"><Ico name="alert" size={14} /><span>{msg}</span></div></div>
        </div>
      );
    }
    const ck = rowChecks(row);
    const failed = ck.failed.length > 0;
    const chain = ck.applicable.length > 0 ? (
      <div className="ms-chain">
        {ck.applicable.map((x, i) => (
          <Fragment key={x.key}>
            {i > 0 && <span className="ms-step-link" />}
            <span className={"ms-step " + (x.pass ? "pass" : "fail")}>
              <span className="ms-step-dot"><Ico name={x.pass ? "check" : "x"} size={10} /></span>
              <span>{x.pass ? CHECK_LABELS[x.key] : (CHECK_FAIL_LABELS[x.key] || CHECK_LABELS[x.key])}</span>
            </span>
          </Fragment>
        ))}
      </div>
    ) : null;
    const warnLine = ck.failed.includes("behavior_ok")
      ? <div className="ms-warnline"><Ico name="alert" size={13} /><span>预期{BEHAVIORS[behavior] || ""}，{actualBehaviorPhrase(row.answer)}</span></div>
      : null;
    const cites = row.answer?.citations || [];
    const citeChips = cites.map((ct: any, i: number) => (
      <span className="chip chip-blue" key={i}>{ct.clause} {formatLocator(ct.locator)}</span>
    ));
    const actualRefused = !!(row.answer && row.answer.answerable === false && !row.answer.needs_clarification);
    const quotes = cites.map((ct: any, i: number) => {
      const ch = (sources?.chunks || []).find((x: any) => x.clause === ct.clause && x.locator === ct.locator)
        || (sources?.chunks || []).find((x: any) => x.clause === ct.clause);
      const quote = ct.quote || ch?.quote || "";
      return quote ? <div className="result-quote" key={i}>{quote}</div> : null;
    }).filter(Boolean);
    const queries: string[] = row.answer?.agent?.paths?.length ? row.answer.agent.paths : (row.answer?.agent?.queries || []);
    const chunks: any[] = row.answer?.retrieval?.chunks || [];
    const supplements: any[] = row.answer?.retrieval?.supplements || [];
    return (
      <div key={key} className={"result-card" + (open ? " open" : "")} data-idx={idx} data-run={report.id}>
        {head(<span className={"res-flag " + (failed ? "fail" : "pass")}><Ico name={failed ? "xCircle" : "checkCircle"} size={16} /></span>)}
        <div className="result-body">
          {chain}
          {warnLine}
          <div className="result-compare">
            <div className="result-block">
              <div className="result-block-label">预期结果</div>
              {cleanAnswer(row.expected?.expected_answer)}
            </div>
            <div className="result-block actual">
              <div className="result-block-label">实际回答</div>
              {cleanAnswer(row.answer?.answer)}
            </div>
          </div>
          <div className="ms-cites">
            <span>引用</span>
            {citeChips.length ? citeChips : <span className="muted">未引用条款{actualRefused ? "（拒答）" : ""}</span>}
          </div>
        </div>
        <div className="result-foot">
          <button type="button" className="text-btn ms-detail-toggle" aria-expanded={open} onClick={() => setOpenDetails((p) => ({ ...p, [key]: !p[key] }))}>
            <span>{open ? "收起明细" : "展开明细"}</span>
            <span className="detail-chev" style={{ display: "inline-flex", transition: "transform .16s", transform: open ? "rotate(180deg)" : undefined }}><Ico name="chevronDown" size={12} /></span>
          </button>
        </div>
        <div className="result-detail">
          <div className="detail-grid">
            <div>
              <div className="detail-block-title">耗时 {fmtLatency(row.latency_ms)}</div>
              {quotes.length > 0 && (
                <div className="detail-block ms-detail-block-gap">
                  <div className="detail-block-title">引用原文</div>
                  <div className="ms-quote-list">{quotes}</div>
                </div>
              )}
            </div>
            <div>
              {queries.length > 0 && (
                <div className="detail-block">
                  <div className="detail-block-title">检索路径</div>
                  <div className="query-chain">{queries.map((q, i) => <span className="query-chip" key={i}>{q}</span>)}</div>
                </div>
              )}
              {chunks.length > 0 && (
                <div className="detail-block">
                  <div className="detail-block-title">命中片段</div>
                  <div className="retr-list">
                    {chunks.map((ch, i) => (
                      <div className="retr-item" key={i}>
                        <span className="retr-rank">{i + 1}</span>
                        <span className="chip chip-blue">{ch.clause}</span>
                        <span className="chip">{formatLocator(ch.locator)}</span>
                        {typeof ch.score === "number" && <span className="muted">相似度 {ch.score.toFixed(2)}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {supplements.length > 0 && (
                <div className="detail-block">
                  <div className="detail-block-title">补充依据</div>
                  <div className="retr-list">
                    {supplements.map((sp, i) => (
                      <div className="retr-item" key={i}>
                        <span className="chip chip-blue">{sp.clause}</span>
                        <span className="chip">{formatLocator(sp.locator)}</span>
                        <span className="muted">{supplementReason(sp.reason)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  function workspace() {
    const meta = STAGES[stage];
    let actions: ReactNode = null;
    let body: ReactNode = null;
    if (stage === "issues") {
      body = renderIssues();
    } else if (stage === "sources") {
      body = renderSources();
    } else if (stage === "review") {
      actions = (
        <div className="seg" role="tablist">
          {(["pending", "approved", "rejected"] as Filter[]).map((f) => (
            <button key={f} type="button" className={"seg-btn" + (filter === f ? " active" : "")} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
              {CAND_STATUS[f]} <small>{counts[f]}</small>
            </button>
          ))}
        </div>
      );
      body = renderReview();
    } else if (stage === "sets") {
      body = renderSets();
    } else {
      body = renderRuns();
    }
    return (
      <div className="card workspace">
        <div className="ws-head">
          <div className="ws-title"><Ico name={meta.icon} size={17} /><span>{meta.title}</span></div>
          {actions ? <div className="ws-actions">{actions}</div> : null}
        </div>
        <div className="ws-body">
          {noticeBar()}
          {body}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="ev-scope">
        <div className="v1-page">
          <div className="card"><div className="empty-box"><span className="spin" /><span>正在加载评测数据…</span></div></div>
        </div>
      </div>
    );
  }
  if (loadError && !sources) {
    return (
      <div className="ev-scope">
        <div className="v1-page">
          <div className="card">
            <div className="empty-box">
              <Ico name="alert" size={22} />
              <span>评测数据加载失败：{loadError}</span>
              <button type="button" className="btn btn-sm btn-soft" onClick={() => { setLoading(true); setLoadError(""); void refresh(); }}>重试</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const viewCand = viewCandId ? candidates.find((c) => c.id === viewCandId) || null : null;
  const reviewCand = reviewCandId ? candidates.find((c) => c.id === reviewCandId) || null : null;
  const linkedReviewIssue = reviewCand ? issues.find((i) => i.candidate_id === reviewCand.id && i.status === "open") || null : null;
  const createIssue = createIssueId ? issues.find((i) => i.id === createIssueId) || null : null;
  const resolveIssue = resolveIssueId ? issues.find((i) => i.id === resolveIssueId) || null : null;
  const resolveLinked = resolveIssue?.candidate_id ? candidates.find((c) => c.id === resolveIssue.candidate_id) || null : null;
  const deleteIssue = deleteIssueId ? issues.find((i) => i.id === deleteIssueId) || null : null;
  const deleteSet = deleteSetId ? sets.find((s) => s.id === deleteSetId) || null : null;

  return (
    <div className="ev-scope">
      <div className="v1-page">
        <div className="page-head"><div><div className="page-title">评测题管理</div></div></div>
        {flowCard()}
        {workspace()}
      </div>
      {createIssue && (
        <CreateIssueModal
          key={createIssue.id}
          issue={createIssue}
          clausesAvailable={clausesAvailable}
          onClose={() => setCreateIssueId(null)}
          onDone={() => {
            setCreateIssueId(null);
            void refresh(false);
            message.success("已创建待审核题，可前往「审核候选题」审核");
          }}
        />
      )}
      {reviewCand && (
        <ReviewModal
          key={reviewCand.id}
          cand={reviewCand}
          clausesAvailable={clausesAvailable}
          linkedQuestion={linkedReviewIssue ? linkedReviewIssue.question : null}
          onClose={() => setReviewCandId(null)}
          onDone={(decision) => {
            setReviewCandId(null);
            void refresh(false);
            message.success(decision === "approved" ? "已通过审核，可在「已通过」中勾选保存为回归集" : "已拒绝该候选题");
          }}
        />
      )}
      {viewCand && (
        <ViewModal
          key={viewCand.id}
          cand={viewCand}
          users={users}
          sources={sources}
          onClose={() => setViewCandId(null)}
          onGoReview={(id) => { setViewCandId(null); setReviewCandId(id); }}
        />
      )}
      {resolveIssue && (
        <ResolveModal
          key={resolveIssue.id}
          issue={resolveIssue}
          linkedCand={resolveLinked}
          runs={runs}
          sets={sets}
          reports={reports}
          setNameById={setNameById}
          users={users}
          onClose={() => setResolveIssueId(null)}
          onDone={() => {
            setResolveIssueId(null);
            void refresh(false);
            message.success("已记录处理结果，问题已关闭");
          }}
        />
      )}
      {deleteIssue && (
        <ModalShell
          title="删除未解决问题"
          onClose={() => { if (!deleting) setDeleteIssueId(null); }}
          foot={
            <>
              <button type="button" className="btn" disabled={deleting} onClick={() => setDeleteIssueId(null)}>取消</button>
              <button type="button" className="btn btn-danger-solid" data-act="confirm-delete-issue" disabled={deleting} onClick={() => deleteIssueNow(deleteIssue.id)}>{deleting ? "正在删除…" : "删除"}</button>
            </>
          }
        >
          <div className="sf">
            <p style={{ margin: "0 0 10px", fontSize: 14, lineHeight: 1.7 }}>将删除这条未解决问题记录，关联候选题、回归集和评测记录不受影响，删除后不可恢复。</p>
            <div className="sf-quote">{deleteIssue.question}</div>
          </div>
        </ModalShell>
      )}
      {deleteSet && (
        <ModalShell
          title="删除回归集"
          onClose={() => { if (!deleting) setDeleteSetId(null); }}
          foot={
            <>
              <button type="button" className="btn" disabled={deleting} onClick={() => setDeleteSetId(null)}>取消</button>
              <button type="button" className="btn btn-danger-solid" data-act="confirm-delete-set" disabled={deleting} onClick={() => deleteSetNow(deleteSet)}>{deleting ? "正在删除…" : "删除"}</button>
            </>
          }
        >
          <div className="sf">
            <p style={{ margin: "0 0 10px", fontSize: 14, lineHeight: 1.7 }}>将删除「{setNameById[deleteSet.id] || "回归集"}」以及该回归集的全部评测记录，删除后不可恢复。</p>
            <div className="sf-quote">{setNameById[deleteSet.id] || "回归集"}{deleteSet.content ? " · " + deleteSet.content.questions.length + " 道题" : ""}</div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}






