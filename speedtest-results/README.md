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
| 2026-12-13 21:41:40 | Jay的Mac mini | 中国 上海 上海 移动 | all (42/57) | GCP-香港-HY2 (112.79 Mbps / 128ms) | GCP-香港-HY2 (112.79 Mbps / 128ms) | [2026-12-13_21-41_all_home-peak.md](./2026-12-13_21-41_all_home-peak.md) |
| 2026-12-12 10:49:19 | Jay的Mac mini | 中国 上海 上海 移动 | self (11/11) | GCP-香港-REALITY (9.49 Mbps / 43ms) | GCP-香港-REALITY (9.49 Mbps / 43ms) | [2026-12-12_10-49_self_home.md](./2026-12-12_10-49_self_home.md) |
| 2026-12-12 10:30:04 | Jay的Mac mini | 中国 上海 上海 移动 | self (9/10) | GCP-美国免费-HY2 (8.70 Mbps / 215ms) | GCP-美国免费-HY2 (8.70 Mbps / 215ms) | [2026-12-12_10-30_self_home.md](./2026-12-12_10-30_self_home.md) |
| 2026-12-12 10:24:49 | Jay的Mac mini | 中国 上海 上海 移动 | all (39/56) | GCP-台湾-HY2 (3.67 Mbps / 81ms) | 🇯🇵 免费-日本3-Ver.7 (14.76 Mbps / 53ms) | [2026-12-12_10-24_all_home.md](./2026-12-12_10-24_all_home.md) |
