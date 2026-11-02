# dsh-ollama-cloud v0.2.2 · 评审报告

评审日期：2026-11-02　评审方式：全文静态评审 + 契约逐条核对 + 真实 Host 非破坏性实测 + 两路独立评审（Host/Client 各一名）交叉复核
评审对象：`plugins/dsh-ollama-cloud/`（当前安装态）

> **并发改动提示**：评审期间（15:06–15:18）有另一个正在运行的会话在改这个插件——15:06 `index.js`/`package.json` 升到 v0.2.2，15:08 再改 `index.js` 并热载，15:10–15:12 同步更新了 `ollama-cloud-v2-contract.md` / `plan-v2` / `impl-report`，15:12/15:18 又写了 profile 的路由 `reasoning`。本报告固定在下面的快照上；若之后文件再变，行号需重对。

## 0. 快照与实测基线

| 文件 | 版本 | 行数 | sha256 |
|---|---|---|---|
| `plugins/dsh-ollama-cloud/index.js` | 0.2.2 | 1120 | `cab9e507f3f16adb5cce8a76ce4a36ade40fc1da21fa64c13cd60989356a3b40` |
| `plugins/dsh-ollama-cloud/client.js` | 0.2.1（v0.2.2 未改 UI） | 1555 | `c2c6d3d81c0983bff2f2cc78a58bc8ac6ca2d54b052452acaea30c74e275030d` |
| `plugins/dsh-ollama-cloud/package.json` | 0.2.2 | — | `4d2e30ff…dd31` |
| 文档 | 契约/方案/实施记录均为 **v0.2.2**（15:10–15:12 更新） | — | — |
| 实况 Host | `http://127.0.0.1:52634/ollama-cloud/api/status` → `version:"0.2.2"`，路由 `defaultReasoning:"high"` | — | — |

**验证范围**：`node --check` 两文件通过；端点、数据形状、错误码、文案、禁用词逐条核对；真实 Host 只做**不写配置**的调用（`/status`、`/catalog`、`/connection-test`、add 已接入 id、remove 404/409、空 Key 400、非法请求体、Origin 边界），实测前后 profile 配置 hash 未变。

**未做**：浏览器视觉验收（GUI 需要 `dsh web` 的 token，shell 侧拿不到，未截图）；未做会写配置的添加/移除实测（真实 profile 正被另一会话使用，避免互相干扰）。

---

## 1. 结论摘要

| 级别 | 数量 | 说明 |
|---|---|---|
| **P1** | 1 | `POST /models/add?stream=1` 的 `model` 事件缺 `ok` 字段，Client 却用 `message.ok` 判成功 → **每次添加时所有成功模型行都显示「读取失败，将使用默认上限 32K」** |
| **P2** | 12（Host 6 / Client 6，其中 C6 为疑似） | not-found 无流事件、probe 失败抹掉已知上限、provider 配置整体重建丢用户字段、客户端断开仍写配置、本地 API 鉴权/Origin 加固、请求量无上限、深色主题遮罩反白、浅色主题骨架不可见、`api()` 对业务 404 也重试 5 次、`busy` 单标签竞态、焦点陷阱可逃逸+弹层可叠加、触屏宽屏/窄屏 tooltip |
| **P3** | 约 30 | 缓存隔离、错误状态码、并发读改写、a11y 打磨、死代码、`reasoning` 边界、Host 错误文案含禁用词等，见 §6 |

**总体判断**：主链路（首屏零外网 → 弹窗列目录 → 流式添加 → 卡片出现 → 设为默认/移除/撤销）在代码与真实 Host 上都是通的，契约吻合度很高（端点 9/9、中文文案 34/34 逐字一致、client.js 禁用词 0 处、`/status` 实测 1ms 且零外网），性能预算达成。**当前唯一的用户可见功能性错误是 P1**，建议与 §3 的 P2 一起做一轮 v0.2.3 收尾；视觉验收仍需刷新页面后人工确认。

---

## 2. P1：流式 `model` 事件缺 `ok`，成功行被显示成「读取失败」

**位置**：Host [`index.js:852-867`](plugins/dsh-ollama-cloud/index.js#L852-L867)（payload 在 859-865，写出在 867）；Client [`client.js:683`](plugins/dsh-ollama-cloud/client.js#L683)

**证据**：

```js
// Host：model 事件没有 ok 字段
const payload = { id, contextWindow, maxTokens, degraded: resolved.degraded === true, ...note }
if (stream) writeNdjson(response, { type: 'model', ...payload })
```

```js
// Client：把 ok 当成功判据
nextRows[String(message.id)] = message.ok && message.degraded !== true ? 'done' : 'degraded'
```

更新的契约 v0.2.2 §2.3 流式示例明确要求 `{"type":"model","id":"…","ok":true,…}`（[`ollama-cloud-v2-contract.md:128-129`](ollama-cloud-v2-contract.md#L128-L129)），§3.3 也写 `model ok → 行 已完成`。Host 未发 `ok` → `undefined && …` 恒为假 → 每个成功项在进度期间都被标成 `degraded`，显示红字「读取失败，将使用默认上限 32K」。`done` 一到弹窗关闭、卡片数据正确，所以只有进度态错，但这正好是契约 §11 验收 3/5 要看的界面。

**最小复现**：面板 → 添加模型 → 勾 1 个 → 添加；观察该行状态。

**修法（两边都做，防再漂移）**：
1. Host：`payload` 加 `ok: true`（降级事件也应为 `true`，`degraded` 单独表达降级；与契约示例一致）。
2. Client：判据改为 `message.degraded !== true`（或 `message.ok !== false && message.degraded !== true`），Host 旧版/新版都能正确显示。

---

## 3. P2：应在下一版修掉

### H1 not-found 模型没有流事件 → 进度永远到不了 N/M、该行停在「读取中…」
- Host [`index.js:853-857`](plugins/dsh-ollama-cloud/index.js#L853-L857) 对 404 只 `skipped.push` 后 `return`，不写 `model` 行；Client 依赖 `model` 行推进 `done` 计数（[`client.js:679-685`](plugins/dsh-ollama-cloud/client.js#L679-L685)）。
- 契约 §2.3 行为 4「每完成一个模型立即 write 一行」未覆盖 not-found。表现：`start.total=3`、只收到 2 条 `model` → 底部永远「2/3」，第 3 行一直转圈，`done` 后弹窗关闭。
- 建议：Host 为 not-found 也写一行（如 `{"type":"model","id":…,"ok":false,"skipped":"not-found"}`），Client 标「跳过」；或 Client 在 `done` 时把无事件的选中行标跳过。

### H2 `/models/probe` 探测失败会抹掉路由里已知的 `maxTokens`
- [`index.js:938-949`](plugins/dsh-ollama-cloud/index.js#L938-L949)：`mergeRouteModels(current, [resolved.model])` 按 id 整条覆盖；探测失败时 [`resolveModel` 构造的 model 省略 `maxTokens`](plugins/dsh-ollama-cloud/index.js#L324-L331)。
- 影响：对已接入、原本有 `maxTokens` 的模型调用 probe，若这次探测超时，条目变回「未探测」(`—`)，且接口 200，不报错。UI 目前只在「无值」时显示「重新读取」，所以正常点击路径触发概率低，但 API 语义上是一次静默降级。
- 建议：回写时若新探测失败且旧条目有 `maxTokens`，保留旧值（只更新 show 字段），或改为「失败不写回、只在响应里返回 degraded」。

### H3 路由 provider 配置整体重建，会丢掉用户手改的非受管字段
- [`buildProviderConfig:476-487`](plugins/dsh-ollama-cloud/index.js#L476-L487) 只产出 `displayName/api/baseURL/apiKeyEnv/defaultMaxTokens/defaultContextWindow/reasoning?/models`；[`writeRouteModels:496-511`](plugins/dsh-ollama-cloud/index.js#L496-L511) 用新对象整体替换 `providers[routeId]`。
- 影响：用户在设置里给该 provider 手加的 `headers` / `timeoutMs` / `compat` / `thinkingBudgets` / `modelOverrides` / `cacheRetention` / 自定义 `reasoning`，会在下一次面板 add/remove/probe 时被静默丢弃；`baseURL` 也会回退成插件配置值。当前 profile 的 ollama 路由只有受管字段，暂无实际损失，属部署风险。
- 建议：写回时保留旧条目：`{ ...current.providers[routeId], displayName, api, baseURL, apiKeyEnv, defaultMaxTokens, defaultContextWindow, reasoning, models }`；若产品要求「provider 完全由插件管理」，至少在契约里写明并给用户提示。

### H4 客户端断开不中止上游、仍提交配置
- Host 全文没有 `request.on('close')` / AbortController 传递（`addModels:834-885` 会继续解析并在 [870](plugins/dsh-ollama-cloud/index.js#L870) 写路由）；Client 在卸载时 abort（[`client.js:482-490`](plugins/dsh-ollama-cloud/client.js#L482-L490)、[`647-648`](plugins/dsh-ollama-cloud/client.js#L647-L648)）。
- 实测（独立评审侧）：向已销毁的 response 写入不会崩进程，`write()` 返回 false 静默丢弃；但**模型仍会被加入配置**——用户刷新/关页面后，下次打开发现模型已接入。
- 建议：`request.on('close')` → abort 传给 `requestJson`/`probeMaxOutput`；写配置前检查 `response.destroyed` 或信号已 abort 则放弃写入。至少明确产品语义（「添加不可取消」）并反馈到 UI。

### H5 本地 API 只有 Origin 检查，没有鉴权与 Content-Type 校验
- [`originAllowed:702-711`](plugins/dsh-ollama-cloud/index.js#L702-L711)：只按 hostname 放行任意 localhost 端口，无 Origin 一律放行；[`readBody:752-766`](plugins/dsh-ollama-cloud/index.js#L752-L766) 不校验 Content-Type；全部端点无 token。
- 实测：`Origin: http://localhost:3000` → `/status` 200；`content-type: text/plain` 的 `POST /models/add?stream=1` 被正常处理。DSH 的 `/api` 前缀有会话 token 校验，但插件的 `/ollama-cloud/api` 前缀在鉴权之外（loopback 绑定 + 拒绝 wildcard 绑定的设计限制了远程面）。
- 风险边界：跨源**读取**会被浏览器 CORS 挡住（响应无 ACAO），但任意 localhost 页面可发「简单请求」触发 `POST /key`（可覆盖 Key）、`/models/add|remove`、`/search-toggle`；本机任意进程可全量调用。属本机同用户威胁模型，但 `/key` 可被覆盖这一点值得收紧。
- 建议（按成本排序）：POST 强制 `application/json`（挡掉无预检的 simple request）＋ Origin 精确匹配本站 `host:port`（或 allowlist）＋ 复用 DSH 的会话 token / 下发布 bootstrap token。

### H6 添加请求数量无上限（叠加 H5 可放大为本地 DoS / 烧配额）
- body 上限 1MB（[`readBody:752-766`](plugins/dsh-ollama-cloud/index.js#L752-L766)）可塞入上万个 id，`resolveModels` 每批 5 个逐个 show + probe（[`350-372`](plugins/dsh-ollama-cloud/index.js#L350-L372)）。
- 建议：单次请求上限（如 50 个），超出 400 `{code:"TOO_MANY_MODELS"}`。

### C1 深色主题下弹窗遮罩是「白幕」
- [`.oc-scrim`](plugins/dsh-ollama-cloud/client.js#L1479)：`background: var(--dsw-alias-label-primary); opacity: .32`。DSH 主题里 `--dsw-alias-label-primary` 浅色是近黑、**深色是近白**（`#f9fafb`），所以暗色主题打开添加/确认弹窗时遮罩把页面提亮而不是压暗，观感明显不对。
- 修法：改用 `--dsw-alias-bg-mask-3`（浅/深都是 `#0000007a`），或 `color-mix` 固定黑色蒙层。

### C2 浅色主题下「5 行骨架」不可见
- Client 骨架行用 `--dsw-alias-bg-layer-2`（[`CSS:1497`](plugins/dsh-ollama-cloud/client.js#L1497)），而 DSH 浅色主题里 `--dsw-alias-bg-layer-1/2/3` **同为 `#fff`**（已从 `dsh-client-ui-theme` 实际 token 值核对），弹窗背景也是 layer-1 → 白底白块，只剩 pulse 透明度动画，肉眼看不到骨架。冷开弹窗约 1s（目录请求）期间列表区是一片空白，和契约 §3.3「显示 5 行骨架」/§11 验收 2 不符。
- 同根因还影响：行 hover、按钮 hover、`oc-pick` hover、badge 底色、开关轨道、进度条底槽（浅色下均白底白块，反馈弱）。建议骨架用 `--dsw-alias-bg-skeleton`，hover 用 `--dsw-alias-interactive-bg-hover`。

### C3 `api()` 对所有请求做 404×5 重试，业务 404 也被重试
- [`client.js:185-207`](plugins/dsh-ollama-cloud/client.js#L185-L207)：只要 404 就等 400ms 重试，共 5 次（约 1.6s），本意是冷启动时 Host 路由还没挂载（只应服务 `GET /status`）。
- 实测/推演：路由里已不存在的模型点「移除」→ Host 返回 404 `NOT_INSTALLED` → Client 仍然重试 5 次才显示错误；对 `POST /key`、`/models/remove`、`/search-toggle` 这类非幂等/敏感操作也做无差别重试，是危险模式。
- 修法：仅 GET 重试；或仅当 404 且响应不是 `{code,error}`（即 `unknown endpoint`）时重试。

### C4 `busy` 是单个字符串标签，异步操作会互相清空状态
- [`client.js:387`](plugins/dsh-ollama-cloud/client.js#L387)、[`run():457-467`](plugins/dsh-ollama-cloud/client.js#L457-L467)、`testConnection:836-856`、`removeModel:766-791` 都在 `finally` 里 `setBusy('')`。
- 复现：粘贴 Key →「测试连接」（busy='connection'）→ 返回前点「保存」（保存按钮只判 `busy==='key'`，此时可点）→ `run('key')` 把 busy 改成 'key' → 测试连接先返回 `setBusy('')`，正在进行的保存状态被清掉，按钮重新可点 → 可重复提交 `POST /key`。
- 建议：`busy` 改成按操作分槽（`busy.key / busy.connection / …`）或引用计数，`finally` 只清自己。

### C5 焦点陷阱可从弹窗根节点用 Shift+Tab 逃逸；三个弹层还能叠加
- 初始焦点：确认框/阻止框把焦点放在 `role=dialog` 容器（[`496-503`](plugins/dsh-ollama-cloud/client.js#L496-L503)）；陷阱逻辑 [`542-560`](plugins/dsh-ollama-cloud/client.js#L542-L560) 对 `active === root` 的 Shift+Tab 不拦截（`inside` 为真、`active !== first`）→ 焦点落到背景。
- 叠加：`openAddDialog`/`openBlockedDialog`/`requestRemove` 之间没有互斥 guard，`dialogRef` 被三个弹层共用；用上面的焦点逃逸可以在确认框开着时键盘触发背景「＋ 添加模型」，同时渲染两个 `aria-modal` 遮罩。
- 建议：初始焦点放到第一个真实控件；陷阱把 `active === root` 当作边界；入口加互斥（`if (modalKey) return`），或收敛为单一 overlay 状态机；背景 `inert`。

### C6 其他需浏览器确认的交互疑点（P2 降级为「疑似」）
- **触屏宽屏**：`.oc-row-actions` 只在 hover/focus-within 显示（[`1419-1420`](plugins/dsh-ollama-cloud/client.js#L1419-L1420)），媒体查询只在 `max-width:760px` 放开（[`1540-1544`](plugins/dsh-ollama-cloud/client.js#L1540-L1544)）；iPad 768–1024 宽度下操作按钮不可见但仍可点，「移除」是非默认模型即时执行，有误触风险。应按 `@media (hover:none)`/`(pointer:coarse)` 显示。
- **720px tooltip**：窄屏 tooltip `right:0; width:200px`（[`1548`](plugins/dsh-ollama-cloud/client.js#L1548)）对靠左的 ⓘ 会向左溢出，被 `.oc-root{overflow-x:hidden}` 裁掉；建议窄屏保持 `left:0`。

---

## 4. v0.2.2 `defaultReasoning` 专项评审（本次新增的那一半）

**实现**：`supportedEfforts/commonEfforts/routeDefaultReasoning`（[`427-474`](plugins/dsh-ollama-cloud/index.js#L427-L474)）、`buildProviderConfig` 多写 `reasoning`（[`476-487`](plugins/dsh-ollama-cloud/index.js#L476-L487)）、`writeRouteModels` 每次模型写重算（[`496-511`](plugins/dsh-ollama-cloud/index.js#L496-L511)）、`/status.route.defaultReasoning` 回显（[`403-420`](plugins/dsh-ollama-cloud/index.js#L403-L420)）。

**结论**：
1. 与契约 §2.1.1 规则基本一致：交集规则、`high→max→xhigh→medium→low→minimal` 兜底、交集为空不写、优先沿用当前档位都实现了；`pi-ai` 对不支持档位是**报错**（`resolveReasoningLevel`），交集策略是对的。
2. **实测生效**：`/status.route.defaultReasoning = "high"`，profile 的 `providers.ollama` 下已有 `reasoning: high`（15:12 由并行会话的一次模型写触发），Host 返回 0.2.2。v0.2.1 之前建好的路由不会在 boot 补写，要等下一次 add/remove/probe——这一点契约 §2.1.1 已写明，属有意行为，不是缺陷。
3. **边界偏差（P3）**：`routeDefaultReasoning` 的 `preferred` 分支（[`464-469`](plugins/dsh-ollama-cloud/index.js#L464-L469)）在「用户当前档位 = `off`」且交集含 `off` 时会写 `reasoning: off`；契约规则 3 只禁止「交集只剩 off」时写，规则 2 又要求优先沿用当前档位，两处措辞有歧义，且代码注释写的是「off 永不作为共享默认」。建议：`common.length === 1 && common[0] === 'off'` 时直接不写；或明确 `off` 永远不选；并同步契约措辞。
4. **风险（与 H3 同源）**：每次模型写都会重算并覆盖 provider 的 `reasoning`；另外 show 失败降级的条目没有 `reasoningEfforts`，会按「非推理模型」参与交集（契约如此规定），一次 show 失败就可能让整条路由的默认档位消失，并被 24h 能力缓存放大。
5. **文档小缺口（P3）**：契约 §2.3 行为 6 的 `buildProviderConfig` 结构仍写旧字段列表（[`ollama-cloud-v2-contract.md:145`](ollama-cloud-v2-contract.md#L145)），没把 `reasoning` 列进去，与 §2.1.1 自相矛盾；建议补一行。

---

## 5. 契约符合性核对（通过项，供验收引用）

| 检查项 | 结果 |
|---|---|
| 端点总表 9 个（status/catalog/add/remove/probe/connection-test/key/search-toggle/default-model） | ✅ 全部实现；`GET /models`、`POST /route`、`POST /search`、`POST /chat`、旧 `POST /probe` 实测均 404 |
| `GET /status` 零外网、`models` 来自路由配置、`maxTokens` 缺省语义 | ✅ 实测 1ms 左右、无外网；`maxTokens` 缺省不在响应里补值 |
| `/status` 新增 `route.defaultReasoning`（v0.2.2） | ✅ 实测 `"high"` |
| `/catalog` 只调一次 `GET /v1/models`、5 分钟缓存、`?refresh=1`、无 Key 400、上游失败 502 | ✅ 实测冷 1.02s / 25 个 / 热 0.9ms / refresh 1.10s |
| `/models/add` 去重 skipped、5 个一批、原子写、排序、clamp、degraded/note | ✅ 代码核对；已接入 id 实测 `start total:0` + `done skipped:[already-added]`，1ms，无写入 |
| `/models/add` 流式 `model` 事件 `ok` | ❌ **P1** |
| `/models/remove` 404/409/400 顺序与 code | ✅ 实测 404 `NOT_INSTALLED`、409 `LAST_MODEL`，文案逐字匹配 |
| `/models/probe` 强制重读 + 回写 + clamp | ✅ 代码核对（H2 为失败路径缺陷） |
| `/connection-test` 形状 | ✅ 实测 `{ok,latencyMs:1004,models:25}` |
| 所有响应 `cache-control: no-store` | ✅ JSON 与 NDJSON 都带 |
| Origin 校验沿用 `originAllowed` | ✅ 机制在；风险见 H5 |
| 中文文案 §4 共 34 条逐字一致 | ✅ 独立脚本比对 0 偏差（`…`/`；`/`，`/全角冒号均逐字核对） |
| 禁用词 `探活/路由/安装/已安装/验证对话/searchProvider/GET /v1/models` | ⚠️ client.js 0 处；index.js 代码/注释中的 `searchProvider` 属实现细节不渲染，但 4 条**用户可见** Host 错误文案含「路由」（如「配置编辑器不可用，无法写入路由」），会经错误条进入默认视图，见 H19 |
| Client §3.1 只调 `/status`、失败不白屏 | ✅ |
| Client §3.2 三胶囊、模型卡、空态、设置区常显、无诊断区、960 content-box、border-l2 | ✅（空态隐藏卡头添加按钮为设计稿延伸，与契约字面略有出入，见 §6 P3） |
| Client §3.3 弹窗骨架/搜索/刷新/已接入禁用/两列工具条/流式进度/期间禁用/Esc | ✅ 逻辑在；骨架可见性见 C2，逐行状态见 P1/H1 |
| Client §3.4 移除/默认/最后模型/撤销 | ✅ |
| Client §3.5 toast/弹窗/tooltip/颜色 token/960·720 无横向滚动 | ⚠️ 基本符合；焦点与 a11y 见 C5/§6 |
| 自检：`node --check`、`probeMaxOutput` 调用点唯一、无 `/models` 残留调用 | ✅ `probeMaxOutput` 只由 `resolveModel` 调用（`/models/probe` 经它），客户端无旧端点 |

**性能实测**：`/status` 0.6–1.9ms（零外网）；`/catalog` 冷 1.02s / 热 0.9ms / refresh 1.10s；`/connection-test` ~0.5–1.0s / 25 模型；add 已接入 1–2ms。与方案 §6 预算一致，v1 的 16s 冷路径未复现。

---

## 6. P3 清单（可排期）

| # | 位置 | 问题 | 建议 |
|---|---|---|---|
| H7 | `index.js:1047-1048` + `374-387` | `state.lastError` 陈旧：失败后成功的 catalog / 全 skipped 的 add 都不清空（实测 409 后成功 catalog，`/status.lastError` 仍是 409 文案） | 成功路径统一置 null，或移除 `lastError`（面板未展示） |
| H8 | `index.js:52-60`、`374-387` | catalog 缓存未按 baseURL/apiKey 隔离；换 Key 后 5 分钟内仍返回旧账号目录；并发冷请求无 in-flight 去重 | 缓存键加 `baseURL|keyHash`，或换 Key 时清空 |
| H9 | `index.js:190-202`、`332-340` | 能力缓存也缓存失败（24h 内重加仍 degraded），plan §13 写的是「缓存成功结果」 | 失败只缓存短期（如 5min）或下次 add 重试 |
| H10 | `readBody:752-766` + handler catch `1047-1060` | 非法 JSON / 超 1MB 统一回 **500** JSON（实测 `{bad json` → 500），语义应为 400/413；`?stream=1` 时也不是 NDJSON error 行 | 给这两类错误 `httpStatus`，stream 模式仍回 NDJSON error |
| H11 | `index.js:967-973`、`1015-1017`、`1053` | 上游状态分类不一致：catalog 统一 502，connection-test 的 401/403/5xx/超时统一 500 且无 code | 401/403→502+code、超时→504 |
| H12 | `index.js:301-313` | show 与 probe 无条件并行：show 已 404/401 仍发一次 chat 探测；show 快速失败时 add 仍等 probe 最多 8s 才报错 | 串行或按 show 结果短路；404 时不 probe |
| H13 | `index.js:902-922`、`938-948` | remove/probe 的读-改-写无并发保护：并发 add 时 remove 用旧快照覆盖会丢新模型 | 写前重读或在 edit 回调里基于 current 合并 |
| H14 | `index.js:596-660` | `search()` 无独立超时，只依赖调用方 signal，无 signal 时可无限挂起 | 加 `AbortSignal.timeout` |
| H15 | `index.js:659-700` | `attachApi` 的 mount 失败被 try/catch 吞掉且不重试（如路由已被占用），API 静默缺失 | 记日志 + 有限重试 |
| H16 | `index.js:1070-1080` | 插件卸载时 `writeSearchProvider(ctx, null)` 会删掉属于自己的 `searchProvider` 位 → 禁用再启用后搜索开关变关（当前未复现；该函数只删自己的值，不误伤其他 provider，符合注释） | 卸载时保留 pin（下次注册仍可用），或显式产品语义 |
| H17 | `index.js:221-240`、`315` | show 返回 `context_length ≤ 0` 时 clamp 产出非法 `contextWindow/maxTokens`，editor 校验可能整批 500 | `contextWindow` 必须 ≥1，否则用默认值 |
| H18 | `index.js:461-474` | 见 §4-3：`preferred = off` 且交集只剩 off 时会写 `reasoning: off` | 同 §4-3 |
| H19 | `index.js:499/501/515/517` | 用户可见的 Host 错误文案含禁用词「路由」（`配置编辑器不可用，无法写入路由` 等 4 处），会经错误条进入默认视图 | 改为「无法保存接入的模型 / 无法写入模型配置」等不含禁用词的表述 |
| C7 | `client.js:692-694`、`752-754` | 流式 `error` 行抛错后 `reader` 未 `cancel()`（正常路径才 cancel） | `finally` 统一 `reader?.cancel().catch(()=>{})` |
| C8 | `client.js:534-536` | 添加中按 Esc 直接 return、不 `preventDefault`，可能冒泡到 DSH 外层把面板关掉（待实测） | 进行中也要 `preventDefault` |
| C9 | `client.js:778-786`、`620-623`、`505-511` | 确认框因 `LAST_MODEL` 转「无法移除」后，关闭时焦点回落到「＋ 添加模型」而非触发的行内「移除」 | 保留原始触发元素引用 |
| C10 | `client.js:579-603` | `/catalog` 请求无代际控制：开关弹窗时旧响应可能覆盖新一次结果 | AbortController + 递增 requestId |
| C11 | `client.js:1047-1057` | 目录 401/502 时弹窗内没有「重新保存密钥」入口（plan §7 要求） | 错误态总是给「去填写密钥」 |
| C12 | `client.js:53`、`1038-1040` | 加载中使用契约未列的 fallback 文案 `从 ollama.com 的模型中选择。` | 加载中不显示说明，或补进契约 |
| C13 | `client.js:1295-1304` | 空态隐藏卡头「＋ 添加模型」，与契约 §3.2 字面不一致（设计稿明确要求隐藏） | 契约补例外 |
| C14 | `client.js:635-637` | `isDefaultModel` 只比 model id、不比 provider → 跨 provider 同名 id 会误标「★ 默认」并隐藏「设为默认」 | 同时比较 `provider === 'ollama'` |
| C15 | `client.js:965-983` | 「API Key」可见 label 未与 input 关联（无 `htmlFor/id`），点 label 不聚焦、读屏靠 placeholder | 加 `htmlFor`/`id` 或 `aria-label` |
| C16 | `client.js:1140-1150`、`1067-1072` | 进度条与逐行状态没有 `aria-live`/`aria-valuetext`；全文件仅 toast 一处 live region（plan §9 要求汇总播报） | 进度文本 `role=status aria-live=polite` + `aria-valuetext` |
| C17 | `client.js:1240-1249`、`988-995` | 错误 banner / 连接失败结果无 `role=alert`/live，读屏听不到失败 | 加 `role=alert` |
| C18 | 全文 | 无 `prefers-reduced-motion`：骨架 pulse、spinner、进度条、开关、tooltip、`scrollIntoView smooth` | 加 reduce 媒体查询 |
| C19 | `client.js:815-825` | 撤销无 busy 保护、可连点；若重加被 skipped 仍 toast「已接入 1 个模型」 | 走 busy 并按 `added/skipped` 如实提示 |
| C20 | `client.js:230/241-242/1460`、`492-494`、`514-529` | 死代码：`button()` 的 `danger`/`aria-expanded`/`aria-controls` 从未使用、`.oc-btn-danger` 空置、`dialog.modelId` 恒空、`closeDialog` 与 `forceCloseDialog` 重复；`.oc-prog-text b` 无对应节点（进度数字没加粗） | 清理或补用途 |
| C21 | `client.js:1311-1315` | toast 容器 `aria-live=polite` + 每个 toast `role=status` 嵌套 live region，部分读屏可能重复播报 | 二选一 |
| C22 | `client.js:1256-1263` | 顶部胶囊没有契约写的「·」分隔符（设计稿也无；属契约与设计稿不一致） | 统一说法 |
| C23 | `client.js:565-570`、`1380` | `scrollIntoView({block:'nearest'})` + sticky 顶栏，胶囊定位目标可能被吸顶头部遮住；未设 `scroll-margin-top` | 待实测 |
| C24 | `client.js:1092-1096`、`1478-1480` | 弹窗打开时滚轮可能滚动背景（遮罩不阻止 wheel） | 打开时给滚动容器 `overflow:hidden`/`overscroll-behavior:contain` |

---

## 7. 实测记录（真实 Host，只读/无写入）

| 调用 | 结果 |
|---|---|
| `GET /ollama-cloud/api/status` | 200，0.001s，`version:"0.2.2"`，`route.defaultReasoning:"high"`，零外网 |
| `GET /catalog` | 200，25 个模型，1.02s（冷）；缓存命中 0.9ms |
| `POST /connection-test` | 200，`{ok:true,latencyMs:1004,models:25}` |
| `POST /models/add?stream=1`（已接入 id） | 200 NDJSON：`start total:0` → `done skipped:[already-added]`，1ms，配置未变 |
| `POST /models/add`（重复 id） | 200，`added:[]`，`skipped:[{reason:"already-added"}]`，1.2ms |
| `POST /models/add`（空 models） | 400 `models is empty`；`?stream=1` 回 NDJSON error 行（200） |
| `POST /models/remove`（不存在） | 404 `{code:"NOT_INSTALLED"}` |
| `POST /models/remove`（最后一个） | 409 `{code:"LAST_MODEL"}`，配置未变 |
| 已删端点 `GET /models`、`POST /route`、`/search`、`/chat`、旧 `/probe` | 全部 404 |
| Origin 检查 | `http://evil.example`→403，`Origin: null`→403，`http://127.0.0.1:9999`→200（本机任意端口放行） |
| 非法 JSON / >1MB body | 500（应为 400/413，H10） |
| `POST /key` 空值 | 400 |
| 配置 hash | 实测前后 `/Users/hanley/.dsh/profiles/desktop/cordis.patch.yml` 未变化 |

---

## 8. 建议的修复顺序

1. **P1（必做，约两行）**：Host stream `model` 事件补 `ok:true`；Client 判据改为 `degraded !== true`。
2. **P2 第一批（用户可感知）**：C1 深色遮罩、C2 浅色骨架/ hover token、C3 404 重试收窄、C4 busy 分槽。
3. **P2 第二批（数据/安全）**：H2 probe 保留旧上限、H3 写回保留 provider 非受管字段、H4 断开中止、H5 本地 API 加固（Content-Type + Origin 精确 + token）、H6 请求量上限；C5 焦点/弹层互斥。
4. **文档**：契约 §2.3 行为 6 补 `reasoning`；§2.1.1 与实现统一 `off` 规则；契约 §3.3 补 not-found 的流事件/客户端处理；`LAST_MODEL`/`DEFAULT_MODEL_REQUIRES_REPLACEMENT` 文案已一致无需动。
5. **验收**：刷新页面做一次视觉验收（impl-report §4.1 列的项目 + 本报告 C1/C2/C6），确认暗色主题、720px、骨架、toast/确认框、焦点与键盘全流程。

> 说明：本报告为只读评审，未修改任何插件文件，也未改动 profile 配置。评审时有并行会话在改 `index.js`/文档，修复前请先确认工作区没有其他人正在写同一文件，避免写冲突。
