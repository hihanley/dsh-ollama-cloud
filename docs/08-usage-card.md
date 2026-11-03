# dsh-ollama-cloud v0.3.0 · 用量与限额卡片

> Host / Client 两半并行实现。本文件是**接口与行为的唯一事实来源**；实现后由 Lead 统一安装、联调、验收。
> 上一版契约见 [03-contract-v2.md](03-contract-v2.md)，设计基线见 [02-design-v2.md](02-design-v2.md)。

## 0. 背景与 API 结论（2026-11 调研）

老套餐（legacy Pro / Max，2026-09 新计价前订阅）没有月度美元额度，而是两个滚动窗口：

- **session**：每 5 小时重置一次；
- **weekly**：每 7 天重置一次。

Ollama 官方在 `/api/usage` 之外新增了 `/api/balance`，老套餐的窗口数据只从这里返回（`/api/usage` 自 2026-10-07 起不再带 `limits` / `activity`，只保留时间序列）。两个端点都要 `Authorization: Bearer $OLLAMA_API_KEY`，每用户 10 次/分钟（所有 Key、设备共享），超限返回 `429` + `Retry-After`。

### `GET https://ollama.com/api/balance`

新套餐（credit plan）返回：

```jsonc
{
  "included": {
    "balance_usd": 72.5,
    "allowance_usd": 100,
    "period": { "from": "2026-09-15T09:30:00Z", "until": "2026-10-15T09:30:00Z" }
  },
  "purchased": { "balance_usd": 25 }
}
```

老套餐（legacy plan）返回：

```jsonc
{
  "included": {
    "session": { "remaining_percent": 75, "resets_at": "2026-10-01T07:00:00Z" },
    "weekly":  { "remaining_percent": 40, "resets_at": "2026-10-05T00:00:00Z" }
  },
  "purchased": { "balance_usd": 25 }
}
```

要点：

- `remaining_percent` 是**剩余**百分比（0–100），`used = 100 - remaining_percent`；
- `resets_at` 是 UTC 时间字符串，客户端按本地时区显示；
- `purchased.balance_usd` 可能缺省；老套餐可能没有 `included.balance_usd`；
- 判定套餐：`included.session` 或 `included.weekly` 是对象 → legacy；否则 `included.allowance_usd` **或** `included.balance_usd` 是数字 → credits（只有余额没有 allowance 时也按 credits 展示，客户端只显示金额不画百分比条）；两者都没有 → unknown。

来源：[Cloud usage](https://docs.ollama.com/api/cloud-usage)、[Balance](https://docs.ollama.com/api/balance)、[Ollama Pricing](https://ollama.com/pricing)、[Ollama Cloud limits](https://ollamatps.com/limits/)。

## 1. 文件所有权

| 文件 | 负责人 | 说明 |
|---|---|---|
| `index.js` | host-impl | 新增 `GET /usage`；`VERSION` 0.2.5 → 0.3.0 |
| `package.json` | host-impl | 只改 `version` 0.2.5 → 0.3.0 |
| `client.js` | client-impl | 新增用量卡片、轮询与样式；`DICT.zh` / `DICT.en` 同步加文案 |
| `locale/*.json` | client-impl | 插件显示描述补一句"用量/限额卡片"，`title` 不动 |
| `docs/08-usage-card.md`、`README.md` | Lead | 契约、功能与接口文档 |
| `cordis.patch.yml` | 不动 | 无新增配置项 |

规则：不执行安装/重启，不改 profile，不新增 npm 依赖，不用 JSX（继续 `React.createElement`），不引入新的 CSS 变量（只用 `--dsw-alias-*` 现有 token）。

## 2. Host：`GET /ollama-cloud/api/usage`

挂在现有 `createApiHandler` 里，沿用现有的 origin 校验、`sendJson`、`requestJson`、`resolveApiKey`、`httpError`。`/status` 保持"不发外网请求"，不要把用量塞进 `/status`。

### 2.1 行为

1. 解析 Key。没有 Key → `200`：

   ```json
   { "ok": true, "available": false, "reason": "no_key", "plan": "none" }
   ```

2. 缓存：模块级 `state.usage = { payload, fetchedAt, attemptedAt }`。
   - 普通 GET：TTL `30_000` ms 内直接返回缓存（响应带 `fromCache: true`）。
   - `?refresh=1`：**绕过 TTL**，但距上次上游尝试 < `6_000` ms 时仍返回缓存——上游 10 次/分钟，面板自动刷新 60 s/次，手动刷新不应打爆。
   - 并发请求共享同一个在途 `/balance` Promise（`usageInflight`），一波操作只打一次上游。
   - 没有缓存且仍在 6 秒下限内（例如首次读取失败后立刻重试）→ `429 RATE_LIMITED`，而不是再打一次上游。
3. 请求 `GET {apiBase}/balance`，超时 15 s，超时/网络错误 → `502`。
4. 归一化后返回；**不写** `state.lastError`（面板的用量失败不该污染其他区域的错误条）。

### 2.2 成功响应（`200`）

老套餐：

```jsonc
{
  "ok": true,
  "available": true,
  "plan": "legacy",
  "fetchedAt": 1793696000000,          // ms epoch
  "session": { "remainingPercent": 75, "resetsAt": "2026-10-01T07:00:00Z" },
  "weekly":  { "remainingPercent": 40, "resetsAt": "2026-10-05T00:00:00Z" },
  "credits": null,
  "purchasedUsd": 25                    // 缺省时 null
}
```

新套餐：

```jsonc
{
  "ok": true,
  "available": true,
  "plan": "credits",
  "fetchedAt": 1793696000000,
  "session": null,
  "weekly": null,
  "credits": {
    "remainingUsd": 72.5,
    "allowanceUsd": 100,
    "periodFrom": "2026-09-15T09:30:00Z",
    "periodUntil": "2026-10-15T09:30:00Z"
  },
  "purchasedUsd": 25
}
```

兜底：响应形状不认识时 `200` + `plan: "unknown"` + 其余字段（含 `fetchedAt`）`null`；前端显示"未识别账户类型"。字段裁剪规则：`remainingPercent` 只接受**有限数字**（JSON `null`/字符串视为缺省，窗口整体为 `null`），夹到 `[0, 100]` 并四舍五入到整数；缺 `resets_at` 时对应字段为 `null`；美元字段同样只接受有限数字，否则 `null`。命中缓存时响应额外带 `fromCache: true`（可选字段，前端不依赖）。

### 2.3 错误响应

| 上游 | 本地 | body |
|---|---|---|
| `401` / `403` | `502` | `{ "code": "KEY_INVALID", "error": "API Key 无效或没有权限（HTTP <上游状态码>）" }` |
| `429` | `429` | `{ "code": "RATE_LIMITED", "error": "查询过于频繁，请稍后重试" }` |
| 其他非 2xx / 网络 / 超时 | `502` | `{ "error": "Ollama Cloud 返回 HTTP 500: ..." }`（沿用 `requestJson` 的 message） |

上游 401/429 的识别用 `requestJson` 抛出的 `error.status`。

### 2.4 常量与缓存状态

```js
/** `/api/balance` 缓存：面板 60 s 轮询，多个面板共用一份结果。 */
const USAGE_CACHE_TTL_MS = 30_000
/** 上游限流 10 次/分钟，手动刷新也要遵守最小间隔。 */
const USAGE_MIN_INTERVAL_MS = 6_000
const USAGE_TIMEOUT_MS = 15_000
```

`state.usage` 为 `{ payload, fetchedAt, attemptedAt }`（都从 0 开始）：`fetchedAt` 用于 TTL，`attemptedAt` 是**最后一次上游尝试**的时间（失败也算），6 秒下限用它计量。`POST /key` 成功后清空 `state.usage`，让新 Key 的首拉拿到新账号的数据而不是 ≤30 秒的旧读数。

## 3. Client：用量卡片

### 3.1 位置与结构

在 `topbar` 与 `modelCard` 之间新增一张卡片（页面顺序：`topbar → banner → usageCard → modelCard → settingsCard`），`section.oc-card.oc-usage`：

```
┌ 用量与限额  (i)                              [老套餐 · 5 小时 / 每周]  更新于 08:51  [⟳] ┐
│                                                                                       │
│  5 小时窗口                                                              剩余 75%      │
│  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░                                                               │
│  已用 25% · 2 小时 13 分后重置 · 07:00                                                  │
│                                                                                       │
│  每周限额                                                                剩余 40%      │
│  ▓▓▓▓▓▓▓░░░░░░░░░░░░░░                                                               │
│  已用 60% · 3 天 12 小时后重置 · 10-05 00:00                                            │
│                                                                                       │
│  (i) 数据来自 ollama.com /api/balance，每 60 秒自动刷新。                               │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- 标题行沿用 `.oc-card-head` / `.oc-card-head-title` / `infoTip`；
- 右侧：套餐徽章、更新时间、刷新按钮（`refreshIcon`，`aria-label`）；请求进行中时图标旋转、按钮禁用，**文案保持「刷新用量」不变**（避免宽度抖动），读屏软件通过隐藏的 `role="status"` 播报「刷新中…」；
- 两个窗口用纵向堆叠的 `.oc-quota` 行（窄屏天然一列，不做两列网格）；
- 底部说明沿用 `.oc-card-note` + `infoIcon`。

### 3.2 状态机与缓存

组件内新增：

```js
const [usage, setUsage] = React.useState(() => usageMemo === null
  ? { loading: false, refreshing: false, data: null, error: '', fetchedAt: 0 }
  : { loading: false, refreshing: false, data: usageMemo.data, error: '', fetchedAt: usageMemo.fetchedAt })
const [usageNow, setUsageNow] = React.useState(() => Date.now())   // 倒计时用
```

`usageMemo` 是模块级（`factory` 作用域）的 `{ data, fetchedAt }`：**离开面板再回来时先用上次读数立即渲染**（带原来的"更新于"时间），后台静默刷新替换，不闪骨架屏；页面整页刷新后由宿主 30 秒缓存兜底（一次 loopback 请求）。

`loadUsage(force)`：`GET /usage` 或 `GET /usage?refresh=1`；用 `usageInFlightRef` 保证同一时刻只有一个请求（连续点击不会叠加），每次请求把 `refreshing` 置真，结束后**至少保留 600 ms** 再置假，避免缓存命中的毫秒级往返让按钮闪烁；`loading` 只在没有旧数据时置位；失败保留旧数据并在卡片内显示错误行；成功后写入 `usageMemo` 并 `setUsage({ loading:false, data, error:'', fetchedAt })`（`refreshing` 由 finally 统一收尾）。

触发：

1. `status` 加载完成且 `hasKey` 为真时首拉；
2. 每 60 s 轮询（`document.visibilityState === 'visible'` 时才请求；`setInterval`，卸载清理）；
3. 手动刷新按钮（`refresh=1`）；
4. `saveKey()` 成功后：已存在 Key 时立即 `refresh=1` 拉一次（新 Key 可能换了账号/套餐）；保存**首个** Key 时由 `hasKey` 变化触发的 effect 首拉，避免一次保存打两次 `/balance`。

倒计时：数据存在时每 30 s `setUsageNow(Date.now())`；卸载清理。

### 3.3 渲染分支

| 条件 | 渲染 |
|---|---|
| `!hasKey` | 一句提示："保存 API Key 后显示用量与限额。"（不请求） |
| `usage.loading && !usage.data` | 两行骨架（复用 `.oc-skeleton` / `.oc-skel-row`） |
| `usage.error && !usage.data` | 错误文案 + "重试"按钮（`button(d.retry, ...)`） |
| `plan === 'legacy'` | 两个 `.oc-quota` 行；`session` / `weekly` 任一为 `null` 时该行显示"暂无数据" |
| `plan === 'credits'` | 一条"本月剩余额度"额度行：`$72.50 / $100.00`，进度条按 `remainingUsd / allowanceUsd`；meta 行显示 `已用 $27.50 · 5 天后重置 · 10-15 09:30`（用 `periodUntil`）。`remainingUsd` 为 `null` 时该行显示"暂无数据"（不要当作 $0）；缺 `allowanceUsd` 时只显示余额、不画百分比条；`purchasedUsd > 0` 时追加"已购余额"行 |
| 老套餐 + `purchasedUsd > 0` | 两个窗口行之后同样追加"已购余额"行（两种套餐都可能有已购额度） |
| `plan === 'unknown'` | 提示"未识别账户类型，请检查 API Key 或套餐。" |
| 有旧数据但 `usage.error` | 正常数据 + 卡片底部一行小字错误（可重试） |

百分比语义：条宽 = **剩余**百分比；已用 = `100 - remaining`。阈值配色（按剩余）：`>= 40` 用 `--dsw-alias-state-success-primary`（`.is-ok`），`>= 15` 用 `--dsw-alias-state-warn-primary`（`.is-warn`），否则 `--dsw-alias-state-error-primary`（`.is-low`）。额度条同样按剩余比例取色。

无障碍：进度条容器 `role="progressbar"`，带 `aria-valuemin=0`、`aria-valuemax=100`、`aria-valuenow`、`aria-label`；刷新按钮 `aria-label`。

### 3.4 文案（`DICT.zh` / `DICT.en` 必须同名成对新增）

| key | zh | en |
|---|---|---|
| `usageTitle` | 用量与限额 | Usage & limits |
| `usageInfo` | 老套餐的 5 小时窗口与每周限额来自 ollama.com 的余额接口；剩余百分比越低越接近上限。 | Legacy plans report a 5-hour window and a weekly limit from ollama.com; lower remaining means closer to the cap. |
| `usageNoKey` | 保存 API Key 后显示用量与限额。 | Save an API key to show usage and limits. |
| `usageLoading` | 正在读取用量… | Loading usage… |
| `usageUpdated` | t => `更新于 ${t}` | t => `Updated ${t}` |
| `usageRefresh` | 刷新用量 | Refresh usage |
| `usageRefreshing` | 刷新中… | Refreshing…（仅读屏状态与 aria-label，不改变按钮文字） |
| `usageRetry` | 重试 | Retry |
| `planLegacy` | 老套餐 · 5 小时 / 每周 | Legacy plan · 5h / weekly |
| `planCredits` | 按量额度 | Usage credits |
| `planUnknown` | 未知套餐 | Unknown plan |
| `usageUnknown` | 未识别账户类型，请检查 API Key 或套餐。 | Unrecognized account type; check the API key or plan. |
| `sessionLabel` | 5 小时窗口 | 5-hour window |
| `weeklyLabel` | 每周限额 | Weekly limit |
| `creditLabel` | 本月剩余额度 | Included credits left |
| `purchasedLabel` | 已购余额 | Purchased balance |
| `remainingText` | p => `剩余 ${p}%` | p => `${p}% left` |
| `usedAmount` | a => `已用 ${a}` | a => `${a} used` |
| `usedLabel` | 已用 | used |
| `noData` | 暂无数据 | No data |
| `resetsSoon` | 即将重置 | Resetting soon |
| `resetInMinutes` | m => `${m} 分钟后重置` | m => `resets in ${m}m` |
| `resetInHours` | (h, m) => `${h} 小时 ${m} 分后重置` | (h, m) => `resets in ${h}h ${m}m` |
| `resetInDays` | (d, h) => `${d} 天 ${h} 小时后重置` | (d, h) => `resets in ${d}d ${h}h` |
| `usageSource` | 数据来自 ollama.com /api/balance，每 60 秒自动刷新。 | Data from ollama.com /api/balance; refreshes every 60 seconds. |
| `usageKeyInvalid` | API Key 无效或没有权限。 | The API key is invalid or lacks permission. |
| `usageRateLimited` | 查询过于频繁，请稍后再试。 | Too many requests; try again shortly. |
| `resetAtLabel` | 重置时间 | Resets at |
| `staleUsage` | 刷新失败，显示上次数据。 | Refresh failed; showing the previous reading. |

金额格式：`$` + 两位小数（`formatUsd`）；时间用 `Intl.DateTimeFormat` 本地化，`HH:MM`（同日）或 `MM-DD HH:MM`。

### 3.5 样式

新增以 `.oc-usage` 为前缀的规则，复用 `.oc-card` / `.oc-card-head` / `.oc-card-title` / `.oc-card-note` / `.oc-bar` 的既有观感：

- `.oc-usage-body { padding: 0 20px 18px; display: flex; flex-direction: column; gap: 18px; }`
- `.oc-quota-head` 两端对齐；`.oc-quota-remain` 18 px / 600 / `tabular-nums`；
- 进度条高 6 px，填充圆角 999 px；
- `.oc-quota-meta` 11.5 px、secondary 色、`flex-wrap`；
- 套餐徽章复用 `.oc-badge` 风格；
- 刷新按钮用 `button(..., { small: true, flat: true, icon: refreshIcon(13) })`；刷新时图标包一层 `.oc-usage-spin`（复用对话框 spinner 的 `oc-spin` keyframes），按钮禁用但文案不变（固定宽度，避免头部抖动）；
- 卡片**不要**加 `overflow: hidden`：标题行的 `infoTip` 需要溢出卡片才能显示；
- `@media (max-width: 760px)` 下标题行右组换行、不溢出。

## 4. 验收

1. `node --check index.js`、`node --check client.js` 通过；`package.json` 版本 0.3.0。
2. 安装后 `GET /ollama-cloud/api/usage` 用真实 Key 返回 `plan: "legacy"`，`session.remainingPercent` 为 0–100，`resetsAt` 可被 `new Date()` 解析。
3. `?refresh=1` 可绕过 30 秒 TTL（距上次尝试 ≥ 6 s 时重新请求）；< 6 s 时命中缓存。
4. 面板：卡片出现在模型卡上方；老套餐显示两条窗口；新套餐显示额度、已用金额与本期重置倒计时；无 Key 时显示提示且不发请求；上游失败时卡片内可见错误且页面其他区域不出现全局错误条。
5. 体验：离开面板再回来先显示上次读数（不闪骨架屏），后台静默刷新；任何刷新期间图标旋转、按钮禁用且文案不变（无宽度抖动），连续点击不会叠加请求或闪烁。
6. 深浅色下配色使用现有 token，窄屏不横向溢出。
7. `README.md` 功能、HTTP API 表同步；本文件保留为契约与调研记录。

## 5. 实施与验证记录（2026-11-03）

- 版本：0.2.5 → **0.3.0**（`index.js` 的 `VERSION` 与 `package.json` 同步）。
- 安装：`plugin_manager remove_bundle` → `install_bundle <本仓库目录>`，结果 `application: applied`、`warnings: []`，依赖仍是 `link:`（本地开发目录不会被复制）。
- 真实账户联调（desktop profile，老套餐）：

  ```json
  {
    "ok": true, "available": true, "plan": "legacy",
    "fetchedAt": 1793667648149,
    "session": { "remainingPercent": 95, "resetsAt": "2026-11-03T05:00:00Z" },
    "weekly": { "remainingPercent": 83, "resetsAt": "2026-11-09T00:00:00Z" },
    "credits": null, "purchasedUsd": 0
  }
  ```

  说明 `/api/balance` 的 legacy 分支、整数裁剪、UTC 时间字符串都按契约工作；`purchasedUsd` 为 0 时卡片不渲染已购余额行。
- 缓存：30 秒内的普通 GET 返回 `fromCache: true`；`refresh=1` 在 6 秒下限内同样返回缓存。
- 双套餐形状测试（把 `index.js` 复制为临时 ESM 后直接调用 `normalizeBalance`）：legacy、credits、仅余额 credits、unknown、百分比 clamp/round、`null`/字符串百分比与美元字段共 10 条断言全部通过。
- 客户端分支渲染测试（fake React + fake locale，直接调用 `Panel()` 并遍历元素树）：credits 完整、credits 仅余额、legacy + 已购余额、unknown、legacy 刷新中、首次骨架屏共 6 个场景通过，未出现 `$NaN`/`NaN%`；刷新中场景出现旋转图标类与 `role="status"` 隐藏提示，且按钮文案与空闲时一致（`刷新用量`），因此不会因文案变化抖动宽度。
- 刷新交互：`usageInFlightRef` 在 React 提交 disabled 之前就挡住重复点击；`USAGE_BUSY_MIN_MS = 600` 保证缓存命中的毫秒级请求也有可感知的旋转/禁用状态，不会快速通断造成闪烁。
- 新套餐限制：本机账号是老套餐，credits 分支由上述形状级单测与渲染测试覆盖，未做真实新套餐账号联调。
- 语法与静态检查：两个 `node --check` 通过、`git diff --check` 无空白问题、`locale/*.json` 可解析、`client.js` 只 `require('react')`、新增样式只用到既有 `--dsw-alias-*` token。
- 客户端注册：`cordis_inspect_query`（Client `Slots.listSubTree`，root `main`）确认 `ollama-cloud` occupant 处于 active，未替换任何已注册面板。
- 独立评审：P1（`refresh=1` 被 TTL 挡住）与 P2（`Number(null)` 归零、并发/重试重复请求、文档与实现不一致）已修复；P3 文案与样式细节一并处理。
- 视觉验证限制：本机页面需要 `dsh web` 输出的一次性认证，按验证规范未另行启动浏览器或查找 token；卡片外观与窄屏表现需在面板刷新后目视确认。
