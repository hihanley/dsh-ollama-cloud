# dsh-ollama-cloud

**DeepSeek Harness（dsh）** 的本地插件：用 **Ollama Cloud** 的 OpenAI 兼容接口接入云端模型，把 Ollama 的网页搜索接成 `web_search` 后端，并在侧栏提供状态 / 配置面板。

> 私有仓库。包名 `@hihanley/dsh-ollama-cloud`。两个 JS 文件直接由宿主 / 客户端加载——**无构建步骤、无 npm 依赖**。

## 功能

- **模型路由**：向 `llm-pi-ai` 的 provider 表写入 `ollama` 路由，只包含面板里添加过的模型；每行带上下文窗口、最大输出、视觉 / 推理能力与推理档位元数据。
- **搜索后端**：注册 `ctx.web` 的 `ollama-cloud` provider，`web_search` 可改用 Ollama 的 `POST /api/web_search`；是否使用由面板开关决定（profile 里 `web` 行的 `searchProvider`），插件启动时不会改写该值。
- **侧栏面板**：连接与凭据、用量与限额卡片、已接入模型卡（设为默认 / 移除）、添加模型弹窗（勾选后逐个读取上下文与最大输出，失败回落默认上限 32K）、网页搜索开关。
- **用量与限额**：读 ollama.com 的 `GET /api/balance`，按响应形状自动识别套餐——老套餐（5 小时 session + 每周 weekly）显示两个窗口的剩余百分比、进度条与本地时区重置倒计时；新计价套餐显示本月剩余额度、已用金额、本期重置倒计时；两种套餐只要 `purchased.balance_usd > 0` 都显示已购余额。60 秒轮询，宿主侧缓存 30 秒。
- **凭据安全**：API Key 存在 DSH 凭据库或 `apiKeyEnv` 指定的环境变量里，不写入配置文件；本地 HTTP API 只接受 loopback Origin。
- **显式写入**：路由改动只来自面板动作，每次都是一次 `configEditor` 原子编辑；启动时不探测、不自动接入任何模型。

## 面板（v2 设计稿）

v2 把「模型与路由」表改成「只列出已接入的模型 + 添加模型弹窗」，四个状态的设计稿在 [`design/mockups/`](design/mockups/)：

| 状态 | 设计稿 |
| --- | --- |
| 主页面（已接入 2 个模型） | [`A.png`](design/mockups/A.png) |
| 空状态 | [`A-empty.png`](design/mockups/A-empty.png) |
| 添加模型弹窗 | [`A-add.png`](design/mockups/A-add.png) |
| 添加进行中（1/3） | [`A-add-progress.png`](design/mockups/A-add-progress.png) |

![Ollama Cloud 面板 v2 主页面](design/mockups/A.png)

完整交互说明、文案取舍与未采用的 B/C 备选方案见 [`design/mockups/notes.md`](design/mockups/notes.md)。

v0.3.0 在页面顶部（模型卡之上）增加「用量与限额」卡片：老套餐显示 5 小时窗口与每周限额的剩余百分比、进度条和重置倒计时，新套餐显示月度剩余额度、已用金额与本期重置倒计时。数据来自 ollama.com 的 `GET /api/balance`，每 60 秒自动刷新；手动刷新可绕过宿主 30 秒缓存但仍受 6 秒最小间隔保护（上游限流 10 次/分钟）。请求进行中时刷新按钮的图标旋转并短暂禁用（按钮文案保持不变，避免宽度抖动，读屏软件会播报「刷新中…」）；离开面板再回来会先显示上次读数，再在后台静默刷新。

## 安装

`desktop` profile 由 dsh 桌面应用管理，推荐在 **设置 → 插件** 里安装；其他 profile 可以用 CLI：

```bash
# 本地开发（link）
dsh plugin --profile <profile> add link:/path/to/dsh-ollama-cloud

# 从 GitHub 装（私有仓库需先配好 git 凭据）
dsh plugin --profile <profile> add github:hihanley/dsh-ollama-cloud
```

装完重启 dsh，侧栏出现 **Ollama Cloud** 面板。之后在面板里保存 ollama.com 的 API Key、添加模型即可。

## 配置

`cordis.patch.yml` 是 bundle 加载时插入的默认配置：

```yaml
- insert:
    - id: ollama-cloud
      name: '@hihanley/dsh-ollama-cloud'
      config:
        baseURL: https://ollama.com/v1
        apiBase: https://ollama.com/api
        apiKeyEnv: OLLAMA_API_KEY
        routeId: ollama
        routeName: Ollama Cloud
        autoInstallRoute: false
        search:
          enabled: true
          maxResults: 5
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `baseURL` | `https://ollama.com/v1` | OpenAI 兼容接口 |
| `apiBase` | `https://ollama.com/api` | Ollama 原生接口（`/api/show`、`/api/web_search`、`/api/balance`） |
| `apiKeyEnv` | `OLLAMA_API_KEY` | 凭据库引用名 / 环境变量名 |
| `routeId` | `ollama` | 写入 `llm-pi-ai` 的 provider id |
| `routeName` | `Ollama Cloud` | 展示名 |
| `autoInstallRoute` | `false` | 启动时是否自动写入路由 |
| `defaultMaxTokens` | `32768` | 模型缺省输出上限 |
| `defaultContextWindow` | `131072` | 模型缺省上下文 |
| `search.enabled` | `true` | 是否允许提供搜索后端 |
| `search.maxResults` | `5` | 默认搜索结果数（1–10） |

## HTTP API

面板背后是挂在 `/ollama-cloud/api` 下的本地接口（只接受 loopback Origin）：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/status` | 连接状态、已接入模型、默认模型、搜索开关、版本 |
| GET | `/usage?refresh=1` | 用量与限额（`/api/balance`；30 秒缓存，`refresh=1` 绕过缓存但受 6 秒最小间隔） |
| GET | `/catalog?refresh=1` | 模型目录（5 分钟缓存，`refresh=1` 绕过） |
| POST | `/key` | 保存 / 清除 API Key（落凭据库） |
| POST | `/connection-test` | 测试 ollama.com 连通性 |
| POST | `/models/add?stream=1` | 添加模型（流式进度；单次最多 50 个） |
| POST | `/models/remove` | 移除模型（可同时指定新默认模型） |
| POST | `/models/probe` | 重新读取单个模型的上下文 / 输出上限 |
| POST | `/search-toggle` | 切换 `web_search` 是否使用 Ollama |
| POST | `/default-model` | 设置当前会话默认模型 |

## 文档

设计与评审记录在 [`docs/`](docs/README.md)：

| 文档 | 内容 |
| --- | --- |
| [01-assessment-v0.1.5.md](docs/01-assessment-v0.1.5.md) | v0.1.5 问题定位、实测数据与改版方案演进 |
| [02-design-v2.md](docs/02-design-v2.md) | 面板 v2 设计基线（方案 A：已接入模型 + 添加弹窗） |
| [03-contract-v2.md](docs/03-contract-v2.md) | v0.2.5 实施契约：文件所有权、接口、行为 |
| [04-implementation-v2.md](docs/04-implementation-v2.md) | v0.2.5 实施记录与验收 |
| [05-review-v0.2.2.md](docs/05-review-v0.2.2.md) | v0.2.2 评审报告 |
| [06-review-v0.2.4.md](docs/06-review-v0.2.4.md) | v0.2.4 独立评审报告 |
| [07-review-v0.2.5.md](docs/07-review-v0.2.5.md) | v0.2.5 复审（P1 + P2 修复验收） |
| [08-usage-card.md](docs/08-usage-card.md) | v0.3.0 用量与限额卡片：API 调研、Host/Client 契约、验收 |

> 文档里的 `plugins/dsh-ollama-cloud/` 是写作时的安装路径，现在对应本仓库根目录。

## 兼容性

- 在 **dsh 0.2.1-rc.5（desktop profile）** 上开发与验证。
- 依赖运行时服务：`web`、`webServer`、`credentials`、`configEditor`、`llm`、`agentDefaultModel`。
- 两个可选导入（`@deepseek-ai/dsh-web` 的 `WebError`、`@deepseek-ai/dsh-credentials` 的 `credentialRef`）失败时走等价 fallback。
- `client.js` 通过 DSH Web 客户端的 `window.__ModuleLoader__` 加载，不能单独在普通浏览器里运行。
- 需要支持 `AbortSignal.timeout` / `AbortSignal.any` 的运行时（Node 20+）。
- 代码不引用私有 Harness 模块，但服务 id 与客户端加载协议属于 dsh 内部契约，升级 dsh 后可能需要适配。

## 已知限制

- 添加模型时逐个读取上下文 / 最大输出（每批 5 个并发，批量 > 10 时分多批），单批约一个探测周期（~3 s），没有逐条骨架屏。
- 输出上限依赖服务端英文报错文案正则反推；文案变化或超时会让该字段退化为 `—`（已接入模型会沿用上次读到的上限）。
- 模型目录只做 5 分钟内存缓存，宿主重启或点「刷新列表」会重新走网络。
- 模型元数据按 24 小时缓存，重新添加已知模型不产生上游请求。
- 用量卡片依赖 ollama.com 的 `GET /api/balance`：老套餐判定基于响应里是否出现 `included.session` / `included.weekly`，接口改版会让卡片退化到"未识别账户类型"，不影响模型与搜索功能。

## 安全

- 仓库中没有硬编码 API Key、token、账号或本机路径；代码只在运行时拼装 `Authorization: Bearer <key>`。
- API Key 通过 DSH `credentials` 服务解析，或读取 `apiKeyEnv` 指定的环境变量。

## License

[MIT](LICENSE) © 2026 hanley
