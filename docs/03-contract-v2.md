# dsh-ollama-cloud v0.2.5 · 实施契约

> 供 Host 与 Client 两半并行实现使用。产品与交互方案见 [02-design-v2.md](02-design-v2.md)，静态稿见 `mockups/A*.png`。
> 本文件是**接口与行为的唯一事实来源**；两边如有疑问以本文件为准，实现后由 Lead 统一安装、联调、验收。

## 0. 文件所有权

| 文件 | 负责人 | 说明 |
|---|---|---|
| `plugins/dsh-ollama-cloud/index.js` | host-impl | Host 半：HTTP API、目录/探测、路由配置读写 |
| `plugins/dsh-ollama-cloud/package.json` | host-impl | 只改 `version` 0.1.5 → 0.2.5；`USER_AGENT` 同步 |
| `plugins/dsh-ollama-cloud/client.js` | client-impl | Client 半：面板 UI、弹窗、状态机 |
| `plugins/dsh-ollama-cloud/locale/*.json` | 不动 | 只含插件显示元数据，与面板文案无关 |
| `plugins/dsh-ollama-cloud/cordis.patch.yml` | 不动 | 无新增配置项 |

不要执行安装/重启；不要改 profile；不要新增 npm 依赖；不要用 JSX（Client 继续 `React.createElement`）。

## 1. 端点总表（全部挂在 `/ollama-cloud/api` 前缀下）

| 方法 + 路径 | 用途 | 变化 |
|---|---|---|
| `GET /status` | 面板唯一首屏数据，**不发任何外网请求** | 增加 `models` |
| `GET /catalog?refresh=1` | 目录：只调一次 `GET {baseURL}/models` | 新增 |
| `POST /models/add?stream=1` | 添加选中模型：show + 上限探测，原子写路由 | 新增 |
| `POST /models/remove` | 移除单个模型 | 新增 |
| `POST /models/probe` | 单模型"重新读取"（show + 探测） | 新增 |
| `POST /connection-test` | 连接测试（GET /v1/models） | 由 `/probe` 改名 |
| `POST /key` | 保存 API Key，返回 status | 不变 |
| `POST /search-toggle` | 搜索开关 | 不变 |
| `POST /default-model` | 设为默认 | 不变 |
| `POST /search`、`POST /chat` | 诊断测试 | **删除（随诊断功能一并移除）** |
| `GET /models`、`POST /route` | — | **删除** |

所有响应 `cache-control: no-store`。v0.2.4 起本地 API 加固：

- `POST` 必须带 `content-type: application/json`，否则 `415 { "error": "content-type must be application/json" }`（同时挡住浏览器可免预检发送的 `text/plain`/表单跨源请求）。
- 带 `Origin` 的请求必须是**本服务同源**：协议 http/https、主机名 loopback、且 `origin.host` 与请求 `Host` 完全一致（含端口）。其他 localhost 端口 → `403 { "error": "forbidden origin" }`。
- 不带 `Origin` 的请求（curl、本机工具）放行；本机任意进程仍可调用，属同用户信任模型，不引入 token。

## 2. 数据形状

### 2.1 `GET /status`

```jsonc
{
  "ok": true,
  "version": "0.2.5",
  "keyPresent": true,
  "apiKeyEnv": "OLLAMA_API_KEY",
  "baseURL": "https://ollama.com/v1",
  "apiBase": "https://ollama.com/api",
  "providerId": "ollama-cloud",
  "search": { "allowed": true, "on": true, "available": true, "provider": "ollama-cloud" },
  "models": [
    {
      "id": "deepseek-v4.1-flash:1017",
      "name": "deepseek-v4.1-flash:1017",
      "contextWindow": 1048576,
      "maxTokens": 393216,                // 可缺省：缺省 = 未探测到上限，前端显示 —
      "input": ["text", "image"],
      "reasoningEfforts": { "low": "low", "high": "high", "max": "max" } // 可缺省
    }
  ],
  "route": {
    "installed": true, "registered": true, "modelIds": ["…"], "modelCount": 2,
    "baseURL": "https://ollama.com/v1", "apiKeyEnv": "OLLAMA_API_KEY",
    "defaultReasoning": "high",          // v0.2.2：路由级默认推理档位，见 §2.1.1
    "editorAvailable": true
  },
  "defaultModel": { "provider": "ollama", "model": "deepseek-v4.1-flash:1017", "reasoningEffort": "high" },
  "autoInstallRoute": false,
  "lastError": null,
  "editorAvailable": true
}
```

- `models` 必须来自 **路由配置**（`llm-pi-ai.providers[routeId].models`），禁止为它发起外网请求。
- `models[].maxTokens` 缺省时不补默认值，原样透出，让前端能显示"未探测"。
- `route.installed === false` 时 `models` 为空数组。
- `readStatus` 里不要调用 `credentials.resolve` 之外的慢操作；保持 ~ms 级。

### 2.1.1 路由级默认推理档位（v0.2.2）

路由配置新增一个字段：`llm-pi-ai.providers[routeId].reasoning`，与 `models` 一起原子写入；`/status.route.defaultReasoning` 原样回显（缺省不出现）。

**为什么需要**：DSH 的模型菜单切换模型时会 `saveSelection` 整行重写 `agent-default-model`；菜单项携带的档位来自模型目录的 `reasoning.defaultEffort`，而这个值只由路由的 `reasoning` 字段提供。路由不声明默认档位 → 切换模型时保存的默认选择没有 `reasoningEffort` → 之后每个新会话都从 `Default` 起步，用户得再手动选一次 `High`。（菜单里那个 `Default` 项也是同一个原因：它是 DSH 在 `defaultEffort === undefined` 时合成的"跟随 provider"选项。）

**取值规则**（`routeDefaultReasoning`）：

1. 候选 = **所有已接入模型都支持**的档位交集（按 `off, minimal, low, medium, high, xhigh, max` 排序）。`pi-ai` 对不支持的档位是**报错**而不是降级，所以默认档位必须人人可用；没写 `reasoningEfforts` 的模型按非推理模型处理，只支持 `off`。
2. 优先沿用 `agent-default-model` 当前档位；否则依次取 `high`、`max`、`xhigh`、`medium`、`low`、`minimal`。
3. 交集为空（例如路由里混入非推理模型）或只剩 `off` 时不写该字段：让 provider 自己决定，避免把全路由的思考关掉，也避免请求报 `UNSUPPORTED_REASONING_EFFORT`。v0.2.4 起实现严格按此执行：即使当前档位是 `off`，只要交集只剩 `off` 也不写。

v0.2.5 起，`/api/show` 只返回 on/off 思考（`thinking.values: [false]`）的模型不再写 `reasoningEfforts`，按非推理模型处理（只支持 `off`）。此前 `false → { "off": "off" }` 会被 `pi-ai` 以 `reasoningEfforts offers no level beyond "off"` 拒绝，导致整次原子写失败、同批模型一起不落盘。能力缓存回读同样归一化，旧缓存条目不会复现该形状。

写入时机：`/models/add`、`/models/remove`、`/models/probe` 的路由写操作都会重算该字段；v0.2.1 之前建好的路由在下一次模型写操作时补上。

### 2.2 `GET /catalog?refresh=1`

```jsonc
{ "models": [{ "id": "beam" }, { "id": "clef:27b" }], "count": 23, "fetchedAt": 1793…, "cached": false }
```

- 只允许一次 `GET {baseURL}/models`；**不得**对单个模型调 `/api/show` 或 chat。
- Host 内存缓存 5 分钟：`state.catalog`、`state.catalogFetchedAt`；`refresh=1` 强制重取。
- 无 Key → `400 { "error": "没有 OLLAMA_API_KEY，先保存 API Key" }`。
- 上游失败 → `502 { "error": "Ollama Cloud returned HTTP …" }`。

### 2.3 `POST /models/add?stream=1`

请求体：

```jsonc
{ "models": ["gemma4:31b", "glm-5.3"] }
```

**非流式（默认）**：等全部完成后返回

```jsonc
{
  "added": [
    { "id": "gemma4:31b", "ok": true, "contextWindow": 262144, "maxTokens": 262144, "degraded": false },
    { "id": "glm-5.3", "ok": true, "contextWindow": 1048576, "maxTokens": 32768, "degraded": true }
  ],
  "skipped": [{ "id": "deepseek-v4.1-flash:1017", "reason": "already-added" }],
  "status": { /* 同 /status */ }
}
```

**流式（`?stream=1`）**：`content-type: application/x-ndjson; charset=utf-8`，一行一个 JSON，最后一行 `done`：

```jsonc
{"type":"start","total":2}
{"type":"model","id":"gemma4:31b","ok":true,"contextWindow":262144,"maxTokens":262144,"degraded":false}
{"type":"model","id":"glm-5.3","ok":true,"contextWindow":1048576,"maxTokens":32768,"degraded":true,"note":"probe failed; default maxTokens applied"}
{"type":"model","id":"missing:1b","ok":false,"skipped":"not-found"}
{"type":"done","added":[…],"skipped":[…],"status":{…}}
// 整体失败（配置写入失败等）：
{"type":"error","error":"…"}
```

**`ok` 字段（v0.2.3 修复）**：`model` 事件与 `added[]` 条目必须携带 `ok: true`，它表示"该模型已解析、会写入路由"；降级读取同样为 `true`，降级只由 `degraded`/`note` 表达。v0.2.2 及更早的 Host 漏发该字段，而 Client 用 `message.ok && …` 判成功，导致每个成功行显示"读取失败，将使用默认上限 32K"。Client 判据改为 `message.ok !== false && message.degraded !== true`，同时兼容旧 Host。

**v0.2.4 补充**：

- not-found 也发一行 `model` 事件（`{"id":…,"ok":false,"skipped":"not-found"}`），Client 标"已跳过"并推进计数；否则进度永远停在 N-1/N。`done.skipped` 仍含 `{ "id": …, "reason": "not-found" }`。
- 客户端断开（刷新/关页面）→ Host 监听响应 `close` 中止上游 show/探测，并**不写路由配置**，`lastError` 不记录该取消。
- 单次请求最多 **50** 个去重后的 id，超出 → `400 { "code": "TOO_MANY_MODELS", "error": "一次最多添加 50 个模型" }`，在发起任何上游请求前拒绝。

**v0.2.5 补充**：

- 只有 `off` 档位的模型（on/off 思考模型）可正常添加：路由条目省略 `reasoningEfforts`，按非推理模型处理，不再触发 pi-ai 严格校验。
- 路由写操作进程内串行；并发 add（例如另一个写操作与流式 add 同时进行）不再丢模型。

行为要求：

1. 去重：已在路由里的 id 直接进 `skipped`（`reason: "already-added"`），不发请求。
2. `resolveModel`：`POST {apiBase}/show`（超时 5 s）+ 上限探测（仅当能力缓存没有该 id 的上限；超时 8 s）。
   - 探测沿用 `probeMaxOutput`（`max_tokens: 4000000` → 从报错正则取数），**调用点只允许出现在 `resolveModel` 和 `/models/probe`**。
   - 结果 `clamp(maxTokens, 1, contextWindow)`；**探测失败时路由条目省略 `maxTokens`**（provider 的 `defaultMaxTokens` = 32768 生效，`/status` 与面板显示 `—`），但响应/流事件仍上报 `maxTokens: 32768`、`degraded: true` 和 `note`，供界面显示"将使用默认上限 32K"。
   - show 返回 404 → 该 id 进 `skipped`，`reason: "not-found"`，同时写一行 `model` 事件（见上）；show 超时/5xx → 仍添加，用默认 contextWindow 131072，`degraded: true`。
3. 能力缓存：内存 `Map<id, {contextWindow, maxTokens, input, reasoningEfforts, at}>`，24 h TTL；重加已缓存模型不再探测（也不再 show，直接命中）。
4. 并发：每批 5 个，批内并行、批间串行；每完成一个模型立即 `write` 一行（stream 模式）。
5. **原子写**：全部解析完后**一次** `configEditor.edit` 写入 `providers[routeId].models`（保留既有条目，按 id 排序）；写失败 → stream 模式发 `error`，非流式 500，路由保持原样。v0.2.5 起，add/remove/probe 的“读路由 → 算新列表 → 写”在本进程内串行（进程内队列），两个并发写不会再各自用旧快照覆盖对方导致丢模型。
6. 路由 provider 配置沿用 `buildProviderConfig` 结构：`displayName/api/baseURL/apiKeyEnv/defaultMaxTokens/defaultContextWindow/reasoning?/models`。写入时按**白名单**保留既有条目里的非受管字段（`headers`、`compat`、`defaultInput`、`thinkingBudgets`、`cacheRetention`、`transport`、`timeoutMs`、`websocketConnectTimeoutMs`、`streamIdleTimeoutMs`、`maxRequestImage*`、`retryPolicy`）；受管字段由插件重写，`reasoning` 每次按 §2.1.1 重算。`modelOverrides` 与面板整表管理的 `models` 冲突（pi-ai 在 `models` 列表旁或已装目录之外会直接拒绝该 provider），写入时必须显式丢弃并记一条警告日志，不能原样透传导致整次写入失败。
7. 返回的 `status` 在写成功后重新读取（包含新 models 与 defaultModel）。

### 2.4 `POST /models/remove`

```jsonc
// 普通移除
{ "model": "gemma4:31b" }
// 移除当前默认模型时必须带新默认
{ "model": "deepseek-v4.1-flash:1017", "newDefault": "gemma4:31b" }
```

成功：

```jsonc
{ "removed": "gemma4:31b", "defaultChanged": false, "status": { … } }
```

约束（先校验、后写入）：

| 情况 | HTTP | 响应 |
|---|---|---|
| model 不在路由 | 404 | `{ "code": "NOT_INSTALLED", "error": "…" }` |
| 路由里只剩这一个模型 | 409 | `{ "code": "LAST_MODEL", "error": "至少保留一个模型；如需完全停用 Ollama，请先在设置里切换默认模型。" }` |
| 移除的是当前默认且没给 `newDefault` | 409 | `{ "code": "DEFAULT_MODEL_REQUIRES_REPLACEMENT", "error": "这是当前默认模型，请先选择新的默认模型。" }` |
| `newDefault` 不在剩余模型里 | 400 | `{ "code": "INVALID_DEFAULT", "error": "…" }` |

- 写入顺序：先 `configEditor.edit` 删模型，再 `agentDefaultModel.saveSelection({provider: routeId, model: newDefault})`（如有）。
- `saveSelection` 整行重写，所以替换默认模型时要**沿用当前 `reasoningEffort`**（仅当新默认模型声明的 `reasoningEfforts` 含该档位），否则会静默丢掉用户的档位选择。
- 路由里声明的 `reasoning` 默认档位（§2.1.1）随同一次编辑重算：它决定 DSH 模型菜单在切换模型时携带哪个档位写回默认选择。
- 若删除后 models 为空（理论上被 LAST_MODEL 拦住），移除 provider 条目。

### 2.5 `POST /models/probe`

```jsonc
{ "model": "glm-5.3" }
→ { "model": { "id": "glm-5.3", "contextWindow": 1048576, "maxTokens": 131072,
               "input": ["text"], "reasoningEfforts": {…} },
    "status": { … } }
```

- 绕过能力缓存强制重读（show + 探测）；已接入时把结果回写路由条目并 clamp；未接入时只返回数据。本次探测失败但条目里已有 `maxTokens` 时保留旧值（按新 `contextWindow` clamp），不把行回退成 `—`；响应返回实际写回的条目。
- 失败 → 500 `{ "error": "…" }`（`show` 读取失败；仅上限探测失败不算失败，走上面的保留规则）。

### 2.6 `POST /connection-test`

复用原 `probe()`：`GET {baseURL}/models`，返回 `{ ok: true, latencyMs, models, at }`；无 Key → 400。

## 3. Client 行为契约

### 3.1 启动

- `Panel` 挂载只调 `GET /status`；**不得**调 `/catalog` 或 `/models`。
- 失败：局部错误条 + 重试按钮；不白屏。

### 3.2 主页面

- 三枚状态胶囊（可点击）：`已连接 · ollama.com` / `已接入 N 个模型` / `搜索已开启`。点击分别滚动到连接区、模型卡、搜索行。
- 模型卡：标题 `模型` + ⓘ tooltip；右侧一行 `当前会话默认：provider / model`；右上主按钮 `＋ 添加模型`。
- 行：模型 id（等宽）、能力标签（视觉 / 推理）、`上下文 X · 最大输出 Y`（无值显示 `—`）、默认标记 `★ 默认`；hover/focus-within 显示 `设为默认`（默认行不显示）与 `移除`。
- 卡片脚注一行：`只显示已接入的模型；添加时会读取所选模型的上下文与最大输出。`
- 空态：`还没有接入模型` / `接入后即可在会话里选择 Ollama 的云端模型` / `添加模型` CTA；无 Key 时 CTA 改为 `填写密钥` 并滚动到常显的连接区、聚焦输入框。
- 卡片下方固定设置区（无展开/收起）：连接与凭据常显（摘要 + `测试连接` + API Key/接口地址），网页搜索只保留标题与开关。诊断区及其搜索测试/试运行已删除。
- 页面容器与"自动化任务"、"插件"页对齐：`max-width: 960px`（content-box）、左右 padding `clamp(24px,4vw,48px)`、顶部 28px + `--dsh-frame-top-clearance`、底部 48px、区块间距 32px；两参考页均无固定最小宽度，本页也不设。
- 卡片、输入框、行分隔线和弹窗统一用 `border-l2` 边框，确保浅色/深色主题下边界可见。
- 无"刷新模型/同步/探活/路由"字样。

### 3.3 添加模型弹窗

- 打开时才 `GET /catalog`；列表加载中显示 5 行骨架；`刷新列表` 调 `?refresh=1`。
- 列表行：checkbox + 模型名；已在 status.models 的 id 禁用并显示 `已接入`；支持搜索过滤（本地过滤即可）。弹窗说明只写 `从 ollama.com 的 N 个模型中选择。`，不再赘述已接入不可重复添加。
- 底部：`已选 N 个 · 接入时会读取所选模型的上下文与最大输出。` + `[取消] [添加 N 个]`（用户已定文案；N=0 时禁用）。
- 顶部工具条为两列网格：搜索框 `minmax(0,1fr)`、`刷新列表` 按钮 `auto`，任何宽度下都不重叠。
- 提交：`POST /models/add?stream=1`，用 `fetch` + `ReadableStream` 读 NDJSON，逐行更新：
  - `start` → 进度 `正在读取所选模型的信息… 0/N`，行状态 `读取中…`
  - `model ok` → 行 `已完成`，进度 +1
  - `model degraded` → 行 `读取失败，将使用默认上限 32K`，进度 +1
  - `model skipped` → 行 `已跳过`（tooltip `ollama.com 上没有该模型`），进度 +1
  - `done` → 关闭弹窗、`setStatus(done.status)`、toast `已接入 N 个模型`
  - `error` → 弹窗不关，错误条 + `重试`
- 读取/写入期间：`×`、`取消`、主按钮禁用；`Esc` 不关闭。
- 完成后若存在 skipped（例如已接入），toast 追加 `，跳过 N 个`。

### 3.4 移除 / 默认

- 非默认且非最后一个：直接 `POST /models/remove`，成功后 toast `已移除 <id>` + 5 s `撤销`（撤销 = `POST /models/add` 重新添加，缓存命中应 <1 s）。
- 当前默认模型：先弹确认框，radio 列出剩余模型，`[移除并切换]` 调 remove 带 `newDefault`；取消不改。
- 最后一个模型：客户端直接弹阻止说明（`至少保留一个模型；如需完全停用 Ollama，请先在设置里切换默认模型。`），不发请求；若后端返回 409 也按同样文案展示。
- `设为默认`：`POST /default-model` 后 `GET /status` 回填，toast `默认模型已切换为 <id>`。

### 3.5 通用

- toast：`aria-live="polite"`，4 s 自动消失（撤销 toast 5 s），可手动关闭；弹窗打开时 toast 降到遮罩层之下（`z-index: 90 < 100`）且不可点击，文字仍可见，避免撤销在弹窗期间触发并发写。
- 弹窗：`role="dialog" aria-modal="true"`，焦点入弹窗，`Esc` 关闭（非进行中），关闭后焦点回到触发按钮。
- tooltip：CSS 实现，hover 300 ms / focus 立即；`button` + `aria-label`；窄屏（≤720px）tooltip 左对齐，避免被 `.oc-root` 的 `overflow-x:hidden` 裁掉。
- 弹窗焦点：初始焦点入弹窗；`Tab`/`Shift+Tab` 在弹窗根节点与首尾控件处环绕，不可逃逸；弹窗内可聚焦节点为 0（如添加运行中全部控件禁用）时仍 `preventDefault` 并把焦点保持在弹窗根节点。同一时刻只允许一个 `aria-modal` 弹层（`openAddDialog`/`openBlockedDialog`/`requestRemove` 互斥）。
- 主题可见性：弹窗遮罩用 `--dsw-alias-bg-mask-3`；骨架用 `--dsw-alias-bg-skeleton`；hover 态用 `--dsw-alias-interactive-bg-hover`（DSH 浅色主题 `bg-layer-1/2` 同为 `#fff`，不能用它们做 hover/骨架底色）；触屏（`hover: none`）行操作常显。
- 所有文案中文，另附英文；术语见 plan §8。
- 颜色只用 `--dsw-alias-*` token，不写死颜色（状态点/错误色用 token）。
- 960 px 与 720 px 下无横向滚动。

## 4. 文案（必须逐字一致）

zh：

- `添加模型` / `添加 N 个` / `已选 N 个` / `已接入` / `已连接` / `已接入 N 个模型` / `搜索已开启`
- `上下文` `最大输出` `视觉` `推理` `默认` `设为默认` `移除`
- `还没有接入模型` `接入后即可在会话里选择 Ollama 的云端模型。`
- `正在读取所选模型的信息… N/M` `读取中…` `已完成` `已跳过` `读取失败，将使用默认上限 32K`
- `测试连接` `测试中…` `连通正常` `刷新列表` `取消` `添加中…`
- `已接入 N 个模型` `已移除 <id>` `撤销` `默认模型已切换为 <id>`
- `至少保留一个模型；如需完全停用 Ollama，请先在设置里切换默认模型。`
- `这是当前默认模型，请先选择新的默认模型。`

禁用词：`探活`、`路由`、`安装`、`已安装`、`验证对话`、`searchProvider`、`GET /v1/models`（默认视图）。

## 5. 自检（实现者完成前必须做）

1. `node --check index.js` / `node --check client.js` 通过。
2. `grep -n "探活" client.js` 为空；`grep -n "GET /models" client.js index.js` 无残留调用（注释可保留说明）。
3. Host：`/models` 路径已删、`/route` 已删、`probeMaxOutput` 只被 `resolveModel` / `/models/probe` 调用。
4. Client：全文件不出现 `api('/models')`、`/route`、`setModels`；弹窗提交走流式解析。
5. 汇报：改了哪些函数、端点、状态；未验证项（安装后的真机联调由 Lead 做）。
