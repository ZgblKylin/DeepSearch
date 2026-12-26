# DeepSearch 架构说明

本文面向维护者：说明系统形态、模块职责、核心数据流与改动入口，以便在不通读源码的情况下定位改动。功能说明、部署步骤与脚本清单见 [README](../README.md)。

## 1. 系统形态

纯前端单页应用，没有服务端、数据库与构建期密钥。浏览器直接调用 DeepSeek 的 Search（文本与图像搜索）、Chat Completions 与 Fetch 接口，CORS 与客户端额度因此是外部依赖。

构建产物是多文件静态站点：`index.html` 内联全部样式与首屏骨架，脚本按首屏需要拆分——入口 chunk 只含应用外壳、首页与共享模块，Vue 运行时单独拆包；结果页、图像搜索页、AI 面板（含 Markdown 渲染）与设置面板在首次使用时才加载。`public/_headers` 随产物输出，供 Cloudflare 配置缓存策略。

技术栈为 Vue 3.5、TypeScript 5.9 与 Vite 7。不使用 Vue Router，查询串 `q`、`image` 与 `imageUrl` 即路由状态；测试使用 Vitest 与 jsdom。

## 2. 目录与职责

| 路径 | 职责 | 约束 |
| --- | --- | --- |
| `src/App.vue` | 视图切换、网页搜索、图像搜索与 AI 编排 | 唯一的跨模块编排点 |
| `src/views/` | 首页、网页结果页与图像搜索页布局 | 布局本身不发起请求；`ImageView` 为异步组件 |
| `src/components/layout/` | 顶栏与页脚 | 顶栏包含品牌链接、模式切换入口与紧凑搜索框；图像模式的紧凑 `ImageSearchBar` 异步加载 |
| `src/components/search/` | 搜索框、`SearchModeTabs` 模式页签、AI 开关、外部引擎、帮助 | 搜索框由首页与结果页共用；模式页签由首页与图像首页共用 |
| `src/components/image/` | 图像搜索框、图搜图弹窗、结果头、网格、卡片、灯箱、骨架与空态 | 不含 AI 控件；上传图片只存在内存；弹窗由 `ImageView` 渲染单例 |
| `src/components/results/` | 结果列表、卡片、筛选栏、状态视图 | 排序在本地完成，不重新请求；图像页复用 `ErrorState` 与 `KeyRequiredState` |
| `src/components/ai/` | AI 侧栏、对话、摘要、Markdown 渲染 | Markdown 渲染集中在 `MarkdownView` |
| `src/components/settings/` | 设置面板与各分区 | 读写 `useSettings` |
| `src/components/ui/` | 图标、弹窗、浮层、开关等通用件 | 不持有业务状态 |
| `src/composables/` | 路由、网页搜索、图像搜索、图像弹窗开关、AI、主题、过渡、交互 | 状态为模块级单例 |
| `src/lib/` | 请求、语法、上下文、Markdown、排序、计费、存储、预取、图像输入校验与图像搜索历史 | 以纯函数为主 |
| `src/stores/` | settings、ui、usage 单例 | 负责 localStorage 归一化读写 |
| `src/styles/` | 设计令牌、基础重置、首屏骨架样式 | 骨架样式供 `index.html` 静态副本复用 |
| `src/types.ts` | 共享类型与默认值，含图像搜索请求与结果类型 | 默认值的唯一来源 |
| [`index.html`](../index.html) | CSP、首屏骨架、主题脚本、网页搜索预取与结果页预加载脚本 | 首屏内联脚本同步执行；带 `image` 参数时跳过网页预取与 `ResultsView` 预加载 |
| [`public/_headers`](../public/_headers) | Cloudflare Pages 缓存策略 | HTML 短缓存，`/assets/*` 长缓存 |
| [`vite.config.ts`](../vite.config.ts) | 多文件构建、拆包、样式内联、Vue 特性开关 | |
| [`scripts/verify-artifacts.mjs`](../scripts/verify-artifacts.mjs) | 构建产物断言 | |
| [`scripts/html-comments.ts`](../scripts/html-comments.ts) | 构建期 HTML 注释移除 | 用空格替换注释，避免删除点两侧文本重拼出起始标记 |
| `tests/` | 单元与集成测试 | |

## 3. 数据流

### 3.1 路由

[`useQueryRoute`](../src/composables/useQueryRoute.ts) 用模块级 `ref` 同时承载网页与图像两种路由状态：`query`（`q`）、`imageQuery`（`image`）、`imageUrl`（`imageUrl`），以及只读的 `isImageMode`（`imageQuery !== null`）。

地址解析通过 `URLSearchParams` 完成：`image` 参数存在（`has('image')`）即进入图像模式，其值去除首尾空白后作为查询文本，空串表示图像首页；`imageUrl` 仅在图像模式下读取并去除首尾空白。没有 `image` 参数时 `imageQuery` 为 `null`、`imageUrl` 为空串。`q` 与 `image` 同时存在时 `isImageMode` 为真，模板与网页搜索 watcher 都以图像页为准；只有 `imageUrl` 不构成图像模式。

`navigate(q)` 写 `pathname + ?q=`（空 `q` 回到 `pathname`），清空 `imageQuery` 与 `imageUrl`，目标地址与当前不一致时调用 `pushState`。`navigateImage(query = '', imageUrl = '')` 写 `?image=<query>`（空查询也保留 `image=`），`imageUrl` 非空时追加 `imageUrl`，清空 `query`，同样只在地址变化时 `pushState`。`imageHref(query, imageUrl)` 只按当前 pathname 构造图像地址，供页签与顶栏入口作为普通链接使用；未加修饰键的左键点击由组件拦截并走 SPA 导航，修饰键点击保留新标签页打开。`goHome()` 等价于 `navigate('')`。`popstate` 时 `App.vue` 调用 `syncFromLocation()`，同时回读 `q`、`image` 与 `imageUrl`。

### 3.2 搜索链路

1. `App.vue` 以 `immediate` 监听 `query`：`isImageMode` 为真时调用 `cancelSearch()`、`runSearch('')` 清空网页搜索状态并 `ai.reset()` 后直接返回，不调用 `searchWeb`；否则非空时先 `ai.reset()` 再调用 `runSearch(q)`，为空时取消在途请求、恢复初始状态并重置 AI。
2. [`useSearch`](../src/composables/useSearch.ts) 的 `run` 负责长度校验、API Key 拦截与发起请求。缺少 Key 时置 `awaitingKey` 并弹窗，保存后自动继续本次搜索。
3. `execute` 清空旧结果、递增请求序号、优先复用预取，未命中时调用 `searchWeb`。过期响应按序号丢弃，成功后记录本机统计。
4. 结果写入后，`App.vue` 的另一处监听在「非图像模式 + 非加载中 + 已搜索 + 有结果 + AI 开启 + 结果对应地址栏 `q`」时触发 `ai.summarize()`；图像模式或 AI 关闭时只调用 `ai.abort()` 并返回。

同一 `q` 在加载中重复触发时复用进行中的请求；在结果页再次提交同一 `q` 视为强制刷新，会重新请求并重置 AI 会话。

### 3.3 图像搜索链路

1. `App.vue` 以 `immediate` 监听 `[isImageMode, imageQuery, imageUrl]`：离开图像模式时调用 `imageSearch.reset()`；图像模式下 `imageUrl` 非空时调用 `runByUrl(imageUrl, imageQuery ?? '')`；否则 `imageQuery` 非空时调用 `runText(imageQuery)`；图像首页（空查询）不动作，以保留本地上传后的会话状态。直接打开 `?image=cat` 或 `?image=cat&imageUrl=...` 时由该 watcher 发起搜索；`popstate` 后 `syncFromLocation()` 更新路由状态，再由同一 watcher 触发搜索。
2. [`useImageSearch`](../src/composables/useImageSearch.ts) 是模块级单例，`App`、`ImageView`、`ImageSearchBar`、`TopBar` 与结果头共享同一份 `results`、`loading`、`error`、`elapsedMs`、`searched`、`awaitingKey`、`source`、`query` 与 `hasSession`。`runText(query)`、`runByUrl(url, query)`、`runByImage(image, query)` 分别构建 `text_to_image`、带 `url` 的 `image_to_image`、带 `base64` 的 `image_to_image` 请求，`count` 取 `settings.resultCount`；`source` 记录来源类型 `text | url | file`、文本查询以及图搜图预览地址（URL 或上传图片的 data URL）和可选文件名。`hasSession` 由加载中、已搜索、等待 Key、错误、结果或来源派生，`TopBar` 据此在图像页显示紧凑搜索框，`ImageView` 据此切换首页 hero 与结果区。
3. 发起前 `runText` 校验必填查询，`runByUrl` 校验图片 URL 与可选辅助文本，`runByImage` 校验内存中的 base64（为空或解码后超过 32 MiB 即报错）与辅助文本。本地校验失败只写 `error`（`invalid_query`、`invalid_url`、`invalid_image`，`context: 'image'`、`status: null`），不发起请求，也不弹全局错误弹窗。
4. 请求前通过 `ui.requireApiKey` 拦截缺 Key：没有 Key 时置 `awaitingKey` 并打开 Key 弹窗，保存后自动继续本次搜索；`ImageView` 的 Key 状态使用 `openApiKeyModal(() => retry())`。新请求先使旧请求失效（`requestSeq` 递增并中止 `AbortController`），旧响应或旧错误按序号丢弃；`execute` 开始时清空旧结果、错误与耗时并进入加载状态。
5. 成功后写 `results`、`elapsedMs`、`searched`，并调用 `usage.recordSearch(results.length)`：空结果也记录一次成功搜索，但 `addSearch` 只在条数大于 0 时计入可计费搜索与费用。失败时保存 `ApiError` 并调用 `ui.showError(normalized, 'image')`；主动取消静默停止。`retry()` 重跑最近一次尝试，上传图片复用内存中的 base64 / dataUrl，不重新读取文件。`cancel()` 中止在途请求并停止加载，不自动清空已有结果；`reset()` 取消请求并清空全部状态与最近一次尝试。
6. `ImageSearchBar` 负责文搜图：校验通过后写入图像历史并 `navigateImage(next)`，由 App watcher 发起搜索；当前地址已是同一文本且没有 `imageUrl` 时直接 `runText(next, { force: true })`，避免同地址不触发 watcher。清空输入不导航。
7. 图搜图弹窗由 `useImageVisualSearch` 的模块级 `open` 单例控制；搜索框相机按钮与图像首页上传按钮只调用 `openDialog()`，`ImageView` 渲染唯一一个 `ImageToImageDialog`，卸载时 `closeDialog()`。弹窗每次打开都会重置本地选择、链接、文本与错误，只在打开期间监听 `window` 的 `paste`，且仅当剪贴板含图片文件时接管粘贴。
8. 上传提交时，`ImageView` 先记录非空辅助文本到图像历史；当前地址不是 `?image=` 时调用 `navigateImage('')` 清掉旧查询与图片链接，再以 `runByImage({ base64, dataUrl, fileName }, query)` 发起搜索。上传图片不写入 URL 或 localStorage；上传场景的辅助文字不写入 URL，但非空时已写入图像搜索历史。地址栏停在 `?image=`，刷新后回到图像首页。图片链接提交时，非空辅助文本写入图像历史，`navigateImage(query, url)` 写入 `image` 与 `imageUrl` 并触发 `runByUrl`；当前地址已是同一链接与文本时直接 `runByUrl(url, query, { force: true })`。链接形式的图搜图可由地址栏在刷新、后退与分享后恢复。
9. 结果头根据 `loading`、`awaitingKey`、`error` 与 `searched` 展示加载、缺 Key、失败、条数与耗时状态，并展示来源：文搜图显示查询文本，图搜图显示查询图预览（加载失败降级为图标）与辅助文本。结果网格由 `ImageResultsGrid` 管理选中项并挂载 `ImageLightbox`；卡片图片候选按 `thumbnail_url` → `url` → `originurl`，灯箱大图候选按 `url` → `thumbnail_url` → `originurl`，仅保留合法 HTTP(S) 地址并去重，加载失败逐级回退，全部失败显示占位并保留来源页。灯箱支持上一张/下一张按钮与左右方向键（输入控件内不劫持），展示站点、日期、摘要以及来源页与原图链接；外链经 `isHttpUrl` 校验并带 `noopener noreferrer`。

### 3.4 搜索预取

预取把请求起点前移，使网络耗时与页面加载、路由跳转重叠。

| 发起位置 | 时机 | 说明 |
| --- | --- | --- |
| `index.html` head 内联脚本 | HTML 解析阶段 | 读取 localStorage 与 `?q=` 后直接请求，记录挂在 `window.__DS_SEARCH_PREFETCH__` |
| `SearchBar.vue` 的 `submit` | 路由跳转与 View Transition 之前 | 直接调用 `startSearchPrefetch` |

复用由 [`searchPrefetch`](../src/lib/searchPrefetch.ts) 校验：`query`、`count`、`oriQuestion` 与 API Key 四项完全一致，且距发起不超过 30 秒；记录一次性消费，预取失败一律回退到正式请求。head 脚本不复现搜索语法解析，含语法 token 的查询不预取。

预取只服务于网页搜索 `?q=`，不覆盖图像搜索。head 的预取脚本与 `ResultsView` 预加载脚本都检查 URL：带 `image` 参数时跳过，`q` 与 `image` 同时存在时以图像路由为准，不发出网页搜索预取。

### 3.5 AI 会话

[`useAi`](../src/composables/useAi.ts) 用 `phase` 表达状态：`idle`、`summarizing`、`ready`、`followup-loading`、`followup-ready`、`error`。三条入口分别是 `summarize()`（基于搜索结果）、`startFromResult(result)`（基于单条网页正文）与 `ask(text)`（多轮追问）。

请求使用流式响应：`chatCompletion` 提供 `onDelta` 时切换为 SSE，正文增量按 60 毫秒节流写入 `messages`，思考内容单独累积且不进入正文。请求被取代或中止时保留已经流出的正文。

摘要上下文取按相关度排序的前 8 条结果，单条截断 1200 字符、总量 16000 字符；单条网页追问的单条截断 6000 字符、总量 18000 字符。

图像模式不进入 AI 会话：`App.vue` 的摘要 watcher 监听 `[searchLoading, searchResults, aiMode, isImageMode]`，图像模式或 AI 关闭时只调用 `ai.abort()` 并返回，不调用 `ai.summarize()`；图像模式下 `query` watcher 会调用 `ai.reset()` 清理已有会话。`ImageView` 不导入 AI 组件，不渲染 `AiSidebar` 或 `AiModeToggle`。

### 3.6 搜索语法

[`parseQuery`](../src/lib/query.ts) 产出结构化筛选项、`oriQuestion` 与无法识别的 token。解析不丢弃输入：无法识别的文本原样进入 `oriQuestion`。筛选栏从 `q` 解析得到状态，改动后经 `updateQueryFilters` 重新序列化写回 `q`，再触发搜索。

## 4. 关键契约

### 4.1 请求层

[`lib/api.ts`](../src/lib/api.ts) 的 `performRequest` 统一处理超时、取消与错误归一化，一次性请求与流式请求共用同一路径。

| 接口 | 约定 |
| --- | --- |
| `searchWeb(key, { query, count, oriQuestion?, signal? })` | 请求体只含 `query`、`count` 与 `need_content: false`；`oriQuestion` 非空时附加 `ori_question`；不发送 `localization` |
| `searchImages(key, request)` | `ImageSearchRequest` 见下文；请求体只含 `type`、`count`、`need_content: false` 与按需出现的 `query`、`image`；不发送 `localization` 与 `ori_question` |
| `chatCompletion(key, { model, messages, effort, maxTokens?, signal?, onDelta? })` | 提供 `onDelta` 时走流式并附加 `stream` 与 `stream_options.include_usage`，省略时一次性响应 |
| `fetchPage(key, url, signal?)` | 读取单条网页正文 |
| `testApiKey(key)` | 校验 Key，不产生费用 |

错误统一为 `ApiError`，`code` 的归一化顺序是 `error.code` → `error.type` → `http_<status>`。调用方主动取消抛原生 `AbortError`，UI 层静默忽略；超时归一化为 `timeout`。

#### 图像搜索请求与归一化

`ImageSearchRequest` 是以 `type` 区分的联合类型：

```ts
type ImageSearchRequest =
  | { type: 'text_to_image'; query: string; count: number; signal?: AbortSignal }
  | {
      type: 'image_to_image'
      query?: string
      count: number
      image:
        | { url: string; region?: ImageRegion }
        | { base64: string; region?: ImageRegion }
      signal?: AbortSignal
    }
```

- `buildImageSearchBody` 组装请求体：写入 `type`、`count` 与 `need_content: false`，`query` 去除首尾空白后仅在非空时发送。`text_to_image` 不携带 `image`；`image_to_image` 的 `image` 只发送 `url` 或 `base64` 之一，运行时若两者同时存在则优先发送 `url`，否则移除 `data:*;base64,` 前缀后发送纯 Base64。`region` 仅在调用方提供时原样写入，当前 UI 不传；图像请求不发送 `localization` 与 `ori_question`。
- `searchImages` 调用 `POST /v1/tools/search`，超时为 30 秒（`API_TIMEOUTS.image`），错误上下文为 `'image'`；非 2xx、网络错误、超时与主动取消的归一化方式同 `searchWeb`，其中主动取消保留原生 `AbortError`。
- `normalizeImageSearchPayload(payload)` 在载荷不是对象或缺少 `results` 数组时抛出 `invalid_response`（`context: 'image'`、`status: null`）。逐条归一化时，非对象条目或来源页 `url` 缺失、空白的条目被丢弃；`image` 内缺失、`null` 或非字符串字段归一化为空串，`originurl`、`url`、`thumbnail_url` 与 `site_icon` 去除首尾空白；`title` 去除首尾空白，为空时回退为来源页 URL；`rerank_score` 经 `readNumber` 处理，非有限数值回退为 0；`authority` 仅在值为有限数字时保留，否则为 `null`。`content` 数组不进入 `ImageSearchResult`。

### 4.2 状态单例

`useSettings`、`useUi`、`useUsage`、`useSearch`、`useImageSearch`、`useImageVisualSearch` 与 `useAi` 都是模块级单例，组件直接调用即共享同一份状态。`useSettings.update` 立即持久化；`useUi.requireApiKey(action)` 在已有 Key 时同步执行回调，否则缓存动作并打开 Key 弹窗。`useImageSearch` 用请求序号与 `AbortController` 处理并发与过期响应；`useImageVisualSearch` 只保存图搜图弹窗的 `open`，由 `ImageView` 渲染唯一弹窗实例。

图像搜索历史由 [`lib/imageSearchHistory.ts`](../src/lib/imageSearchHistory.ts) 管理：`deepsearch.image-history.v1` 保存文本查询，最多 10 条、最近使用在前并去重，空白、非字符串或超过 10000 个 Unicode 字符的项在读入时被丢弃。文搜图提交与图搜图的非空辅助文本会写入历史；上传图片的数据与图片链接不写入。设置面板的「清空数据」在 `DangerSection.vue` 中调用 `clearImageSearchHistory()` 删除该键。

### 4.3 构建与产物

构建按首屏需要拆分：入口只含应用外壳、首页、顶栏与共享模块，其余在首次使用时加载。

| 产物 | 内容 | 加载时机 |
| --- | --- | --- |
| `index.html` | 首屏骨架、内联样式、主题与预取脚本 | 首屏 |
| `assets/index-*.js` | 应用外壳、首页、顶栏、`lib` 核心与图像搜索状态单例 | 首屏 |
| `assets/vue-*.js` | Vue 运行时（`modulepreload` 预加载） | 首屏 |
| `assets/ResultsView-*.js` | 网页结果页、筛选栏、结果卡片与状态视图 | 进入 `?q=` 结果页；带 `q` 且无 `image` 时按需预加载 |
| `assets/ImageView-*.js` | 图像搜索页、结果头、网格、卡片、灯箱与图搜图弹窗 | 渲染图像模式时动态加载 |
| `assets/ImageSearchBar-*.js` | 图像搜索框（图像首页、图像结果页顶栏共用） | 渲染图像搜索框时加载；顶栏中的紧凑版本同样异步加载 |
| `assets/imageSearchHistory-*.js` | 图像搜索历史的读取、写入与清理 | 图像搜索框、图像页与设置面板按需加载时共享 |
| `assets/AiSidebar-*.js` | AI 侧栏与对话 | AI 面板出现 |
| `assets/markdown-*.js` | `marked` 与 `dompurify` | AI 面板出现 |
| `assets/SettingsPanel-*.js` | 设置面板 | 首次打开设置 |

当前构建中入口 `index-*.js` 为 92.88 kB（92877 字节），入口与 `modulepreload` 的 Vue 运行时合计 171128 字节，低于 `verify:artifacts` 的 200 KB 首屏预算；`ImageView-*.js` 为 21.49 kB、`ImageSearchBar-*.js` 为 2.91 kB、`imageSearchHistory-*.js` 为 0.55 kB。文件名带内容哈希，体积以实际 `dist/`、构建报告与 `npm run verify:artifacts` 的输出为准。

当前构建中 `ImageView-*.js` 依赖独立的 `ImageSearchBar-*.js` 与 `imageSearchHistory-*.js` chunk，`SettingsPanel-*.js` 也依赖 `imageSearchHistory-*.js`；共享 chunk 的拆分以实际构建报告为准。

拆包由 `manualChunks`（vue、markdown）与 `defineAsyncComponent` 共同决定；新增较大组件时优先异步加载，并保持首屏脚本在产物断言的 200 KB 预算内。样式表在构建收尾由 `finalizeHtmlPlugin` 内联进 HTML 后删除源文件。

结果页与图像搜索页都是动态 import。`ResultsView` 若不处理会多一个完整 RTT（PageSpeed 的 Network dependency tree 把关键路径拉长到 413ms）。构建收尾把 `ResultsView` chunk 的真实路径注入 `index.html` 的预加载占位符，head 内联脚本检测到 `?q=` 且 URL 不含 `image` 时立即 `modulepreload`；首页与图像路由不加载该预加载。`ImageView` 与顶栏的紧凑 `ImageSearchBar` 不进入入口，也不在 `index.html` 中预加载，渲染图像模式或图像搜索框时由动态 import 加载。新增其它「首屏必需但按需加载」的 chunk 时照此处理预加载占位符。

每次构建还会输出 `.report/bundle.html`（`rollup-plugin-visualizer` 的 treemap），用于核对各依赖占比；该目录已忽略，不参与部署。体积优化以「拆分」为主：Rollup tree-shaking、`__VUE_OPTIONS_API__: false` 与 esbuild 压缩已把可自动裁剪的部分处理完，Vue 运行时与 marked/dompurify 内部没有按功能裁剪的入口。

## 5. 常见改动入口

| 需求 | 位置 | 注意 |
| --- | --- | --- |
| 修改网页搜索请求体 | [`lib/api.ts`](../src/lib/api.ts) 与 [`index.html`](../index.html) | 两处必须逐字节一致，否则预取永远失配；图像搜索请求体不参与预取 |
| 修改图像搜索请求体或参数 | [`lib/api.ts`](../src/lib/api.ts) 的 `searchImages` / `buildImageSearchBody` 与 [`composables/useImageSearch.ts`](../src/composables/useImageSearch.ts) 的 `buildRequest`、`runBy*` | 同步修改 `ImageSearchRequest`、校验与测试；图像请求不经过 head 预取 |
| 修改图像输入限制 | [`lib/imageSearch.ts`](../src/lib/imageSearch.ts) 的常量与 `validateImage*` | 上传、图片链接与查询文本共用此处规则；图片尺寸由 API 校验 |
| 修改图像结果图片回退或原图链接 | [`lib/imageSearch.ts`](../src/lib/imageSearch.ts) 的 `imageResultCandidates`、[`ImageResultCard.vue`](../src/components/image/ImageResultCard.vue) 与 [`ImageLightbox.vue`](../src/components/image/ImageLightbox.vue) | 候选必须经 `isHttpUrl` 校验并去重；CSP 的 `img-src` 在 [`index.html`](../index.html) |
| 修改图像模式或 AI 门控 | [`App.vue`](../src/App.vue) 的网页搜索、图像搜索与摘要 watcher，以及模板优先级 | 图像模式不调用 `searchWeb` 或 `ai.summarize()`；离开图像模式重置图像状态 |
| 修改图像页或图搜图弹窗 | [`views/ImageView.vue`](../src/views/ImageView.vue) 与 [`components/image/`](../src/components/image/) | 图像页不引入 AI 控件；上传数据不写入路由与存储 |
| 调整图像搜索历史 | [`lib/imageSearchHistory.ts`](../src/lib/imageSearchHistory.ts) 与 [`lib/storage.ts`](../src/lib/storage.ts) 的 `STORAGE_KEYS.imageHistory` | 只保存文本查询；「清空数据」在 [`components/settings/DangerSection.vue`](../src/components/settings/DangerSection.vue) 调用清理 |
| 调整默认设置 | [`types.ts`](../src/types.ts) 的 `DEFAULT_SETTINGS` | head 预取脚本不得硬编码默认值 |
| 调整返回条数范围 | `types.ts` 的 `RESULT_COUNT_MIN` 与 `RESULT_COUNT_MAX` | 同步 head 脚本的收敛区间 |
| 修改首页首帧 | [`views/HomeView.vue`](../src/views/HomeView.vue) 与 [`index.html`](../index.html) 的骨架 | 结构、文案、字号需对齐，否则首帧跳动 |
| 修改 AI 提示词或上下文 | [`lib/aiContext.ts`](../src/lib/aiContext.ts) | 单条与总量截断常量也在此文件 |
| 修改 Markdown 安全策略 | [`lib/markdown.ts`](../src/lib/markdown.ts) | 清洗配置与引用转换同在此文件 |
| 新增图标 | [`components/ui/Icon.vue`](../src/components/ui/Icon.vue) | 未知名称回退 `help-circle` |
| 修改主题色或间距 | [`styles/tokens.css`](../src/styles/tokens.css) | 首屏主题脚本与骨架同步，避免深色模式闪白 |
| 调整构建断言 | [`scripts/verify-artifacts.mjs`](../scripts/verify-artifacts.mjs) | 断言语义必须与产物事实一致 |
| 新增本地存储 | [`lib/storage.ts`](../src/lib/storage.ts) 的 `STORAGE_KEYS` | 读取一律经过归一化 |

## 6. 测试与验证

`npm run check` 依次执行类型检查、单元与集成测试、生产构建与产物断言。产物断言覆盖：样式已内联、首屏骨架含真实文本、入口与预加载文件存在、`assets/` 无冗余样式、首屏脚本 200 KB 预算、API 基址、密钥不泄漏、连接预热与预取脚本存活、`_headers` 输出。

图像搜索相关测试覆盖：`image-search-lib.spec.ts`（查询、图片链接、文件与区域校验，图片候选，文件读取与图像历史）、`image-search-api.spec.ts`（`searchImages` 请求体、归一化、错误、取消与 30 秒超时）、`use-image-search.spec.ts`（缺 Key 自动继续、成功计量、重试、取消、过期响应与重置）、`query-route-image.spec.ts`（图像路由解析、导航与 `popstate` 同步）、`image-search-ui.spec.ts`（图像搜索框、模式页签、图搜图弹窗的上传/拖放/粘贴/链接与辅助文本）、`image-search-results-ui.spec.ts`（结果卡片、结果头、网格、灯箱、骨架、空态与 `ImageView`）、`image-search-app.spec.ts`（直达图像路由与模式切换时不调用网页搜索或 Chat API）、`index-route-guards.spec.ts`（带 `image` 参数或混合参数时 head 跳过网页搜索预取与结果页预加载），以及 `settings-danger-image-history.spec.ts`（「清空数据」同时清除图像搜索历史）。

`npm run lint:deadcode` 用 `knip` 检测未使用的文件、导出与依赖。新增模块时若导出只在本文件内使用，就不要加 `export`——knip 会把多余导出报出来。该检查不在 `npm run check` 内，提交前手动运行。

首屏指标可用 Chrome DevTools 协议的 `Network.emulateNetworkConditions` 与 `Emulation.setCPUThrottlingRate` 模拟移动端 4G 与 4 倍 CPU 降速，读取 `first-contentful-paint` 与 `largest-contentful-paint` 条目复核。注意 Chrome 的 FCP/LCP 只统计文本与图片，纯色块骨架不会提前指标。

构建与测试依赖 esbuild 子进程；在禁止创建子进程的环境中会以 `spawn EPERM` 失败，此时需要完整权限执行。

## 7. 约束与陷阱

- **多文件产物**：当前入口 `index-*.js` 为 92877 字节，入口与 Vue 运行时合计 171128 字节，低于 200 KB 预算；懒加载 chunk 不参与首屏。新增依赖默认进入入口 chunk，改动后先看产物断言的首屏预算。
- **首屏骨架**：`index.html` 的 `#app` 是首页的静态副本，必须包含真实文本——纯色块不参与 FCP/LCP 统计。改首页结构或文案时同步骨架，否则首帧跳动。
- **CSP 严格**：`script-src` 只允许 self 与内联脚本，`connect-src` 只允许 self 与 `https://api.deepseek.com`；`img-src` 只允许 `'self'`、`data:` 与 HTTPS，上传预览使用 data URL，HTTP 图片地址会被拦截。新增外部请求域必须同步修改 `index.html` 与产物断言。
- **Key 边界**：`.env` 中的 Key 只在开发模式注入，生产构建注入空字符串；产物不得包含真实 Key。
- **部署路径**：默认相对 base `./`，子路径部署用环境变量 `DEPLOY_BASE` 注入绝对前缀（如 `/search/`），资源引用变为 `/search/assets/*`，入口 URL 不需要尾斜杠。反向代理只需去掉 `/search` 前缀转发，不做重定向；Pages 只能整域绑定，`_redirects` 在此场景不适用。
- **预取一致性**：head 脚本与正式请求的参数必须完全一致。默认值、条数范围、请求体字段任何一侧改动都要同步另一侧。
- **View Transition**：`view-transition-name: site-search` 全页只能出现一次，因此结果页只在顶栏渲染搜索框；图像搜索框不设置该名称，不参与网页搜索的过渡。窄屏与「减少动效」偏好下跳过动画。
- **图像外链**：`image.url` 与 `image.thumbnail_url` 是 DeepSeek 图片服务提供的临时链接，有效期 7 天，过期返回 HTTP 410。客户端把链接当作不透明字符串，只经 `isHttpUrl` 校验并原样用于 `<img>`，不解析内部格式、不拼接或改写；过期只能重新搜索。`image.originurl` 是网页中最匹配图片的原图地址，可能缺失或不可访问。图片候选必须经 `isHttpUrl` 校验并去重，CSP 仍会拦截 HTTP 候选。
- **图像页无 AI**：图像页不渲染 AI 摘要、追问与模式开关，`ImageView` 不导入 AI 组件。网页搜索 watcher 以 `isImageMode` 门控，不调用 `searchWeb`；摘要 watcher 以 `isImageMode` 与 `aiMode` 门控，不调用 `ai.summarize()`。
- **上传不落存储**：上传图片的 base64、dataUrl 与文件名只保存在页面内存：提交后由 `useImageSearch` 的 `source` 与 `lastAttempt` 持有，供当前结果预览与 `retry()` 使用；不写入 URL、localStorage、Cookie，也不进入图像历史。刷新、关闭或离开图像页后需重新选择，`retry()` 不重新读取 File。
- **图像路由与预取**：URL 含 `image` 时图像路由优先，`navigateImage` 总是清空 `q`；head 的预取脚本与 `ResultsView` 预加载脚本检测到 `image` 参数时跳过，`?q=...&image=...` 不发出网页搜索预取，也不产生网页搜索请求。
- **图像结果无筛选与排序**：图像页不解析网页搜索语法，也不渲染筛选栏、排序控件或分页；文本查询去除首尾空白后直接传给 API，结果按 API 返回顺序展示。
- **AI 计费**：摘要与追问都会产生 Token 费用；同一次搜索的结果指纹未变时复用已有摘要，不重复请求。
