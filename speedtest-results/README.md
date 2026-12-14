# Clash Verge 节点测速历史记录

使用 [`scripts/speedtest.py`](../scripts/speedtest.py) 自动生成。每次运行会记录时间、主机、宽带运营商及各节点延迟与下载速度。

```bash
# 测全部节点（自建 + 机场）
python3 scripts/speedtest.py --scope all

# 仅测自建节点
python3 scripts/speedtest.py --scope self
```

## 历史测速索引

| 时间 | 主机 | 网络环境 | 范围 | 自建最快 | 全局最快 | 报告 |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| 2026-12-14 10:31:56 | Jay's MacBook Pro | 中国 上海 上海 电信 | all (51/57) | VPS-Aliyun-KR-HY2 (21.07 Mbps / 191ms) | 🇭🇰 香港S01 (23.86 Mbps / 112ms) | [2026-12-14_10-31_all_office-wifi.md](./2026-12-14_10-31_all_office-wifi.md) |
| 2026-12-14 10:15:00 | Jay's MacBook Pro | 中国 上海 上海 电信 | all (49/57) | GCP-香港-HY2 (131.52 Mbps / 186ms) | 🇭🇰 香港S04 | IEPL (273.38 Mbps / 50ms) | [2026-12-14_10-15_all_office-wired.md](./2026-12-14_10-15_all_office-wired.md) |
| 2026-12-13 21:41:40 | Jay的Mac mini | 中国 上海 上海 移动 | all (42/57) | GCP-香港-HY2 (112.79 Mbps / 128ms) | GCP-香港-HY2 (112.79 Mbps / 128ms) | [2026-12-13_21-41_all_home-peak.md](./2026-12-13_21-41_all_home-peak.md) |
| 2026-12-12 10:57:44 | Jay's MacBook Pro | 中国 上海 上海 电信 | all (47/57) | GCP-香港-REALITY (25.01 Mbps / 85ms) | 🇭🇰 香港S02 | IEPL (28.83 Mbps / 42ms) | [2026-12-12_10-57_all_office.md](./2026-12-12_10-57_all_office.md) |
| 2026-12-12 10:49:19 | Jay的Mac mini | 中国 上海 上海 移动 | self (11/11) | GCP-香港-REALITY (9.49 Mbps / 43ms) | GCP-香港-REALITY (9.49 Mbps / 43ms) | [2026-12-12_10-49_self_home.md](./2026-12-12_10-49_self_home.md) |
| 2026-12-12 10:30:04 | Jay的Mac mini | 中国 上海 上海 移动 | self (9/10) | GCP-美国免费-HY2 (8.70 Mbps / 215ms) | GCP-美国免费-HY2 (8.70 Mbps / 215ms) | [2026-12-12_10-30_self_home.md](./2026-12-12_10-30_self_home.md) |
| 2026-12-12 10:24:49 | Jay的Mac mini | 中国 上海 上海 移动 | all (39/56) | GCP-台湾-HY2 (3.67 Mbps / 81ms) | 🇯🇵 免费-日本3-Ver.7 (14.76 Mbps / 53ms) | [2026-12-12_10-24_all_home.md](./2026-12-12_10-24_all_home.md) |
