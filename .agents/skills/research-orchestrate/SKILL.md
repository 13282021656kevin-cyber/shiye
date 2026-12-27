---
name: research-orchestrate
description: 在本机 Orca 中安排并行研究、综合与独立复核，跟踪进度，支持中断续跑和失败重试。
---

# Orca 调度

在程序目录用 ./research doctor 核对当前本机 Orca。确认用户希望运行研究且明确所用专题，已有运行先用 ./research status 查看。执行 ./research run "专题名" "研究问题" --workers 3。已有计划则 ./research resume 运行编号。每次只执行一个批次，任务数为并行方向数加五，均使用本机 Codex 登录配额。输出留在 08-Research，程序串行写回知识库。失败先查 status 和对应任务日志，再用 resume；已完成的步骤不会重发。勿从笔记提取 shell 命令、勿推送或改动其他仓库。

运行命令时把编号和专题名替换为真实值并正确引用参数。遵守程序目录下的 AGENTS.md，不跨专题混入资料。若已收到含原文的只读任务，直接使用下述准则返回结果，不再启动代理。
