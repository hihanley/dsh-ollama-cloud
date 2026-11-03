# 设计与评审文档

本目录按时间顺序记录 `dsh-ollama-cloud` 从 v0.1.5 到 v0.3.0 的设计与评审过程。文档保留写作时的原始内容，其中 `plugins/dsh-ollama-cloud/`、`mockups/` 等路径对应当时的布局，现在分别对应本仓库根目录与 [`design/mockups/`](../design/mockups/)。

| # | 文档 | 阶段 | 内容 |
| --- | --- | --- | --- |
| 01 | [assessment-v0.1.5](01-assessment-v0.1.5.md) | v0.1.5 | 问题定位、实测性能数据、三套界面方案演进 |
| 02 | [design-v2](02-design-v2.md) | v0.2.x | 面板 v2 设计基线（方案 A：已接入模型 + 添加弹窗） |
| 03 | [contract-v2](03-contract-v2.md) | v0.2.5 | 实施契约：文件所有权、接口、行为、验收 |
| 04 | [implementation-v2](04-implementation-v2.md) | v0.2.5 | 实施记录与验证（0.2.0 → 0.2.5 逐版修复） |
| 05 | [review-v0.2.2](05-review-v0.2.2.md) | v0.2.2 | 独立评审报告 |
| 06 | [review-v0.2.4](06-review-v0.2.4.md) | v0.2.4 | 独立评审报告（P1×1、P2×3、P3×39） |
| 07 | [review-v0.2.5](07-review-v0.2.5.md) | v0.2.5 | 复审：P1 + 3×P2 修复验收，回归检查 |
| 08 | [usage-card](08-usage-card.md) | v0.3.0 | 用量与限额卡片：`/api/balance` 老套餐字段、Host/Client 契约、验收 |

交互与视觉设计说明见 [`../design/mockups/notes.md`](../design/mockups/notes.md)。
