/**
 * Host half of `@hihanley/dsh-ollama-cloud`.
 *
 * Three responsibilities:
 *  1. Register an Ollama Cloud search backend with the `ctx.web` seam, so the shipped
 *     `web_search` tool can use Ollama's REST search API instead of a model vendor. The
 *     panel's switch is one persisted bit — the `web` row's `searchProvider` — and it
 *     gates selection through `available()`: on means "registered and chosen", off means
 *     "registered but excluded", so a switched-off provider is never auto-selected. The
 *     switch never flips itself at boot; only the user (or the profile config) sets it.
 *  2. Register a small local HTTP API under `/ollama-cloud/api` that backs the sidebar
 *     panel (status, model catalog, add/remove/probe, connection test, key state).
 *  3. Write an OpenAI-compatible `ollama` route into `llm-pi-ai`'s provider map, limited to
 *     the models the user adds in the panel. Route edits are explicit panel actions and
 *     always land in one atomic config edit; boot never discovers models.
 *
 * Nothing here depends on private Harness imports: the services it uses (`web`,
 * `webServer`, `credentials`, `configEditor`, `llm`, `agentDefaultModel`) are resolved
 * through the Cordis context at runtime, and the two optional value imports
 * (`WebError`, `credentialRef`) are attempted dynamically with plain fallbacks.
 */

const VERSION = '0.3.0'
const PLUGIN_NAME = 'ollama-cloud'
const ROUTE_ID = 'ollama'
const SEARCH_PROVIDER_ID = 'ollama-cloud'
const DEFAULT_BASE_URL = 'https://ollama.com/v1'
const DEFAULT_API_BASE = 'https://ollama.com/api'
const DEFAULT_KEY_ENV = 'OLLAMA_API_KEY'
const DEFAULT_MAX_RESULTS = 5
const DEFAULT_MAX_TOKENS = 32768
const DEFAULT_CONTEXT_WINDOW = 131072
/** Directory listing only: one `GET {baseURL}/models`, reused for five minutes. */
const CATALOG_TTL_MS = 5 * 60 * 1000
/** Metadata (`show` + max-output probe) cache, so re-adding a known model costs 0 requests. */
const CAPABILITY_TTL_MS = 24 * 60 * 60 * 1000
const SHOW_TIMEOUT_MS = 5_000
const PROBE_TIMEOUT_MS = 8_000
/** `/api/balance` cache: the panel polls every 60 s and several panels share one reading. */
const USAGE_CACHE_TTL_MS = 30_000
/** Upstream allows 10 requests/minute per user (all keys and devices), so a manual refresh obeys the same budget. */
const USAGE_MIN_INTERVAL_MS = 6_000
const USAGE_TIMEOUT_MS = 15_000
/** Resolve this many selected models at a time; batches run serially, members in parallel. */
const RESOLVE_BATCH_SIZE = 5
/** Hard ceiling on one `POST /models/add`, so a 1 MB body cannot fan out into thousands of upstream calls. */
const MAX_ADD_MODELS = 50
/** Above every known model cap, so the probe always gets the "exceeds" error back. */
const PROBE_MAX_TOKENS = 4_000_000
const API_PREFIX = '/ollama-cloud/api'
const USER_AGENT = `deepseek-harness/ollama-cloud ${VERSION}`
const EFFORT_KEYS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/** `inject` is declarative: without the web seam this plugin would register nothing. */
export const inject = ['web']
export const name = PLUGIN_NAME

/** Mutable, non-durable observations served to the panel. */
const state = {
  keyPresent: false,
  catalog: [],
  catalogFetchedAt: 0,
  lastError: null,
  /**
   * Last `/usage` reading. `fetchedAt` ages the payload for the TTL; `attemptedAt` is the last
   * upstream `/balance` attempt (failures included), which is what the manual-refresh floor
   * measures.
   */
  usage: { payload: null, fetchedAt: 0, attemptedAt: 0 },
}

/** `Map<id, { contextWindow, maxTokens, input, reasoningEfforts, probeFailed, degraded, note, at }>`. */
const capabilityCache = new Map()

/** In-flight `/balance` read, shared by concurrent panel requests so a burst costs one call. */
let usageInflight = null

let WebErrorClass
let credentialRefFn

async function loadOptionalImports() {
  try {
    const mod = await import('@deepseek-ai/dsh-web')
    if (typeof mod.WebError === 'function') WebErrorClass = mod.WebError
  } catch {}
  try {
    const mod = await import('@deepseek-ai/dsh-credentials')
    if (typeof mod.credentialRef === 'function') credentialRefFn = mod.credentialRef
  } catch {}
}

/** Build a `WebError` when the seam is importable, otherwise an identically coded Error. */
function webError(message, code, cause) {
  if (WebErrorClass !== undefined) return new WebErrorClass(message, code, cause === undefined ? undefined : { cause })
  const error = new Error(message)
  error.name = 'WebError'
  error.code = code
  if (cause !== undefined) error.cause = cause
  return error
}

function stripTrailingSlash(value) {
  return typeof value === 'string' ? value.replace(/\/+$/u, '') : value
}

function clampInt(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

/** Normalize the raw row config once, so every operation reads the same shape. */
function normalizeOptions(raw) {
  const config = raw !== null && typeof raw === 'object' ? raw : {}
  const search = config.search !== null && typeof config.search === 'object' ? config.search : {}
  return {
    baseURL: stripTrailingSlash(config.baseURL ?? DEFAULT_BASE_URL),
    apiBase: stripTrailingSlash(config.apiBase ?? DEFAULT_API_BASE),
    apiKeyEnv: typeof config.apiKeyEnv === 'string' && config.apiKeyEnv.length > 0 ? config.apiKeyEnv : DEFAULT_KEY_ENV,
    routeId: typeof config.routeId === 'string' && config.routeId.length > 0 ? config.routeId : ROUTE_ID,
    routeName: typeof config.routeName === 'string' && config.routeName.length > 0 ? config.routeName : 'Ollama Cloud',
    autoInstallRoute: config.autoInstallRoute === true,
    defaultMaxTokens: clampInt(config.defaultMaxTokens, 1, 2_000_000, DEFAULT_MAX_TOKENS),
    defaultContextWindow: clampInt(config.defaultContextWindow, 1, 10_000_000, DEFAULT_CONTEXT_WINDOW),
    search: {
      enabled: search.enabled !== false,
      maxResults: clampInt(search.maxResults, 1, 10, DEFAULT_MAX_RESULTS),
    },
  }
}

async function resolveApiKey(ctx, opts) {
  const credentials = ctx.get('credentials')
  if (credentials !== undefined) {
    try {
      const resolved = await credentials.resolve(credentialRefFn !== undefined ? credentialRefFn(opts.apiKeyEnv) : opts.apiKeyEnv)
      const value = resolved !== null && typeof resolved === 'object' ? resolved.value : resolved
      if (typeof value === 'string' && value.length > 0) return value
    } catch {}
  }
  const ambient = typeof process === 'object' ? process.env[opts.apiKeyEnv] : undefined
  return typeof ambient === 'string' && ambient.length > 0 ? ambient : undefined
}

async function refreshKeyState(ctx, opts) {
  const key = await resolveApiKey(ctx, opts)
  state.keyPresent = key !== undefined
  return key
}

async function storeApiKey(ctx, opts, value) {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) throw new Error('credential service is unavailable in this composition')
  const ref = credentialRefFn !== undefined ? credentialRefFn(opts.apiKeyEnv) : opts.apiKeyEnv
  await credentials.set(ref, value)
  state.keyPresent = value.length > 0
}

/** An error that the API layer should surface with a specific HTTP status/code. */
function httpError(status, message, code) {
  const error = new Error(message)
  error.httpStatus = status
  if (code !== undefined) error.code = code
  return error
}

/** A cancelled client request: callers stop quietly instead of reporting it as a failure. */
function abortError() {
  const error = new Error('request aborted')
  error.name = 'AbortError'
  error.aborted = true
  return error
}

async function readJson(response) {
  const text = await response.text()
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`response was not JSON: ${String(error)}`)
  }
}

async function requestJson(url, { method = 'GET', key, body, signal, timeoutMs = 20_000 } = {}) {
  const timer = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined
  const composite = timer !== undefined && signal !== undefined ? AbortSignal.any([timer, signal]) : (timer ?? signal)
  const response = await fetch(url, {
    method,
    redirect: 'error',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(key === undefined ? {} : { authorization: `Bearer ${key}` }),
      'user-agent': USER_AGENT,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(composite === undefined ? {} : { signal: composite }),
  })
  if (!response.ok) {
    let detail = ''
    try {
      const parsed = await readJson(response)
      const message = parsed?.error?.message ?? parsed?.error ?? parsed?.message
      if (typeof message === 'string' && message.length > 0) detail = `: ${message}`
    } catch {}
    const error = new Error(`Ollama Cloud returned HTTP ${response.status}${detail}`)
    error.status = response.status
    throw error
  }
  return await readJson(response)
}

function readCapability(id) {
  const entry = capabilityCache.get(id)
  if (entry === undefined) return undefined
  if (Date.now() - entry.at >= CAPABILITY_TTL_MS) {
    capabilityCache.delete(id)
    return undefined
  }
  return entry
}

function writeCapability(id, entry) {
  capabilityCache.set(id, { ...entry, at: Date.now() })
}

/**
 * A failed probe is cached with the conservative fallback, but the route entry must leave
 * `maxTokens` out: the provider's `defaultMaxTokens` then applies (same value) and the
 * panel can tell "not probed" from "probed" and show `—` for the row.
 */
/**
 * `pi-ai` rejects a declared `reasoningEfforts` that offers no level beyond `off`
 * ("declare a thinking level, or set reasoningEfforts to false"), and the whole atomic
 * route write fails with it. Ollama spells on/off thinking models as
 * `thinking.values: [false]`, which would become `{ off: 'off' }`; such a model is
 * non-reasoning for our purposes, so the field is omitted instead. This also normalizes
 * capability-cache entries written by older builds, which may still carry the bad shape.
 */
function usableReasoningEfforts(efforts) {
  if (efforts === null || typeof efforts !== 'object' || Array.isArray(efforts)) return undefined
  return Object.keys(efforts).some(level => level !== 'off') ? efforts : undefined
}

function capabilityToModel(id, entry) {
  const reasoningEfforts = usableReasoningEfforts(entry.reasoningEfforts)
  return {
    id,
    name: id,
    contextWindow: entry.contextWindow,
    ...(entry.probeFailed === true ? {} : { maxTokens: entry.maxTokens }),
    input: Array.isArray(entry.input) ? entry.input : ['text'],
    ...(reasoningEfforts === undefined ? {} : { reasoningEfforts }),
  }
}

/** Map `/api/show` metadata into the parts a pi-ai route entry needs. */
function parseShowMetadata(opts, show) {
  const info = show !== null && typeof show === 'object' && show.model_info !== null && typeof show.model_info === 'object' ? show.model_info : {}
  const contextKey = Object.keys(info).find(key => key.endsWith('.context_length'))
  const contextWindow = contextKey !== undefined && Number.isFinite(info[contextKey]) ? info[contextKey] : opts.defaultContextWindow
  const capabilities = Array.isArray(show?.capabilities) ? show.capabilities : []
  const input = ['text']
  if (capabilities.includes('vision')) input.push('image')
  const values = Array.isArray(show?.thinking?.values) ? show.thinking.values : []
  const reasoningEfforts = {}
  for (const value of values) {
    // Cloud models may spell "no thinking" as `false` instead of "off".
    if (value === false) reasoningEfforts.off = 'off'
    else if (typeof value === 'string' && EFFORT_KEYS.has(value)) reasoningEfforts[value] = value
  }
  const efforts = usableReasoningEfforts(reasoningEfforts)
  return {
    contextWindow,
    input,
    ...(efforts === undefined ? {} : { reasoningEfforts: efforts }),
  }
}

/**
 * Ollama's model metadata has no output cap, but `POST /v1/chat/completions` rejects a
 * `max_tokens` above it with "max_tokens (X) exceeds model's maximum output tokens (Y)".
 * Asking for an impossible value therefore costs one request, generates nothing, and
 * returns the model's real cap in the error message.
 */
async function probeMaxOutput(opts, key, id, signal) {
  const timer = AbortSignal.timeout(PROBE_TIMEOUT_MS)
  const composite = signal === undefined ? timer : AbortSignal.any([timer, signal])
  let response
  try {
    response = await fetch(`${opts.baseURL}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': USER_AGENT,
      },
      body: JSON.stringify({ model: id, messages: [{ role: 'user', content: 'ok' }], max_tokens: PROBE_MAX_TOKENS }),
      signal: composite,
    })
  } catch {
    return undefined
  }
  let body
  try {
    body = await response.json()
  } catch {
    return undefined
  }
  const message = body?.error?.message
  if (typeof message !== 'string') return undefined
  const match = /maximum output tokens \((\d+)\)/u.exec(message)
  return match === null ? undefined : Number(match[1])
}

/**
 * Resolve one model id into a route entry. A fresh capability-cache hit costs no request.
 * `/api/show` supplies context window and capabilities, the probe supplies the output cap;
 * they run in parallel. A 404 means "not on Ollama Cloud" and throws with `status: 404`;
 * rejected credentials throw too. Any other `show` failure still yields an entry with the
 * default context window and `degraded: true`, and a failed probe still yields an entry —
 * `reportedMaxTokens` carries the 32K fallback for the response while the route entry
 * omits `maxTokens` so the provider default applies and the panel shows "unknown".
 */
async function resolveModel(opts, key, id, { force = false, signal } = {}) {
  if (!force) {
    const cached = readCapability(id)
    if (cached !== undefined) {
      return {
        model: capabilityToModel(id, cached),
        reportedMaxTokens: cached.maxTokens,
        degraded: cached.degraded === true,
        showFailed: false,
        cached: true,
        ...(cached.note === undefined ? {} : { note: cached.note }),
      }
    }
  }
  const showPromise = requestJson(`${opts.apiBase}/show`, { method: 'POST', key, body: { model: id }, timeoutMs: SHOW_TIMEOUT_MS, signal })
    .then(value => ({ ok: true, value }), error => ({ ok: false, error }))
  const [showResult, maxOutput] = await Promise.all([showPromise, probeMaxOutput(opts, key, id, signal)])
  // A disconnected client aborts the upstream reads; do not write a degraded cache entry.
  if (signal?.aborted === true) throw abortError()
  if (!showResult.ok) {
    const status = showResult.error?.status
    if (status === 404) {
      const error = new Error(`模型 ${id} 在 Ollama Cloud 上不存在`)
      error.status = 404
      throw error
    }
    // A rejected key fails every later request too: surface it instead of writing defaults.
    if (status === 401 || status === 403) throw showResult.error
  }
  const metadata = showResult.ok ? parseShowMetadata(opts, showResult.value) : { contextWindow: opts.defaultContextWindow, input: ['text'] }
  const probed = Number.isFinite(maxOutput) && maxOutput > 0 ? clampInt(maxOutput, 1, metadata.contextWindow, undefined) : undefined
  const probeFailed = probed === undefined
  const reportedMaxTokens = probeFailed ? opts.defaultMaxTokens : probed
  let degraded = !showResult.ok
  let note
  if (probeFailed) {
    degraded = true
    note = 'probe failed; default maxTokens applied'
  }
  const model = {
    id,
    name: id,
    contextWindow: metadata.contextWindow,
    ...(probeFailed ? {} : { maxTokens: probed }),
    input: metadata.input,
    ...(metadata.reasoningEfforts === undefined ? {} : { reasoningEfforts: metadata.reasoningEfforts }),
  }
  writeCapability(id, {
    contextWindow: model.contextWindow,
    maxTokens: reportedMaxTokens,
    input: model.input,
    reasoningEfforts: metadata.reasoningEfforts,
    probeFailed,
    degraded,
    ...(note === undefined ? {} : { note }),
  })
  return { model, reportedMaxTokens, degraded, showFailed: !showResult.ok, ...(note === undefined ? {} : { note }) }
}

/**
 * Resolve selected ids in batches of five: members of a batch run in parallel, batches
 * run serially. `onResolved` fires as soon as each model finishes, which is what turns
 * the streaming response into per-row progress. `{ id, notFound: true }` means the model
 * is not on Ollama Cloud; any other rejection aborts the whole add.
 */
async function resolveModels(opts, key, ids, onResolved, signal) {
  for (let index = 0; index < ids.length; index += RESOLVE_BATCH_SIZE) {
    if (signal?.aborted === true) return
    const batch = ids.slice(index, index + RESOLVE_BATCH_SIZE)
    await Promise.all(batch.map(async (id) => {
      if (signal?.aborted === true) return
      try {
        const resolved = await resolveModel(opts, key, id, { signal })
        onResolved({
          id,
          model: resolved.model,
          reportedMaxTokens: resolved.reportedMaxTokens,
          degraded: resolved.degraded,
          ...(resolved.note === undefined ? {} : { note: resolved.note }),
        })
      } catch (error) {
        if (error?.aborted === true || signal?.aborted === true) {
          throw error?.aborted === true ? error : abortError()
        }
        if (error?.status === 404) {
          onResolved({ id, notFound: true })
          return
        }
        throw error
      }
    }))
  }
}

/** One `GET {baseURL}/models`, cached for five minutes; `refresh` bypasses the cache. */
async function getCatalog(opts, key, refresh) {
  if (!refresh && state.catalogFetchedAt > 0 && Date.now() - state.catalogFetchedAt < CATALOG_TTL_MS) {
    return { models: state.catalog, count: state.catalog.length, fetchedAt: state.catalogFetchedAt, cached: true }
  }
  const list = await requestJson(`${opts.baseURL}/models`, { key, timeoutMs: 15_000 })
  const models = (Array.isArray(list?.data) ? list.data : [])
    .map(entry => entry?.id)
    .filter(id => typeof id === 'string' && id.length > 0)
    .map(id => ({ id }))
  state.catalog = models
  state.catalogFetchedAt = Date.now()
  return { models, count: models.length, fetchedAt: state.catalogFetchedAt, cached: false }
}

function findEditorEntry(ctx, packageName) {
  const editor = ctx.get('configEditor')
  if (editor === undefined) return undefined
  return editor.entries().find(entry => entry?.options?.name === packageName)
}

/** Model entries currently written into `llm-pi-ai.providers[routeId].models`. */
function readRouteModels(ctx, opts) {
  const entry = findEditorEntry(ctx, '@deepseek-ai/dsh-llm-pi-ai')
  const route = entry?.options?.config?.providers?.[opts.routeId]
  const models = Array.isArray(route?.models) ? route.models : []
  return models.filter(model => model !== null && typeof model === 'object' && typeof model.id === 'string' && model.id.length > 0)
}

function readRouteState(ctx, opts) {
  const entry = findEditorEntry(ctx, '@deepseek-ai/dsh-llm-pi-ai')
  const config = entry?.options?.config ?? {}
  const providers = config !== null && typeof config.providers === 'object' && config.providers !== null ? config.providers : {}
  const route = providers[opts.routeId]
  const llm = ctx.get('llm')
  const registered = llm === undefined ? false : llm.listProviders().some(provider => provider.id === opts.routeId)
  const modelIds = Array.isArray(route?.models) ? route.models.map(model => model?.id).filter(Boolean) : []
  return {
    installed: route !== undefined && route !== null && typeof route === 'object',
    registered,
    modelIds,
    modelCount: modelIds.length,
    baseURL: typeof route?.baseURL === 'string' ? route.baseURL : undefined,
    apiKeyEnv: typeof route?.apiKeyEnv === 'string' ? route.apiKeyEnv : undefined,
    defaultReasoning: typeof route?.reasoning === 'string' ? route.reasoning : undefined,
    editorAvailable: ctx.get('configEditor') !== undefined,
  }
}

/**
 * Levels one route model offers. A model without `reasoningEfforts` is non-reasoning
 * and pi-ai reports it as supporting only `off`.
 */
function supportedEfforts(model) {
  const efforts = model !== null && typeof model === 'object' && model.reasoningEfforts !== null
    && typeof model.reasoningEfforts === 'object' && !Array.isArray(model.reasoningEfforts)
    ? Object.keys(model.reasoningEfforts)
    : []
  return efforts.length > 0 ? efforts : ['off']
}

/** Levels every model in the route offers, in escalation order. */
function commonEfforts(models) {
  if (models.length === 0) return []
  const common = new Set(supportedEfforts(models[0]))
  for (const model of models.slice(1)) {
    const supported = new Set(supportedEfforts(model))
    for (const level of [...common]) if (!supported.has(level)) common.delete(level)
  }
  return [...EFFORT_KEYS].filter(level => common.has(level))
}

/**
 * The route-level `reasoning` default written together with the model list.
 *
 * DSH persists the composer's model pick as the deployment default, but an
 * effort-less pick is what a route without a default effort produces: it erases
 * `reasoningEffort` from `agent-default-model`, so every later new session starts
 * at "Default" and the level has to be chosen by hand again. Declaring the level
 * gives the catalog a `defaultEffort`, so a model pick carries the level into the
 * saved default and new sessions keep it.
 *
 * `pi-ai` rejects (never clamps) a default level a model does not offer, so only a
 * level supported by every installed model qualifies; a non-reasoning model in the
 * route leaves no such level and the field is omitted. When the intersection reduces
 * to `off` alone the field is also omitted: declaring it would silence thinking for
 * the whole route instead of letting the provider default apply.
 */
function routeDefaultReasoning(ctx, opts, models) {
  const common = commonEfforts(models)
  if (common.length === 0) return undefined
  // "Only off" means every installed model is non-reasoning or thinking-disabled;
  // declaring that would turn thinking off for the whole route, so leave it to pi-ai.
  if (common.length === 1 && common[0] === 'off') return undefined
  const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
  const preferred = selection !== null && typeof selection === 'object'
    && selection.provider === opts.routeId && typeof selection.reasoningEffort === 'string'
    ? selection.reasoningEffort
    : undefined
  if (preferred !== undefined && common.includes(preferred)) return preferred
  for (const level of ['high', 'max', 'xhigh', 'medium', 'low', 'minimal']) {
    if (common.includes(level)) return level
  }
  return undefined
}

function buildProviderConfig(opts, models, defaultReasoning) {
  return {
    displayName: opts.routeName,
    api: 'openai-completions',
    baseURL: opts.baseURL,
    apiKeyEnv: opts.apiKeyEnv,
    defaultMaxTokens: opts.defaultMaxTokens,
    defaultContextWindow: opts.defaultContextWindow,
    ...(defaultReasoning === undefined ? {} : { reasoning: defaultReasoning }),
    models,
  }
}

function mergeRouteModels(existing, incoming) {
  const byId = new Map()
  for (const model of existing) byId.set(model.id, model)
  for (const model of incoming) byId.set(model.id, model)
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id))
}

/**
 * Provider fields the panel does not manage and can safely carry across a model-list
 * rewrite. Keeping a whitelist (instead of spreading every previous key) preserves the
 * hand-edited tuning H3 was about while making sure a conflicting field can never ride
 * along: `modelOverrides` is refused by pi-ai beside a `models` list and on a route
 * outside its installed catalog, and would fail the whole atomic write.
 */
const PRESERVED_PROVIDER_FIELDS = [
  'headers',
  'compat',
  'defaultInput',
  'thinkingBudgets',
  'cacheRetention',
  'transport',
  'timeoutMs',
  'websocketConnectTimeoutMs',
  'streamIdleTimeoutMs',
  'maxRequestImageBytes',
  'requestImagePixelBudget',
  'requestImageMaxBytes',
  'retryPolicy',
]

function preservedProviderFields(previous) {
  const preserved = {}
  if (previous === null || typeof previous !== 'object') return preserved
  for (const field of PRESERVED_PROVIDER_FIELDS) {
    if (previous[field] !== undefined) preserved[field] = previous[field]
  }
  return preserved
}

/**
 * Serialize every route mutation in this process. `configEditor.edit` locks the file
 * write, but a caller's model list is a snapshot; two concurrent writes can each
 * overwrite the other and silently drop models. The queue makes read-modify-write
 * (see `updateRouteModels`) atomic per plugin instance.
 */
let routeWriteTail = Promise.resolve()

function withRouteWriteLock(task) {
  const result = routeWriteTail.then(task, task)
  routeWriteTail = result.then(() => undefined, () => undefined)
  return result
}

/** Install/replace the route's provider entry and model list; callers serialize writes. */
async function applyRouteModels(ctx, opts, models) {
  const editor = ctx.get('configEditor')
  if (editor === undefined) throw new Error('配置编辑器不可用，无法写入路由')
  const entry = findEditorEntry(ctx, '@deepseek-ai/dsh-llm-pi-ai')
  if (entry === undefined) throw new Error('没有找到 llm-pi-ai 条目，无法写入路由')
  const defaultReasoning = routeDefaultReasoning(ctx, opts, models)
  await editor.edit(entry, current => {
    const config = current !== null && typeof current === 'object' ? current : {}
    const providers = config.providers !== null && typeof config.providers === 'object' && config.providers !== null ? { ...config.providers } : {}
    const previous = providers[opts.routeId]
    if (previous !== null && typeof previous === 'object' && previous.modelOverrides !== undefined) {
      ctx.logger?.warn?.('ollama-cloud: dropping providers.ollama.modelOverrides; it cannot coexist with the panel-managed models list')
    }
    providers[opts.routeId] = { ...preservedProviderFields(previous), ...buildProviderConfig(opts, models, defaultReasoning) }
    return { ...config, providers }
  })
  state.lastError = null
}

/** Drop the whole provider entry; callers serialize writes. */
async function applyDeleteRouteProvider(ctx, opts) {
  const editor = ctx.get('configEditor')
  if (editor === undefined) throw new Error('配置编辑器不可用，无法移除路由')
  const entry = findEditorEntry(ctx, '@deepseek-ai/dsh-llm-pi-ai')
  if (entry === undefined) throw new Error('没有找到 llm-pi-ai 条目，无法移除路由')
  await editor.edit(entry, current => {
    const config = current !== null && typeof current === 'object' ? current : {}
    const providers = config.providers !== null && typeof config.providers === 'object' && config.providers !== null ? { ...config.providers } : {}
    delete providers[opts.routeId]
    return { ...config, providers }
  })
  state.lastError = null
}

/**
 * Read → transform → write one route under the write lock. `update` receives the
 * current model list; return the next list (`[]` deletes the provider) or `undefined`
 * to leave the route untouched.
 */
async function updateRouteModels(ctx, opts, update) {
  return withRouteWriteLock(async () => {
    const current = readRouteModels(ctx, opts)
    const next = await update(current)
    if (next === undefined) return undefined
    if (next.length === 0) {
      await applyDeleteRouteProvider(ctx, opts)
      return next
    }
    await applyRouteModels(ctx, opts, next)
    return next
  })
}

/** Write an authoritative model list (boot-time installs). */
async function writeRouteModels(ctx, opts, models) {
  return withRouteWriteLock(() => applyRouteModels(ctx, opts, models))
}

/**
 * The search switch is exactly one persisted bit: the `web` row's `searchProvider`.
 * `undefined` means this composition has no config editor, so the switch cannot be
 * expressed at all; such a deployment keeps the old "on whenever the bundle allows it"
 * behaviour instead of silently turning search off.
 */
function readSearchProvider(ctx) {
  const entry = findEditorEntry(ctx, '@deepseek-ai/dsh-web')
  if (entry === undefined) return undefined
  const value = entry.options?.config?.searchProvider
  return typeof value === 'string' && value.length > 0 ? value : null
}

function isSearchOn(ctx, opts) {
  if (!opts.search.enabled) return false
  const pinned = readSearchProvider(ctx)
  return pinned === undefined ? true : pinned === SEARCH_PROVIDER_ID
}

/** Write the bit, touching another plugin's config only when the value is actually ours. */
async function writeSearchProvider(ctx, next) {
  const editor = ctx.get('configEditor')
  if (editor === undefined) throw new Error('配置编辑器不可用，无法切换搜索开关')
  const entry = findEditorEntry(ctx, '@deepseek-ai/dsh-web')
  if (entry === undefined) throw new Error('没有找到 dsh-web 条目')
  await editor.edit(entry, current => {
    const config = current !== null && typeof current === 'object' ? current : {}
    if (next !== null) return { ...config, searchProvider: next }
    // Never clear a provider choice that belongs to somebody else.
    if (config.searchProvider !== SEARCH_PROVIDER_ID) return config
    const copy = { ...config }
    delete copy.searchProvider
    return copy
  })
}

async function setSearchOn(ctx, opts, on) {
  if (!opts.search.enabled) throw new Error('插件配置已禁用搜索（search.enabled: false），先在配置里打开')
  await writeSearchProvider(ctx, on ? SEARCH_PROVIDER_ID : null)
  state.lastError = null
  return { on: isSearchOn(ctx, opts) }
}

/** The `ctx.web` search backend backed by `POST /api/web_search`. */
class OllamaSearchProvider {
  id = SEARCH_PROVIDER_ID

  constructor(host) {
    this.host = host
  }

  /**
   * The switch, not the credential, decides participation. Gating on the key here would
   * turn "pinned but no key yet" into `WEB_PROVIDER_CONFIGURED_UNAVAILABLE`, which reports
   * a broken setup; `search()` instead reports the missing credential precisely when the
   * provider is actually used.
   */
  available() {
    const { ctx, opts } = this.host()
    return isSearchOn(ctx, opts)
  }

  async search(request, signal) {
    const { ctx, opts } = this.host()
    const query = typeof request?.query === 'string' ? request.query.trim() : ''
    if (query.length === 0) throw webError('Ollama Cloud search requires a non-empty query', 'WEB_INVALID_REQUEST')
    const key = await resolveApiKey(ctx, opts)
    if (key === undefined) {
      throw webError(
        `Ollama Cloud search has no API key for "${opts.apiKeyEnv}". Open the Ollama Cloud panel in the sidebar and save a key, or export the variable, then retry.`,
        'WEB_PROVIDER_CREDENTIAL_MISSING',
      )
    }
    state.keyPresent = true
    const maxResults = clampInt(request?.maxResults, 1, 10, opts.search.maxResults)
    const endpoint = `${opts.apiBase}/web_search`
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify({ query, max_results: maxResults }),
        ...(signal === undefined ? {} : { signal }),
      })
    } catch (error) {
      if (signal?.aborted === true) throw webError('Ollama Cloud search aborted', 'WEB_ABORTED', error)
      throw webError(`Ollama Cloud search request failed: ${String(error)}`, 'WEB_PROVIDER_ERROR', error)
    }
    if (!response.ok) {
      const status = response.status
      let detail = ''
      try {
        const parsed = await readJson(response)
        const message = parsed?.error?.message ?? parsed?.error ?? parsed?.message
        if (typeof message === 'string' && message.length > 0) detail = `: ${message}`
      } catch {}
      if (status === 401 || status === 403) {
        throw webError(`Ollama Cloud rejected the API key for "${opts.apiKeyEnv}" (HTTP ${status}). Save a fresh key in the Ollama Cloud panel.`, 'WEB_PROVIDER_CREDENTIAL_MISSING')
      }
      throw webError(`Ollama Cloud search failed (HTTP ${status})${detail}. Endpoint: ${endpoint}`, 'WEB_PROVIDER_ERROR')
    }
    const body = await readJson(response)
    const results = Array.isArray(body?.results) ? body.results : []
    const sources = []
    const seen = new Set()
    for (const item of results) {
      const url = typeof item?.url === 'string' ? item.url : ''
      if (url.length === 0 || seen.has(url)) continue
      seen.add(url)
      sources.push({
        url,
        ...(typeof item.title === 'string' && item.title.length > 0 ? { title: item.title } : {}),
        ...(typeof item.content === 'string' && item.content.length > 0 ? { snippet: item.content } : {}),
      })
    }
    return { sources, truncated: false }
  }
}

/**
 * Attach the local HTTP API once a web server exists. A cold profile boots plugin rows
 * before the web server service is created, so reading `ctx.get('webServer')` during apply
 * is not enough. `ctx.inject` waits for the dependency; a delayed poll is the safety net
 * for compositions where the injected form never fires. Both share one `attached` flag so
 * the route is mounted exactly once.
 */
function attachApi(ctx, handler, label) {
  let attached = false
  const mount = (server) => {
    if (attached) return () => {}
    const dispose = server.register({ kind: 'prefix', path: API_PREFIX, handler })
    attached = true
    return dispose
  }
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webServer'], (scoped) => {
        scoped.effect(() => mount(scoped.webServer), label)
      })
    } catch {}
  }
  ctx.effect(() => {
    let disposed = false
    let timer
    let dispose
    let attempts = 0
    const attach = () => {
      if (disposed || attached) return
      const server = ctx.get('webServer')
      if (server !== undefined) {
        try {
          dispose = mount(server)
        } catch {}
        return
      }
      if (attempts >= 150) return
      attempts += 1
      timer = setTimeout(attach, 200)
      if (timer !== null && typeof timer === 'object' && typeof timer.unref === 'function') timer.unref()
    }
    timer = setTimeout(attach, 2000)
    return () => {
      disposed = true
      if (timer !== undefined) clearTimeout(timer)
      if (typeof dispose === 'function') dispose()
    }
  }, `${label}.poll`)
}

/** Loopback hostnames a same-origin page can be served from. */
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * Only the page served by this very server may call the API. Checking the hostname alone
 * lets any other local dev server (`http://localhost:3000`) mutate the key and the model
 * route, so compare the full `host:port` against the request's Host header. Requests with
 * no Origin header (curl, native tools) are not browser-initiated and stay allowed.
 */
function originAllowed(request) {
  const origin = request.headers.origin
  if (typeof origin !== 'string' || origin.length === 0) return true
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  if (LOOPBACK_HOSTNAMES.has(parsed.hostname) === false) return false
  const host = request.headers.host
  return typeof host === 'string' && host.length > 0 && parsed.host === host
}

/**
 * POST bodies must be JSON. Requiring a non-simple content type also blocks the
 * preflight-free `text/plain`/form cross-origin requests a local page could otherwise use.
 */
function isJsonRequest(request) {
  const header = request.headers['content-type']
  if (typeof header !== 'string') return false
  return header.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

/**
 * NDJSON streaming for `/models/add?stream=1`: headers are flushed before the first batch
 * starts so the client can render progress immediately, and every line is written (and
 * therefore flushed) as soon as its model resolves.
 */
function sendNdjsonHeader(response) {
  response.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-store',
  })
  if (typeof response.flushHeaders === 'function') response.flushHeaders()
}

function writeNdjson(response, payload) {
  if (response.writableEnded === true) return
  response.write(`${JSON.stringify(payload)}\n`)
}

function endNdjson(response, payload) {
  if (response.writableEnded === true) return
  response.end(payload === undefined ? undefined : `${JSON.stringify(payload)}\n`)
}

/** A stream that fails before `start` still answers as NDJSON, so the client parses one shape. */
function sendStreamError(response, message) {
  sendNdjsonHeader(response)
  endNdjson(response, { type: 'error', error: message })
}

async function readBody(request) {
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > 1_000_000) throw new Error('request body is too large')
    chunks.push(chunk)
  }
  if (total === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('request body must be JSON')
  }
}

/** Route entries are already panel-shaped; only correct an impossible v1-era maxTokens. */
function toStatusModel(model) {
  const copy = { ...model }
  if (Number.isFinite(copy.maxTokens) && Number.isFinite(copy.contextWindow) && copy.maxTokens > copy.contextWindow) {
    copy.maxTokens = copy.contextWindow
  }
  return copy
}

async function readStatus(host) {
  const { ctx, opts } = host()
  const key = await refreshKeyState(ctx, opts)
  const route = readRouteState(ctx, opts)
  const editor = ctx.get('configEditor')
  const pinned = readSearchProvider(ctx)
  const on = isSearchOn(ctx, opts)
  const defaults = ctx.get('agentDefaultModel')?.currentSelection?.()
  return {
    ok: true,
    version: VERSION,
    keyPresent: key !== undefined,
    apiKeyEnv: opts.apiKeyEnv,
    baseURL: opts.baseURL,
    apiBase: opts.apiBase,
    providerId: SEARCH_PROVIDER_ID,
    search: {
      /** Whether the bundle is allowed to offer search at all (`search.enabled`). */
      allowed: opts.search.enabled,
      /** The switch: registered and pinned as `web.searchProvider`. */
      on,
      /** Usable right now (switch on and a key is resolvable). */
      available: on && key !== undefined,
      /** Raw `web.searchProvider` value, for transparency. */
      provider: pinned ?? null,
    },
    /** Always from the route config — never a network request. */
    models: readRouteModels(ctx, opts).map(toStatusModel),
    route,
    autoInstallRoute: opts.autoInstallRoute,
    defaultModel: defaults ?? null,
    lastError: state.lastError,
    editorAvailable: editor !== undefined,
  }
}

/** Connection test (`POST /connection-test`): one `GET {baseURL}/models`, nothing else. */
async function probe(host) {
  const { ctx, opts } = host()
  const key = await resolveApiKey(ctx, opts)
  if (key === undefined) throw httpError(400, `没有 ${opts.apiKeyEnv}，先保存 API Key`)
  const started = Date.now()
  const list = await requestJson(`${opts.baseURL}/models`, { key, timeoutMs: 15_000 })
  const ids = (Array.isArray(list?.data) ? list.data : []).map(entry => entry?.id).filter(Boolean)
  const at = Date.now()
  const result = { ok: true, latencyMs: at - started, models: ids.length, at }
  state.keyPresent = true
  state.lastError = null
  return result
}

/** A non-null, non-array object; the shape guard used by the whole `/balance` normalizer. */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Dollar amounts: only a finite number survives, anything else (missing/string) becomes `null`. */
function usageUsd(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * One rolling window (`included.session` / `included.weekly`). `remaining_percent` is the
 * *remaining* share, so it is read as-is, then clamped to [0, 100] and rounded to an integer
 * for the card's percentage. A window without a usable percentage has nothing to render and
 * becomes `null`, which the client already shows as "no data"; `resets_at` is optional.
 */
function normalizeUsageWindow(raw) {
  if (!isPlainObject(raw)) return null
  // JSON `null` must not coerce to 0: that would paint a red "0% left" bar for a window the
  // server simply did not report. Only a real number counts.
  const remaining = raw.remaining_percent
  if (typeof remaining !== 'number' || !Number.isFinite(remaining)) return null
  return {
    remainingPercent: Math.min(100, Math.max(0, Math.round(remaining))),
    resetsAt: typeof raw.resets_at === 'string' && raw.resets_at.length > 0 ? raw.resets_at : null,
  }
}

/** A period boundary string, or `null` when upstream omitted it. */
function usageTimestamp(value) {
  return typeof value === 'string' && value.length > 0 ? value : null
}

/**
 * Normalize `GET /api/balance` into the card's shape (contract §2.2). One endpoint serves two
 * account generations: legacy plans report rolling `session` (5 h) / `weekly` windows as
 * remaining percentages, credit plans report a monthly dollar allowance. Classification is
 * shape-based — a window object means legacy, a numeric `allowance_usd` means credits — and
 * anything else answers `plan: "unknown"` with every reading null (including `fetchedAt`),
 * so the card can say "unrecognized account" instead of failing the request.
 */
function normalizeBalance(body, fetchedAt) {
  const included = isPlainObject(body?.included) ? body.included : {}
  const purchased = isPlainObject(body?.purchased) ? body.purchased : {}
  const purchasedUsd = usageUsd(purchased.balance_usd)
  if (isPlainObject(included.session) || isPlainObject(included.weekly)) {
    return {
      ok: true,
      available: true,
      plan: 'legacy',
      fetchedAt,
      session: normalizeUsageWindow(included.session),
      weekly: normalizeUsageWindow(included.weekly),
      credits: null,
      purchasedUsd,
    }
  }
  // A credit-shaped body: at least one dollar amount. `allowance_usd` is what the card needs
  // for a bar, but a balance alone still classifies the account (the client then shows the
  // amount without inventing a percentage).
  if (Number.isFinite(included.allowance_usd) || Number.isFinite(included.balance_usd)) {
    const period = isPlainObject(included.period) ? included.period : {}
    return {
      ok: true,
      available: true,
      plan: 'credits',
      fetchedAt,
      session: null,
      weekly: null,
      credits: {
        remainingUsd: usageUsd(included.balance_usd),
        allowanceUsd: usageUsd(included.allowance_usd),
        periodFrom: usageTimestamp(period.from),
        periodUntil: usageTimestamp(period.until),
      },
      purchasedUsd,
    }
  }
  return {
    ok: true,
    available: true,
    plan: 'unknown',
    fetchedAt: null,
    session: null,
    weekly: null,
    credits: null,
    purchasedUsd: null,
  }
}

/**
 * `GET /usage`: the card's data source. No key is a normal answer (`reason: "no_key"`), not an
 * error, so the panel can prompt for a key without a red banner.
 *
 * The cache exists because the panel polls every 60 s and every open panel shares the same
 * upstream budget: 10 requests/minute per user across all keys and devices. `?refresh=1` skips
 * the TTL, but never the 6 s floor measured from the last upstream attempt (failures count),
 * so holding the refresh button cannot exhaust the quota. A request inside the floor is only
 * served from the cache — with no reading yet, the first fetch has to happen.
 *
 * Upstream failures are thrown as `httpError` and mapped by the route, never recorded in
 * `state.lastError`: a usage hiccup belongs inside the card and must not raise the panel's
 * global error banner (contract §2.1.4).
 */
async function readUsage(host, refresh) {
  const { ctx, opts } = host()
  const key = await resolveApiKey(ctx, opts)
  if (key === undefined) return { ok: true, available: false, reason: 'no_key', plan: 'none' }
  const now = Date.now()
  const cached = state.usage.payload
  const ttlFresh = cached !== null && now - state.usage.fetchedAt < USAGE_CACHE_TTL_MS
  const withinFloor = now - state.usage.attemptedAt < USAGE_MIN_INTERVAL_MS
  // `?refresh=1` skips the TTL but never the 6 s floor; a normal GET is served from the TTL
  // cache. Serving a stale reading inside the floor (only possible after a failed refresh)
  // beats answering with an error the card would have to explain.
  if (cached !== null && (refresh ? withinFloor : ttlFresh)) return { ...cached, fromCache: true }
  // Concurrent callers (several panels, or a save plus the 60 s poll) share one upstream call.
  if (usageInflight !== null) return usageInflight
  if (withinFloor) {
    if (cached !== null) return { ...cached, fromCache: true }
    throw httpError(429, '查询过于频繁，请稍后重试', 'RATE_LIMITED')
  }
  state.usage.attemptedAt = now
  usageInflight = (async () => {
    let body
    try {
      body = await requestJson(`${opts.apiBase}/balance`, { key, timeoutMs: USAGE_TIMEOUT_MS })
    } catch (error) {
      // Map by upstream status: a rejected key and a rate limit are distinct, actionable states
      // for the card; everything else keeps `requestJson`'s message (contract §2.3).
      if (error?.status === 401 || error?.status === 403) {
        throw httpError(502, `API Key 无效或没有权限（HTTP ${error.status}）`, 'KEY_INVALID')
      }
      if (error?.status === 429) throw httpError(429, '查询过于频繁，请稍后重试', 'RATE_LIMITED')
      throw httpError(502, error instanceof Error ? error.message : String(error))
    }
    const fetchedAt = Date.now()
    const payload = normalizeBalance(body, fetchedAt)
    state.usage.payload = payload
    state.usage.fetchedAt = fetchedAt
    return payload
  })()
  try {
    return await usageInflight
  } finally {
    usageInflight = null
  }
}

/**
 * `POST /models/add`: dedupe against installed ids, resolve only the selected ids, then
 * write the whole model list in one atomic edit. Stream mode emits one line per settled
 * model and a final `done`; the non-stream reply carries the same `added`/`skipped`, so
 * both clients cannot disagree.
 */
async function addModels(ctx, opts, host, request, response, requested, stream) {
  const key = await resolveApiKey(ctx, opts)
  if (key === undefined) {
    const message = `没有 ${opts.apiKeyEnv}，先保存 API Key`
    if (stream) return sendStreamError(response, message)
    return sendJson(response, 400, { error: message })
  }
  const installed = new Set(readRouteModels(ctx, opts).map(model => model.id))
  const skipped = []
  const selected = []
  for (const id of new Set(requested)) {
    if (installed.has(id)) skipped.push({ id, reason: 'already-added' })
    else selected.push(id)
  }
  if (stream) sendNdjsonHeader(response)
  const added = []
  const routeModels = []
  // Closing/refreshing the page destroys the response while resolution is still running.
  // Abort the upstream reads and never write config the user cannot see confirmed.
  const controller = new AbortController()
  const signal = controller.signal
  const onClose = () => {
    if (response.writableEnded !== true) controller.abort()
  }
  response.on('close', onClose)
  try {
    if (stream) writeNdjson(response, { type: 'start', total: selected.length })
    await resolveModels(opts, key, selected, (resolved) => {
      if (resolved.notFound === true) {
        skipped.push({ id: resolved.id, reason: 'not-found' })
        // Resolve the row explicitly: the client counts `model` events, so a not-found id
        // that never appears would leave the progress bar at N-1/N and the row spinning.
        if (stream) writeNdjson(response, { type: 'model', id: resolved.id, ok: false, skipped: 'not-found' })
        return
      }
      routeModels.push(resolved.model)
      // The stream is the only per-row success signal the panel has; `ok` is part of the
      // event shape (contract §2.3) even for a degraded read — `degraded` says "fallback
      // applied", `ok` says "the model was resolved and will be added".
      const payload = {
        id: resolved.model.id,
        ok: true,
        contextWindow: resolved.model.contextWindow,
        maxTokens: resolved.reportedMaxTokens,
        degraded: resolved.degraded === true,
        ...(resolved.note === undefined ? {} : { note: resolved.note }),
      }
      added.push(payload)
      if (stream) writeNdjson(response, { type: 'model', ...payload })
    }, signal)
    if (signal.aborted === true || response.destroyed === true) return
    if (routeModels.length > 0) {
      await updateRouteModels(ctx, opts, current => mergeRouteModels(current, routeModels))
    }
    const status = await readStatus(host)
    if (stream) return endNdjson(response, { type: 'done', added, skipped, status })
    return sendJson(response, 200, { added, skipped, status })
  } catch (error) {
    // A cancelled request has no reader left; do not record it as a plugin error.
    if (signal.aborted === true || error?.aborted === true || error?.name === 'AbortError') return
    state.lastError = error instanceof Error ? error.message : String(error)
    if (!stream) throw error
    endNdjson(response, { type: 'error', error: state.lastError })
  } finally {
    response.off('close', onClose)
  }
}

/**
 * `saveSelection` replaces the whole default row, so switching models would silently drop
 * the user's reasoning-effort choice. Carry the current effort over only when the target
 * model advertises it; otherwise let the provider default apply.
 */
function carriedReasoningEffort(ctx, models, targetId) {
  const current = ctx.get('agentDefaultModel')?.currentSelection?.()
  const effort = current !== null && typeof current === 'object' && typeof current.reasoningEffort === 'string'
    ? current.reasoningEffort
    : undefined
  if (effort === undefined) return undefined
  const target = models.find(model => model !== null && typeof model === 'object' && model.id === targetId)
  const efforts = target !== null && typeof target === 'object' && target.reasoningEfforts !== null && typeof target.reasoningEfforts === 'object'
    ? target.reasoningEfforts
    : undefined
  if (efforts === undefined) return undefined
  return Object.prototype.hasOwnProperty.call(efforts, effort) ? effort : undefined
}

/** `POST /models/remove`: validate the default/last-model constraints before touching config. */
async function removeModel(ctx, opts, model, newDefault) {
  const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
  const isDefault = selection !== null && typeof selection === 'object' && selection.provider === opts.routeId && selection.model === model
  const replacement = typeof newDefault === 'string' && newDefault.length > 0 ? newDefault : undefined
  let remaining
  // Read, validate and write under one lock: a concurrent add must not be overwritten
  // by a model list snapshotted before this removal.
  await updateRouteModels(ctx, opts, current => {
    if (!current.some(entry => entry.id === model)) {
      throw httpError(404, `模型 ${model} 不在已接入列表里`, 'NOT_INSTALLED')
    }
    if (current.length <= 1) {
      throw httpError(409, '至少保留一个模型；如需完全停用 Ollama，请先在设置里切换默认模型。', 'LAST_MODEL')
    }
    remaining = current.filter(entry => entry.id !== model)
    if (isDefault && replacement === undefined) {
      throw httpError(409, '这是当前默认模型，请先选择新的默认模型。', 'DEFAULT_MODEL_REQUIRES_REPLACEMENT')
    }
    if (replacement !== undefined && !remaining.some(entry => entry.id === replacement)) {
      throw httpError(400, `新的默认模型 ${replacement} 不在剩余模型里`, 'INVALID_DEFAULT')
    }
    return remaining
  })
  // Route edit first, then the default selection: a failed edit must leave no dangling default.
  const defaultChanged = isDefault && replacement !== undefined
  if (defaultChanged) {
    const service = ctx.get('agentDefaultModel')
    if (service === undefined) throw new Error('默认模型服务不可用')
    const effort = carriedReasoningEffort(ctx, remaining, replacement)
    await service.saveSelection({
      provider: opts.routeId,
      model: replacement,
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    })
  }
  return { removed: model, defaultChanged }
}

/** `POST /models/probe`: force a re-read of one model, writing the result back when installed. */
async function probeModel(ctx, opts, model) {
  const key = await resolveApiKey(ctx, opts)
  if (key === undefined) throw httpError(400, `没有 ${opts.apiKeyEnv}，先保存 API Key`)
  const resolved = await resolveModel(opts, key, model, { force: true })
  // `add` degrades gracefully; an explicit re-read should report a failed metadata read.
  if (resolved.showFailed === true) throw new Error(`读取模型 ${model} 的信息失败，稍后重试`)
  let written = resolved.model
  // Locate and merge inside the lock so a model added concurrently is not overwritten.
  await updateRouteModels(ctx, opts, current => {
    const existing = current.find(entry => entry.id === model)
    let next = resolved.model
    if (existing !== undefined && !Number.isFinite(next.maxTokens) && Number.isFinite(existing.maxTokens)) {
      // This read's probe failed, but the last known cap is still valid; keep it (clamped to
      // the freshly-read context window) instead of regressing the row to "—".
      const cap = Number.isFinite(next.contextWindow) ? next.contextWindow : existing.maxTokens
      next = { ...next, maxTokens: Math.min(existing.maxTokens, cap) }
    }
    written = next
    return existing === undefined ? undefined : mergeRouteModels(current, [next])
  })
  state.lastError = null
  return written
}

function createApiHandler(host) {
  return async function handle(request, response) {
    try {
      if (!originAllowed(request)) return sendJson(response, 403, { error: 'forbidden origin' })
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      const action = url.pathname.slice(API_PREFIX.length).replace(/^\/+/, '') || 'status'
      const method = request.method ?? 'GET'
      if (method === 'POST' && !isJsonRequest(request)) {
        return sendJson(response, 415, { error: 'content-type must be application/json' })
      }
      const { ctx, opts } = host()

      if (method === 'GET' && action === 'status') return sendJson(response, 200, await readStatus(host))

      if (method === 'GET' && action === 'usage') {
        try {
          return sendJson(response, 200, await readUsage(host, url.searchParams.get('refresh') === '1'))
        } catch (error) {
          // Answer here instead of rethrowing: the generic catch records `state.lastError`,
          // and a usage failure must stay inside the usage card (contract §2.1.4).
          return sendJson(response, Number.isInteger(error?.httpStatus) ? error.httpStatus : 502, {
            ...(typeof error?.code === 'string' && error.code.length > 0 ? { code: error.code } : {}),
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }

      if (method === 'GET' && action === 'catalog') {
        const key = await resolveApiKey(ctx, opts)
        if (key === undefined) return sendJson(response, 400, { error: `没有 ${opts.apiKeyEnv}，先保存 API Key` })
        try {
          return sendJson(response, 200, await getCatalog(opts, key, url.searchParams.get('refresh') === '1'))
        } catch (error) {
          state.lastError = error instanceof Error ? error.message : String(error)
          // Upstream failures are the gateway's fault, not a local server error.
          return sendJson(response, 502, { error: state.lastError })
        }
      }

      if (method === 'POST' && action === 'models/add') {
        const stream = url.searchParams.get('stream') === '1'
        const body = await readBody(request)
        const requested = Array.isArray(body?.models)
          ? body.models.filter(id => typeof id === 'string' && id.length > 0)
          : []
        if (requested.length === 0) {
          if (stream) return sendStreamError(response, 'models is empty')
          return sendJson(response, 400, { error: 'models is empty' })
        }
        const unique = [...new Set(requested)]
        // One request can fan out into two upstream calls per model; cap it so a 1 MB body
        // cannot turn into thousands of show/probe requests.
        if (unique.length > MAX_ADD_MODELS) {
          return sendJson(response, 400, {
            code: 'TOO_MANY_MODELS',
            error: `一次最多添加 ${MAX_ADD_MODELS} 个模型`,
          })
        }
        return await addModels(ctx, opts, host, request, response, unique, stream)
      }

      if (method === 'POST' && action === 'models/remove') {
        const body = await readBody(request)
        const model = typeof body?.model === 'string' ? body.model.trim() : ''
        if (model.length === 0) return sendJson(response, 400, { error: 'model is empty' })
        const newDefault = typeof body?.newDefault === 'string' ? body.newDefault.trim() : undefined
        const result = await removeModel(ctx, opts, model, newDefault)
        return sendJson(response, 200, { ...result, status: await readStatus(host) })
      }

      if (method === 'POST' && action === 'models/probe') {
        const body = await readBody(request)
        const model = typeof body?.model === 'string' ? body.model.trim() : ''
        if (model.length === 0) return sendJson(response, 400, { error: 'model is empty' })
        const probed = await probeModel(ctx, opts, model)
        return sendJson(response, 200, { model: probed, status: await readStatus(host) })
      }

      if (method === 'POST' && action === 'key') {
        const body = await readBody(request)
        const value = typeof body?.value === 'string' ? body.value.trim() : ''
        if (value.length === 0) return sendJson(response, 400, { error: 'API key is empty' })
        await storeApiKey(ctx, opts, value)
        state.lastError = null
        // A new key may belong to another account or plan: drop the cached reading so the
        // panel's immediate post-save pull reflects the new credentials instead of the old.
        state.usage = { payload: null, fetchedAt: 0, attemptedAt: 0 }
        return sendJson(response, 200, await readStatus(host))
      }

      if (method === 'POST' && action === 'connection-test') {
        return sendJson(response, 200, await probe(host))
      }

      if (method === 'POST' && action === 'search-toggle') {
        const body = await readBody(request)
        if (typeof body?.enabled !== 'boolean') return sendJson(response, 400, { error: 'enabled must be a boolean' })
        const result = await setSearchOn(ctx, opts, body.enabled)
        return sendJson(response, 200, { ok: true, ...result, status: await readStatus(host) })
      }

      if (method === 'POST' && action === 'default-model') {
        const body = await readBody(request)
        const model = typeof body?.model === 'string' ? body.model : ''
        if (model.length === 0) return sendJson(response, 400, { error: 'model is empty' })
        const service = ctx.get('agentDefaultModel')
        if (service === undefined) throw new Error('默认模型服务不可用')
        const installed = readRouteModels(ctx, opts)
        if (!installed.some(entry => entry.id === model)) {
          return sendJson(response, 400, { error: `模型 ${model} 不在已接入列表里`, code: 'NOT_INSTALLED' })
        }
        const effort = carriedReasoningEffort(ctx, installed, model)
        await service.saveSelection({
          provider: opts.routeId,
          model,
          ...(effort === undefined ? {} : { reasoningEffort: effort }),
        })
        return sendJson(response, 200, { ok: true, provider: opts.routeId, model })
      }

      return sendJson(response, 404, { error: `unknown endpoint: ${method} ${action}` })
    } catch (error) {
      state.lastError = error instanceof Error ? error.message : String(error)
      if (response.headersSent) {
        endNdjson(response, { type: 'error', error: state.lastError })
        return
      }
      const status = Number.isInteger(error?.httpStatus) ? error.httpStatus : 500
      return sendJson(response, status, {
        ...(typeof error?.code === 'string' && error.code.length > 0 ? { code: error.code } : {}),
        error: state.lastError,
      })
    }
  }
}

export function apply(ctx, config) {
  const opts = normalizeOptions(config)
  const host = () => ({ ctx, opts })

  void loadOptionalImports()

  if (opts.search.enabled) {
    try {
      // Registering only offers the capability; the persisted switch (the `web` row's
      // `searchProvider`) decides whether selection ever picks it.
      ctx.effect(() => {
        const release = ctx.web.registerSearchProvider(new OllamaSearchProvider(host))
        return () => {
          release()
          // Best effort: a pin left pointing at an unregistered id breaks every
          // `web_search` with WEB_PROVIDER_CONFIGURED_MISSING. Failing must not block unload.
          void writeSearchProvider(ctx, null).catch(() => {})
        }
      }, 'ollama-cloud.search')
    } catch (error) {
      state.lastError = error instanceof Error ? error.message : String(error)
    }
  }

  attachApi(ctx, createApiHandler(host), 'ollama-cloud.api')

  // Keep the observed key state fresh when another surface writes the reference.
  try {
    ctx.on('credentials/reference-updated', (ref) => {
      if (ref === opts.apiKeyEnv) void refreshKeyState(ctx, opts)
    })
  } catch {}

  // Warm caches after activation. Nothing here discovers models: v2 only reads models when
  // the user adds/removes/probes one. An opt-in `autoInstallRoute` therefore installs an
  // empty provider shell at boot (the panel's empty state fills it), and the search switch
  // is only *reconciled* when the deployment hard-disables it.
  ctx.effect(() => {
    const timer = setTimeout(() => {
      void (async () => {
        try {
          await loadOptionalImports()
          const key = await refreshKeyState(ctx, opts)
          const route = readRouteState(ctx, opts)
          if (key !== undefined && opts.autoInstallRoute && !route.installed) {
            await writeRouteModels(ctx, opts, [])
          }
          if (!opts.search.enabled && readSearchProvider(ctx) === SEARCH_PROVIDER_ID) {
            await writeSearchProvider(ctx, null)
          }
        } catch (error) {
          state.lastError = error instanceof Error ? error.message : String(error)
          ctx.logger?.warn?.(`ollama-cloud: ${state.lastError}`)
        }
      })()
    }, 2000)
    return () => clearTimeout(timer)
  }, 'ollama-cloud.bootstrap')
}
