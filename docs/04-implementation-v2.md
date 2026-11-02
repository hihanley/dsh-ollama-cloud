# Ollama Cloud v0.2.5 · 实施记录与验证

日期：2026-11-02　插件：`plugins/dsh-ollama-cloud/`　版本：0.1.5 → 0.2.0 → 0.2.1 → 0.2.2 → 0.2.3 → 0.2.4 → **0.2.5**
依据：[改版方案 v2](02-design-v2.md)、[实施契约](03-contract-v2.md)

---

## 1. 状态

**已实现并安装生效**：Host 与 Client 两半都按契约重写；v0.2.1 又按评审意见调整了设置区、诊断区和边框对比度；v0.2.3 修复流式添加的 `ok` 字段漏发（见 §1.3）；v0.2.4 修完评审剩余的 Host/Client 问题（见 §1.4）；v0.2.5 修完第二轮评审的 4 项（见 §1.5）。bundle 已在当前 `desktop` profile 中重新加载，`/ollama-cloud/api/status` 返回 `version: "0.2.5"`，Client slot 占用者 `ollama-cloud` 处于 active。

| 文件 | 变化 |
|---|---|
| `index.js` | 1298 行；删除 `/models`、`/route`；新增 `/catalog`、`/models/add`（含 NDJSON 流）、`/models/remove`、`/models/probe`；`/probe` → `/connection-test`；`/status` 增加 `models`（读路由配置，零外网请求）；v0.2.1 删除 `/search`、`/chat` 诊断端点与 `lastProbe` 状态；v0.2.2 路由增加 `reasoning` 默认档位（见 §1.2）；v0.2.3 `model` 事件与 `added[]` 补 `ok: true`（见 §1.3）；v0.2.4 not-found 流事件、断开中止、probe 保留旧上限、保留非受管字段、API 加固、50 个上限（见 §1.4）；v0.2.5 off-only 思考模型归一化、白名单字段保留、路由写串行化（见 §1.5） |
| `client.js` | 1613 行；方案 A v2：状态胶囊 + 仅已接入模型卡 + 添加弹窗 + 常显设置区；v0.2.1 移除折叠/诊断、加粗边框、修复弹窗工具条重叠；v0.2.3 行状态判据改为 `degraded !== true`（见 §1.3）；v0.2.4 跳过态、api 重试收紧、busy 分槽、焦点陷阱/弹层互斥、主题可见性（见 §1.4）；v0.2.5 空节点焦点兜底、弹窗期间 toast 降层、撤销 guard（见 §1.5） |
| `package.json` | `version` → 0.2.5 |

安装方式：profile 里该 bundle 是 `link:` 工作区目录，`install_bundle` 对已安装包返回 `already-installed`；改用 `plugin_manager set_bundle(enabled:false→true)` 触发整包重载（Host + Client 一起），端口不变。**已打开的页面需要刷新一次**才会加载新的 Client bundle。

### 1.1 v0.2.1 评审后调整

| 评审意见 | 处理 |
|---|---|
| 连接与凭据不需要展开/收起 | 去掉折叠控件，改为常显区块：标题 + 状态摘要 + `测试连接` 按钮 + API Key/接口地址；顶部状态胶囊点击改为滚动定位 |
| 网页搜索删除展开内容，保留开关 | 只保留标题与开关；禁用原因（配置禁用/编辑器不可用）放进开关 `title`，不再占版面 |
| 删除诊断功能 | 移除 Client 诊断区；Host 删除 `POST /search`、`POST /chat`、`chatTest()` 与 `state.lastProbe`/`/status.lastProbe` |
| 边框对比度低 | 面板内所有结构边框、输入框、按钮、弹窗、行分隔线统一从 `border-l1` 提升到 `border-l2`（`--oc-line`），并补 `box-sizing: border-box` |
| 添加弹窗说明多余 | 文案改为 `从 ollama.com 的 25 个模型中选择。` / `Pick from the 25 models on ollama.com.`，删除"已接入不能重复添加" |
| 搜索框与刷新按钮重叠 | 工具条由 `flex` 改为 `grid-template-columns: minmax(0,1fr) auto`，按钮 `flex:none`，输入框 `width:100%` + `border-box`，任何宽度下不再重叠 |
| 页面宽度与内置页不一致 | `.oc-page` 对齐"自动化任务"页与"插件"页：`max-width:960px`（content-box）、左右 padding `clamp(24px,4vw,48px)`、底部 48px、区块间距 32px；顶部标题区 28px + `--dsh-frame-top-clearance`。两参考页均无固定最小宽度，本页也不设 |

验证：`node --check` 两个文件均通过；`/status` 返回 `0.2.1`（v0.2.2 起为 `0.2.2`）；`POST /search`、`POST /chat` 均返回 `404 unknown endpoint`；`POST /connection-test` 返回 200（1.07 s，25 个模型）。

### 1.2 v0.2.2：新会话默认档位回到 High

**现象**：偶尔开新会话，推理档位是 `Default`，需要手动再切到 `High`。

**根因**（DSH 代码路径，不是插件 UI）：

1. 模型菜单切模型时，`dsh-client-ui-model-selection` 提交的选择携带 `model.reasoning.defaultEffort`（`undefined` 则不带档位）；
2. Host `session-controller.selectModel` 在每次切换后无条件 `agentDefaultModel.saveSelection(selected)`，把该选择整行写成部署默认；
3. `defaultEffort` 只来自路由的 `reasoning` 字段，而 ollama 路由原来没有该字段 → 每次切模型都把默认选择里的 `reasoningEffort` 抹掉；
4. 于是之后的新会话 `agentDefaultModel.currentSelection()` 没有档位 → 菜单显示 `Default`（这也是评审里问"Default 从哪来"的来源：它是 DSH 在 `defaultEffort === undefined` 时合成的"跟随 provider"项）。

会话日志可复现：切到 ollama 模型后先落一条无档位的 `model/selection`，几秒后用户手动选 High 才落带 `high` 的一条。

**修复**：路由配置增加 `llm-pi-ai.providers[ollama].reasoning`，与 `models` 一起原子写入（`routeDefaultReasoning`）：

- 只在**所有已接入模型都支持**该档位时写（`pi-ai` 对不支持档位报错而非降级；非推理模型只支持 `off`）；
- 取值优先沿用 `agent-default-model` 当前档位，否则 `high` → `max` → `xhigh` → `medium` → `low` → `minimal`；
- 交集为空或只剩 `off` 时不写（避免关掉全路由思考、避免 `UNSUPPORTED_REASONING_EFFORT`）；
- `/status.route.defaultReasoning` 回显该字段便于核对。

效果：模型目录带上 `defaultEffort`，菜单不再出现 `Default`；切模型时携带 `high` 写回默认选择，新会话稳定从 `High` 起步。已在当前 profile 实测：`POST /models/probe` 后 `route.defaultReasoning === "high"`，`cordis.patch.yml` 的 `providers.ollama` 下出现 `reasoning: high`，Host 重载后 `lastError: null`。

### 1.3 v0.2.3：流式添加误报「读取失败」

**现象**（v0.2.2 及更早）：添加模型时，每个成功解析的模型在进度行里都显示红字「读取失败，将使用默认上限 32K」。

**根因**：契约 §2.3 要求 `model` 事件带 `"ok": true`，Host 的 payload 漏发该字段；Client 却用 `message.ok && message.degraded !== true` 判成功 → `undefined` 恒为假 → 全部行落入 `degraded` 分支。`done.added` 数据本身正确，所以卡片最终结果不受影响，错的只有添加过程中的行状态。

**修复**：
- Host `index.js`：`model` 事件与 `added[]` 条目补 `ok: true`（降级读取也是 `true`，降级语义只由 `degraded`/`note` 表达）。
- Client `client.js`：判据改为 `message.ok !== false && message.degraded !== true`，Host 旧版（无 `ok`）与新版都能正确显示。
- 版本 `0.2.2 → 0.2.3`；契约 §2.3 同步 `added[]` 示例与 `ok` 语义说明。

**验证**：`node --check` 两文件通过；bundle 重载后 `/status` → `version:"0.2.3"`、`lastError:null`、`route.defaultReasoning:"high"`、`defaultModel.reasoningEffort:"high"`；真实流式添加一个模型 → `{"type":"model","id":"gpt-oss:20b","ok":true,...}`，随后移除该测试模型，路由恢复为单个 `deepseek-v4.1-flash`（`reasoning: high` 保留）。已打开的页面需刷新一次加载新 Client bundle。

### 1.4 v0.2.4：评审剩余问题（12 项 + 2 处文档口径）

| 编号 | 问题 | 处理 |
|---|---|---|
| H1 | not-found 模型不发流事件 | Host 为 not-found 发 `{"type":"model","id":…,"ok":false,"skipped":"not-found"}`；Client 新增「已跳过」行状态与 tooltip，进度计数到 N/N |
| H2 | `/models/probe` 探测失败抹掉已知 `maxTokens` | 回写时若本次探测失败而条目已有 `maxTokens`，保留旧值并按新 `contextWindow` clamp；响应返回实际写回的条目 |
| H3 | 模型写操作整体重建 provider，丢用户字段 | `writeRouteModels` 以既有条目为底，保留 `headers/timeoutMs/compat/cacheRetention` 等非受管字段；受管字段重写，`reasoning` 每次重算（先删除旧值，避免交集变化后残留） |
| H4 | 客户端断开仍写配置 | `addModels` 监听响应 `close` → `AbortController` 中止上游 show/探测；断开后不写路由、不记 `lastError`。`requestJson`/`probeMaxOutput`/`resolveModel(s)` 全链路透传 signal |
| H5 | 本地 API 只查 Origin hostname、不校验 Content-Type、无 token | 改为**同源精确匹配**（`origin.host === Host`，loopback 主机名）→ 403；POST 强制 `application/json` → 415；无 Origin 的本地工具请求放行（同用户信任模型，token 未引入） |
| H6 | 添加请求数量无上限 | 去重后 > 50 个 → `400 {"code":"TOO_MANY_MODELS"}`，在发起任何上游请求前拒绝 |
| C1 | 深色主题遮罩变白幕 | `.oc-scrim` 改用 `--dsw-alias-bg-mask-3`（浅/深均固定黑蒙层） |
| C2 | 浅色主题骨架/hover 不可见 | 骨架改 `--dsw-alias-bg-skeleton`；hover 改 `--dsw-alias-interactive-bg-hover`（danger 用 `-danger`）；徽标/开关轨道/进度条底槽/代码底色改 `--dsw-alias-bg-module-platform` |
| C3 | `api()` 对任意 404 重试 5 次、POST 也重试 | 只对 `GET` 的 404 重试；POST 404 直接返回（移除失效模型不再白等 ~1.6 s） |
| C4 | busy 单标签竞态 | `busy` 改为按操作分槽的对象（`key/connection/remove/probe:<id>/…`），`finally` 只清自己；`isBusy` 统一判忙 |
| C5 | 焦点陷阱可从根节点逃逸、弹层可叠加 | `active === root` 视为边界，Tab/Shift+Tab 环绕；`openAddDialog`/`requestRemove`/`openBlockedDialog` 加互斥 guard（`removeModel` 清确认框后再弹阻止框的路径保留） |
| C6 | 触屏 hover-only 操作不可见、窄屏 tooltip 溢出 | `@media (hover: none)` 让行操作常显；窄屏 tooltip 改左对齐 |
| 文档 | reasoning `off` 边界与契约措辞不一致 | `routeDefaultReasoning` 在交集只剩 `off` 时一律不写（即使当前档位是 `off`），与契约 §2.1.1 规则 3 对齐 |
| 文档 | 契约 §2.3 行为 6 漏 `reasoning` | 契约补 `reasoning?` 与非受管字段保留说明 |

**验证**（真实 Host，0.2.4 重载后）：
- `/status` → `version:"0.2.4"`、`lastError:null`、单模型、`defaultReasoning:"high"`、`defaultModel.reasoningEffort:"high"`。
- Origin：`http://localhost:3000` → **403**；`http://127.0.0.1:52634` → 200；无 Origin（curl）→ 200。
- Content-Type：`text/plain` → **415**；无 content-type → **415**；`application/json` → 正常。
- not-found 流：`start` → `{"type":"model","id":"definitely-not-a-real-model-xyz","ok":false,"skipped":"not-found"}` → `done`（`skipped` 仍含 not-found）。
- 51 个 id → `400 {"code":"TOO_MANY_MODELS","error":"一次最多添加 50 个模型"}`（无上游请求）。
- 断开中止：`curl -m 1` 在 `start` 后断开 → 4 s 后 `/status` 仍是单模型、`lastError:null`（未写配置）。
- 正常添加/移除回归：`gpt-oss:20b` 流式 `ok:true` 写入 → 移除后路由恢复单模型；`/models/probe` 回写正常（`maxTokens:393216`）。
- 语法：两文件 `node --check` 通过。H3 的字段保留因未改动真实 profile 的私有字段，仅做代码级核对（profile 无手改字段，无实损）。

### 1.5 v0.2.5：第二轮评审 4 项（P1 + 3×P2）

| 编号 | 问题 | 处理 |
|---|---|---|
| P1 | 只有 `off` 档位的 on/off 思考模型（`gemma4:31b`、`nemotron-3-nano:30b`）让整次 add 被 pi-ai 严格校验拒绝（500 / 流式 error，同批全不写） | 新增 `usableReasoningEfforts`：`parseShowMetadata` 与 `capabilityToModel` 只在存在 `off` 之外档位时输出 `reasoningEfforts`，off-only 按非推理模型处理；能力缓存回读同样归一化，旧缓存条目不会复现坏形状 |
| P2-1 | v0.2.4 的 H3 修复整体 spread 保留 `modelOverrides`，而 pi-ai 在 `models` 列表旁/已装目录之外直接拒绝 → 后续所有写 500 | `writeRouteModels` 改为**白名单**保留非受管字段（`headers/compat/defaultInput/thinkingBudgets/cacheRetention/transport/timeoutMs/websocketConnectTimeoutMs/streamIdleTimeoutMs/maxRequestImage*/retryPolicy`）；`modelOverrides` 显式丢弃并 `logger.warn`；`reasoning` 按受管字段重算 |
| P2-2 | 添加运行中弹窗内可聚焦节点为 0，焦点陷阱直接 return，Tab 可逃到背景并触发“设为默认/重新读取/保存密钥/测试连接/搜索开关” | `nodes.length === 0` 时 `preventDefault()` 并把焦点保持在弹窗根节点（`tabIndex=-1`），Tab/Shift+Tab 不再进入背景 |
| P2-3 | toast `z-index:120` 浮在弹窗（100）之上且可点击，撤销可在 add 期间触发并发写；Host 读-改-写无锁可能丢模型 | ① 弹窗打开时 toast 容器降为 `z-index:90`、`pointer-events:none`、`aria-hidden`；`undoRemove` 增加 `isAdding/isBusy/dialog/confirmRemove` guard。② Host 所有路由写走进程内串行队列（`withRouteWriteLock`）；add/remove/probe 的“读路由 → 算新列表 → 写”通过 `updateRouteModels` 在锁内完成，不再用旧快照覆盖并发写 |

**验证**（真实 Host，0.2.5 重载后）：

- `/status` → `version:"0.2.5"`、`lastError:null`、单模型、`defaultReasoning:"high"`。
- P1 回归：修复前 `POST /models/add {"models":["gemma4:31b"]}` → HTTP 500（pi-ai `offers no level beyond "off"`），profile 未变；修复后同一批 `gemma4:31b` + `nemotron-3-nano:30b` → 200、`added` 2 条，`/status` 中两条均无 `reasoningEfforts`，`route.defaultReasoning` 缺省；移除后路由恢复单模型 + `high`。
- 并发丢写回归：修复前 3 个并发 add（`kimi-k3`/`clef:27b`/`gpt-oss:20b`，能力缓存预热）全部回 `added` 但路由只留下 1 个；修复后同样 3 个并发 add → 3 个全部落盘（`['kimi-k3','clef:27b','gpt-oss:20b']` + deepseek），随后逐个移除、路由恢复。
- profile 语义不变：`providers.ollama` 仍是单模型 + `reasoning: high`；因序列化器把 `reasoning` 放在 `models` 前，文件 sha256 为 `2dcc5dd3…`（评审前 `bea3f8d2…`，仅键序差异）。
- `node --check index.js` / `node --check client.js` 通过。P2-1 仍为代码级验证（shell 无权向 profile 注入 `modelOverrides`）；P2-2 未做浏览器实机（GUI 需要 `dsh web` token）。**已打开的页面需刷新一次**加载新 Client bundle。

---

## 2. 实测结果（真实 Host + 真实 ollama.com）

| 用例 | 结果 | 耗时 |
|---|---|---|
| `GET /status`（页面唯一首屏请求） | 200，`version 0.2.5`，`models` 恰好等于路由内的 `deepseek-v4.1-flash:1017` 及其元数据，无 `lastProbe` | **1.3 ms**（零外网请求） |
| `GET /catalog`（冷） | 200，25 个模型，只有 id | 1.02 s |
| `GET /catalog`（5 min 内再开） | 命中内存缓存 | 0.9 ms |
| `GET /catalog?refresh=1` | 200，强制重取 | 1.08 s |
| `POST /connection-test` | 200，`{latencyMs:942, models:25}` | 0.94 s |
| `POST /models/add?stream=1`（1 个模型） | `start` → `model{contextWindow:1048576,maxTokens:1048576,degraded:false}` → `done`；路由从 1 个变 2 个 | **1.64 s** |
| 再次添加同一模型（能力缓存命中） | 200，`added[0]` 立即返回 | 0.03 s |
| 添加已接入模型 | 200，`skipped:[{reason:"already-added"}]`，无写入 | 1.2 ms |
| 移除当前默认、未给新默认 | 409 `DEFAULT_MODEL_REQUIRES_REPLACEMENT`，配置不变 | 1.1 ms |
| 移除不存在的模型 | 404 `NOT_INSTALLED` | 0.3 ms |
| 移除当前默认 + `newDefault` | 200，`defaultChanged:true`；默认切换为新模型，且 **`reasoningEffort:"high"` 被保留** | 99 ms |
| 移除最后一个模型 | 409 `LAST_MODEL`，配置不变 | — |
| `POST /models/probe`（已接入，强制重读） | 200，`maxTokens:393216`，回写条目，路由不变 | 1.77 s |
| 添加/移除后配置恢复 | `/status` 回到只有 `deepseek-v4.1-flash:1017`；与实施前 profile 配置 diff 仅剩**用户自己**把默认模型切到 `deepseek-account/deepseek-flash` 的一处（非本次改动） | — |

结论：**进入页面不再有任何 `ollama.com` 请求（2 ms 本地 `/status`）；唯一的外网负载发生在用户点"添加"之后，且只针对所选模型。** 原 v1 的 16 s 冷路径已删除。

---

## 3. 与方案/契约的两处有意偏差

1. **探测失败时路由条目省略 `maxTokens`**（契约 §2.3 原文写"写 `maxTokens: 32768`"）。
   - 实现：`/status` 显示 `—`（面板可区分"未探测"与"已探测"），响应/流仍上报 `32768 + degraded + note` 供提示"将使用默认上限 32K"；实际生效值由 provider 的 `defaultMaxTokens: 32768` 提供，效果相同。
   - 原因：契约 §2.1 同时要求"maxTokens 缺省 = 未探测"，两处冲突时以"面板显示 `—`"为准；文档已同步修正。
2. **切换/替换默认模型时保留 `reasoningEffort`**（未在契约中，但属于必要修复）。
   - `saveSelection` 会整行重写默认模型配置；原实现会静默丢掉用户已选的 `high`。现在仅当目标模型声明支持该档位时才沿用；实测从 1017 切到 glm-5.3 再切回，`high` 始终保留。

其余实现细节（空态隐藏卡头添加按钮、最大输出未知时行内"重新读取"、`重新读取` 走 `/models/probe`、默认行不显示"设为默认"、文案 `当前会话默认：` 带冒号）均与方案一致或为其自然延伸。

---

## 4. 未完成 / 待你确认的项

1. **视觉验收需要你刷新页面**。当前 GUI 的 URL 需要 `dsh web` 打印的鉴权 token，shell 侧无法获取；按插件开发规范也没有另起浏览器去截图。所以本次只做到：
   - `client.js` 语法检查通过、禁用词/旧端点 grep 全空；
   - 真实 Host 全端点联调通过；
   - 实况 Client slot 里 `ollama-cloud` 注册 active。
   请刷新后确认：面板首屏 1 个 `/status` 请求、模型卡只有已接入项、`添加模型` 弹窗（搜索框与刷新按钮不重叠、无多余说明）、连接区常显、搜索行只有开关、无诊断区、边框更清晰、toast/确认框、暗色主题与 720 px 宽度。
2. **能力缓存目前只在内存**（24 h TTL）。宿主重启后再添加同一个模型会重新探测一次（~1.5 s）；方案里提到的 `storageDomain` 持久化本版没做（需要 `defineDomain` + zod 私有导入，和本插件"零私有依赖"的原则冲突）。可作为后续优化，或改用插件目录内的 JSON 缓存。
3. **`autoInstallRoute`** 语义随 v2 调整为"只建空 provider 壳"，默认仍为 `false`，对现有用户无影响。

---

## 5. 回滚

```bash
# 代码
cp /tmp/oc-v2-backup/index.v1.js  plugins/dsh-ollama-cloud/index.js
cp /tmp/oc-v2-backup/client.v1.js plugins/dsh-ollama-cloud/client.js
cp /tmp/oc-v2-backup/package.v1.json plugins/dsh-ollama-cloud/package.json
# 然后在插件管理里把 @local/dsh-ollama-cloud 关一次再开
```

v1 备份同时在 `/tmp/oc-v2-backup/`（index.v1.js / client.v1.js / package.v1.json / cordis.patch.before.yml）。
