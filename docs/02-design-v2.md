# Ollama Cloud 面板 · 改版方案 v2

> ✅ 已按本方案实施为 v0.2.0 并安装生效；v0.2.1 按评审意见调整 UI（见下方说明）；v0.2.2 修复"新会话偶尔从 Default 起步"（路由增加 `reasoning` 默认档位）。验证记录见 [04-implementation-v2.md](04-implementation-v2.md)。本文件保留为设计基线。

> 本版按你的决定修订：**采用方案 A；模型卡只展示"已接入"的模型；新增"添加模型"入口，在弹窗里展示 provider 的目录；列表路径不再为每个模型探测最大输出，只在添加所选模型时探测。**
> v1 的问题定位与实测数据保留在 [01-assessment-v0.1.5.md](01-assessment-v0.1.5.md)；本文件只写"改成什么样、怎么改、怎么验收"。
>
> **v0.2.1 评审后调整**：连接与凭据不再折叠（常显）；网页搜索只保留开关、删除展开内容；删除诊断区（搜索测试/试运行）；边框改用 `border-l2` 提高对比度；添加弹窗删除"已接入的模型不能重复添加"说明，并修复搜索框与刷新按钮重叠；页面宽度与内外边距对齐"自动化任务"页和"插件"页。
>
> **v0.2.2**：路由配置随模型列表写入 `reasoning` 默认档位（仅当所有已接入模型都支持），让 DSH 模型菜单拿到 `defaultEffort`，切换模型时不再把默认选择里的 `reasoningEffort` 抹掉，新会话稳定从 High 起步。详见[实施记录 §1.2](04-implementation-v2.md)。
>
> **v0.2.3**：修复流式添加误报——`model` 事件与 `added[]` 补 `ok: true`，Client 行状态改为按 `degraded` 判定，成功模型不再显示「读取失败，将使用默认上限 32K」。详见[实施记录 §1.3](04-implementation-v2.md)。
>
> **v0.2.4**：修完评审剩余问题——not-found 也发流事件（行显示「已跳过」）、断开中止且不写配置、`/models/probe` 保留已知上限、写路由保留用户非受管字段、本地 API 同源校验 + POST 强制 JSON、添加数量上限 50、Client 主题可见性/重试/busy 竞态/焦点陷阱/触屏与窄屏 tooltip，以及 `reasoning: off` 边界与契约措辞对齐。详见[实施记录 §1.4](04-implementation-v2.md)。
>
> **v0.2.5**：修第二轮评审 4 项——on/off 思考模型（`thinking.values:[false]`）不再写 `reasoningEfforts`，整批添加不再被 pi-ai 拒绝；写路由改为白名单保留非受管字段，`modelOverrides` 显式丢弃；添加运行中空焦点节点时焦点留在弹窗根节点；弹窗期间 toast 降层不可点，Host 路由读改写进程内串行，并发 add 不再丢模型。详见[实施记录 §1.5](04-implementation-v2.md)。

---

## 1. 相对 v1 的变更点

| 项 | v1 方案 A | **v2（本版）** |
|---|---|---|
| 模型列表 | 展示 provider 全部 23 个模型，勾选后同步 | **只展示已接入的模型**；目录移入"添加模型"弹窗 |
| 目录获取 | 进入页面就请求目录（两段式） | 目录只在打开弹窗时请求，且**只调 `GET /v1/models`**，不为每个模型发 `/api/show` |
| 最大输出探测 | 目录补全时对 23 个模型各探一次（16 s 的元凶） | **只在添加时对选中的 K 个模型探测**，逐行显示进度；失败降级为默认上限 |
| 页面主按钮 | 刷新模型 + 同步到 Ollama 接入 | **+ 添加模型**；移除/设为默认改为行内操作；不再有"同步"按钮 |
| 进入页面耗时 | 0.6~1 s（首屏列表）+ 2~3 s 元数据 | **~1 ms（只调本地 /status，零外网请求）** |
| 加载态 | 主表格骨架 16 s | 弹窗内 0.6 s 列表加载 + 添加时 1~3 s 逐行进度；主页面无骨架 |
| "刷新模型" | 页头常驻 | 移到弹窗里的"刷新列表"（低频） |

**一句话**：把"目录浏览"和"接入管理"拆成两层。页面只回答"我现在接入了什么"，弹窗只回答"还能加什么"。

---

## 2. 目标与范围

**目标**

1. 进入面板零外网请求、首屏立即可用。
2. 添加模型是一条明确的三步动线：打开目录 → 勾选 → 添加并接入（期间才读取元数据 + 探测上限）。
3. 已接入模型的管理（默认、移除）在原地完成，不需要"同步"这类二次确认动作。
4. 所有说明性文案退出常驻视图（沿用 v1 §4 的渐进披露规则）。

**不在本版范围**

- 方案 B（左侧分区导航）与 C（表格为中心）暂不实现，仅作为后续方向保留。
- 余额/用量、web_fetch、embedding 等新能力。
- 自动按会话切换默认模型（只改默认选择，不切当前会话，沿用现状）。

---

## 3. 页面结构

### 3.1 主页面（有已接入模型）

```
┌──────────────────────────────────────────────────────────┐
│ Ollama Cloud                                             │
│ ● 已连接 ollama.com   ● 已接入 2 个模型   ● 搜索已开启    │
├──────────────────────────────────────────────────────────┤
│ 模型 ⓘ                     当前会话默认：ollama / deepseek-v4.1-flash:1017
│                                              [+ 添加模型] │
│ ┌──────────────────────────────────────────────────────┐ │
│ │ deepseek-v4.1-flash:1017  视觉 推理   ★ 默认          │ │
│ │ 上下文 1M · 最大输出 384K                            │ │
│ ├──────────────────────────────────────────────────────┤ │
│ │ gemma4:31b  视觉 推理                                │ │
│ │ 上下文 256K · 最大输出 256K      [设为默认] [移除]    │ │ ← hover 显示
│ └──────────────────────────────────────────────────────┘ │
│ 只显示已接入的模型；添加时会读取所选模型的上下文与最大输出。│
├──────────────────────────────────────────────────────────┤
│ 连接与凭据   已连接 · ollama.com · 密钥已保存   [测试连接] │
│   API Key [························] [保存]                │
│   接口地址 https://ollama.com/v1                           │
├──────────────────────────────────────────────────────────┤
│ 网页搜索                                            [开关] │
└──────────────────────────────────────────────────────────┘
```

- **数据来源**：卡片内容全部来自 `llm-pi-ai` 的 `providers.ollama.models`（路由配置），所以打开页面不需要任何远端请求。
- **页面内外边距**：与"自动化任务"页、"插件"页统一为 `max-width:960px`（content-box）；左右 padding `clamp(24px,4vw,48px)`，顶部标题区 28px + `--dsh-frame-top-clearance`，底部 48px，区块间距 32px；参考页无固定最小宽度，本页也不设。
- **行内容**：模型 id（等宽）、能力标签（视觉 / 推理）、上下文与最大输出、默认标记。
- **行内操作**（hover / focus 出现）：`设为默认`、`移除`；最大输出未知的行额外提供 `重新读取`；默认模型行显示 `★ 默认` 而不显示"设为默认"。
- 卡片标题的 ⓘ 解释数据来源与"为什么只显示已接入的模型"。
- 没有复选框、没有全选/清空、没有"同步"按钮。

### 3.2 主页面（空态）

```
│ 模型 ⓘ                                   [+ 添加模型]    │
│ ┌──────────────────────────────────────────────────────┐ │
│ │ 还没有接入模型                                        │ │
│ │ 接入后即可在会话里选择 Ollama 的云端模型。            │ │
│ │                              [添加模型]（主按钮）      │ │
│ └──────────────────────────────────────────────────────┘ │
```

状态胶囊此时为 `● 已连接 ollama.com` / `● 未接入模型` / `● 搜索已开启`。

### 3.3 添加模型弹窗

```
┌─ 添加模型 ─────────────────────────────────────── [×] ─┐
│ 从 ollama.com 的 23 个模型中选择；已接入的不能重复添加。 │
│ ┌──────────────────────────────┐          [刷新列表]    │
│ │ 🔍 搜索模型名称…              │                        │
│ └──────────────────────────────┘                        │
│ ┌──────────────────────────────────────────────────────┐ │
│ │ ☑ beam                                               │ │
│ │ ☑ clef:27b                                           │ │
│ │ ☑ deepseek-v4-pro:0813                               │ │
│ │ ☐ deepseek-v4.1-flash                                │ │
│ │ ☐ deepseek-v4.1-flash:1017            已接入（禁用）  │ │
│ │ ☐ gemma4:31b                           ← hover       │ │
│ │ … 可滚动                                             │ │
│ └──────────────────────────────────────────────────────┘ │
│ 已选 3 个 · 接入时会读取所选模型的上下文与最大输出。      │
│                                        [取消] [添加 3 个]│
└──────────────────────────────────────────────────────────┘
```

- 列表项**只有模型名**：名称已经能表达模型/版本，目录接口本身也只返回 id；这样打开弹窗只有 1 个请求（约 0.6 s）。
- 已接入项置灰 + `已接入` 标签，不可勾选。
- 弹窗打开时列表区先显示 4~5 行骨架（约 0.6 s），命中缓存时直接出。
- 底部固定计数与主按钮；`已选 0` 时主按钮禁用。

### 3.4 添加中（进度态）

```
│ ┌──────────────────────────────────────────────────────┐ │
│ │ ☑ beam                        ✓ 已完成                │ │
│ │ ☑ clef:27b                    ⟳ 读取中…              │ │
│ │ ☑ deepseek-v4-pro:0813        ⚠ 读取失败，将使用默认上限 32K
│ └──────────────────────────────────────────────────────┘ │
│ 正在读取所选模型的信息… 1/3                              │
│ ▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  │
│                                   [取消] [添加中…]       │
└──────────────────────────────────────────────────────────┘
```

- 逐行状态，不是整块转圈；`×` 与"取消"在写入阶段禁用。
- 失败不阻断：读取失败仍会接入，`maxTokens` 走 provider 的 `defaultMaxTokens`（32K），卡片行显示 `最大输出 —` + ⓘ 解释，行操作里提供 `重新读取`。

---

## 4. 交互流程

### 4.1 首次使用（无密钥）

1. 页面只调 `/status`，显示 `● 未连接`、`● 未接入模型`、`● 搜索已关闭`。
2. 模型卡空态文案改为"先连接 ollama.com，再添加模型"，主按钮为 `填写密钥`，点击滚动到常显的"连接与凭据"并聚焦密钥输入框。
3. 保存密钥成功后回到空态，`添加模型` 可点。

### 4.2 打开面板

- 1 个本地请求：`GET /status`（实测 ~1 ms），返回密钥状态、路由模型列表、默认模型、搜索状态。
- **不请求目录、不探测、不 `/api/show`**；页面立即渲染已接入模型。
- 只有三种情况会触发远端请求：打开"添加模型"弹窗、添加、行内"重新读取"。

### 4.3 添加模型

```
点击 [+ 添加模型]
  → 弹窗，GET /catalog（只 GET /v1/models，0.6 s；5 分钟缓存）
  → 勾选 K 个（已接入项禁用）
  → 点击 [添加 K 个]
      ├─ 弹窗进入进度态，逐行显示：读取中 → 已完成 / 读取失败（降级）
      ├─ Host：对 K 个模型，每 5 个一批并行：
      │     POST /api/show  → 上下文、能力、思考档位
      │     POST /v1/chat/completions（仅未缓存上限的模型）→ 反推最大输出
      │     写缓存（模型 id + 结果 + 时间）
      ├─ 全部完成后一次性写路由配置（一次 configEditor.edit，原子）
      └─ 成功：关闭弹窗 + toast "已接入 3 个模型"，新行直接出现
```

- **写入是原子的**：先解析完所有选中模型，再一次性写 `providers.ollama.models`；写失败时弹窗不关闭、显示错误与"重试"。
- **去重**：已在路由里的 id 在弹窗中禁用；接口层再防一次（`skipped`）。
- **缓存命中**：同一模型 24 h 内再次添加时跳过 probe，只补 show（甚至 show 也命中），耗时 < 1 s。
- K 的典型值 1~3：一次添加的等待 ≈ 1 个批次 ≈ 3 s 内；一次加 10 个约 2 批 ≈ 6~7 s（有逐行进度）。
- **添加不会改默认模型**：新增的行显示 `设为默认`；即使这是第一个模型也不自动切换，避免悄悄改变会话行为。

### 4.4 移除模型

- **非默认模型**：行内 `移除` → 立即写配置 → toast `已移除 gemma4:31b`。删除是配置级操作，面板上保留一个 5 s 的 `撤销`（内存快照回写）作为兜底。
- **当前默认模型**：不允许直接移除。点击 `移除` 弹确认框：

```
移除 deepseek-v4.1-flash:1017？
它是当前默认模型，请选择新的默认模型：
  ◉ gemma4:31b
  ○ （其他 provider 的模型……本插件不代选）
[取消] [移除并切换]
```

  - 选一个剩余模型 → 先写路由，再 `agentDefaultModel.saveSelection({provider:'ollama', model})`。
  - **最后一个模型**：不允许在插件内移除（会把默认模型指向不存在的 provider）。点击时提示"至少保留一个模型；如需完全停用，请先在设置里切换默认模型"。

### 4.5 设为默认

- 行内 `设为默认` → `POST /default-model`（沿用现有接口）→ toast `默认模型已切换为 gemma4:31b`；只改默认选择，不切当前会话（ⓘ 里说明）。切换时沿用当前 `reasoningEffort`（目标模型支持该档位时），不会把用户的"高"档选择重置。
- 卡片标题右侧始终显示 `当前会话默认：<provider> / <model>`，方便对照。

### 4.6 测试连接 / 搜索开关

- `测试连接` 在常显的"连接与凭据"区：`GET /v1/models` 一次，成功显示 `连通正常 · 1.2 s · 25 个模型`，失败显示错误与重试。
- 网页搜索只保留标题与开关，没有展开内容；诊断区、搜索测试、试运行均已删除。

---

## 5. 接口契约（Host）

### 5.1 端点变更

| 端点 | v1 | v2 |
|---|---|---|
| `GET /status` | 有 | 保留；响应增加 `models`（路由内模型的完整元数据） |
| `GET /models`（全量补全） | 16 s 的重路径 | **删除** |
| `GET /catalog` | — | **新增**：只列 id，5 分钟缓存，`?refresh=1` 强制刷新 |
| `POST /models/add` | — | **新增**：仅对传入的 id 执行 show + probe，原子写路由 |
| `POST /models/remove` | — | **新增**：移除单个模型，处理默认模型/最后一个模型的约束 |
| `POST /models/probe` | — | **新增**：单模型"重新读取"（show + probe），已接入时回写路由条目 |
| `POST /probe` | 连接测试 | 改名 `POST /connection-test`（语义不变），旧名不保留 |
| 其它 | key / search / search-toggle / route / default-model / chat | `POST /route` 删除；其余保留 |

### 5.2 关键响应

```jsonc
// GET /status
{
  "keyPresent": true,
  "models": [
    { "id": "deepseek-v4.1-flash:1017", "contextWindow": 1048576, "maxTokens": 393216,
      "input": ["text","image"], "reasoningEfforts": {"low":"low"} }
  ],
  "route": { "installed": true, "modelCount": 2 },
  "defaultModel": { "provider": "ollama", "model": "deepseek-v4.1-flash:1017" },
  "search": { "on": true, "available": true, "allowed": true }
}

// GET /catalog
{ "models": [{ "id": "beam" }, { "id": "clef:27b" }], "count": 23,
  "fetchedAt": 1793..., "cached": false }

// POST /models/add  { "models": ["gemma4:31b","glm-5.3"] }
{ "added": [
    { "id": "gemma4:31b", "contextWindow": 262144, "maxTokens": 262144, "degraded": false },
    { "id": "glm-5.3", "contextWindow": 1048576, "maxTokens": null,
      "degraded": true, "reason": "probe failed; default maxTokens applied" }
  ],
  "skipped": [], "status": { /* 同 /status */ } }

// POST /models/remove  { "model": "gemma4:31b", "newDefault": "glm-5.3" }   // newDefault 仅当移除默认模型时必填
{ "removed": "gemma4:31b", "defaultChanged": true, "status": { … } }

// 409（约束冲突）: { "code": "DEFAULT_MODEL_REQUIRES_REPLACEMENT" | "LAST_MODEL", "error": "…" }
```

### 5.3 Host 内部改造

- `listCatalog()`：只调 `GET /v1/models`，内存缓存 5 分钟（`state.catalog` + `catalogFetchedAt`）。
- `resolveModel(id)`：`/api/show`（超时 5 s）+ `probeMaxOutput`（仅当缓存无该模型上限；超时 8 s）；结果 `clamp(maxTokens, 1, contextWindow)` 后写缓存。probe 失败时**路由条目省略 `maxTokens`**（provider 的 `defaultMaxTokens: 32768` 生效，面板显示 `—`），响应/流里仍上报 32768 + `degraded`，用来提示"将使用默认上限 32K"。
- 能力缓存：内存 Map + 通过 `ctx.get('storage')/storageDomain` 持久化（不可用时退回内存，并在面板 ⓘ 标注"本次会话有效"）。
- `addModels(ids)`：过滤已接入 → 每 5 个一批并行 resolve → 构造 route model 条目 → 一次 `configEditor.edit`。
- `removeModel(id)`：读路由 → 校验默认/最后一个约束 → 过滤 → 一次 edit；需要时再写 `agentDefaultModel`。
- `probeMaxOutput` 保留，但**调用点只剩 `resolveModel`**；不再出现在任何列表路径上。
- 版本升到 `0.2.2`，`USER_AGENT` 随 `VERSION` 同步；插件自身 `cordis.patch.yml` 不变（没有新增配置项，路由 `reasoning` 写在 provider 条目里）。

---

## 6. 性能预算

| 场景 | 请求 | 目标耗时 |
|---|---|---|
| 打开面板 | 1 × 本地 `/status` | **< 100 ms**（实测 Host 1 ms） |
| 打开添加弹窗（冷） | 1 × `GET /v1/models` | **~0.6 s**（骨架可见） |
| 打开添加弹窗（5 min 内再开） | 0 | **< 50 ms** |
| 添加 1~3 个模型 | 3~6 个 show/probe | **≤ 3 s**（逐行进度） |
| 添加 10 个模型 | 10~20 个请求，分 2 批 | **6~7 s**（可接受，用户主动） |
| 重复添加已探测模型 | 0~K × show（缓存命中则 0） | **< 1 s** |
| 移除 / 设为默认 | 0 外网请求 + 1 次配置写入 | **< 200 ms** |
| 宿主重启后打开面板 | 0 | **< 100 ms** |

对照 v1：**进入页面 16 s → ~0 s；添加 3 个模型约 3 s，且这 3 s 发生在用户明确点击之后。**

---

## 7. 状态与错误处理

| 状态 | 触发 | 界面 |
|---|---|---|
| 面板加载失败 | `/status` 异常 | 顶部局部错误条 + 重试；不整页白屏 |
| 无密钥 | `keyPresent=false` | 状态芯片 `未连接`；空态主按钮 `填写密钥`；添加按钮禁用并提示 |
| 目录加载中 | 弹窗打开 | 列表 5 行骨架 + 取消 |
| 目录为空/401 | 无模型或密钥失效 | 弹窗内空态/错误 + 重新保存密钥入口 |
| 已接入 | 路由内已有 | 行禁用 + `已接入` |
| 添加中 | 批量解析 | 逐行状态 + 进度条；`×`/取消禁用 |
| 单模型降级 | probe 超时/失败 | 仍接入；`最大输出 —` + ⓘ；行操作 `重新读取` |
| 写配置失败 | configEditor 抛错 | 弹窗不关闭，错误条 + `重试`；路由保持原样（原子写） |
| 移除默认模型 | 行操作 | 确认框 + 必选新默认，否则主按钮禁用 |
| 移除最后一个模型 | 行操作 | 阻止 + 说明"先切换默认模型" |
| 部分成功 | 批量添加中有 skip（重复/不存在） | toast 汇总：`已接入 2 个，跳过 1 个（已存在）` |

---

## 8. 文案（v2 新增/修改，中英同步）

| key | zh | en |
|---|---|---|
| `addModel` | 添加模型 | Add models |
| `addTitle` | 添加模型 | Add models |
| `addDesc` | 从 ollama.com 的 {n} 个模型中选择；已接入的不能重复添加。 | Pick from {n} models on ollama.com; already added ones can't be picked again. |
| `searchModels` | 搜索模型名称… | Search model names… |
| `refreshList` | 刷新列表 | Refresh list |
| `installedTag` | 已接入 | Added |
| `selectedCount` | 已选 {n} 个 | {n} selected |
| `addHint` | 接入时会读取所选模型的上下文与最大输出。 | Context and output limits are read for the models you add. |
| `addAction` | 添加 {n} 个 | Add {n} |
| `addingProgress` | 正在读取所选模型的信息… {done}/{total} | Reading selected models… {done}/{total} |
| `adding` | 添加中… | Adding… |
| `rowDone` | 已完成 | Done |
| `rowReading` | 读取中… | Reading… |
| `rowDegraded` | 读取失败，将使用默认上限 {n}K | Read failed; default limit {n}K will be used |
| `remove` | 移除 | Remove |
| `makeDefault` | 设为默认 | Make default |
| `defaultTag` | 默认 | Default |
| `emptyTitle` | 还没有接入模型 | No models enabled yet |
| `emptyDesc` | 接入后即可在会话里选择 Ollama 的云端模型。 | Enable a model to use it in your sessions. |
| `cardFootnote` | 只显示已接入的模型；添加时会读取所选模型的上下文与最大输出。 | Only enabled models are listed; context and output limits are read when you add one. |
| `removeDefaultConfirm` | {id} 是当前默认模型，请选择新的默认模型： | {id} is the current default; choose a new default: |
| `removeLastBlocked` | 至少保留一个模型；如需完全停用 Ollama，请先在设置里切换默认模型。 | Keep at least one model; to disable Ollama entirely, switch your default model first. |
| `toastAdded` | 已接入 {n} 个模型 | {n} models enabled |
| `toastRemoved` | 已移除 {id} | {id} removed |
| `toastDefault` | 默认模型已切换为 {id} | Default is now {id} |
| `retryRead` | 重新读取 | Re-read |
| `testConnection` | 测试连接 | Test connection |

术语沿用 v1 §6：不出现"探活 / 路由 / 安装 / 已安装 / 验证对话"；一律 `接入 / 已接入 / 移除 / 测试连接`。默认视图不出现 `searchProvider`、`GET /v1/models` 等实现细节。

---

## 9. 可访问性与细节

- 弹窗：`role="dialog" aria-modal="true"`，打开时焦点进搜索框，`Esc` 关闭（读取/写入阶段除外），关闭后焦点回到"添加模型"按钮。
- 列表：原生 checkbox + label，Tab 可遍历；已接入项 `disabled` 且带 `aria-disabled`。
- 进度：`role="progressbar"` + `aria-valuenow`；逐行状态用 `aria-live="polite"` 汇总，不逐行打断。
- toast：`aria-live="polite"`，4 s 自动消失；移除后的"撤销"按钮可键盘聚焦。
- 行内操作：hover 出现，但 `focus-within` 时也出现（键盘可达）。
- 颜色对比：状态点 + 文本，不只用颜色区分；`已接入` 标签同时有文字。
- 窄屏（< 720 px）：弹窗宽 92vw，列表高度 45vh；行内元数据换行，不横向滚动；添加弹窗工具条为两列网格，搜索框与刷新按钮不重叠。

---

## 10. 实施清单

Host `index.js`

- [ ] `GET /catalog`（仅列表 + 5 min 缓存 + `?refresh=1`）。
- [ ] `POST /models/add`（批量 show+probe、5 并发、缓存、clamp、原子写路由、degraded 标记）。
- [ ] `POST /models/remove`（默认/最后一个模型约束、可选 `newDefault`）。
- [ ] `POST /models/probe`（单模型重读，已接入时回写）。
- [ ] `GET /status` 增加 `models`（来自路由配置，不发远端请求）。
- [ ] 删除 `GET /models`、`POST /route`；`POST /probe` 改名 `POST /connection-test`。
- [ ] 能力缓存：内存 + `storageDomain` 持久化；`probeMaxOutput` 只在 `resolveModel` 调用。
- [ ] 版本 0.2.2、USER_AGENT、包描述同步。

Client `client.js`

- [ ] 主页面重写为方案 A v2：状态条 + 仅已接入模型卡 + 添加按钮 + 常显设置区（连接与凭据 / 搜索开关）。
- [ ] 行内操作（设为默认 / 移除 / 重新读取）+ 默认模型确认框 + 最后一个模型阻止。
- [ ] `AddModelDialog`：目录加载骨架、搜索、已接入禁用、选择计数、进度态、错误/重试、Esc/焦点管理。
- [ ] 移除后 5 s 撤销（客户端保存上一份 route 快照）。
- [ ] toast 容器 + `aria-live`；页面级错误条。
- [ ] 文案按 §8 更新 `locale/zh.json`、`en.json`；能力标签统一 `视觉 / 推理`。
- [ ] 空态（无密钥 / 无模型）与首次使用引导。

验收（见 §11）后再做视觉微调；B/C 的 mockup 保留但不再更新。

---

## 11. 验收标准

1. 打开面板：Network 面板无 `ollama.com` 请求；首屏 < 100 ms（本地 `/status`）。
2. 打开"添加模型"：恰好 1 个 `GET /v1/models` 请求；列表 ≤ 1 s 出现；骨架不塌。
3. 添加 3 个模型：逐行出现 已完成/读取中/降级；总耗时 ≤ 5 s；路由配置一次写入成功；卡片立即出现 3 行。
4. 添加已存在的模型：被禁用，接口 `skipped`，不产生重复配置。
5. probe 失败：模型仍接入，`最大输出` 显示 `—`，ⓘ 解释"将使用默认上限 32K"；`重新读取` 可修复。
6. 移除默认模型：必须先选新默认；取消则不变；确认后路由与 `agentDefaultModel` 同时更新。
7. 移除最后一个模型：被阻止并给出原因。
8. 关闭/重开面板 5 分钟内：0 请求，列表直接出。
9. 全页无"探活 / 路由 / 安装 / 已安装 / 验证对话"；默认视图无配置键名与 API 路径。
10. 960 px 与 720 px 宽度下无横向滚动；弹窗不被裁切；键盘可完成"添加 1 个模型"全流程。

---

## 12. 需要你审核的 3 个决策点

1. **弹窗列表是否只显示模型名？**（推荐：是。0 额外请求、打开即用；代价是选之前看不到上下文/能力。备选：只对可见行懒加载 `/api/show`，不探测上限，多 2~3 s 后台请求。）
2. **移除"当前默认模型"的处理**（推荐：弹确认框，必须从剩余模型里选一个新默认；移除最后一个模型直接阻止。备选：自动回退到列表第一个，少一次点击但有"悄悄改默认"的风险。）
3. **添加是否即时写配置**（推荐：即时——"添加并接入"一次完成，和"移除即时生效"一致。备选：暂存 + 底部"保存"按钮，多一步但可批量操作。）

另有一个小决策：行内移除是否需要 5 s"撤销"（推荐要，配置写入可回滚，成本低）。

---

## 13. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| probe 依赖英文报错文案 | 上限读不到 → 降级 32K | 降级可见 + `重新读取`；缓存成功结果；后续可改静态上限表 |
| 一次添加很多模型触发云端限流 | 部分 show/probe 失败 | 并发上限 5、逐行降级、可重试；不重试整批 |
| 默认模型指向被移除的 provider | 会话模型失效 | 插件内阻止移除最后一个模型；默认模型必须显式替换 |
| 配置写入与 UI 状态不一致 | 卡片显示旧数据 | 写成功后用 `/status` 回填；失败保留原状并报错 |
| 目录缓存过期 | 新模型看不到 | 弹窗内 `刷新列表`；5 min TTL；`?refresh=1` |
| 旧版本已装路由（v0.1.5 写入的配置） | 无需迁移，卡直接可读 | 模型条目字段兼容；`maxTokens > contextWindow` 时读取即 clamp 显示 |

---

## 14. 静态稿

> 以下 mockup 为 v0.2.0 设计稿；v0.2.1 的评审调整（常显设置区、删除诊断、边框加粗、修复弹窗工具条）未回填到静态图；v0.2.2 只改 Host 路由配置，UI 无变化。

- 主页面：[mockups/A.png](../design/mockups/A.png)
- 空态：[mockups/A-empty.png](../design/mockups/A-empty.png)
- 添加弹窗：[mockups/A-add.png](../design/mockups/A-add.png)
- 添加进度：[mockups/A-add-progress.png](../design/mockups/A-add-progress.png)
- 说明与取舍：[mockups/notes.md](../design/mockups/notes.md)

> 审核通过后按 §10 落地；性能改动（§5.3、§6）可以先单独提交，和 UI 改版解耦。
