# DeepSearch

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

DeepSearch 是一个纯前端搜索站：浏览器直接调用 DeepSeek Search API 获取网页结果与图像结果，调用 Chat Completions API 生成侧边栏摘要与追问会话，调用 Fetch API 读取网页正文。项目没有后端、没有数据库、没有服务端渲染，构建产物是一个可以单独部署的 `dist/index.html`。

在线试用：

- [DeepSearch](https://zgblkylin.me/search)
- [GitHub Pages](https://zgblkylin.github.io/DeepSearch/)

项目特点：

- Vue 3 + Vite + TypeScript，构建为单 HTML，适合 Cloudflare Pages、GitHub Pages、对象存储等静态托管。
- 搜索请求完全省略 `localization` 字段，不启用本地化搜索。
- 图像搜索由 DeepSeek Search API 提供，支持以文搜图与以图搜图，可选填写辅助文字；可从首页「网页搜索 / 图像搜索」页签或顶栏模式入口进入。图像页不生成 AI 摘要，不提供 AI 追问或 AI 模式开关。
- API Key 只保存在浏览器 localStorage；未配置时任何 API 操作都会先弹出 Key 输入弹窗。
- 默认按 `rerank_score` 降序排列，可切换为按发布时间排序。
- 搜索结果顶部提供站点、语言、日期、精确短语、排除词等搜索语法筛选项。
- 网页搜索框与图像搜索框各自使用浏览器原生 datalist 记忆最近 10 条提交的文本查询，可直接选择历史输入。
- AI 模式默认开启，在结果页右侧生成摘要并直接进入可追问的对话；每条结果也可单独发起基于网页正文的 AI 追问。模型与思考挡位可配置。
- 主题支持浅色、深色与跟随系统；全站无广告、无统计脚本、无第三方字体请求。
- 本机统计搜索次数、抓取次数、Token 消耗与按峰谷价估算的 API 费用。

## 技术栈

| 层 | 选择 |
| --- | --- |
| 框架 | Vue 3.5 |
| 构建 | Vite 7，多文件产物 + 按需加载 |
| 语言 | TypeScript 5.9 |
| Markdown | `marked` + `dompurify` |
| 测试 | Vitest 5 + jsdom + `@vue/test-utils` |
| 分析 | `knip`（死代码）、`rollup-plugin-visualizer`（体积占比） |

## 快速开始

要求 Node.js `>=22.12.0` 与 npm。

```bash
npm install
cp .env.example .env
# 编辑 .env，填入 DEEPSEEK_API_KEY
npm run dev
```

打开 `http://localhost:5173/`。

如果 npm 在本机因缓存目录权限失败，可以把缓存放到项目内：

```bash
npm install --cache .npm-cache
```

### 本地 Key 注入

`.env` 中的 `DEEPSEEK_API_KEY` 只在 Vite 开发模式下通过 `__DEV_API_KEY__` 注入。应用启动时，如果 localStorage 里没有 Key，会把该值写入作为初始 Key，方便本地验证；如果已经保存过 Key，则不会覆盖。

生产构建不会注入 `.env` 中的 Key，产物不包含真实 Key。`npm run verify:artifacts` 会检查这一点。

## 构建与部署

```bash
npm run build
```

构建完成后，产物是 `dist/` 目录：`index.html` 内联了全部样式与首屏骨架，脚本按首屏需要拆分——入口 chunk 含应用外壳、首页与共享模块，Vue 运行时单独拆包；结果页、图像搜索页、AI 面板（含 Markdown 渲染）与设置面板在首次使用时才加载。`dist/` 是被忽略的构建目录，可以用：

```bash
npm run preview
```

构建默认使用相对 base `./`，适合本地预览与根路径部署。部署在子路径时用环境变量 `DEPLOY_BASE` 指定前缀（如 `DEPLOY_BASE=/search/ npm run build`），资源引用会变成绝对路径（`/search/assets/*`），入口 URL 因此**不需要**尾斜杠——`https://example.com/search?q=test` 与 `https://example.com/search/?q=test` 都能正常加载。

本项目线上用 Cloudflare Worker 按路径分发到 Pages：Worker 把 `/search` 与 `/search/assets/*` 去掉前缀转发给 Pages，不做尾斜杠重定向。Pages 本身只能整域绑定，无法按路径分发，因此不使用 Pages 的 `_redirects`。

### GitHub Pages

本项目使用 GitHub Actions 自动构建并部署 Pages，不需要提交构建产物。

1. 在仓库 Settings → Pages → Build and deployment 中，把 Source 设为 **GitHub Actions**。
2. 推送到 `main` 分支，workflow（`.github/workflows/pages.yml`）会自动执行 `npm ci`、`npm run check`，并上传 `dist/`。
3. 也可以在 Actions 页面手动运行 `Deploy GitHub Pages` 的 `workflow_dispatch`。

workflow 失败时不会部署，线上保持上一次成功版本。发布地址由 `deploy` job 的 `page_url` 输出提供；资源使用相对路径，不需要配置 `base`。Pages 会把 `/DeepSearch` 规范化为 `/DeepSearch/`，因此子路径部署开箱可用。

### Cloudflare Pages

本项目通过 GitHub Actions 把构建产物直接上传到 Cloudflare Pages（Direct Upload），与 GitHub Pages 并行部署、互不影响。

前置配置（只需一次）：

1. 在 Cloudflare 控制台创建 Pages 项目：Workers & Pages → Create → Pages → Direct Upload，项目名 `deepsearch`，生产分支 `main`；也可以在本地终端运行 `npx wrangler@4 pages project create deepsearch --production-branch main`。
2. 创建 API Token：My Profile → API Tokens → Create Token → Custom，权限选择 `Account / Cloudflare Pages / Edit`，资源限定到目标账号。
3. 在仓库 Settings → Secrets and variables → Actions 中添加 `CLOUDFLARE_API_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID` 两个 Secret（Account ID 在 Workers & Pages 概览侧栏）。

发布流程：

- 推送到 `main` 或手动运行 `Deploy Cloudflare Pages`，workflow 依次执行 `npm ci`、`npm run check`，通过后用 `wrangler pages deploy dist --project-name=deepsearch --branch=<当前分支>` 上传。
- `main` 命中项目生产分支时更新生产站点，生产地址为 `https://deepsearch-4i6.pages.dev`；其它分支的 `workflow_dispatch` 只生成预览部署，不覆盖生产。
- 部署失败时线上保持上一次成功版本；需要回退时在 Pages 控制台选择历史部署。
- 如果 `pages.dev` 地址已被占用，Cloudflare 会在项目名后追加随机字符；更换项目名时，同步修改 workflow 中的 `--project-name` 与本段说明。

说明：

- Direct Upload 项目创建后不能切换为 Cloudflare 的 Git 集成；使用 Git 集成需要新建项目。
- Cloudflare 建议新项目使用 Workers 静态资源，Pages 仍然可用。迁移时添加 `wrangler.jsonc`（`assets.directory` 指向 `./dist`），并把部署命令改为 `wrangler deploy`。
- 运行时不需要环境变量；站点由用户在浏览器里配置自己的 DeepSeek API Key。
- 路由使用当前 pathname 加查询串（`?q=` 或 `?image=` / `?imageUrl=`），不需要 SPA 重写规则。
- 构建时 workflow 注入 `DEPLOY_BASE=/search/`，资源引用为绝对路径；Worker 只需要把 `/search` 与 `/search/assets/*` 去掉前缀转发给 Pages，不做尾斜杠重定向。
- 产物自带 `_headers`：`/assets/*` 长缓存（文件名含内容哈希），HTML 短缓存 5 分钟；发布后最多 5 分钟收敛。
- 子路径的尾斜杠重定向与路径改写由 Worker 代理负责；Pages 项目只提供静态产物，不使用 `_redirects`。

若要使用 Cloudflare 的原生 Git 集成（由 Pages 自行构建），需要新建项目，并配置为：

- 构建命令：`npm ci && npm run check`
- 输出目录：`dist`
- Node 版本：`22.12.0` 或更高

### 提交注意事项

`.gitignore` 管理 `.env`、`node_modules/`、`.npm-cache/`、`coverage` 与构建产物 `dist/`；`docs/` 只保存项目文档，不参与构建。提交前请检查 `git status`，不要加入 `.env`、依赖、缓存或 `dist/` 文件。

由于页面请求直接发往 `https://api.deepseek.com`，部署域名必须被 DeepSeek API 的 CORS 策略接受。当前 API 会反射请求 Origin；如果上游未来收紧 CORS，纯前端方案需要改为自建代理。

## 搜索与筛选

搜索框支持 DeepSeek 搜索语法，筛选项栏会把语法写回 `q` 并立即重新搜索。

| 语法 | 说明 |
| --- | --- |
| `site:example.com` | 限定站点；多个站点写为 `site:a.com OR site:b.com` |
| `-site:example.com` | 排除站点 |
| `"exact phrase"` | 精确短语 |
| `-word` / `-"exact phrase"` | 排除关键词或短语 |
| `lang:zh,en` | 限定语言 |
| `after:2025-01-01` | 限定起始日期，也接受 `after:2025` |
| `before:2025-12-31` | 限定结束日期，也接受 `before:2025` |

筛选项会从 `q` 解析；直接输入语法后提交，筛选项会同步更新。查询超过 128 个 Unicode 字符时不会发起请求。

搜索页地址形如：

```text
https://your-site.example/?q=DeepSeek+site%3Agithub.com
```

刷新、前进、后退与分享链接都会恢复 `q` 并重新搜索。在结果页再次提交同一查询会重新搜索（强制刷新），地址栏不变，并重新生成 AI 摘要。

## 图像搜索

图像搜索由 DeepSeek Search API 提供，支持以文搜图与以图搜图。可从首页标题下的「网页搜索 / 图像搜索」页签或顶栏模式入口进入；图像搜索首页无需 API Key，发起搜索时才要求配置。图像页不生成 AI 摘要，不提供 AI 追问、AI 模式开关、网页搜索的筛选栏与排序，结果按 API 返回顺序展示。输入限制、计费与图片外链规则以 [DeepSeek Search API 指南](https://api-docs.deepseek.com/zh-cn/guides/search) 为准。

图像页地址：

| 地址 | 含义 |
| --- | --- |
| `?image=` 或 `?image` | 图像搜索首页 |
| `?image=<query>` | 以文搜图 |
| `?image=<可选query>&imageUrl=<URL>` | 以图搜图（图片链接形式，`image` 为可选辅助文字） |

`q` 与 `image` 同时存在时以图像页为准。

文搜图在图像搜索框中输入描述并提交，空查询或超过 10000 个 Unicode 字符时只给出行内提示，不发起请求。图搜图可通过搜索框中的相机按钮或图像首页的「上传图片，以图搜图」按钮打开弹窗：

- 上传图片：点击选择、拖放或粘贴剪贴板中的图片，可填写可选的辅助文字。
- 图片链接：填写 HTTP(S) 图片 URL，可填写可选的辅助文字；预览加载失败时仍可提交。

上传的图片（Base64 与预览数据）只保存在当前页面内存，不写入 URL 或 localStorage。上传提交后地址栏为 `?image=`，刷新或关闭页面后需要重新选择图片。上传时填写的辅助文字不进入 URL，但会作为文本查询写入图像搜索历史。图片链接与对应的辅助文字写入地址栏，刷新、后退与分享该链接都会恢复图搜图。文搜图或图搜图在结果页重复提交相同输入时会强制刷新，地址栏不变。

| 限制项 | 规则 |
| --- | --- |
| 图片格式 | JPEG、PNG、GIF（取首帧）、WebP |
| 单张图片大小 | 不超过 32 MiB |
| 图片尺寸 | 单边 10–8192 像素，由 API 校验 |
| 图片链接 | 不超过 8192 个字符，为含主机名的 HTTP(S) URL，不能携带用户名或密码 |
| 查询文本 | 1–10000 个 Unicode 字符；图搜图的辅助文字可省略 |
| 返回条数 | 1–50，沿用设置中的「每次返回条数」，默认 50 |

客户端校验文件的 MIME 类型（类型为空时按扩展名判断）与大小，以及图片链接、文本长度；图片尺寸不在本地校验。以图搜图的裁剪区域 `image.region` 在数据层保留并校验，当前界面不提供裁剪入口，请求始终使用整图。

结果页以响应式网格展示图片：点击缩略图打开大图预览，可查看标题、来源站点、日期与摘要，打开来源页面或原图，并用上一张/下一张按钮或左右方向键切换。卡片上的来源链接直接打开来源页面。图片地址按候选顺序尝试：卡片为 `thumbnail_url` → `url` → `originurl`，大图为 `url` → `thumbnail_url` → `originurl`；全部不可用时显示占位并保留来源信息。图像搜索没有分页，每次搜索返回的条数由设置决定。

`image.url` 与 `image.thumbnail_url` 是 DeepSeek 图片服务提供的临时链接，无需 API Key、不计费，有效期 7 天；过期后访问返回 HTTP 410，重新搜索可获取新链接。临时链接是不透明字符串，客户端只校验其是否为 HTTP(S) 地址并原样用于 `<img>`，不解析内部格式、不转存。`image.originurl` 是网页中最匹配图片的原图地址，可能缺失或无法访问。CSP 的 `img-src` 只允许 `'self'`、`data:` 与 HTTPS，HTTP 图片会被浏览器拦截，卡片与大图按上述顺序回退到其它候选或占位。

图像搜索与文本搜索计费相同：每 1000 次成功请求 5 元，只有 HTTP 200 且 `results` 非空才计费，请求失败或空结果不计费；文本与图像搜索共用账号的 Search QPS 额度。

## AI 模式

AI 模式默认开启，状态保存在 localStorage。搜索成功且结果非空后，侧边栏自动生成摘要：

- 使用按 `rerank_score` 排序的前 8 条结果的标题、URL、站点、日期、摘要构造上下文，单条与总量都有截断。
- 使用配置的模型与思考挡位，默认 `deepseek-flash` 与 `high`；流式请求，`max_tokens` 为 4096，正文逐字呈现。
- 摘要中的 `[n]` 会映射到来源 URL，Markdown 经 DOMPurify 清洗，禁止图片、iframe、表单等标签。
- 摘要作为 AI 对话线程的第一条助手消息，其下方标签行显示“优质 N”（`rerank_score >= 1.5`）与“权威 N”（`authority >= 3`）；摘要区域不提供单独的“AI 追问”按钮。
- 桌面侧边栏宽度 440px，高度填满顶栏以下的可用视口；消息线程滚动，输入框固定在底部。“AI 生成，仅供参考”显示在标题栏右侧。
- 摘要生成后输入框立即可用，可基于同一批搜索结果继续多轮问答。
- 每条搜索结果的标题区域（相关度旁）提供“AI 追问”按钮。点击后会重置侧边栏对话，调用 Fetch API 读取该网页正文，生成新的第一条助手消息，之后可继续追问；网页正文读取失败时，用该结果的搜索摘要补位并提示。

模型、思考挡位与返回条数（默认 50）在设置面板修改；排序会立即重排已有结果，不会重新请求；修改条数后下一次搜索生效。

## API 与计费

调用端点：

| API | 端点 |
| --- | --- |
| Search | `POST https://api.deepseek.com/v1/tools/search` |
| Chat | `POST https://api.deepseek.com/chat/completions` |
| Fetch | `POST https://api.deepseek.com/v1/tools/fetch` |
| 测试连接 | `GET https://api.deepseek.com/models` |

Search 端点 `POST https://api.deepseek.com/v1/tools/search` 的 `type` 字段：

| `type` | 用途 | 请求要点 |
| --- | --- | --- |
| `text`（默认） | 网页搜索 | 发送 `query`、`count`、`need_content: false`，`ori_question` 有值时附加；不发送 `localization` |
| `text_to_image` | 以文搜图 | `query` 必填；不发送 `image`、`localization` 与 `ori_question` |
| `image_to_image` | 以图搜图 | `image` 必填，`image.url` 与 `image.base64` 只能二选一；`query` 为可选辅助文本；发送 `need_content: false`，不发送 `localization` 与 `ori_question` |

图像搜索的 `count` 同样为 1–50。`image.base64` 是纯 Base64，不带 `data:` 前缀；客户端在读取上传文件与组装请求体时都会去掉前缀。数据层支持可选的 `image.region`（相对坐标），界面没有裁剪入口。

计费规则硬编码在 `src/lib/pricing.ts`，按 2026-10 官方价格整理：

| 模型 | 缓存命中输入（高峰/空闲） | 缓存未命中输入（高峰/空闲） | 输出（高峰/空闲） |
| --- | --- | --- | --- |
| `deepseek-flash` | 0.04 / 0.02 | 2 / 1 | 8 / 4 |
| `deepseek-v4-pro` | 0.30 / 0.15 | 9 / 4.5 | 27 / 13.5 |
| `deepseek-v4-flash` | 同 `deepseek-flash` | 同 `deepseek-flash` | 同 `deepseek-flash` |

单位：元/百万 tokens。

- Search 的文本与图像搜索同价，与 Fetch 均为每 1000 次成功请求 5 元，即每次 0.005 元；只有成功且结果非空才计费，失败或空结果不计费。文本与图像搜索共用账号的 Search QPS 额度。
- 高峰时段按北京时间周一至周五 9:00–12:00、14:00–18:00 近似判断；法定节假日未单独处理。
- 本机统计的 Token 总量为命中输入、未命中输入与 completion tokens 之和；completion 中包含 reasoning tokens。
- 费用是按上述价格计算的预估值，实际以 DeepSeek 平台账单为准。

设置面板可查看模型维度的 Token 与峰谷费用明细，也可以清零用量或清空全部本机数据。

## 本机数据与隐私

localStorage 使用四个键：

| 键 | 内容 |
| --- | --- |
| `deepsearch.settings.v1` | API Key、模型、思考挡位、条数、排序、外部引擎、AI 模式、主题 |
| `deepsearch.usage.v1` | 搜索/抓取次数、按模型聚合的 Token 与费用 |
| `deepsearch.history.v1` | 最近 10 条主动提交的搜索词，用于输入框原生 datalist 建议 |
| `deepsearch.image-history.v1` | 最近 10 条图像搜索的文本查询（含图搜图填写的辅助文字），用于图像搜索框的 datalist 建议；不保存图片数据或图片链接 |

设置面板的「清空数据」会删除以上四个键。

隐私设计：

- 没有服务端，没有广告，没有统计脚本，没有 Cookie。
- 浏览器不加载第三方字体。搜索结果标题前的站点图标使用 Search API 返回的 `site_icon`；该字段缺失、协议非法或图片加载失败时，回退为本地字母头像。`site_icon` 通常由 DeepSeek CDN 提供，并以 `no-referrer` 请求。
- 图像结果会加载 API 返回的临时图片链接（`thumbnail_url`、`url`）；这些链接不可用时，客户端回退到原图地址 `originurl`。图搜图弹窗会预览用户填写的图片链接。上述图片可能位于第三方域名，并以 `no-referrer` 请求。上传的图片只保存在页面内存并随请求发送给 DeepSeek API，不写入 URL、localStorage 或 Cookie。
- 图片链接形式的图搜图会把图片链接写入地址栏的 `imageUrl` 参数；上传的图片不会进入地址栏。
- 除搜索结果站点图标、图像结果图片、用户主动填写的图片预览地址，以及用户主动点击外部结果、外部搜索引擎或 GitHub 外，浏览器不会主动访问其它站点。
- API 请求只发往 `https://api.deepseek.com`；CSP 把连接来源限制在该域名，图片只允许 `'self'`、`data:` 与 HTTPS（`img-src 'self' data: https:`），HTTP 图片地址会被拦截。
- AI Markdown 经 DOMPurify 清洗；链接只允许 http/https，并带 `noopener noreferrer`。

API Key 以明文保存在 localStorage，任何能执行本页脚本的代码都可能读取它。请勿在共享浏览器中保存 Key；如怀疑泄露，请到 DeepSeek 开放平台轮换。

## 脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 类型检查并构建产物到 `dist/` |
| `npm run preview` | 预览生产构建 |
| `npm run typecheck` | Vue/TypeScript 类型检查 |
| `npm run test:run` | 运行全部单元与集成测试 |
| `npm run lint:deadcode` | 检测未使用的文件、导出与依赖（knip） |
| `npm run verify:artifacts` | 校验产物结构、首屏预算与 Key 泄漏 |
| `npm run check` | 依次执行 typecheck、测试、构建、产物校验 |

`npm run build` 会同时生成依赖占比报告 `.report/bundle.html`（treemap，含 gzip/brotli 体积），用于定位异常膨胀；该目录已被忽略，不参与部署。

`npm run check` 是最终验收命令。测试覆盖查询语法、排序、费用、统计、错误归一化、Markdown 清洗、搜索预取、流式响应解析、设置与弹窗、筛选与帮助，以及图像搜索请求体与响应归一化、输入校验、文搜图与图搜图状态（缺 Key、重试、取消、上传 Base64）、图像路由与模式切换、图搜图弹窗、结果网格与灯箱、清空图像历史、图像模式不调用 Chat API、带 `image` 参数时首屏跳过网页预取与结果页预加载等。

## 目录

```text
src/
  App.vue                 路由视图、网页/图像搜索与 AI 编排
  views/                  首页、网页结果页与图像搜索页
  components/             布局、共享 UI、搜索、图像、结果、AI、设置
    image/                图像搜索框、图搜图弹窗、结果网格、灯箱与状态组件
  composables/            路由、网页搜索、图像搜索、AI、主题、View Transition
  lib/                    API 客户端、查询解析、图像输入校验与历史、搜索预取、排序、费用、Markdown、存储
  stores/                 settings / usage / ui 单例
  styles/                 设计令牌与全局样式（含首屏骨架）
  types.ts                共享类型与默认值
public/_headers           Cloudflare 缓存策略
scripts/verify-artifacts.mjs  构建产物校验
scripts/html-comments.ts      构建期 HTML 注释移除
tests/                    unit / integration
docs/                     架构说明
.github/workflows/pages.yml  GitHub Pages 构建与部署
.github/workflows/pages-cloudflare.yml  Cloudflare Pages 构建与部署
```

参与维护前请先阅读 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)：其中说明模块职责、数据流、关键契约与改动入口。

## 已知限制

- Chat 使用流式请求，首个 token 到达前以三点加载动画提示，之后正文逐字呈现。
- 首屏预取在参数不一致或页面提前离开时可能多产生一次 Search 费用（每次 0.005 元）。
- Search API 的文本与图像搜索都不提供分页；结果数量由“每次返回条数”控制，范围为 1–50。图像结果没有筛选栏与排序。
- 图像结果中的 `image.url` 与 `image.thumbnail_url` 是有效期 7 天的临时链接，过期返回 HTTP 410，需要重新搜索；`image.originurl` 不保证可访问。
- 上传的图片只保存在当前页面内存中，刷新或离开图像页后不保留；图像搜索历史只保存文本查询。
- 以图搜图的区域裁剪 `image.region` 在数据层保留，界面暂未提供裁剪入口。
- CSP 的 `img-src` 只允许 `'self'`、`data:` 与 HTTPS；HTTP 图片（包括原图地址）会被浏览器拦截，卡片与灯箱会回退到其它候选或占位。
- 图搜图的图片链接预览与结果图片可能来自外部图片域名，可能因网络、防盗链或链接过期而加载失败；全部候选失败时保留来源页入口。
- AI 摘要、单结果追问与多轮对话会产生 Token 费用；长对话或高思考挡位会增加消耗。
- 峰谷判断未处理中国法定节假日，费用为预估值。
- 纯前端直连依赖 DeepSeek API 的 CORS；若上游调整策略，需要代理。
- `localStorage` 不可用时，设置、统计与搜索历史（含图像搜索历史）只在当前页面会话内有效。
- `site_icon` 由 API 返回，图片可能因网络、CSP 或第三方资源策略加载失败；失败时回退为本地字母头像。
- View Transitions 在部分浏览器不支持，搜索框会改用淡入/位移动画；窄屏与「减少动效」偏好下直接切换、不做动画。
- 本项目的 AI 摘要与搜索结果仅供参考，不构成任何专业建议。

## 免责声明

DeepSearch 是非官方项目，不代表杭州深度求索人工智能基础技术研究有限公司（DeepSeek）。DeepSeek、深度求索及相关标识归其权利人所有；本项目仅使用官方蓝色虎鲸标识用于项目识别。搜索结果、图像结果与 AI 生成内容由 DeepSeek API 提供，仅供参考。

本项目以 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) 发布，详见 LICENSE；不提供任何担保。
