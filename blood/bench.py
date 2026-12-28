#!/usr/bin/env python3
"""Full 13-tool MCP benchmark + parity check: Bun `sessions --mcp` vs Blood `sessions-blood --mcp`."""
import json
import os
import shutil
import statistics
import subprocess
import time

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BUN_EXE = os.environ.get("BUN_SESSIONS") or shutil.which("sessions") or os.path.join(SCRIPT_DIR, "..", "dist", "sessions")
BLOOD_EXE = os.environ.get("BLOOD_SESSIONS") or os.path.join(SCRIPT_DIR, "sessions-blood")
REPO_CWD = os.environ.get("BENCH_REPO_CWD") or os.path.dirname(SCRIPT_DIR)


def get_rss_mb(pid: int) -> float:
    out = subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)], text=True).strip()
    return int(out) / 1024.0


def run_suite(exe: str, runs: int = 3):
    env = {**os.environ, "SESSIONS_REFRESH": "external"}
    keys = [
        "init_ms", "tools_list_ms", "search_cold_ms", "search_warm_ms", "recent_ms",
        "grep_lit_ms", "grep_regex_ms", "messages_ms", "digest_ms", "handoff_ms",
        "memory_ms", "mem_sources_ms", "review_mem_ms", "recurrence_ms",
        "activity_ms", "metrics_ms", "primer_ms", "why_ms",
        "res_list_ms", "res_read_ms", "prompt_get_ms",
        "rss_after_init_mb", "rss_after_suite_mb",
    ]
    metrics = {"bin_mb": os.path.getsize(exe) / (1024 * 1024), **{k: [] for k in keys}}
    parity = {}

    for run_idx in range(runs):
        t_spawn = time.perf_counter()
        p = subprocess.Popen(
            [exe, "--mcp"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, cwd=REPO_CWD, env=env,
        )

        def rpc(msg, t0_override=None):
            ts = t0_override if t0_override is not None else time.perf_counter()
            p.stdin.write(json.dumps(msg) + "\n")
            p.stdin.flush()
            line = p.stdout.readline()
            dt = (time.perf_counter() - ts) * 1000.0
            if not line:
                err = p.stderr.read()
                raise RuntimeError(f"{exe} EOF on {msg.get('method')}: {err}")
            resp = json.loads(line)
            if "error" in resp:
                raise RuntimeError(f"{exe} JSON-RPC error on {msg.get('method')}: {resp['error']}")
            result = resp.get("result")
            if isinstance(result, dict) and result.get("isError"):
                raise RuntimeError(f"{exe} tool isError on {msg.get('params', {}).get('name')}: {result}")
            return dt, resp

        t_init, _ = rpc(
            {
                "jsonrpc": "2.0", "id": 1, "method": "initialize",
                "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "bench", "version": "0"}},
            },
            t0_override=t_spawn,
        )
        p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        p.stdin.flush()
        metrics["init_ms"].append(t_init)
        metrics["rss_after_init_mb"].append(get_rss_mb(p.pid))

        t_list, r_list = rpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
        metrics["tools_list_ms"].append(t_list)

        t_s1, r_s1 = rpc({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "search_sessions", "arguments": {"query": "sqlite fts5", "limit": 10}}})
        metrics["search_cold_ms"].append(t_s1)

        t_s2, _ = rpc({"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "search_sessions", "arguments": {"query": "sqlite fts5", "limit": 10}}})
        metrics["search_warm_ms"].append(t_s2)

        t_rec, r_rec = rpc({"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "search_sessions", "arguments": {"limit": 10}}})
        metrics["recent_ms"].append(t_rec)

        t_gl, r_gl = rpc({"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "grep_sessions", "arguments": {"pattern": "blood-lang", "limit": 20}}})
        metrics["grep_lit_ms"].append(t_gl)

        t_gr, r_gr = rpc({"jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": {"name": "grep_sessions", "arguments": {"pattern": "blood[- ]lang", "regex": True, "limit": 20}}})
        metrics["grep_regex_ms"].append(t_gr)

        s1_sc = r_s1["result"]["structuredContent"]
        rec_sc = r_rec["result"]["structuredContent"]
        override_fp = os.environ.get("BENCH_FILE_PATH")
        override_sid = os.environ.get("BENCH_SESSION_ID")
        if override_fp and override_sid:
            fp, sid = override_fp, override_sid
        else:
            candidates = s1_sc.get("results") or rec_sc.get("results") or []
            if not candidates:
                raise RuntimeError("Index contains no sessions; run `sessions index` first or set BENCH_FILE_PATH/BENCH_SESSION_ID")
            fp = candidates[0]["filePath"]
            sid = candidates[0]["sessionId"]

        t_msg, r_msg = rpc({"jsonrpc": "2.0", "id": 8, "method": "tools/call", "params": {"name": "get_session_messages", "arguments": {"filePath": fp, "offset": 0, "limit": 20, "include_tools": True}}})
        metrics["messages_ms"].append(t_msg)

        t_dig, r_dig = rpc({"jsonrpc": "2.0", "id": 9, "method": "tools/call", "params": {"name": "get_session_digest", "arguments": {"filePath": fp}}})
        metrics["digest_ms"].append(t_dig)

        t_ho, r_ho = rpc({"jsonrpc": "2.0", "id": 10, "method": "tools/call", "params": {"name": "get_handoff_brief", "arguments": {"filePath": fp, "cwd": REPO_CWD}}})
        metrics["handoff_ms"].append(t_ho)

        t_mem, r_mem = rpc({"jsonrpc": "2.0", "id": 11, "method": "tools/call", "params": {"name": "get_memory", "arguments": {"cwd": REPO_CWD}}})
        metrics["memory_ms"].append(t_mem)

        t_ms, r_ms = rpc({"jsonrpc": "2.0", "id": 12, "method": "tools/call", "params": {"name": "get_memory_sources", "arguments": {"cwd": REPO_CWD}}})
        metrics["mem_sources_ms"].append(t_ms)

        t_rm, r_rm = rpc({"jsonrpc": "2.0", "id": 13, "method": "tools/call", "params": {"name": "review_agent_memories", "arguments": {"cwd": REPO_CWD}}})
        metrics["review_mem_ms"].append(t_rm)

        t_mr, r_mr = rpc({"jsonrpc": "2.0", "id": 14, "method": "tools/call", "params": {"name": "get_memory_recurrence", "arguments": {"repo": REPO_CWD}}})
        metrics["recurrence_ms"].append(t_mr)

        t_act, r_act = rpc({"jsonrpc": "2.0", "id": 15, "method": "tools/call", "params": {"name": "get_activity_digest", "arguments": {"startDate": "2026-12-20", "endDate": "2026-12-27", "detail": "compact"}}})
        metrics["activity_ms"].append(t_act)

        t_met, r_met = rpc({"jsonrpc": "2.0", "id": 16, "method": "tools/call", "params": {"name": "get_session_metrics", "arguments": {"startDate": "2026-12-20", "endDate": "2026-12-27"}}})
        metrics["metrics_ms"].append(t_met)

        t_pri, r_pri = rpc({"jsonrpc": "2.0", "id": 17, "method": "tools/call", "params": {"name": "get_context_primer", "arguments": {"cwd": REPO_CWD, "limit": 5}}})
        metrics["primer_ms"].append(t_pri)

        t_why, r_why = rpc({"jsonrpc": "2.0", "id": 18, "method": "tools/call", "params": {"name": "why_did_this_change", "arguments": {"target": "HEAD", "cwd": REPO_CWD}}})
        metrics["why_ms"].append(t_why)

        t_rlist, r_rlist = rpc({"jsonrpc": "2.0", "id": 19, "method": "resources/list", "params": {}})
        metrics["res_list_ms"].append(t_rlist)

        t_rread, r_rread = rpc({"jsonrpc": "2.0", "id": 20, "method": "resources/read", "params": {"uri": f"sessions://{sid}"}})
        if not r_rread.get("result", {}).get("contents"):
            raise RuntimeError(f"{exe} resources/read returned empty contents for sessions://{sid}")
        metrics["res_read_ms"].append(t_rread)

        t_pget, r_pget = rpc({"jsonrpc": "2.0", "id": 21, "method": "prompts/get", "params": {"name": "recall", "arguments": {"topic": "blood"}}})
        metrics["prompt_get_ms"].append(t_pget)

        metrics["rss_after_suite_mb"].append(get_rss_mb(p.pid))

        if run_idx == 0:
            parity = {
                "tool_names": sorted(t["name"] for t in r_list["result"]["tools"]),
                "search_count": s1_sc["count"],
                "search_top3_ids": [r["sessionId"] for r in s1_sc["results"][:3]],
                "grep_lit_hits": r_gl["result"]["structuredContent"]["totalHits"],
                "grep_re_hits": r_gr["result"]["structuredContent"]["totalHits"],
                "messages_total": r_msg["result"]["structuredContent"]["total"],
                "digest_exchanges": r_dig["result"]["structuredContent"]["exchangeCount"],
                "handoff_session": r_ho["result"]["structuredContent"]["sessionId"],
                "handoff_has_drift": r_ho["result"]["structuredContent"]["drift"] is not None,
                "memory_count": r_mem["result"]["structuredContent"]["count"],
                "mem_source_ids": sorted(s["id"] for s in r_ms["result"]["structuredContent"]["sources"]),
                "review_mem_count": r_rm["result"]["structuredContent"]["count"],
                "recurrence_ok": not r_mr["result"].get("isError", False),
                "activity_sessions": r_act["result"]["structuredContent"]["totalSessions"],
                "metrics_sessions": r_met["result"]["structuredContent"]["totalSessions"],
                "metrics_hours": r_met["result"]["structuredContent"]["activeHours"],
                "primer_recent": len(r_pri["result"]["structuredContent"]["recent"]),
                "why_commit_sha": (r_why["result"]["structuredContent"].get("commit") or {}).get("sha"),
                "resources_listed": len(r_rlist["result"]["resources"]),
                "prompt_messages": len(r_pget["result"]["messages"]),
            }

        p.stdin.close()
        p.wait(timeout=5)

    return metrics, parity


def med(xs):
    return statistics.median(xs)


def main():
    bun_m, bun_p = run_suite(BUN_EXE, runs=3)
    blood_m, blood_p = run_suite(BLOOD_EXE, runs=3)

    rows = [
        ("Binary size (MB)", bun_m["bin_mb"], blood_m["bin_mb"], "MB"),
        ("RSS after init (MB)", med(bun_m["rss_after_init_mb"]), med(blood_m["rss_after_init_mb"]), "MB"),
        ("RSS after suite (MB)", med(bun_m["rss_after_suite_mb"]), med(blood_m["rss_after_suite_mb"]), "MB"),
        ("Startup + initialize", med(bun_m["init_ms"]), med(blood_m["init_ms"]), "ms"),
        ("tools/list (13 tools)", med(bun_m["tools_list_ms"]), med(blood_m["tools_list_ms"]), "ms"),
        ("search_sessions (1st)", med(bun_m["search_cold_ms"]), med(blood_m["search_cold_ms"]), "ms"),
        ("search_sessions (warm)", med(bun_m["search_warm_ms"]), med(blood_m["search_warm_ms"]), "ms"),
        ("search_sessions (recent)", med(bun_m["recent_ms"]), med(blood_m["recent_ms"]), "ms"),
        ("grep_sessions (literal)", med(bun_m["grep_lit_ms"]), med(blood_m["grep_lit_ms"]), "ms"),
        ("grep_sessions (regex)", med(bun_m["grep_regex_ms"]), med(blood_m["grep_regex_ms"]), "ms"),
        ("get_session_messages", med(bun_m["messages_ms"]), med(blood_m["messages_ms"]), "ms"),
        ("get_session_digest", med(bun_m["digest_ms"]), med(blood_m["digest_ms"]), "ms"),
        ("get_handoff_brief", med(bun_m["handoff_ms"]), med(blood_m["handoff_ms"]), "ms"),
        ("get_memory", med(bun_m["memory_ms"]), med(blood_m["memory_ms"]), "ms"),
        ("get_memory_sources", med(bun_m["mem_sources_ms"]), med(blood_m["mem_sources_ms"]), "ms"),
        ("review_agent_memories", med(bun_m["review_mem_ms"]), med(blood_m["review_mem_ms"]), "ms"),
        ("get_memory_recurrence", med(bun_m["recurrence_ms"]), med(blood_m["recurrence_ms"]), "ms"),
        ("get_activity_digest", med(bun_m["activity_ms"]), med(blood_m["activity_ms"]), "ms"),
        ("get_session_metrics", med(bun_m["metrics_ms"]), med(blood_m["metrics_ms"]), "ms"),
        ("get_context_primer", med(bun_m["primer_ms"]), med(blood_m["primer_ms"]), "ms"),
        ("why_did_this_change", med(bun_m["why_ms"]), med(blood_m["why_ms"]), "ms"),
        ("resources/list", med(bun_m["res_list_ms"]), med(blood_m["res_list_ms"]), "ms"),
        ("resources/read (digest)", med(bun_m["res_read_ms"]), med(blood_m["res_read_ms"]), "ms"),
        ("prompts/get", med(bun_m["prompt_get_ms"]), med(blood_m["prompt_get_ms"]), "ms"),
    ]

    print(f"{'Metric':<26} {'Bun':>10} {'Blood':>10} {'Speedup / Ratio':>16}")
    print("-" * 66)
    for name, b, bl, unit in rows:
        ratio = b / bl if bl > 0 else float("inf")
        print(f"{name:<26} {b:>8.1f}{unit} {bl:>8.1f}{unit} {ratio:>15.1f}x")

    print("\nParity check:")
    for k in bun_p:
        ok = "MATCH" if bun_p[k] == blood_p[k] else "DIFF "
        print(f"  [{ok}] {k:<20} bun={bun_p[k]} | blood={blood_p[k]}")


if __name__ == "__main__":
    main()
