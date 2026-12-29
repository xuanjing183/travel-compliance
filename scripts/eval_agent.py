"""Evaluate enhanced policy agent against the existing frozen QA set.

Example: python scripts/eval_agent.py report.json --mode real --limit 3
This is a partial, automated indicator, not a semantic correctness guarantee.
"""
from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient

from eval_qa import QA_SET, ZHANG, _score, build_settings, extract_values, load_questions, sha256_file
from travel_desk.db.database import read_session
from travel_desk.main import create_app


def run(mode: str, limit: int | None) -> dict:
    questions = load_questions()
    if limit is not None:
        if limit < 1:
            raise ValueError("limit must be positive")
        questions = questions[:limit]
    settings = build_settings(mode, "hybrid")
    rows = []
    with TestClient(create_app(settings)) as client:
        for q in questions:
            response = client.post("/api/policy/ask-agent", json={"question": q["question"]}, headers=ZHANG)
            row = {"id": q["id"], "question": q["question"], "primary_clause": q["primary_clause"],
                   "also_expected": q["also_expected"], "status_code": response.status_code}
            if response.status_code == 200:
                body = response.json()
                ranked = [c["clause"] for c in sorted(body["retrieval"]["chunks"], key=lambda c: c["rank"])]
                fen, count = extract_values(body["answer"])
                with read_session(settings.db_path) as conn:
                    audit = conn.execute("SELECT payload_json FROM audit_events WHERE type = ? ORDER BY seq DESC LIMIT 1",
                                         ("policy_question",)).fetchone()
                payload = json.loads(audit["payload_json"]) if audit else {}
                row.update({"answerable": body["answerable"], "answer": body["answer"],
                            "generator": body["generator"], "agent_mode": body.get("agent", {}).get("mode"),
                            "cited_clauses": [c["clause"] for c in body["citations"]],
                            "ranked_clauses": ranked, "top3": ranked[:3], "top5": ranked[:5],
                            "parsed_fen": sorted(fen), "parsed_count": sorted(count),
                            "downgraded": payload.get("downgraded")})
            rows.append(row)
    scored = _score(questions, rows, "full")
    by_id = {r["id"]: r for r in rows}
    valid = [r for r in rows if r["status_code"] == 200]
    passed = 0
    for detail in scored["detail"]:
        row = by_id[detail["id"]]
        checks = [detail[k] for k in ("citation_hit", "numeric_hit", "refusal_correct") if k in detail]
        detail["automatic_pass"] = row["status_code"] == 200 and bool(checks) and all(checks)
        passed += int(detail["automatic_pass"])
    known = [r for r in valid if isinstance(r.get("downgraded"), bool)]
    def rate(n, total):
        return {"hit": n, "total": total, "value": round(n / total, 4) if total else None}
    scored["metrics"].update({
        "automatic_pass_rate": rate(passed, len(rows)),
        "refusal_rate": rate(sum(r["answerable"] is False for r in valid), len(valid)),
        "downgrade_rate": rate(sum(r["downgraded"] for r in known), len(known)),
    })
    return {"kind": "policy_agent_eval", "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "stage": "agent_full", "llm_mode": mode, "retrieval_mode": settings.agent_retrieval_mode,
            "text_model": settings.text_model, "qa_set_sha256": sha256_file(QA_SET),
            "question_count": len(questions), "metric_spec": "evals/METRICS.md + automatic_pass_rate",
            "metric_note": "通过=HTTP成功且适用的引用、数字、拒答检查均通过；非语义正确率。拒答率和降级率按成功响应计算。",
            "rows": rows, **scored}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--mode", choices=("real", "fake"), default="real")
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    report = run(args.mode, args.limit)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"mode": args.mode, "question_count": report["question_count"],
                      "metrics": report["metrics"]}, ensure_ascii=False))
