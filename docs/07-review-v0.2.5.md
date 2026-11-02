# Ollama Cloud v0.2.5 复审报告

日期：2026-11-02　对象：`plugins/dsh-ollama-cloud/`（`index.js` 1298 行 / `client.js` 1613 行 / `package.json` 0.2.5）
上一轮：[06-review-v0.2.4.md](06-review-v0.2.4.md)（P1×1、P2×3、P3×39）
本轮：**复审 P1 + 3×P2 修复**，并检查修复是否引入回归。

## 0. 结论

| 项 | 判定 | 依据 |
|---|---|---|
| **P1** off-only 思考模型让整批 add 失败 | ✅ **修复完整** | 代码三路径归一化 + 真实 Host 添加成功 + profile 落盘校验 + 移除还原 |
| **P2-1** `modelOverrides` 透传导致后续写全部 500 | ✅ **修复完整** | 白名单逐字段对照 pi-ai schema；`modelOverrides` 在本路由本就不可能合法 |
| **P2-2** 添加运行中焦点陷阱空节点时 Tab 逃逸 | ✅ **修复完整** | 空节点分支 `preventDefault()+root.focus()`；三种弹窗均绑定 `dialogRef`；未发现新逃逸路径 |
| **P2-3** toast 浮层点击触发并发路由写 | ✅ **修复完整（主诉）** | 弹窗期间 toast 降层 + 禁点击 + `aria-hidden`；`undoRemove` 四条件 guard；Host 全写路径串行队列 |
| 新 P1/P2 回归 | **0** | 两路独立复审 + Lead 复核一致 |
| 新 P3 | **11**（Host 6 / Client 5，其中 3 条为修复引入的回归） | 见 §4 |

一句话：**这一轮的 4 项修复都真的修好了，可以接受；但修复路径引入了 3 个小回归（撤销静默丢失、aria-hidden 压住 live region、点 toast 关确认框），加上一批旧 P3 仍在。** 没有新的 P1/P2，建议按 §6 顺序处理 P3。

## 1. 复审方法

- 快照：`index.js` sha256 `0dba3783…`、`client.js` sha256 `4766cb53…`、`package.json` sha256 `2981238f…`；两文件 `node --check` 通过。
- 两路独立只读复审（Host `task-3`、Client `task-4`）+ Lead 逐条复核代码与实测；三方结论一致。
- **真实 Host 写路径实测（本轮新增，受控）**：先把 live profile 备份到 `.tmp-inspect/profile-before-025-e2e.yml`（sha256 `2dcc5dd3…`），实测 add/remove（含 3 个并发 add + 3 个并发 remove）后与备份逐字节 `diff`：**完全一致**，profile 已还原；插件文件全程未改。
- 非破坏性实测：`/status`、`/catalog`、`/models/probe`（未接入模型）、`/connection-test`、非法 JSON、超大 body、51 个 id、错误 Content-Type、未知端点。
- DSH 契约对照：`ollama-cloud-v2-contract.md` 为行为唯一事实来源；DSH 本体源码取自解包目录 `.tmp-inspect/asar-src/dsh/node_modules/@deepseek-ai/`。

## 2. P1 修复核验（完整）

**根因**：`parseShowMetadata` 把 `thinking.values:[false]` 映射成 `{off:'off'}`，pi-ai 严格校验拒绝“只有 off、没有更高档位”的 `reasoningEfforts`（`dsh-llm-pi-ai/lib/index.js:586-597`），`configEditor.edit` 在落盘前的 `internal/config` waterfall 校验失败 → 整次原子写被拒。

**修复**：新增 `usableReasoningEfforts`（[index.js:227-230](plugins/dsh-ollama-cloud/index.js#L227-L230)），只有存在 `off` 之外档位才保留该字段，并覆盖三条输出/回读路径：

- `parseShowMetadata`（[index.js:245-265](plugins/dsh-ollama-cloud/index.js#L245-L265)）
- `capabilityToModel`（缓存命中分支，[index.js:232-242](plugins/dsh-ollama-cloud/index.js#L232-L242)）
- `resolveModel` 新鲜分支与 `writeCapability`（[index.js:353-369](plugins/dsh-ollama-cloud/index.js#L353-L369)）
- pi-ai 对“省略字段”合法：`efforts === void 0` 时直接按 catalog/`false` 处理（`lib/index.js:586`）。

**实测（真实 Host）**：

| 检查 | 结果 |
|---|---|
| `POST /models/probe {"model":"gemma4:31b"}`（修复前 `{"off":"off"}`） | 200，`model` **无 `reasoningEfforts`**，contextWindow 262144 |
| 同 `nemotron-3-nano:30b` | 200，同样无 `reasoningEfforts` |
| `clef:27b`（无 thinking 字段） | 200，无 `reasoningEfforts` |
| `POST /models/add?stream=1 {"models":["gemma4:31b"]}` | 200；`start`/`model(ok:true)`/`done(added:1)`；0.05 s（命中能力缓存 → 同时验证**缓存回读路径**） |
| profile 落盘条目 | `gemma4:31b` 只有 `id/name/contextWindow/maxTokens/input`，**无 `reasoningEfforts`** |
| `POST /models/remove {"model":"gemma4:31b"}` | 200；路由恢复单模型；与备份 `diff` 完全一致 |

补充：3 个未探测模型（`beam`、`muse-spark-open`、`kimi-k2.6`）并发 add 走**全新网络解析路径**，全部 200；其中 `kimi-k2.6` 同样无 `reasoningEfforts`，均成功写盘。故新鲜路径与缓存路径都被实测覆盖。

**残留（P3，非违约）**：on/off 思考模型现在按“非推理模型”处理，DSH 侧不再提供思考档位；且这类模型进入路由后，`routeDefaultReasoning` 的交集可能只剩 `off` → 路由级 `reasoning` 被移除（实测临时加 `gemma4` 时 `defaultReasoning` 从 `high` 消失，移除后恢复）。契约 §2.1.1 规则 3 即如此规定，建议产品确认并写进文档。

## 3. P2 修复核验

### 3.1 P2-1 白名单保留（完整）

- `PRESERVED_PROVIDER_FIELDS`（[index.js:541-555](plugins/dsh-ollama-cloud/index.js#L541-L555)）13 个字段逐项对照 pi-ai profile schema（`dsh-llm-pi-ai/lib/index.js:1052-1081`）：**全部为合法字段**；schema 中未被列入的只有受管字段（`displayName/api/baseURL/apiKeyEnv/defaultMaxTokens/defaultContextWindow/models/reasoning`）与 `modelOverrides`。
- `preservedProviderFields`（[index.js:557-564](plugins/dsh-ollama-cloud/index.js#L557-L564)）+ `applyRouteModels`（[index.js:587-596](plugins/dsh-ollama-cloud/index.js#L587-L596)）：白名单展开在前、受管字段覆盖在后；`reasoning` 每次重算（受管），不会残留旧交集。
- `modelOverrides` 显式丢弃并 `logger.warn`（[index.js:591-593](plugins/dsh-ollama-cloud/index.js#L591-L593)）。核验“丢弃无数据损失”：pi-ai 没有 `ollama` 内建 provider，`resolveRouteModels` 对“已装目录未描述的 route + 声明 models”本就拒绝 `modelOverrides`（`lib/index.js:663-666`），故该字段在本路由**本来就不可能合法存在**。
- 残留 P3：白名单是硬编码列表，pi-ai 未来新增合法字段会被静默丢弃；`modelOverrides` 被删只打日志、面板/用户不可见。建议文档化或在面板提示。

**未实测**：真实 profile 注入非受管字段的写保留（shell 无权写 profile），保持代码级结论——与实施记录一致。

### 3.2 P2-2 焦点陷阱（完整）

- 空节点分支（[client.js:561-569](plugins/dsh-ollama-cloud/client.js#L561-L569)）：`nodes.length===0 → preventDefault() + root.focus()`；`root` 为 `dialogRef`，三种弹窗均绑定在 `tabIndex:-1` 的 `.oc-dialog`（add `1143`/confirm `1218`/blocked `1263`），`root.focus()` 可行。
- `atBoundary`（[client.js:570-584](plugins/dsh-ollama-cloud/client.js#L570-L584)）：`active===root || !root.contains(active)` 同时覆盖“焦点在容器”和“焦点已跑到 body/scrim”两种边界；Tab→first、Shift+Tab→last。
- 初始焦点：add 聚焦搜索框（`dialogSearchRef`，`1164`），confirm/blocked 聚焦容器（`512-519`）；未发现新逃逸路径。
- 残留 P3：运行开始后搜索框变 `disabled`（`1170`），焦点掉到 body，需下一次 Tab 才被收回；`root` 聚焦时 `.oc-dialog:focus{outline:none}`（`1529`）导致键盘用户看不到焦点位置。

### 3.3 P2-3 toast 降层 + 写串行（主诉完整）

- Client：`modalKey`（[client.js:508-510](plugins/dsh-ollama-cloud/client.js#L508-L510)）覆盖 add/blocked/confirm；弹窗期间 `oc-toasts is-under`（[client.js:1355-1362](plugins/dsh-ollama-cloud/client.js#L1355-L1362)）+ CSS `z-index:90 / pointer-events:none`（[client.js:1579-1583](plugins/dsh-ollama-cloud/client.js#L1579-L1583)，容器与 `.oc-toast` 双层禁用）→ 鼠标点不到撤销、视觉上被 scrim 压暗仍可见；关闭弹窗后条件移除恢复。
- `undoRemove` guard（[client.js:854-867](plugins/dsh-ollama-cloud/client.js#L854-L867)）：`isAdding || isBusy || dialog !== null || confirmRemove !== null`，覆盖并发写。
- Host：模块内串行队列 `withRouteWriteLock`（[index.js:566-578](plugins/dsh-ollama-cloud/index.js#L566-L578)）+ `updateRouteModels` 锁内“读→改→写”（[index.js:620-632](plugins/dsh-ollama-cloud/index.js#L620-L632)）覆盖全部写路径：add `1021`、remove `1064`（校验也在锁内）、probe `1104`、boot autoInstall `1284-1286`；`applyDeleteRouteProvider` 只由 update 内部调用（`626`）。异常后队列用 `.then(ok,err)` 复位，不卡死。
- **并发实测**：3 个 add 并发（`beam`/`muse-spark-open`/`kimi-k2.6`）→ 三条 stream 的 `modelCount` 依次 2→3→4，最终 4 个模型全在；3 个 remove 并发 → 全部 200、默认模型不受影响；结束后 profile 与备份逐字节一致。**未出现旧快照覆盖丢模型**。

## 4. 新发现（P3，11 条）

### Host（6）

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| HN1 | [index.js:574-578](plugins/dsh-ollama-cloud/index.js#L574-L578) | 锁非重入：task 内再调 `withRouteWriteLock` 会自锁死。当前调用图无嵌套（add/remove/probe/boot 的 update 回调都不写路由），属防御性风险 | 注释约束或加重入断言 |
| HN2 | [index.js:572](plugins/dsh-ollama-cloud/index.js#L572) | 锁是模块级全局：不同 `routeId` 的写也被串行（安全但过度串行）；前一 task 挂起时后续写无超时排队 | 按 routeId 分锁或加超时 |
| HN3 | [index.js:541-556](plugins/dsh-ollama-cloud/index.js#L541-L556)、`591-593` | 白名单未来漂移静默丢字段；`modelOverrides` 被删仅 `logger.warn`，用户不可见（本路由无功能损失） | 文档化；面板给出一次性提示 |
| HN4 | [index.js:1058-1060](plugins/dsh-ollama-cloud/index.js#L1058-L1060)、`1080-1091` | remove 的默认选择写不在锁内：并发两个 remove 时，后完成的 `saveSelection` 可能指向另一请求已删的模型（UI 顺序操作不触发） | 将 `saveSelection` 纳入锁或写后二次校验 |
| HN5 | [index.js:976](plugins/dsh-ollama-cloud/index.js#L976) | add 的 `installed` 快照在锁外：并发 add 同一 id 时 `skipped/added[]` 判定可能过期（重复 toast），最终列表因锁内 merge 正确 | 锁内重算 installed |
| HN6 | [index.js:245-265](plugins/dsh-ollama-cloud/index.js#L245-L265)、`495-512` | on/off 思考模型能力降级 + 路由级 `reasoning` 可能消失（见 §2 残留） | 产品确认并文档化 |

（另有 HN7：断开检查在 [index.js:1019-1022](plugins/dsh-ollama-cloud/index.js#L1019-L1022)、仅在进入锁前一次；锁排队期间刷新/关页仍会落盘，窗口比 v0.2.4 略大 → 归入未修 H2。）

### Client（5）

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| CN1 | [client.js:1369-1372](plugins/dsh-ollama-cloud/client.js#L1369-L1372) + `857` | **回归**：撤销先 `dismissToast` 再 `undoRemove`，guard 命中时 toast 已消失、undo 静默丢弃。触发：移除模型后 5 s 内点「测试连接/保存密钥/搜索开关/设为默认」等使 `isBusy` 为真（此时无弹窗，toast 完全可点）→ 无任何提示 | guard 通过后再 dismiss；或 busy 时禁用撤销按钮 |
| CN2 | [client.js:1362](plugins/dsh-ollama-cloud/client.js#L1362)、`1366-1379` | **回归**：`aria-hidden` 罩住带 `aria-live` 的容器，但撤销/关闭按钮仍在 tab 序中 → axe `aria-hidden-focus` 违规；且移除**默认模型**时 `pushToast`（`817`）发生在 confirm 关闭（`850-851`）之前，toast 可能在 aria-hidden 状态下插入 → 读屏可能完全不播报（v0.2.4 会播报） | 保留一个 sr-only live 节点；交互用 `inert`/摘除 tab |
| CN3 | [client.js:1214](plugins/dsh-ollama-cloud/client.js#L1214) | **回归（低风险）**：确认框打开时点被压暗的 toast 区域 → 命中 scrim `onClick`，确认框被关掉（用户本以为在点撤销） | is-under 时 scrim 忽略该区域，或 toast 区域 no-op |
| CN4 | [client.js:512-528](plugins/dsh-ollama-cloud/client.js#L512-L528)、`1170` | 运行开始时搜索框被禁用、焦点孤立到 body（靠下一次 Tab 收回） | running 变化时把焦点移到容器 |
| CN5 | [client.js:1529](plugins/dsh-ollama-cloud/client.js#L1529) | 焦点陷阱兜底时 `root` 聚焦但 `.oc-dialog:focus{outline:none}`，键盘用户看不到焦点 | 给兜底态一个可见 focus 样式 |

## 5. 旧 P3 现状（逐项）

### Host 19 项（v0.2.4 报告 §5）：已修 1

| # | 状态 | # | 状态 |
|---|---|---|---|
| H1 autoInstallRoute 空 models 被 pi-ai 拒 | 未修（`1284-1286`） | H11 probe 保留旧 maxTokens 不同步能力缓存 | 未修 |
| H2 断开写窗口 | 未修（`1019-1022`） | H12 并发读-改-写丢模型 | **已修（锁）** |
| H3 非法/超限 body 仍 500 且 stream 回 JSON | 未修（`887-901`、`1226-1235`） | H13 remove 先写路由后 saveSelection 无回滚 | 未修 |
| H4 probe 不存在模型仍 500、show 404 不短路 | 未修（`330`、`333-341`） | H14 `readJson` 上游响应无大小上限 | 未修（`161-169`） |
| H5 `state.lastError` 全局陈旧 | 未修（本轮实测命中：超大 body 后 `/status` 显示 `request body is too large`） | H15 `state.keyPresent` 死字段 + `/connection-test` 上游错误统一 500 | 未修 |
| H6 能力/目录缓存不按 baseURL/Key 隔离 | 未修（`200-212`、`409-421`） | H16 `attachApi` mount 异常静默吞掉 | 未修 |
| H7 探测失败缓存 24 h | 未修（`361-369`） | H17 用户可见文案仍含禁用词“路由” | 未修（`583/585/603/605`） |
| H8 `search()` 无独立超时 | 未修（`701`） | H18 批内失败时同批在飞请求不 abort | 未修 |
| H9 卸载删 `searchProvider` pin | 未修（`1252-1257`） | H19 未 export `Config` | 未修（`50-51`） |
| H10 `contextWindow` 0/浮点可致整次写失败 | 未修（`248`、`344`） | | |

### Client 20 项：已修 0、部分修 1

C1 流式 error 不 cancel reader 未修｜C2 409 焦点回退 未修｜C3 API Key label 未关联 未修｜C4 行按钮无模型名 未修｜C5 进度/行状态无播报 未修｜C6 toast 双 live region 未修（且新增 CN2）｜C7 无 `prefers-reduced-motion` 未修｜C8 sticky 顶栏无 scroll-margin 未修｜C9 `isDefaultModel` 只比 id 未修｜**C10 undo busy/计数 部分修**（guard 覆盖并发，但 skipped 仍报“已接入 0 个模型”，且引入 CN1）｜C11 目录请求无代际/abort 未修｜C12 目录错误无密钥入口 未修｜C13 加载中契约外 fallback 文案 未修｜C14 首胶囊缺「·」未修｜C15 添加流无客户端超时 未修｜C16 卸载后 setState/toast 定时器 未修｜C17 运行中 Esc 不 preventDefault 未修｜C18 弹窗不锁背景滚动 未修｜C19 死代码/空态隐藏添加按钮 未修｜C20 api 重试定时器/retryBoot 连点 未修。

## 6. 建议处理顺序

1. **CN1 撤销静默丢失**（修复引入，用户可感知的 UX 回归）——改为 guard 通过再 dismiss。
2. **H5 `state.lastError` 陈旧**（本轮实测会让面板顶部出现与当前操作无关的错误横幅）。
3. **CN2 `aria-hidden` + 可聚焦按钮 / live region 播报**（无障碍回归）。
4. **H3 请求体错误码**（400/413 替代 500；stream 也要回 NDJSON error）。
5. **H4 probe 不存在模型 404**（现在 500，0.4 s）。
6. **H1 autoInstallRoute**（空 `models: []` 必然被 pi-ai 拒，opt-in 功能不可用）与 **H10** 一起修。
7. 其余 P3 按契约影响与成本排期；HN1/HN2 可只加注释与断言。

## 7. 未验证项

- 浏览器键盘/读屏实机（GUI 需 `dsh web` token）：CN1–CN5、P2-2 的 `nodes=0` 分支、toast aria 播报时序均停留在代码/DOM/CSS 级推断；未截图、未点击。
- 非受管字段（`headers`/`compat` 等）的实际写保留：shell 无权向 profile 注入字段，保持代码级结论（白名单字段合法性已逐项对照 pi-ai schema）。
- boot `autoInstallRoute`、多 profile/多实例下的锁行为、长时间运行的缓存过期/失败缓存，未实跑。
- 真实 add/remove 已实测并用备份还原 profile（逐字节一致）；`/key`、`/search-toggle`、`/default-model` 未调，避免改动用户配置。
- 未验证 Windows/窄屏视觉；Client 新 bundle 需**刷新页面**后生效。
