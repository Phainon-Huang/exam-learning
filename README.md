# REVIEW LAB — 项目交接说明

## 1. 项目是什么
REVIEW LAB 是一个面向学生的个人复习与知识巩固网站原型。核心目标不是模拟正式考试，而是帮助学生管理题库、日常刷题、整理错题、收藏重点，并在学习过程中随时向 AI 提问。

## 2. 当前交付内容
- `index.html`：可直接在浏览器打开的独立网页，包含 HTML、CSS、JavaScript，无需安装依赖。
- `AI_HANDOFF.md`：供其他 AI 阅读的项目背景、页面说明、技术约束和后续任务。

## 3. 当前页面
- 学习首页：学习概览、错题入口、收藏入口、继续学习。
- 我的题库：题库入口展示。
- 开始刷题：单选题视觉样例，选项可选。
- 错题本：错题统计、筛选工具栏视觉样例、错题列表与搜索。
- 我的收藏：重点内容列表。
- AI 学习助手：当前知识点、快捷提问、聊天界面。
- 桌面端使用左侧图标导航；窄屏使用底部导航。

## 4. 视觉规范
参考用户提供的学习平台截图，采用清爽、柔和的薄荷绿主题：
- 页面渐变：薄荷绿 `#BCEFE6` → 浅青灰 `#E0F0ED` → 淡粉 `#F4E3E6`
- 卡片：白色 `#FFFFFF`，圆角约 20px，轻阴影
- 主文字：深蓝灰 `#263344`
- 主按钮：深海军蓝 `#172536`
- 辅助色：薄荷绿 `#B9F0E7`、雾霾蓝 `#DDE8FA`、淡粉 `#F4E1E5`
- 已掌握/正确：柔和绿色；错误/待复习：柔和粉红色
- 设计原则：留白充足、信息层级清晰、避免过多边框和强烈渐变。

## 5. 技术现状与重要限制
这是前端原型 + 本地服务，不是已上线的完整产品：
- 当前统计数字和题目均为演示数据。
- 题库、错题、收藏没有连接数据库，也不会跨设备持久保存。
- **AI 批改已接入**：`server.mjs` 提供 `POST /api/ai/grade`，由后端调用 DeepSeek，Key 只从环境变量读取；未配置 Key 时接口返回 503，前端会提示并可查看演示样例。
- **AI 学习助手已接入**：`POST /api/ai/chat` 走 DeepSeek `deepseek-v4-pro`，支持多轮与题目上下文（从题目旁「问问 AI」进入时自动带上）。
- 客观题判定尚未接入：`POST /api/objective/check` 为预留位，当前返回 501。
- OCR/图片识别尚未连接。
- 没有用户登录和权限系统。
- 页面中的部分筛选、按钮目前只是视觉占位。

## 6. DeepSeek 接入要求
严禁把 DeepSeek API Key 写入前端 HTML、JavaScript 或浏览器环境变量。
建议架构：
1. 前端调用自有后端 `POST /api/ai/chat`。
2. 后端从服务器环境变量读取 `DEEPSEEK_API_KEY`。
3. 后端将用户问题、当前页面上下文、当前题目、知识点和必要的参考答案组合成模型消息。
4. 后端调用 DeepSeek API，再将回答返回前端。
5. 前端展示回答，并保留多轮对话上下文。

建议请求体：
```json
{
  "provider": "deepseek",
  "question": "请解释这个知识点",
  "context": {
    "subject": "English",
    "topic": "The relationship between law and virtue",
    "question": "当前题目内容",
    "student_answer": "学生作答（如有）",
    "reference_answer": "参考答案（如有）"
  }
}
```

前端需要处理：加载状态、接口错误、空输入、连续追问、清空对话。不要把模型输出直接当作可信标准答案，必要时提示学生核对课程资料。

## 7. 其他 AI 继续开发时的工作规则
- 先阅读 `AI_HANDOFF.md` 和 `index.html`，理解现有结构，再修改。
- 不要推翻现有视觉系统或擅自改回蓝紫色。
- 不要添加用户明确拒绝的考试模拟模块。
- 优先完善日常复习闭环：题库管理 → 刷题 → 错题自动归档 → 错题复习 → 收藏 → AI 辅导 → 学习记录。
- 保留六种题型方向：单选、多选、判断、翻译、简答、Paraphrase。
- 每次改动后确保桌面端与手机端都可用。
- 区分“已实现”“前端演示”“需要后端实现”，不得把占位按钮描述成真实功能。
- 如果新增数据模型，给出字段定义和迁移说明；如果新增 API，说明请求/响应格式和错误处理。

## 8. 推荐开发顺序
1. 统一全站薄荷绿主题（本文件已提供主题基础）。
2. 把错题本、收藏、题库、刷题页从静态样例升级为共享状态的数据驱动页面。
3. 加入本地持久化或后端数据库，明确数据结构。

5. 通过安全后端代理接入 DeepSeek。
6. 再实现 OCR 导入、批量题库管理与学习数据统计。

## 9. 如何运行

**推荐：用自带服务启动**（AI 批改需要它）

```bash
# 1. 复制配置模板，填入自己的 Key
copy .env.example .env

# 2. 启动（会自动读取同目录 .env）
node server.mjs

# 没有 Key 也能启动，页面正常，AI 分析会提示未配置
node server.mjs
```

打开 `http://127.0.0.1:5180/`。只双击 `index.html` 也能看页面，但 AI 分析会走「演示样例」降级。

密钥只放 `.env`（已加入 `.gitignore`，且服务端拒绝对 `.env` 的静态请求），绝不写进 HTML 或前端 JS。

可选环境变量（`.env` 或系统环境变量，系统环境变量优先）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 空 | 必填才能真实批改 |
| `DEEPSEEK_MODEL` | `deepseek-v4-pro` | 模型名（DeepSeek V4 系列，最新） |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | 便于指向代理或测试桩 |
| `AI_TIMEOUT_MS` | `25000` | 上游超时 |
| `PORT` / `HOST` | `5180` / `127.0.0.1` | 监听地址 |
| `OBJECTIVE_API_KEY` | 空 | 通用识别接口的 Key（备用，当前未用） |
| `OBJECTIVE_API_URL` | 空 | 通用识别接口地址（备用，当前未用） |
| `OBJECTIVE_API_METHOD` | `POST` | `POST` 或 `GET` |
| `OBJECTIVE_API_PARAM` | `text` | 文本参数名，按供应商文档改 |
| `OBJECTIVE_API_AUTH` | `bearer` | Key 放哪：`bearer` / `header` / `query` |
| `PADDLEOCR_ACCESS_TOKEN` | 空 | AI Studio access token（PaddleOCR 托管 API） |
| `PADDLEOCR_OCR_MODEL` | `PP-OCRv6` | 也可 `PaddleOCR-VL-1.6`（文档解析） |
| `PADDLEOCR_BASE_URL` | `https://paddleocr.aistudio-app.com` | 托管服务地址 |
| `OCR_MAX_BYTES` | `10485760` | 上传文件大小上限 |

## 10. 接口约定

`POST /api/ai/grade`（已实现）

```json
{
  "type": "translate",
  "typeName": "翻译",
  "bank": "英语专业综合复习",
  "stem": "把下面这句话译成英文：…",
  "studentAnswer": "学生作答",
  "referenceAnswer": "参考答案",
  "rubric": "评分要点"
}
```

返回：`{"ok":true,"result":{"verdict":"一句话总评","points":["改进点1","…","改进点5"]}}`
错误：`{"ok":false,"code":"NO_KEY|BAD_TYPE|EMPTY_ANSWER|RATE_LIMIT|TIMEOUT|UPSTREAM|BAD_OUTPUT","message":"…"}`

模型被要求只输出「怎么改更好」：一句话总评 + 正好 5 条、每条 30 字以内的改进建议，不做分数排名。

`POST /api/objective/check`（已实现适配层，待填接口地址）

请求 `{"text":"题干/选项文本"}`。服务端按 `OBJECTIVE_API_METHOD / PARAM / AUTH / KEY` 组装请求，并从响应的 `answer` / `data.answer` / `result.answer` / `data` / `result` 中取答案。

成功：`{"ok":true,"answer":"B","raw":{…上游原始 JSON…}}`
未配置地址：501 `NOT_CONFIGURED`；缺 Key：503 `NO_KEY`；上游报错：502 `UPSTREAM`（附 `upstreamStatus` 与 300 字内的 `upstreamBody`，便于对文档排查）；无答案字段：502 `NO_ANSWER_FIELD`。

> 当前 `.env` 里只有 Key、没有地址，所以接口仍返回 501，页面显示「客观题判定待接入」。填入 `OBJECTIVE_API_URL` 并重启后即生效。

`POST /api/ai/chat`（已实现，学习助手问答）

请求 `{"messages":[{"role":"user","content":"问题"}],"context":{…}}`，返回 `{"ok":true,"answer":"…","model":"deepseek-v4-pro"}`。上下文由前端在点击「问问 AI」时自动收集；错误码同 `/api/ai/grade`。

> 三个 AI 入口（分析 / 复核 / 问答）统一使用 `DEEPSEEK_MODEL`，默认 `deepseek-v4-pro`；旧的 `deepseek-chat`、`deepseek-reasoner` 已于 2026-07-24 停用。

`POST /api/ocr`（已实现，走 PaddleOCR 官方托管 API）

请求 `{"fileBase64":"...","filename":"paper.png","mime":"image/png"}`（图片或 PDF 的 base64，≤10MB）。
服务端用 `PADDLEOCR_ACCESS_TOKEN` 提交异步任务 → 轮询 → 下载结果 JSONL → 抽出文字行。

成功：`{"ok":true,"jobId":"...","model":"PP-OCRv6","pages":1,"lineCount":7,"texts":["1. …","A. …"],"elapsedMs":8962}`
未配置 token：501 `NO_TOKEN`；token 失效 403、超额 429、超时 504、任务失败：502。

**关于 PaddleOCR-VL-1.8**（2026-12 实测）：托管 API 的**参数校验能通过** `PaddleOCR-VL-1.8`（不像 `PaddleOCR-VL-1.8-0.9B` 会报 `10007 模型传参错误`），但提交任务时持续返回 `10010 任务提交队列已满`，间隔 20 秒重试 7 次均失败。因此默认配置为「主力 1.8 + 排不上自动降级 1.6」，响应里用 `requestedModel` / `fallback` 标明实际用了哪个模型。

| 模型 | 输出 | 实测耗时（1 页） | 适用 |
|---|---|---|---|
| `PaddleOCR-VL-1.8` | 整页 Markdown | 首次慢（可能 1–3 分钟），命中缓存约 1 秒 | 复杂排版（当前可用） |
| `PaddleOCR-VL-1.6` | 整页 Markdown（版面感知） | 约 22 秒（首次）/ 1 秒（缓存） | 表格、公式、复杂排版 |
| `PP-OCRv6` | 逐行文字数组 | 约 9 秒（首次）/ 1 秒（缓存） | 试卷题干/选项，便于按行拆题 |

页面上「上传资料」卡片右侧有**模型下拉框**，三选一即时生效并按浏览器记住（`reviewlab.ocrModel`）；请求体里的 `model` 字段会覆盖服务器默认值。队列满（`10010`）时服务端会自动降级到 `PADDLEOCR_FALLBACK_MODEL`，并在响应用 `fallback:true` + `requestedModel` 标明实际用了哪个。

免费额度：每模型每天 3000 页，超出返回 429。

`POST /api/parse`（已实现，拆题）

请求 `{"texts":["第 1 行", "第 2 行"]}` 或 `{"text":"整段文本"}`。
返回 `{"ok":true,"count":2,"questions":[{"no":"1","type":"single","multi|judge|text","stem":"…","options":[{"key":"A","text":"…"}],"answer":"B","explanation":"…"}]}`。

解析规则（`parser.mjs`）：题号支持 `1.` / `1、` / `（1）`；选项支持 `A.` / `A、` / `A)`，也支持一行里写多个选项；答案支持 `答案：B` / `参考答案：` / 文末答案区（`1.B 2.C 3.ABD`）；解析支持 `解析：` / `【解析】`。类型按答案推断：多字母→多选，单字母→单选，对/错→判断，其余→文字题。

拆题是**规则解析**，不是大模型，跑在服务端，毫秒级，不消耗 OCR 额度。

拆完还会自动做**两层体检**：

1. **规则体检**（始终可用，免费）：题干为空/过短、选项缺内容、选项字母不连续、选项内容重复、答案不在选项里、多字母答案判成单选、未识别答案、题干混入选项、乱码或问号过多。每道题返回 `issues` 数组。
2. **AI 复核**（需 `DEEPSEEK_API_KEY`）：`POST /api/ai/review`，把题目 JSON 交给模型判断「表述不合理 / 排版错乱」，返回 `{"items":[{"index":0,"level":"ok"|"check","reason":"≤20 字"}]}`。没配 Key 时返回 503 `NO_KEY`，前端只显示规则结果并明确提示。

前端据此给每题打「已通过 / 待检查」，待检查的列出一条最要紧的原因，其余直接通过。

## 路由

地址栏用 hash 记录当前页：`#/home`、`#/bank`、`#/practice`、`#/mistakes`、`#/records`、`#/favorites`。刷新、直接带 hash 打开、浏览器前进后退都能停/回到对应页；浏览器标签标题同步变化。

首页数据来自真实题库与进度（题库数、题目数、已答、最近打开的题库）；错题本与收藏目前是空状态，等判分和收藏功能接入后才有内容。

## 账号与进度同步

顶栏右上角的圆形按钮是账号入口：

- **注册 / 登录**：邮箱 + 密码（至少 6 位），密码用 scrypt 加盐后存 `data/users.json`；会话 token 存 `data/sessions.json`，浏览器只存 token。
- **上传进度到云端**：把题库、练习进度、最近打开的题库、OCR 模型选择打包存到 `data/sync/<hash>.json`。
- **从云端恢复**：覆盖本机数据并刷新页面（会二次确认）。
- **退出登录**：清 token，不动本机数据。

多端同步的前提：把 `server.mjs` 跑在一台其它设备能访问的机器上（或内网/内网穿透），各设备访问同一地址、登录同一账号，再手动上传/下载。当前没有自动同步，也没有冲突合并。

安全边界：仅 HTTP、无邮箱验证、无找回密码；`data/` 已加入 `.gitignore` 且静态服务拒绝访问。只适合本机或内网试用，不要放公网。

## 判分与错题本

导入题库里的客观题会**本地判分**（不调用 AI）：单选/判断选完立即判定，多选在选中数量达到答案字母数时判定。答对绿色高亮并自动跳下一题；答错红色标出正确选项、停在原题。

答错的题自动写入 `reviewlab.mistakes.v1`：同一题再次答错累加次数，答对后状态转为「已掌握」。错题本页显示统计、按时间倒序列出，支持「重做」（跳到该题）、手动切换状态、移除。示例题库和文字题不参与判分归档。

## 设置与备份

侧栏底部齿轮打开设置：

- **模型信息**：当前 AI 模型与连接状态、OCR 模型
- **导出备份**：题库 + 练习进度 + 错题 + 设置 → 一个 JSON 文件
- **导入备份**：覆盖本机数据（二次确认，导完自动刷新）
- **清空练习进度** / **清空全部数据**（后者需确认两次）

## 同步

登录后，任何改动（题库、进度、错题）会在 2.5 秒后自动上传；也可在账号弹窗里手动「上传 / 从云端恢复」。目前是整份覆盖、后写取胜，没有冲突合并。

## 收藏

刷题页题目右上角的「♡ 收藏」把当前题加入收藏（再点取消）。收藏页列出所有收藏题：题干、所属题库、题型、答案，可直接「去练习」跳回该题或取消收藏。数据存 `reviewlab.favorites.v1`，随自动同步和备份一起走。

## 批量导入

题库页可以一次选多个图片/PDF，按顺序逐个识别、拆题，最后合并成一个结果列表（题号重新连续编号）。

- 识别过程中显示 `正在识别 2/5：文件名`
- 单个文件超过 **90 秒**自动跳过，不会卡住整批
- 全部失败时提示"没有识别出题目，可换文件或检查清晰度"

默认 OCR 模型已改为 `PP-OCRv6`：`PaddleOCR-VL-1.8` 在冷启动/排队时会超过超时时间，仍可在下拉框里手动选择（会更慢但版面更完整）。

## 同步冲突

同步不再是“整份直接覆盖”：每次上传带 `baseUpdatedAt`（上次成功同步的时间戳）。服务端发现云端已被别的设备更新，返回 **409 CONFLICT**，前端弹出提示，由你选择：

- **用本机覆盖云端**：强制上传（`force: true`）
- **用云端覆盖本机**：下载并覆盖（二次确认后刷新）

自动同步遇到冲突只提示、不覆盖；账号按钮悬停显示「有同步冲突」。

## 运行期健壮性

- **端口占用**：再启动一次不会抛一屏堆栈，而是提示「已经在运行」并给出地址（会探测 `/api/health` 判断是否是自己）。
- **异常兜底**：服务端 `uncaughtException` / `unhandledRejection` 只记录日志，进程不退出。
- **前端提示条**：JS 报错、请求失败、连不上本地服务时，页面底部弹出可关闭的提示，而不是「点了没反应」。
- **限流分桶**：登录/注册 10 次/分、AI 20 次/分、OCR 30 次/分，互不影响。
- **会话过期**：token 30 天自动失效，过期后需要重新登录。

## 数据安全与备份提醒

- **存储满会明说**：所有写入走 `safeSet()`，`QuotaExceededError` 时底部提示「本地存储已满（已用 X），这次修改没保存」，并给出「打开设置」入口，不再只打 console。
- **备份提醒**：有导入题库/错题/收藏但没有备份记录时提示导出；超过 14 天再提醒一次。设置里显示「本地已用 X · 上次备份：日期」，导出后自动刷新。

## 文字导入

除了图片/PDF，还支持直接喂文字，不经过 OCR：

- **粘贴文字**：题库页「✎ 粘贴文字」打开输入框，贴入整理好的题目，点「识别并拆题」直接进预览。
- **文本文件**：`.txt` / `.md` / `.csv` 直接读取内容后拆题，不发 OCR 请求，速度取决于模型拆题（通常 1 秒内）。

拆题仍走 `/api/parse`，格式支持「1. 题干 / A. 选项 / 答案：B」，也支持判断题与文字题（简答、翻译、Paraphrase）。

## OCR 模型

题库页的模型下拉框有四档：

| 选项 | 走哪条路 | 特点 |
| --- | --- | --- |
| `PP-OCRv6`（默认） | PaddleOCR 托管 API | 最快、稳定，纯文字识别 |
| `PaddleOCR-VL-1.6 / 1.8` | PaddleOCR 托管 API | 版面与公式更完整，但可能排队 |
| `DeepSeek Flash · 视觉` | DeepSeek chat completions（`deepseek-flash`，支持 image 输入） | 一次请求直接返回整页文字，1–2 秒；失败会自动重试一次 |

DeepSeek 分支在 `/api/ocr` 里按 `model === "deepseek-flash"` 走独立逻辑，不经过 PaddleOCR；图片以 data URI 传给 `deepseek-flash`，返回的文字再交给 `/api/parse` 拆题。

## 删除题库

题库卡片上的「删除」对示例库和导入库都生效。

- 确认用的是页面内弹窗（`appConfirm`），不是浏览器 `confirm()`——浏览器在多次弹窗后会静默屏蔽，导致“点了没反应”。
- 删除示例题库后会记录 `reviewlab.demoRemoved=1`，刷新不会自动补回。
- 需要恢复时：设置 → 清理 → **恢复示例题库**。

## 导入时逐题编辑

识别/拆题后的预览卡片底部有「编辑」「删除」：

- **编辑**：题型、题干、选项（可增删，字母自动重排）、答案、解析都能改；保存后立刻反映在预览和统计里。
- **删除**：从本次导入结果中移除该题（二次确认），不影响已有题库。

改完再点「保存到题库」，入库的就是修改后的内容；保存前不会写库。

## 导入结束清空预览

- 保存成功后预览卡片自动收起，识别结果、题库名输入框、保存行一起清空，页面回到只有上传卡片和题库列表的状态，并弹一条“已保存 X 题，预览已清空”的提示。
- 不想要这次结果时，点保存行里的 **清空预览**（二次确认），同样会丢弃当前识别结果。

## 文件格式支持

| 格式 | 处理方式 |
| --- | --- |
| JPG / PNG / WebP | 直接识别；超过 1.2MB 或尺寸大于 2000px 会先在浏览器里压缩成 JPG 再上传 |
| HEIC / HEIF / AVIF | 浏览器无法解码，会明确提示“先转成 JPG/PNG” |
| PDF | 走 PaddleOCR；选 DeepSeek 视觉时会提示换模型（DeepSeek 不收 PDF） |
| DOCX / DOC | 不支持直接识别，提示另存为 PDF/图片或改用「粘贴文字」 |
| TXT / MD / CSV | 直接读文本拆题，不走 OCR |

OCR 结果下载失败会自动重试一次；网络波动会提示「连接识别服务失败，请重试一次」。

## 变更记录

- AI 学习助手页面已移除（底部导航与侧栏入口一并删除）；`/api/ai/chat` 接口保留但前端不再调用。单题的「AI 分析答案」仍保留。

## 部署

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Phainon-Huang/exam-learning)

点上面的按钮 → 用 GitHub 登录 → Apply，就会按仓库里的 `render.yaml` 建好服务。两个密钥可以留空（账号和同步能用，图片识别与 AI 暂不可用），之后再补。



### 方案 A：Render（推荐，免费档够用）

1. 把仓库推到 GitHub。
2. Render → New → Blueprint，选中这个仓库，它会读取根目录的 `render.yaml`。
3. 在 Render 的 Environment 里填两个密钥（不要写进仓库）：
   - `DEEPSEEK_API_KEY`
   - `PADDLEOCR_ACCESS_TOKEN`
4. 部署完成后访问 `https://<service>.onrender.com`，`/api/health` 应返回 `ok: true`。

> 免费实例的磁盘是临时的：重新部署后 `data/` 下的账号和同步数据会丢。要长期保存，给服务加一个 Persistent Disk 挂到 `/app/data`，或把存储换成 SQLite/Postgres。

### 方案 B：Docker

```bash
docker build -t review-lab .
docker run -d -p 5180:5180 --env-file .env -v "$PWD/data:/app/data" --name review-lab review-lab
```

`-v` 把数据目录挂出来，容器重建也不丢账号和同步数据。

### 方案 C：自有服务器 / 树莓派

```bash
git clone <your-repo> && cd review-lab
cp .env.example .env   # 填入密钥
npm start              # 或 node server.mjs
```

用 systemd 或 pm2 守护进程；前面套 Nginx/Caddy 负责 HTTPS。

### 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | 用 AI 功能时必填 | 批改、复核、单题分析 |
| `DEEPSEEK_MODEL` | 否 | 默认 `deepseek-v4-pro` |
| `PADDLEOCR_ACCESS_TOKEN` | 用图片/PDF 导入时必填 | PaddleOCR 托管服务 |
| `PADDLEOCR_OCR_MODEL` | 否 | 默认 `PP-OCRv6` |
| `PADDLEOCR_FALLBACK_MODEL` | 否 | 队列满时的降级模型 |
| `OBJECTIVE_API_*` | 否 | 客观题判分接口，未配置返回 501 |
| `HOST` / `PORT` | 否 | 云平台只给 `PORT` 时会自动监听 `0.0.0.0` |

### GitHub Pages（静态模式）

页面启动时会探测 `/api/health`：探测失败就自动进入**静态模式**——只保留「题目拆分识别」，其余依赖后端的入口自动隐藏。

| 静态模式下可用 | 说明 |
| --- | --- |
| 粘贴文字拆题 | 浏览器内用 `parser.mjs` 解析，无需后端 |
| 上传 .txt / .md / .csv | 直接读文本拆题 |
| 逐题编辑 / 删除 / 保存 | 写入浏览器 localStorage |
| 题库、刷题、判分、错题本、学习记录、收藏 | 全部本地运行 |
| 导出 / 导入备份 | 本地 JSON 文件 |

| 静态模式自动隐藏 | 原因 |
| --- | --- |
| 图片 / PDF / 拍照识别 | 需要 PaddleOCR 或 DeepSeek 接口 |
| AI 复核、AI 分析答案 | 需要 DeepSeek Key |
| 账号、云端同步 | 需要 `server.mjs` |

部署方式：仓库 Settings → Pages → Source 选 `main` 分支根目录即可，无需构建。

要完整功能（图片识别、AI、同步），仍需按方案 A/B/C 部署 Node 服务。

### 上线前检查

- [ ] `.env` 没有提交（`git status` 里看不到）
- [ ] 之前泄露过的 Key 已在控制台**轮换**
- [ ] `data/` 不在仓库里（里面有密码哈希）
- [ ] `/api/health` 返回 200
- [ ] 用手机打开域名，试一次拍照上传
- [ ] 平台已开启 HTTPS

## 连接自建后端（Pages + Render）

GitHub Pages 只有静态文件，但可以把 Pages 当作前端、Render 当作后端：

1. 部署 `server.mjs` 到 Render（`render.yaml` 已备好），记下地址，例如 `https://review-lab.onrender.com`。
2. 打开你的 Pages 站点 → 右下角齿轮 → **后端服务器（可选）** → 填地址 → **测试连接** → **保存并重载**。
3. 保存后页面不再是静态模式：账号、图片识别、AI 分析、云端同步全部启用。
4. 想退回纯本地：把地址清空再保存。

服务端已默认开启 CORS（`access-control-allow-origin: *`）。要收紧来源，设置环境变量：

```
ALLOW_ORIGIN=https://phainon-huang.github.io
```

注意：跨域时 token 走 `Authorization` 头，不依赖 Cookie；但仍建议只用 HTTPS 地址。

## 交卷模式

答题卡下方是**交卷**按钮，交卷前不显示正确答案：

- 未交卷：参考答案卡片隐藏，选中选项不判对错（只记录作答），仍可随时改答案、跳题、标记
- 点「交卷」：若还有未作答的题会二次确认；交卷后统一判分，客观题显示 ✅/❌ 与正确答案，未作答显示「未作答 · 正确答案：X」，并弹出得分
- 交卷后选项锁定，按钮变成「重新作答」，确认后清空本库作答与得分记录

示例题库同样在交卷前隐藏参考答案。

## 本地存储

| key | 内容 |
|---|---|
| `reviewlab.banks.v1` | 题库列表（含题目）。首次打开写入 1 个示例题库 |
| `reviewlab.progress.v1` | 练习进度：示例题库存每个题型的作答/标记/当前题，导入题库存每个题库的索引、选项、文本、标记 |

刷新、关浏览器、重开都保留；换浏览器或清站点数据会丢。目前没有导出/导入备份。

## 题库管理

导入题库（非示例）支持：

- **重命名**：题库卡片上的「重命名」，回车保存、Esc 取消
- **删除题库**：确认后连同题目与练习进度一起删除
- **编辑单题**：刷题页点题目右上角「✎ 编辑」，可改题干、增删选项、改答案与解析；保存后立即写入 `localStorage`，题型按答案与选项自动重算
- **删除单题**：编辑面板里的「删除本题」

示例题库（4 个）不可改，它们是内置样板。
