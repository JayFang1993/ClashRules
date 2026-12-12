#!/usr/bin/env python3
"""Clash Verge / mihomo node speedtest runner with Markdown + JSONL logging.

Tests latency (mihomo built-in delay API) and single-thread download speed
(Cloudflare 30MB endpoint) across Clash Verge nodes, then writes a timestamped
Markdown report and appends a summary record to speedtest-results/.
"""

import argparse
import datetime as dt
import json
import os
import re
import socket
import statistics
import subprocess
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOCK = "/tmp/verge/verge-mihomo.sock"
DEFAULT_GROUP = "🌐 Default"
SELF_GROUP = "🏠 自建节点"
MANUAL_GROUP = "🧭 手动选择"
DELAY_URL = "http://www.gstatic.com/generate_204"
DOWNLOAD_URL = "https://speed.cloudflare.com/__down?bytes=30000000"


def api_get(path: str) -> dict:
    out = subprocess.check_output(
        ["curl", "-fsS", "--unix-socket", SOCK, f"http://localhost{path}"],
        stderr=subprocess.DEVNULL,
        timeout=15,
    )
    return json.loads(out.decode())


def api_put(path: str, payload: dict) -> None:
    subprocess.check_call(
        [
            "curl",
            "-fsS",
            "-o",
            "/dev/null",
            "--unix-socket",
            SOCK,
            "-X",
            "PUT",
            "-H",
            "Content-Type: application/json",
            "-d",
            json.dumps(payload, ensure_ascii=False),
            f"http://localhost{path}",
        ],
        timeout=10,
    )


def detect_host_label() -> str:
    try:
        name = subprocess.check_output(
            ["scutil", "--get", "ComputerName"], text=True, timeout=3
        ).strip()
        if name:
            return name
    except Exception:
        pass
    return socket.gethostname()


def detect_isp_label() -> str:
    """Detect domestic region + ISP without storing the raw public IP."""
    try:
        out = subprocess.check_output(
            ["curl", "-fsS", "--max-time", "5", "https://myip.ipip.net"],
            text=True,
            timeout=8,
        ).strip()
        # Example: "当前 IP：x.x.x.x  来自于：中国 上海 上海  移动"
        m = re.search(r"来自于[：:]\s*(.+)$", out)
        if m:
            return re.sub(r"\s+", " ", m.group(1)).strip()
    except Exception:
        pass
    return "Unknown ISP"


def test_delay(node: str, samples: int = 3) -> tuple[str, int | None, list[int]]:
    enc = urllib.parse.quote(node, safe="")
    delays: list[int] = []
    for _ in range(samples):
        try:
            d = api_get(f"/proxies/{enc}/delay?timeout=5000&url={DELAY_URL}")
            val = d.get("delay", 0)
            if isinstance(val, (int, float)) and val > 0:
                delays.append(int(val))
        except Exception:
            pass
    med = int(statistics.median(delays)) if delays else None
    return node, med, delays


def test_download(proxy_url: str, max_time: int = 6) -> dict:
    cmd = [
        "curl",
        "-s",
        "-x",
        proxy_url,
        "-o",
        "/dev/null",
        "--connect-timeout",
        "4",
        "--max-time",
        str(max_time),
        "-w",
        "%{http_code} %{size_download} %{time_total} %{time_starttransfer} %{speed_download}",
        DOWNLOAD_URL,
    ]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=max_time + 5)
    parts = p.stdout.strip().split()
    if len(parts) != 5:
        return {
            "http": 0,
            "mb_downloaded": 0.0,
            "time_s": 0.0,
            "ttfb_s": 0.0,
            "mbps_avg": 0.0,
            "mbps_steady": 0.0,
        }
    code = int(parts[0])
    size_b = float(parts[1])
    t_tot = float(parts[2])
    t_ttfb = float(parts[3])
    spd = float(parts[4])
    mbps_avg = (spd * 8) / 1_000_000 if code == 200 else 0.0
    dl_time = max(t_tot - t_ttfb, 0.001)
    mbps_steady = (size_b * 8) / (dl_time * 1_000_000) if (code == 200 and size_b > 0) else 0.0
    return {
        "http": code,
        "mb_downloaded": round(size_b / (1024 * 1024), 2),
        "time_s": round(t_tot, 2),
        "ttfb_s": round(t_ttfb, 2),
        "mbps_avg": round(mbps_avg, 2),
        "mbps_steady": round(mbps_steady, 2),
    }


def format_table(rows: list[dict]) -> str:
    lines = [
        "| 排名 | 节点名称 | 来源 | 协议 | 延迟中位数 (ms) | 平均下载 (Mbps) | 稳态下载 (Mbps) | 下载量 / 耗时 | 首包 TTFB |",
        "| :---: | :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: |",
    ]
    for idx, r in enumerate(rows, 1):
        delay_s = f"{r['delay_ms']}" if r["delay_ms"] is not None else "超时"
        if r["http"] == 200 and r["mb_downloaded"] > 0:
            avg_s = f"**{r['mbps_avg']:.2f}**"
            steady_s = f"{r['mbps_steady']:.2f}"
            dl_s = f"{r['mb_downloaded']:.2f} MB / {r['time_s']:.2f}s"
            ttfb_s = f"{r['ttfb_s']:.2f}s"
        else:
            avg_s = "失败"
            steady_s = "-"
            dl_s = f"HTTP {r['http']}" if r["http"] else "超时"
            ttfb_s = "-"
        lines.append(
            f"| {idx} | {r['node']} | {r['category']} | {r['type']} | {delay_s} | {avg_s} | {steady_s} | {dl_s} | {ttfb_s} |"
        )
    return "\n".join(lines)


def update_readme(results_dir: Path) -> None:
    history_file = results_dir / "history.jsonl"
    entries = []
    if history_file.exists():
        for line in history_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line:
                entries.append(json.loads(line))
    entries.sort(key=lambda x: x["timestamp"], reverse=True)

    lines = [
        "# Clash Verge 节点测速历史记录",
        "",
        "使用 [`scripts/speedtest.py`](../scripts/speedtest.py) 自动生成。每次运行会记录时间、主机、宽带运营商及各节点延迟与下载速度。",
        "",
        "```bash",
        "# 测全部节点（自建 + 机场）",
        "python3 scripts/speedtest.py --scope all",
        "",
        "# 仅测自建节点",
        "python3 scripts/speedtest.py --scope self",
        "```",
        "",
        "## 历史测速索引",
        "",
        "| 时间 | 主机 | 网络环境 | 范围 | 自建最快 | 全局最快 | 报告 |",
        "| :--- | :--- | :--- | :---: | :--- | :--- | :--- |",
    ]
    for e in entries:
        ts = e["timestamp"]
        host = e["host"]
        isp = e["isp"]
        scope = f"{e['scope']} ({e['alive_count']}/{e['total_count']})"
        best_self = e.get("best_self") or "-"
        best_all = e.get("best_overall") or "-"
        report = e["report_file"]
        lines.append(
            f"| {ts} | {host} | {isp} | {scope} | {best_self} | {best_all} | [{report}](./{report}) |"
        )
    (results_dir / "README.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark Clash Verge nodes and log results.")
    parser.add_argument("--scope", choices=["all", "self"], default="all", help="Test all nodes or self-built only.")
    parser.add_argument("--max-time", type=int, default=6, help="Max download seconds per node.")
    parser.add_argument("--delay-samples", type=int, default=3, help="Latency samples per node.")
    parser.add_argument("--tag", default="", help="Optional filename/note tag (e.g. home, office).")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    results_dir = repo_root / "speedtest-results"
    results_dir.mkdir(parents=True, exist_ok=True)

    cfg = api_get("/configs")
    mixed_port = cfg.get("mixed-port") or 7897
    proxy_url = f"http://127.0.0.1:{mixed_port}"

    proxies_data = api_get("/proxies")["proxies"]
    self_nodes = proxies_data[SELF_GROUP]["all"]
    self_set = set(self_nodes)
    target_nodes = self_nodes if args.scope == "self" else proxies_data[MANUAL_GROUP]["all"]

    host = detect_host_label()
    isp = detect_isp_label()
    now = dt.datetime.now().astimezone()
    ts_str = now.strftime("%Y-%m-%d %H:%M:%S %Z")
    file_ts = now.strftime("%Y-%m-%d_%H-%M")

    print(f"Host: {host} | ISP: {isp} | Scope: {args.scope} ({len(target_nodes)} nodes)", flush=True)

    # 1. Concurrent delay test
    print("Running latency checks...", flush=True)
    delay_map: dict[str, tuple[int | None, list[int]]] = {}
    with ThreadPoolExecutor(max_workers=4) as ex:
        for node, med, samples in ex.map(lambda n: test_delay(n, args.delay_samples), target_nodes):
            delay_map[node] = (med, samples)

    alive_nodes = [n for n in target_nodes if delay_map[n][0] is not None]
    print(f"Latency done: {len(alive_nodes)}/{len(target_nodes)} reachable.", flush=True)

    # 2. Sequential download speed test with guaranteed restoration
    enc_default = urllib.parse.quote(DEFAULT_GROUP, safe="")
    enc_manual = urllib.parse.quote(MANUAL_GROUP, safe="")
    orig_default = proxies_data[DEFAULT_GROUP]["now"]
    orig_manual = proxies_data[MANUAL_GROUP]["now"]
    print(f"Saved state: {DEFAULT_GROUP}={orig_default}, {MANUAL_GROUP}={orig_manual}", flush=True)

    results: list[dict] = []
    try:
        api_put(f"/proxies/{enc_default}", {"name": MANUAL_GROUP})
        for i, node in enumerate(target_nodes, 1):
            med, samples = delay_map[node]
            node_type = proxies_data.get(node, {}).get("type", "Unknown")
            category = "自建" if node in self_set else "机场"
            if med is None:
                dl = {
                    "http": 0,
                    "mb_downloaded": 0.0,
                    "time_s": 0.0,
                    "ttfb_s": 0.0,
                    "mbps_avg": 0.0,
                    "mbps_steady": 0.0,
                }
                print(f"[{i:2d}/{len(target_nodes)}] {node:32s} | TIMEOUT (skipped download)", flush=True)
            else:
                api_put(f"/proxies/{enc_manual}", {"name": node})
                time.sleep(0.25)
                dl = test_download(proxy_url, max_time=args.max_time)
                print(
                    f"[{i:2d}/{len(target_nodes)}] {node:32s} | delay={med:4d}ms | avg={dl['mbps_avg']:6.2f} Mbps | steady={dl['mbps_steady']:6.2f} Mbps | dl={dl['mb_downloaded']:5.2f}MB/{dl['time_s']:4.2f}s (http={dl['http']})",
                    flush=True,
                )
            results.append(
                {
                    "node": node,
                    "category": category,
                    "type": node_type,
                    "delay_ms": med,
                    "delays": samples,
                    **dl,
                }
            )
    finally:
        api_put(f"/proxies/{enc_manual}", {"name": orig_manual})
        api_put(f"/proxies/{enc_default}", {"name": orig_default})
        print(f"Restored state: {DEFAULT_GROUP}={orig_default}, {MANUAL_GROUP}={orig_manual}", flush=True)

    # Sort by avg download desc, then delay asc
    ranked = sorted(
        results,
        key=lambda r: (
            -(r["mbps_avg"] if r["http"] == 200 else -1.0),
            r["delay_ms"] if r["delay_ms"] is not None else 999999,
        ),
    )
    self_ranked = [r for r in ranked if r["category"] == "自建"]
    airport_ranked = [r for r in ranked if r["category"] == "机场"]
    alive_ok = [r for r in ranked if r["http"] == 200 and r["mb_downloaded"] > 0]

    best_self = (
        f"{self_ranked[0]['node']} ({self_ranked[0]['mbps_avg']:.2f} Mbps / {self_ranked[0]['delay_ms']}ms)"
        if self_ranked and self_ranked[0]["http"] == 200
        else None
    )
    best_overall = (
        f"{ranked[0]['node']} ({ranked[0]['mbps_avg']:.2f} Mbps / {ranked[0]['delay_ms']}ms)"
        if ranked and ranked[0]["http"] == 200
        else None
    )

    slug_parts = [file_ts, args.scope]
    if args.tag:
        slug_parts.append(re.sub(r"[^a-zA-Z0-9_-]+", "-", args.tag))
    report_name = "_".join(slug_parts) + ".md"
    report_path = results_dir / report_name

    md_parts = [
        f"# Clash Verge 节点测速报告 ({ts_str})",
        "",
        f"- **测试主机**：`{host}`",
        f"- **网络环境**：{isp}",
        f"- **测试范围**：`{args.scope}`（共 {len(target_nodes)} 个节点，延迟可达 {len(alive_nodes)} 个，下载成功 {len(alive_ok)} 个）",
        f"- **测试方法**：延迟取 Clash Verge 内置 `gstatic/generate_204` 连续 {args.delay_samples} 次中位数；下载通过本地代理单线程拉取 Cloudflare 30MB 文件（单节点限时 {args.max_time}s）",
        f"- **自建最快**：{best_self or '无'}",
        f"- **全局最快**：{best_overall or '无'}",
        "",
        "## 🏠 自建节点排名",
        "",
        format_table(self_ranked),
    ]
    if airport_ranked:
        md_parts += [
            "",
            "## ✈️ 机场节点排名",
            "",
            format_table(airport_ranked),
        ]
    report_path.write_text("\n".join(md_parts) + "\n", encoding="utf-8")

    # Append to history.jsonl
    record = {
        "timestamp": now.strftime("%Y-%m-%d %H:%M:%S"),
        "timezone": now.strftime("%z"),
        "host": host,
        "isp": isp,
        "scope": args.scope,
        "tag": args.tag,
        "total_count": len(target_nodes),
        "alive_count": len(alive_ok),
        "best_self": best_self,
        "best_overall": best_overall,
        "report_file": report_name,
        "results": ranked,
    }
    with (results_dir / "history.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")

    update_readme(results_dir)
    print(f"REPORT_SAVED={report_path}", flush=True)


if __name__ == "__main__":
    main()
