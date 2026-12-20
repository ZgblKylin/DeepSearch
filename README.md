# DeepSearch

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

DeepSearch 是一个纯前端搜索站：浏览器直接调用 DeepSeek Search API 获取网页结果，调用 Chat Completions API 生成侧边栏摘要与追问会话，调用 Fetch API 读取网页正文。项目没有后端、没有数据库、没有服务端渲染，构建产物是一个可以单独部署的 `dist/index.html`。

在线试用：

- [DeepSearch](https://zgblkylin.me/search)
- [GitHub Pages](https://zgblkylin.github.io/DeepSearch/)

项目特点：

- Vue 3 + Vite + TypeScript，构建为单 HTML，适合 Cloudflare Pages、GitHub Pages、对象存储等静态托管。
- 搜索请求完全省略 `localization` 字段，不启用本地化搜索。
- API Key 只保存在浏览器 localStorage；未配置时任何 API 操作都会先弹出 Key 输入弹窗。
- 默认按 `rerank_score` 降序排列，可切换为按发布时间排序。
- 搜索结果顶部提供站点、语言、日期、精确短语、排除词等搜索语法筛选项。
- 搜索框使用浏览器原生 datalist 记忆最近 10 条提交的搜索词，可直接选择历史输入。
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

构建完成后，产物是 `dist/` 目录：`index.html` 内联了全部样式与首屏骨架，脚本按首屏需要拆分——入口 chunk 只含 Vue 运行时、应用外壳与首页，结果页、AI 面板（含 Markdown 渲染）与设置面板在首次使用时才加载。`dist/` 是被忽略的构建目录，可以用：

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
- 路由使用当前 pathname 加 `?q=`，不需要 SPA 重写规则。
- 构建时 workflow 注入 `DEPLOY_BASE=/search/`，资源引用为绝对路径；Worker 只需要把 `/search` 与 `/search/assets/*` 去掉前缀转发给 Pages，不做尾斜杠重定向。
- 产物自带 `_headers`：`/assets/*` 长缓存（文件名含内容哈希），HTML 短缓存 5 分钟；发布后最多 5 分钟收敛。
- 子路径的尾斜杠重定向与路径改写由 Worker 代理负责；Pages 项目只提供静态产物，不使用 `_redirects`。

若要使用 Cloudflare 的原生 Git 集成（由 Pages 自行构建），需要新建项目，并配置为：

- 构建命令：`npm ci && npm run check`
- 输出目录：`dist`
- Node 版本：`22.12.0` 或更高

### 提交注意事项

`.gitignore` 管理 `.env`、`node_modules/`、`.npm-cache/`、`coverage` 与构建产物 `dist/`；`docs/` 只保存项目文档与 QA 报告，不再作为构建目录。提交前请检查 `git status`，不要加入 `.env`、依赖、缓存或 `dist/` 文件。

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

## AI 模式

AI 模式默认开启，状态保存在 localStorage。搜索成功且结果非空后，侧边栏自动生成摘要：

- 使用按 `rerank_score` 排序的前 8 条结果的标题、URL、站点、日期、摘要构造上下文，单条与总量都有截断。
- 使用配置的模型与思考挡位，默认 `deepseek-flash` 与 `high`；流式请求，`max_tokens` 为 4096，正文逐字呈现。
- 摘要中的 `[n]` 会映射到来源 URL，Markdown 经 DOMPurify 清洗，禁止图片、iframe、表单等标签。
- 摘要作为 AI 对话线程的第一条助手消息，其下方标签行显示“优质 N”（`rerank_score >= 1.5`）与“权威 N”（`authority >= 3`）；不再提供单独的“AI 追问”按钮。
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

计费规则硬编码在 `src/lib/pricing.ts`，按 2026-10 官方价格整理：

| 模型 | 缓存命中输入（高峰/空闲） | 缓存未命中输入（高峰/空闲） | 输出（高峰/空闲） |
| --- | --- | --- | --- |
| `deepseek-flash` | 0.04 / 0.02 | 2 / 1 | 8 / 4 |
| `deepseek-v4-pro` | 0.30 / 0.15 | 9 / 4.5 | 27 / 13.5 |
| `deepseek-v4-flash` | 同 `deepseek-flash` | 同 `deepseek-flash` | 同 `deepseek-flash` |

单位：元/百万 tokens。

- Search 与 Fetch 均为每 1000 次成功请求 5 元，即每次 0.005 元；失败或空结果不计费。
- 高峰时段按北京时间周一至周五 9:00–12:00、14:00–18:00 近似判断；法定节假日未单独处理。
- 本机统计的 Token 总量为命中输入、未命中输入与 completion tokens 之和；completion 中包含 reasoning tokens。
- 费用是按上述价格计算的预估值，实际以 DeepSeek 平台账单为准。

设置面板可查看模型维度的 Token 与峰谷费用明细，也可以清零用量或清空全部本机数据。

## 本机数据与隐私

localStorage 使用三个键：

| 键 | 内容 |
| --- | --- |
| `deepsearch.settings.v1` | API Key、模型、思考挡位、条数、排序、外部引擎、AI 模式、主题 |
| `deepsearch.usage.v1` | 搜索/抓取次数、按模型聚合的 Token 与费用 |
| `deepsearch.history.v1` | 最近 10 条主动提交的搜索词，用于输入框原生 datalist 建议 |

隐私设计：

- 没有服务端，没有广告，没有统计脚本，没有 Cookie。
- 搜索结果标题前的站点图标使用 Search API 返回的 `site_icon`；该字段缺失、协议非法或图片加载失败时，回退为本地字母头像。
- 除 `site_icon` 图片外，不加载第三方字体或图片；`site_icon` 通常由 DeepSeek CDN 提供，并以 `no-referrer` 请求。
- 除搜索结果图标与用户主动点击外部结果、外部搜索引擎或 GitHub 外，浏览器不会主动访问其它站点。
- API 请求只发往 `https://api.deepseek.com`；CSP 把连接来源限制在该域名，图片只允许 self、data 与 HTTPS。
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

`npm run check` 是最终验收命令。测试覆盖查询语法、排序、费用、统计、错误归一化、Markdown 清洗、搜索预取、流式响应解析、设置与弹窗、筛选与帮助等；`docs/qa/REPORT.md` 记录真实 API E2E 与代码审查结论。

## 目录

```text
src/
  App.vue                 路由视图、搜索与 AI 编排
  components/             布局、共享 UI、搜索、结果、AI、设置
  composables/            路由、搜索、AI、主题、View Transition
  lib/                    API 客户端、查询解析、搜索预取、排序、费用、Markdown、存储
  stores/                 settings / usage / ui 单例
  styles/                 设计令牌与全局样式（含首屏骨架）
  types.ts                共享类型与默认值
public/_headers           Cloudflare 缓存策略
scripts/verify-artifacts.mjs  构建产物校验
scripts/html-comments.ts      构建期 HTML 注释移除
tests/                    unit / integration
docs/                     架构说明与 QA 报告
.github/workflows/pages.yml  GitHub Pages 构建与部署
.github/workflows/pages-cloudflare.yml  Cloudflare Pages 构建与部署
```

参与维护前请先阅读 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)：其中说明模块职责、数据流、关键契约与改动入口。

## 已知限制

- Chat 使用流式请求，首个 token 到达前以三点加载动画提示，之后正文逐字呈现。
- 首屏预取在参数不一致或页面提前离开时可能多产生一次 Search 费用（每次 0.005 元）。
- Search API 不提供分页；结果数量由“每次返回条数”控制，范围为 1–50。
- AI 摘要、单结果追问与多轮对话会产生 Token 费用；长对话或高思考挡位会增加消耗。
- 峰谷判断未处理中国法定节假日，费用为预估值。
- 纯前端直连依赖 DeepSeek API 的 CORS；若上游调整策略，需要代理。
- `localStorage` 不可用时，设置、统计与搜索历史只在当前页面会话内有效。
- `site_icon` 由 API 返回，图片可能因网络、CSP 或第三方资源策略加载失败；失败时回退为本地字母头像。
- View Transitions 在部分浏览器不支持，搜索框会改用淡入/位移动画；窄屏与「减少动效」偏好下直接切换、不做动画。
- 本项目的 AI 摘要与搜索结果仅供参考，不构成任何专业建议。

## 免责声明

DeepSearch 是非官方项目，不代表杭州深度求索人工智能基础技术研究有限公司（DeepSeek）。DeepSeek、深度求索及相关标识归其权利人所有；本项目仅使用官方蓝色虎鲸标识用于项目识别。搜索内容与 AI 生成内容由 DeepSeek API 提供，仅供参考。

本项目以 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) 发布，详见 LICENSE；不提供任何担保。
