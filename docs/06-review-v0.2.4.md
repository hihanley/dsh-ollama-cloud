# dsh-ollama-cloud v0.2.4 · 独立评审报告

评审日期：2026-11-02　评审对象：`plugins/dsh-ollama-cloud/`（当前安装态 v0.2.4）
评审方式：全文静态评审 + 契约逐条核对 + DSH 本体源码（`app.asar` 解包）API 核验 + 真实 Host 非破坏性实测 + 两路独立评审（Host/Client 各一名）交叉复核，由 Lead 逐条复核后定稿。

## 0. 快照与实测基线

| 文件 | 版本 | 行数 | sha256 |
|---|---|---|---|
| `plugins/dsh-ollama-cloud/index.js` | 0.2.4 | 1210 | `be9c75f58827633e71c88b601978aeff2ae6004dc1700596e0bcc1de100a733b` |
| `plugins/dsh-ollama-cloud/client.js` | 0.2.4 | 1595 | `8315010d35848339b764489fe0c03181e12e60896f259238540bef1a35685790` |
| `plugins/dsh-ollama-cloud/package.json` | 0.2.4 | — | `84d83d94…` |
| 实况 Host | `http://127.0.0.1:52634/ollama-cloud/api` → `version:"0.2.4"`，路由单模型 `deepseek-v4.1-flash`，`defaultReasoning:"high"` | — | — |
| profile 配置 | `~/.dsh/profiles/desktop/cordis.patch.yml` sha256 `bea3f8d2…c0b4441`（评审全程未变，**本次评审未写 profile**） | — | — |

**验证范围**：`node --check` 两文件通过；端点/数据形状/错误码/文案逐条核对；真实 Host 只做**不写配置**的调用（`/status`、`/catalog`、`/models/add` 已接入或 not-found id、`/models/remove` 不存在 id、`/models/probe` **未接入模型**（契约 §2.5：未接入只返回数据、不写路由）、非法 Content-Type/Origin/未知端点/空 body/超限 body）；对 `gemma4:31b`、`nemotron-3-nano:30b`、`muse-spark-open`、`kimi-k3`、`clef:27b` 等未接入模型调用 `/models/probe` 仅读元数据。测试前后 profile 配置 hash 未变。

**未做**：浏览器视觉/键盘实机验收（GUI 需要 `dsh web` 鉴权 token，shell 侧拿不到，未截图/未点击）；任何会写 profile 的合法 add/remove/key/toggle/default 路径未实跑（见 §6）。

---

## 1. 结论摘要

| 级别 | 数量 | 说明 |
|---|---|---|
| **P1** | 1 | 思考档位只有 `off` 的模型（如 `gemma4:31b`、`nemotron-3-nano:30b`）会让**整次** `/models/add` 被 `pi-ai` 严格校验拒绝：500/流式 error，且同批其它模型一起不落盘 |
| **P2** | 3 | H3 修复引入 `modelOverrides` 冲突回归（手改过该字段的用户后续模型写全部 500）；添加进行中焦点陷阱可逃逸到背景可操作控件；toast 浮在 modal 之上，撤销可在弹窗期间触发并发写 |
| **P3** | 39（Host 19 / Client 20） | 错误码/缓存/超时/并发读改写/autoInstallRoute、a11y、主题与细节打磨；含上轮遗留项，见 §5 |

**总体判断**：v0.2.4 对上一轮 P1/P2（H1–H6、C1–C6）的修复**基本成立**：not-found 流事件、Origin/Content-Type 加固、50 上限、probe 保留旧上限、主题 token、404 重试收窄、busy 分槽均已在代码或实测中确认；契约端点 9/9、文案逐字一致、首屏零外网（0.6–1.4 ms）都保持。**当前唯一会直接卡住用户操作的功能性错误是 P1**：目录里可选的 on/off 思考模型无法添加，且会拖垮同批添加；建议优先修 P1，再处理 3 条 P2，其余 P3 排期。

---

## 2. P1：只有 `off` 档位的模型让整批添加失败（500）

**位置**：Host [`index.js:238-249`](plugins/dsh-ollama-cloud/index.js#L238-L249)（`parseShowMetadata` 生成 `reasoningEfforts`）、[`index.js:338-354`](plugins/dsh-ollama-cloud/index.js#L338-L354)（装配 route 条目并写缓存）、[`index.js:519-539`](plugins/dsh-ollama-cloud/index.js#L519-L539)（`writeRouteModels` 原子写）；Client 目录行 [`client.js:1094-1123`](plugins/dsh-ollama-cloud/client.js#L1094-L1123)（这些模型在添加弹窗里可选）。

**证据链**：

1. **真实 Ollama 元数据**：对**未接入**模型调用 `POST /models/probe`（不写路由，实测后 `/status` 仍为单模型）：

   | 模型 | `contextWindow` | `reasoningEfforts` |
   |---|---|---|
   | `gemma4:31b` | 262144 | `{"off":"off"}` ← 只有 off |
   | `nemotron-3-nano:30b` | —（实测 200） | `{"off":"off"}` ← 只有 off |
   | `kimi-k3` | — | `{"off":"off","low":"low","high":"high","max":"max"}` |
   | `muse-spark-open` | — | `{"off":"off","low":"low","medium":"medium","high":"high","max":"max"}` |
   | `clef:27b` | — | 无该字段 |

   `parseShowMetadata` 把 `show.thinking.values` 中的 `false` 映射成 `off`（[`index.js:241-243`](plugins/dsh-ollama-cloud/index.js#L241-L243)），于是 on/off 思考模型得到 `{ off: 'off' }` 并原样写进 route。

2. **`pi-ai` 严格校验拒绝该形状**：`@deepseek-ai/dsh-llm-pi-ai` 的 `resolveModelReasoning` 对“只声明 off”的条目直接抛错：`model "…" reasoningEfforts offers no level beyond "off"; declare a thinking level, or set reasoningEfforts to false for a non-reasoning model`（解包源码 `.tmp-inspect/asar-src/.../dsh-llm-pi-ai/lib/index.js:597`）。

3. **校验发生在落盘前**：`configEditor.edit` 在写文件前执行 `fiber.ctx.waterfall(fiber, "internal/config", …)`；`llm-pi-ai` 在该 waterfall 里跑 `Config(raw)` + `assertServiceable`（`dsh-config-editor/lib/index.js:82`；`dsh-llm-pi-ai/lib/index.js:2885-2891`）。因此 `writeRouteModels` 的 `editor.edit` 会抛错。

4. **一次写入、整批失败**：`/models/add` 在全部解析完后**一次** `editor.edit` 写整张模型表（契约 §2.3 行为 5）。只要所选模型里有任意一个 on/off 思考模型，本次 edit 被拒 → 非流式 500、流式 `{"type":"error"}`，**同批其它模型也全部不写**。

**影响**：目录里 25 个模型中至少 2 个（`gemma4:31b`、`nemotron-3-nano:30b` 已实测确认，其余未逐一探测）无法添加；用户勾选它们（常与其他模型一起勾选）后点“添加”，看到“出错了/添加失败”，重试仍失败，只能逐个猜测排除。违反契约 §2.1.1 的意图——“没写 `reasoningEfforts` 的模型按非推理模型处理”，本应可添加。

**修复建议**：`parseShowMetadata`（以及缓存回读的 [`capabilityToModel:219-228`](plugins/dsh-ollama-cloud/index.js#L219-L228)）只在**存在 off 之外的档位**时才输出 `reasoningEfforts`；只有 `off`/`false` 时省略该字段（等价非推理），或写 `reasoningEfforts: false`。注意失败路径已在 `resolveModel` 里把坏元数据写进 24h 能力缓存（[`index.js:346-354`](plugins/dsh-ollama-cloud/index.js#L346-L354)），修复要同时兜住缓存回读，Host 重载/重启后内存缓存自然清空。

**置信度：高**（元数据、pi-ai 校验、落盘前 waterfall 三段均为实码/实测；仅“实跑 add 看 500”为避免写 profile 未做）。

---

## 3. P2

### P2-1 H3 回归：保留 `modelOverrides` 会让手改过该字段的路由后续写入全部 500

**位置**：[`index.js:530-535`](plugins/dsh-ollama-cloud/index.js#L530-L535)（`preserved` 整体展开保留非受管字段）。

**问题**：v0.2.4 为修 H3 改为“以既有 provider 条目为底、保留用户手改字段”。但 `pi-ai` 对 `modelOverrides` 有硬约束（解包源码 `dsh-llm-pi-ai/lib/index.js:660-666`）：route 不在已装目录时，任何 `modelOverrides` 都 invalid（“installed catalog does not describe this route”）；且 `modelOverrides` 与 `models` 列表并存也 invalid。`ollama` 不在 pi-ai 的 90 个内置 provider 目录里，所以只要用户在设置/补丁里给 `providers.ollama` 加过 `modelOverrides`，之后任何 add/remove/probe 触发的整次 `editor.edit` 都会在校验阶段失败。

**影响**：H3 修复前是“静默丢掉该字段、写入成功”，修复后变成“整次写入失败”；属于修复引入的回归，触发条件是用户手改配置（概率低于 P1，但一旦触发，面板全部写操作不可用）。

**修复建议**：不要无条件 spread 所有非受管字段；改为白名单保留（`headers`、`timeoutMs`、`compat`、`cacheRetention`、`streamIdleTimeoutMs` 等已知安全字段），对 `modelOverrides` 等与 `models` 列表冲突的字段显式丢弃并（可选）在 `lastError` 提示；或把 override 合法地折进 `models` 条目。若采用白名单，同步契约 §2.3 行为 6 的措辞。

**置信度：高**（校验规则与写入路径均为实码；触发需手改配置，未实跑）。

### P2-2 添加进行中焦点陷阱失效，Tab 可逃逸到背景可操作控件

**位置**：Client [`client.js:547-581`](plugins/dsh-ollama-cloud/client.js#L547-L581)（焦点陷阱；`nodes.length === 0` 时直接 `return`，[`561-562`](plugins/dsh-ollama-cloud/client.js#L561-L562)）；添加弹窗运行中把 ×、搜索框、刷新、checkbox、取消、主按钮全部 `disabled`（[`1115`](plugins/dsh-ollama-cloud/client.js#L1115)、[`1146`](plugins/dsh-ollama-cloud/client.js#L1146)、[`1160`](plugins/dsh-ollama-cloud/client.js#L1160)、[`1166`](plugins/dsh-ollama-cloud/client.js#L1166)、[`1190`](plugins/dsh-ollama-cloud/client.js#L1190)、[`1194`](plugins/dsh-ollama-cloud/client.js#L1194)）。

**问题**：`submitAdd` 只设置 `addProgress`，不占用 `busy`（[`662-668`](plugins/dsh-ollama-cloud/client.js#L662-L668)）；点击“添加 N 个”后该按钮立即被禁用，浏览器把焦点交给 `body`。此时按 Tab，keydown 处理器发现弹窗内可聚焦节点为 0，直接 return 而不 `preventDefault`，焦点按默认顺序进入背景。背景的“设为默认”“重新读取”“保存密钥”“测试连接”“搜索开关”此时都可聚焦/可激活（添加/移除入口被 `dialog` guard 挡住，其余没有）。

**影响**：违反契约 §3.5“Tab/Shift+Tab 在弹窗根节点与首尾控件处环绕，不可逃逸”；键盘/读屏用户可在流式 add 期间触发背景 POST（`/default-model`、`/models/probe`、`/key`、`/search-toggle`、`/connection-test`），与 add 的配置写入并发。

**修复建议**：`nodes.length === 0` 时 `event.preventDefault()` 并把焦点放回 `dialogRef.current`（根节点 `tabIndex=-1`）；或运行中保留“取消”为可聚焦的 `aria-disabled` + 点击 no-op；弹窗打开时给背景加 `inert`。

**置信度：高**（代码路径确定；“聚焦控件被禁用后失焦到 body”是浏览器标准行为，未实机验证）。

### P2-3 toast 层浮在 modal 遮罩之上，撤销可在弹窗期间触发并发写

**位置**：Client [`client.js:1565-1566`](plugins/dsh-ollama-cloud/client.js#L1565-L1566)（`.oc-toasts{z-index:120}`、`.oc-toast{pointer-events:auto}`）vs [`1512`](plugins/dsh-ollama-cloud/client.js#L1512)（`.oc-dialog-layer{z-index:100}`）；toast 常渲染 [`1345-1366`](plugins/dsh-ollama-cloud/client.js#L1345-L1366)；撤销 toast 生命周期 5 s（[`807`](plugins/dsh-ollama-cloud/client.js#L807)、[`847-857`](plugins/dsh-ollama-cloud/client.js#L847-L857)）。

**问题**：非默认模型移除成功后的“撤销”toast 存活 5 s；若用户随即打开“添加模型”弹窗，toast 仍在遮罩之上且鼠标可点。点撤销走 `POST /models/add`，Host 写路由是“先读已接入列表、再整表 write”的两次读改写（[`index.js:886-951`](plugins/dsh-ollama-cloud/index.js#L886-L951)、[`519-539`](plugins/dsh-ollama-cloud/index.js#L519-L539)），与弹窗正在跑的流式 add 并发时可能互相覆盖（丢模型）。同时它破坏了“同一时刻只允许一个 aria-modal 弹层”的模态语义。

**修复建议**：`modalKey` 非空时把 toast 容器降到遮罩下或 `pointer-events:none`（文字仍可见）；或 `submitAdd` 运行期间给撤销加 guard / 占用 `busy`。

**置信度**：DOM/CSS 高；并发丢写为推断（中）。

---

## 4. v0.2.4 修复核验（H1–H6 / C1–C6）

| 项 | 结论 | 证据 |
|---|---|---|
| H1 not-found 也发流事件 | **成立** | 实测 `start{total:1}` → `{"type":"model","id":"definitely-not-a-real-model-xyz-123","ok":false,"skipped":"not-found"}` → `done`（`done.skipped` 含 `{reason:"not-found"}`）；非流式 200 `added:[]` |
| H2 probe 保留已知 maxTokens | **成立（代码级）** | [`index.js:1016-1027`](plugins/dsh-ollama-cloud/index.js#L1016-L1027)：本次探测失败且旧条目有 `maxTokens` 时按新 `contextWindow` clamp 保留；写回路径未实跑。残留缺口见 §5-H11 |
| H3 写回保留用户非受管字段 | **部分成立** | headers/timeoutMs 等正常保留；但 `modelOverrides` 等冲突字段会造成整次写入失败（P2-1） |
| H4 断开中止且不写配置 | **部分成立** | [`index.js:907-910`](plugins/dsh-ollama-cloud/index.js#L907-L910)+[`936-939`](plugins/dsh-ollama-cloud/index.js#L936-L939)：解析阶段 abort 生效；`writeRouteModels`（含 file lock/reconcile，约 100 ms）内部无中止检查，仍有 TOCTOU 窗口（§5-H2）；批内某模型失败时同批在飞请求也不 abort |
| H5 本地 API 加固 | **成立** | 实测：`Origin: http://evil.example` / `http://localhost:3000` / `null` / `http://127.0.0.1:9999` → 403；`http://127.0.0.1:52634`、`http://localhost:52634`、无 Origin → 200；`text/plain` / 无 Content-Type → 415；所有响应（含 4xx/5xx）均 `cache-control: no-store`；DNS rebinding 被“hostname 必须是字面 loopback 且 `origin.host === Host`”挡住；无 token 属契约明示的同用户信任模型 |
| H6 单次添加 50 上限 | **成立** | 51 个 id → `400 {"code":"TOO_MANY_MODELS","error":"一次最多添加 50 个模型"}`，0.6 ms，无上游请求 |
| C1 深色遮罩 | **成立** | `.oc-scrim` 用 `--dsw-alias-bg-mask-3`（浅/深均 `#0000007a`） |
| C2 浅色骨架/hover 可见 | **成立** | 骨架 `--dsw-alias-bg-skeleton`（浅 `#0000000a`/深 `#ffffff14`）、hover `--dsw-alias-interactive-bg-hover`（浅 `#2631480f`/深 `#ffffff14`）、danger hover `#ec13130d`/`#f25a5a26`，token 实值均非白 |
| C3 `api()` 404 重试收窄 | **成立** | [`client.js:201`](plugins/dsh-ollama-cloud/client.js#L201)：仅 GET 404 重试，POST 404 立即返回 |
| C4 busy 分槽 | **成立** | `busy` 为对象分槽（[`397`](plugins/dsh-ollama-cloud/client.js#L397)、[`467-481`](plugins/dsh-ollama-cloud/client.js#L467-L481)），`finally` 只清自己的 tag |
| C5 焦点陷阱/弹层互斥 | **部分成立** | 三入口互斥与首尾环绕在（[`625`](plugins/dsh-ollama-cloud/client.js#L625)、[`643`](plugins/dsh-ollama-cloud/client.js#L643)、[`826`](plugins/dsh-ollama-cloud/client.js#L826)）；但运行中 `nodes=0` 仍可逃逸（P2-2），确认框根节点聚焦无可见焦点 |
| C6 触屏/窄屏 tooltip | **成立** | `@media (hover:none)` 行操作常显（[`1588-1590`](plugins/dsh-ollama-cloud/client.js#L1588-L1590)）；`@media(max-width:760px)` tooltip 左对齐（[`1584-1585`](plugins/dsh-ollama-cloud/client.js#L1584-L1585)） |

另：v0.2.4 对契约 §2.1.1 “交集只剩 off 不写”的修正成立（[`index.js:484-486`](plugins/dsh-ollama-cloud/index.js#L484-L486)）。

---

## 5. P3 清单

### Host

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| H1 | [`index.js:1189-1209`](plugins/dsh-ollama-cloud/index.js#L1189-L1209)、[`519-539`](plugins/dsh-ollama-cloud/index.js#L519-L539) | **autoInstallRoute 实际不可用**：boot 写 `models: []` 的 provider 壳，但 `pi-ai` 对“解析不出任何模型”的已声明路由直接 invalid（`dsh-llm-pi-ai/lib/index.js:678`；`ollama` 不在其 90 个内置 provider 中）→ 启动写入必失败，仅 `logger.warn`；impl-report §4.3“只建空 provider 壳”不成立 | 要么删除该配置项，要么改成写一个占位模型/明确不支持的文档 |
| H2 | [`index.js:907-910`](plugins/dsh-ollama-cloud/index.js#L907-L910)、[`936-939`](plugins/dsh-ollama-cloud/index.js#L936-L939) | H4 残留：断开检查在 `writeRouteModels` 之前一次性完成，写入窗口内刷新/关页仍会落盘（窗口约 100 ms） | 写前/`edit` 回调前再查 `signal.aborted`/`response.destroyed`，或把 signal 传入写函数 |
| H3 | [`index.js:804-818`](plugins/dsh-ollama-cloud/index.js#L804-L818)、[`1137-1148`](plugins/dsh-ollama-cloud/index.js#L1137-L1148) | 非法 JSON → **500**（实测 `{bad` → 500），1.1 MB 超限 body → **500**（实测），语义应为 400/413；`?stream=1` 时也回 JSON 而非 NDJSON error | `readBody` 错误带 `httpStatus`（400/413），stream 模式回 error 行 |
| H4 | [`index.js:299-356`](plugins/dsh-ollama-cloud/index.js#L299-L356)、[`1143`](plugins/dsh-ollama-cloud/index.js#L1143) | `/models/probe` 一个已不存在的模型：实测 **500，耗时 8.0 s**；`resolveModel` 抛的 `error.status=404` 未映射（处理器只认 `httpStatus`），且 show 404 后仍等 probe 超时（`Promise.all` 无短路） | show 404 直接短路并回 404；`httpStatus`/`status` 统一映射 |
| H5 | [`index.js:54-59`](plugins/dsh-ollama-cloud/index.js#L54-L59)、[`860`](plugins/dsh-ollama-cloud/index.js#L860)、[`1052`](plugins/dsh-ollama-cloud/index.js#L1052)、[`1138`](plugins/dsh-ollama-cloud/index.js#L1138) | `state.lastError` 全局共享且陈旧：一次非法请求后 `/status.lastError` 残留（实测）；catalog 成功、全 skipped 的 add 不清空；并发会话的错误会串到彼此 `/status` | 成功路径统一清空，或该状态只用于日志不进 `/status` |
| H6 | [`index.js:200-212`](plugins/dsh-ollama-cloud/index.js#L200-L212)、[`394-406`](plugins/dsh-ollama-cloud/index.js#L394-L406) | 缓存不按配置隔离：能力缓存只按 model id（换 baseURL/apiBase 后 24 h 内仍命中旧端点元数据）；catalog 全局缓存（换 Key 后 5 min 内返回旧账号目录），并发冷请求无 in-flight 合并 | 缓存键加 `baseURL｜apiBase`，换 Key/配置时清空；补 in-flight 去重 |
| H7 | [`index.js:346-354`](plugins/dsh-ollama-cloud/index.js#L346-L354) | 探测失败结果也缓存 24 h（`probeFailed`）；一次网络抖动会让该模型 24 h 内按默认 131072/32768 添加（实测 `gpt-oss:20b` 首次 show 5 s 超时进入缓存） | 失败缓存改短 TTL（如 5 min）或下次 add 重试 |
| H8 | [`index.js:618-678`](plugins/dsh-ollama-cloud/index.js#L618-L678) | 搜索 `search()` 无独立超时，只依赖调用方 signal；无 signal 时可无限挂起 | 加 `AbortSignal.timeout`（与 fetch 类实现一致） |
| H9 | [`index.js:1162-1170`](plugins/dsh-ollama-cloud/index.js#L1162-L1170) | 卸载时删掉属于自己的 `searchProvider` pin → 禁用再启用插件后搜索开关变关 | 卸载保留 pin，或把该语义写入产品说明 |
| H10 | [`index.js:232-234`](plugins/dsh-ollama-cloud/index.js#L232-L234)、[`329`](plugins/dsh-ollama-cloud/index.js#L329) | show 的 `context_length` 只判 `Number.isFinite`，0/负数/浮点会产出非法 `contextWindow`；`pi-ai` 要求正整数 → 整次写入失败 | 非正整数时回落 `defaultContextWindow`；`maxTokens` 同理 |
| H11 | [`index.js:1016-1027`](plugins/dsh-ollama-cloud/index.js#L1016-L1027) vs [`346-354`](plugins/dsh-ollama-cloud/index.js#L346-L354) | H2 残留：probe 失败时路由条目保留旧上限，但能力缓存仍写 `probeFailed+32768`；移除后 24 h 内重加同一模型会丢掉保留的上限 | 保留旧上限时同步修正缓存条目 |
| H12 | [`index.js:886-951`](plugins/dsh-ollama-cloud/index.js#L886-L951)、[`973-1007`](plugins/dsh-ollama-cloud/index.js#L973-L1007)、[`1010-1030`](plugins/dsh-ollama-cloud/index.js#L1010-L1030) | add/remove/probe 的“读列表→整表写”无并发保护：两个写操作并发时后写者用旧快照覆盖，可能丢模型 | 在 `editor.edit` 回调里基于 `current` 合并，或加进程内写锁 |
| H13 | [`index.js:993-1005`](plugins/dsh-ollama-cloud/index.js#L993-L1005) | 移除默认模型：先写路由、再 `saveSelection`；若后者失败，默认选择指向已移除模型（悬空） | `saveSelection` 失败时回滚路由写入 |
| H14 | [`index.js:161-169`](plugins/dsh-ollama-cloud/index.js#L161-L169) | `readJson` 用 `response.text()` 无大小上限；上游异常大响应可撑爆内存（上游可信，风险低） | 加最大字节数限制 |
| H15 | [`index.js:54-59`](plugins/dsh-ollama-cloud/index.js#L54-L59)、[`131-143`](plugins/dsh-ollama-cloud/index.js#L131-L143)、[`865-878`](plugins/dsh-ollama-cloud/index.js#L865-L878) | `state.keyPresent` 只写不读（死状态）；`/connection-test` 对 401/403/5xx/超时统一 500 无 code（catalog 是 502） | 删除死字段；上游状态分类（401/403→502+code、超时→504） |
| H16 | [`index.js:688-729`](plugins/dsh-ollama-cloud/index.js#L688-L729) | `attachApi` 的 mount 异常被 `try/catch` 吞掉且不重试（如路由已被占用），API 静默缺失 | 记录日志 + 有限重试 |
| H17 | [`index.js:522/524/544/546`](plugins/dsh-ollama-cloud/index.js#L522-L546) | 用户可见错误文案含禁用词“路由”（“配置编辑器不可用，无法写入路由”等 4 处），经 Client 错误条进入默认视图 | 改为“无法保存接入的模型/无法写入模型配置” |
| H18 | [`index.js:364-391`](plugins/dsh-ollama-cloud/index.js#L364-L391) | 批内某模型非 404 失败时 `Promise.all` 直接 reject，同批其它在飞 show/probe 不被 abort，其回调可能继续写已关闭响应 | 批内共享一个 AbortController，失败时 abort 同伴 |
| H19 | [`index.js:1152`](plugins/dsh-ollama-cloud/index.js#L1152)、`package.json` | 未 `export const Config`：插件配置无 schema，Plugin Manager 不展示字段、非法值靠 `normalizeOptions` 静默 clamp | 按插件规范补 `Config`（schemastery），或明确记录“故意无 schema” |

### Client

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| C1 | [`client.js:762-791`](plugins/dsh-ollama-cloud/client.js#L762-L791) | 流式 `error` 行抛错后 `reader` 未 `cancel()`（只有 done 成功路径 cancel）；重试会再开一条流（上轮 C7 未修） | `finally` 统一 `reader?.cancel().catch(()=>{})` |
| C2 | [`client.js:810-814`](plugins/dsh-ollama-cloud/client.js#L810-L814)、[`640-646`](plugins/dsh-ollama-cloud/client.js#L640-L646)、[`512-528`](plugins/dsh-ollama-cloud/client.js#L512-L528) | 移除默认模型收到 409 `LAST_MODEL` 转阻止框时，`lastFocusRef` 记的是即将卸载的确认框内元素；关闭阻止框焦点回落到“＋ 添加模型”而非触发的行内“移除”（上轮 C9） | 保留原始触发元素引用，阻止框关闭后回填 |
| C3 | [`client.js:999-1011`](plugins/dsh-ollama-cloud/client.js#L999-L1011) | “API Key” label 未与 input 关联（无 `htmlFor/id`），点 label 不聚焦，读屏靠 placeholder（上轮 C15） | 加 `htmlFor`+`id` 或 `aria-label` |
| C4 | [`client.js:256-264`](plugins/dsh-ollama-cloud/client.js#L256-L264)、[`946-957`](plugins/dsh-ollama-cloud/client.js#L946-L957) | 每行的“设为默认/移除”按钮无模型名，读屏列表出现多个同名按钮 | `aria-label={`${label} ${model.id}`}` |
| C5 | [`client.js:1176-1184`](plugins/dsh-ollama-cloud/client.js#L1176-L1184)、[`1098-1107`](plugins/dsh-ollama-cloud/client.js#L1098-L1107)、[`1274-1283`](plugins/dsh-ollama-cloud/client.js#L1274-L1283)、[`1169-1173`](plugins/dsh-ollama-cloud/client.js#L1169-L1173) | 进度条无 `aria-valuetext`，逐行状态变化不播报；错误 banner/弹窗错误无 `role=alert`；全文件仅 toast 一处 live region（上轮 C16/C17） | 进度文本 `role=status` + `aria-valuetext`；错误加 `role=alert` |
| C6 | [`client.js:1345-1366`](plugins/dsh-ollama-cloud/client.js#L1345-L1366) | toast 容器 `aria-live=polite` 与每个 toast `role=status` 嵌套，部分读屏重复播报（上轮 C21） | 二选一 |
| C7 | [`client.js:1531-1532`](plugins/dsh-ollama-cloud/client.js#L1531-L1532)、[`1548`](plugins/dsh-ollama-cloud/client.js#L1548)、[`586`](plugins/dsh-ollama-cloud/client.js#L586) | 无 `prefers-reduced-motion`：骨架 pulse、spinner、进度条、开关、tooltip、smooth scroll（上轮 C18） | 加 reduce 媒体查询 |
| C8 | [`client.js:1414`](plugins/dsh-ollama-cloud/client.js#L1414)、[`583-588`](plugins/dsh-ollama-cloud/client.js#L583-L588) | sticky 顶栏 + `scrollIntoView({block:'nearest'})` 无 `scroll-margin-top`，胶囊定位目标可能被吸顶头遮住（上轮 C23，待实测） | 给定位目标加 `scroll-margin-top` |
| C9 | [`client.js:658-660`](plugins/dsh-ollama-cloud/client.js#L658-L660)、[`925`](plugins/dsh-ollama-cloud/client.js#L925)、[`831`](plugins/dsh-ollama-cloud/client.js#L831) | `isDefaultModel` 只比 model id、不比 provider：跨 provider 同名 id 会误标“★ 默认”、隐藏“设为默认”、误触发替换确认（上轮 C14） | 同时比较 `defaultSelection.provider` |
| C10 | [`client.js:847-857`](plugins/dsh-ollama-cloud/client.js#L847-L857) | 撤销无 busy/去重，连点可发两次 `POST /models/add`；重加被 skipped 仍 toast“已接入 0 个模型”（上轮 C19） | 走 busy、按 `added/skipped` 如实提示 |
| C11 | [`client.js:597-621`](plugins/dsh-ollama-cloud/client.js#L597-L621)、[`530-537`](plugins/dsh-ollama-cloud/client.js#L530-L537) | catalog 请求无代际/Abort：关→再开弹窗时旧响应可能覆盖新一次结果（上轮 C10） | AbortController + 递增 requestId |
| C12 | [`client.js:1079-1089`](plugins/dsh-ollama-cloud/client.js#L1079-L1089) | 目录 401/502 时弹窗内没有“去填写/更新密钥”入口（`fillKey` 只在无 Key 时出现）（上轮 C11） | 错误态总是给密钥入口 |
| C13 | [`client.js:52-53`](plugins/dsh-ollama-cloud/client.js#L52-L53)、[`1070-1072`](plugins/dsh-ollama-cloud/client.js#L1070-L1072) | 加载中用契约未列的 fallback 文案“从 ollama.com 的模型中选择。”（上轮 C12） | 加载中不显示说明，或补进契约 |
| C14 | [`client.js:1289-1297`](plugins/dsh-ollama-cloud/client.js#L1289-L1297) | 首个状态胶囊缺契约写的“·”分隔符（`已连接 · ollama.com`）（上轮 C22；设计稿也无，属口径冲突） | 统一实现或契约 |
| C15 | [`client.js:662-795`](plugins/dsh-ollama-cloud/client.js#L662-L795)、[`1190-1194`](plugins/dsh-ollama-cloud/client.js#L1190-L1194)、[`530-537`](plugins/dsh-ollama-cloud/client.js#L530-L537) | 添加流无客户端超时：上游/流一旦挂起，弹窗长期处于 running，而 ×、取消、Esc 全部禁用/不响应，只能刷新页面 | 加客户端总超时，或 running 时保留可用的“取消”（abort fetch） |
| C16 | [`client.js:674-684`](plugins/dsh-ollama-cloud/client.js#L674-L684)、[`797-822`](plugins/dsh-ollama-cloud/client.js#L797-L822)、[`847-857`](plugins/dsh-ollama-cloud/client.js#L847-L857)、[`451-459`](plugins/dsh-ollama-cloud/client.js#L451-L459) | 卸载后 `setState`/`pushToast` 未判 `aliveRef`；恰在响应后卸载会在已清空的 timer map 里新建 4 s 定时器 | 写 state/建 toast 前判 `aliveRef` |
| C17 | [`client.js:550-556`](plugins/dsh-ollama-cloud/client.js#L550-L556) | 添加进行中按 Esc 直接 return、不 `preventDefault`（外层未找到 Escape 处理器，故后果待测）（上轮 C8） | 进行中也 `preventDefault` |
| C18 | [`client.js:1126-1130`](plugins/dsh-ollama-cloud/client.js#L1126-L1130)、[`1512-1514`](plugins/dsh-ollama-cloud/client.js#L1512-L1514) | 弹窗打开时未锁背景滚动（遮罩不阻止 wheel/触控滚动），长页面可滚动到弹窗外内容（上轮 C24） | 打开时给滚动容器 `overscroll-behavior:contain` 或锁 body |
| C19 | [`client.js:234-254`](plugins/dsh-ollama-cloud/client.js#L234-L254)、[`960-969`](plugins/dsh-ollama-cloud/client.js#L960-L969)、[`1329-1338`](plugins/dsh-ollama-cloud/client.js#L1329-L1338) | 死代码：`button()` 的 `danger/expanded/controls`、`.oc-btn-danger` 无调用；空态隐藏卡头“＋ 添加模型”（上轮 C13/C20，属设计延伸） | 清理或补契约例外说明 |
| C20 | [`client.js:189-215`](plugins/dsh-ollama-cloud/client.js#L189-L215)、[`917-922`](plugins/dsh-ollama-cloud/client.js#L917-L922) | `api()` 的 GET 404 重试定时器不可取消、`retryBoot` 可连点并发 GET（低风险） | 重试前判 alive/取消旧定时器 |

---

## 6. 契约符合性通过项（供验收引用）

| 检查项 | 结果 |
|---|---|
| 端点 9 个（status/catalog/add/remove/probe/connection-test/key/search-toggle/default-model） | ✅ 全部实现；`GET /models`、`POST /route`、`/search`、`/chat`、旧 `/probe` 实测均 404 |
| `GET /status` 零外网、`models` 来自路由配置、`maxTokens` 缺省语义 | ✅ 实测 0.6–1.4 ms，字段集与契约 §2.1 一致；`route.defaultReasoning:"high"` |
| `/catalog` 5 分钟缓存、`?refresh=1`、无 Key 400、上游失败 502 | ✅ 缓存命中 0.5–0.9 ms；冷/refresh 1–3.2 s（网络波动）；代码核对 400/502 |
| `/models/add` 已接入去重、not-found、50 上限、原子写、排序、clamp、degraded/note | ✅ 已接入实测 `start total:0` + `done skipped:[already-added]`，1.2 ms 不写；not-found 流事件符合；`probeMaxOutput` 唯一调用点为 `resolveModel` |
| `/models/remove` 404/409/400 顺序与 code | ✅ 实测 404 `NOT_INSTALLED`、409 `LAST_MODEL`（文案逐字），配置未变 |
| `/models/probe` 强制重读、未接入不写 | ✅ 未接入实测 200 只回数据，路由未变 |
| 所有响应 `cache-control: no-store` | ✅ JSON 与 NDJSON 均带（含 4xx/5xx） |
| 安全：Origin 同源精确匹配、POST 强制 JSON、无 GET 泄密 | ✅ 实测 403/415 矩阵；错误信息不含密钥；`/status` 只输出 `keyPresent` |
| Client §3.1 只调 `/status`、失败不白屏 | ✅ 启动仅 1 个 `/status` |
| Client §3.2 三胶囊/模型卡/空态/设置区常显/无诊断区/宽度对齐/border-l2 | ✅（空态隐藏卡头添加按钮为设计延伸，见 C19） |
| Client §3.3 弹窗懒加载/骨架/搜索/刷新/已接入禁用/两列工具条/流式进度/运行中禁用/Esc | ✅ 逻辑在；可访问性与超时缺口见 P2-2/P3-C15 |
| Client §3.4 移除/默认/最后模型/撤销 | ✅ |
| Client §4 中文文案逐字一致、中英一致、禁用词 0 | ✅ 脚本比对 0 缺失；zh/en 83/83 键一致；client.js 禁用词/旧端点 0 处（Host 错误文案的“路由”见 H17） |
| Client API：slots/locale 注册 | ✅ 与 slot 契约及官方 `dsh-client-ui-plugin-manager` 范例一致；sidebar id 与 main key 同为 `ollama-cloud`；label thunk 由 sidebar 在 locale 订阅中重读；`--dsw-alias-*` token 全部真实存在，无硬编码色值 |
| 自检：`node --check`、`probeMaxOutput` 调用点、无旧端点残留 | ✅ |

**性能实测**：`/status` 0.6–1.4 ms（零外网）；`/catalog` 热 0.5–0.9 ms、冷/refresh 1.0–3.2 s；`/connection-test` 0.55 s / 25 模型；add 已接入 1–2 ms；not-found add 0.9–2.1 s。v1 的 16 s 冷路径未复现。

---

## 7. 未验证项

1. **浏览器视觉/键盘验收**：GUI 需要 `dsh web` 鉴权 token，shell 侧拿不到；未截图、未点击。960/720 无横向滚动、深/浅主题对比、骨架/遮罩/tooltip 位置、sticky 顶栏、对话框滚动，均为代码/token 级推断。
2. **所有写 profile 的路径**：合法 add/remove 的真实写回、`/models/probe` 已接入写回、`/key`、`/search-toggle`、`/default-model`、H2 写回、H4 真实断开中止均未实跑（评审期间 profile 配置 hash 未变）。
3. **P1 的 500 未实跑**：为避免写入 profile，结论基于真实元数据 + pi-ai 校验源码 + `configEditor` waterfall 路径；若修复前需要复现，可在测试 profile 里添加 `gemma4:31b` 观察。
4. `/models/add` 恰好 50 个 id 的“允许”边界未测（只测 51 拒绝，避免 50 次上游 show）。
5. Windows 平台顶部留白 `--dsh-frame-top-clearance` 未验证（当前 darwin）。

---

## 8. 建议修复顺序

1. **P1（必做）**：`parseShowMetadata`/`capabilityToModel` 只在存在 off 之外档位时输出 `reasoningEfforts`；顺带处理已有能力缓存条目。约 10 行。
2. **P2-1（数据可靠性）**：`writeRouteModels` 的非受管字段保留改白名单，`modelOverrides` 等冲突字段显式处理；同步契约 §2.3 行为 6。
3. **P2-2 / P2-3（交互/并发）**：焦点陷阱空节点时回根节点 + 背景 `inert`；modal 期间 toast 降层或禁用撤销。
4. **P3 第一批（用户可感知）**：H3/H4 错误码、H4 probe 404 短路、H2 断开窗口、C15 流超时/取消、C5/C3/C4 a11y。
5. **P3 第二批（稳定性/一致性）**：缓存键与失败 TTL、lastError、并发写保护、autoInstallRoute 决策、H8 搜索超时。
6. **文档/契约**：修正 §2.3 行为 6 的字段保留范围、§2.1.1 关于非推理模型的实现口径；补 §3.3 的 not-found/跳过态与 §3.5 的 760px 断点口径。

> 说明：本报告为只读评审，未修改插件文件，未改动 profile 配置（评审前后 `cordis.patch.yml` sha256 一致）。两路独立评审（Host/Client）的原始结论已由 Lead 逐条对照代码、DSH 本体源码与真实 Host 实测复核后并入；其中 P1、P2-1、P2-2、P2-3 均经 Lead 独立复核。
