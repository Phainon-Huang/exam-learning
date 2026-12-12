# REVIEW LAB — AI 项目交接文档

> 请把本文件与同目录的 `index.html` 一起阅读。`index.html` 是当前可运行的网页原型；本文件定义项目目标、已有决策、视觉规则、功能边界和后续开发要求。

## A. 项目目标与定位
REVIEW LAB 是学生使用的日常复习、题库管理和知识巩固平台。重点是让学生更容易开始复习、定位薄弱知识点、反复练习并获得针对性解释。用户已明确表示“不做考试模拟”，不要自行重新加入模拟考试、倒计时交卷等功能。

## B. 项目演进背景
前期原型规划过以下能力：
- 基础网站框架、侧边导航、首页、题库、刷题、学习记录、创建题库、资料导入、学习链接、设置。
- 六类题型：单选、多选、判断、翻译、简答、Paraphrase。
- 答案解析、AI 批改的界面入口。
- V4 方向：错题本、收藏系统、考前突击。
- V5 方向：AI 学习助手，允许学生在具体题目/知识点旁点击按钮直接提问，并预留 DeepSeek API。
注意：前述是项目规划和原型设计历史，不代表这些能力已全部完成或已整合进当前 `index.html`。

## C. 当前可运行版本的范围
当前交付的 `index.html` 是“薄荷绿主题预览版”，用于在其他环境中复现最新配色与基础页面切换。它不是之前所有版本的完整合并版。
页面：
1. 首页：统计卡片、学习进度、错题和收藏入口、AI 助手入口。
2. 错题本：统计卡片、筛选工具栏占位、错题列表示例、关键词搜索。
3. 题库：一个题库卡片示例。
4. 刷题：单选题展示和选项选择。
5. 收藏：收藏内容列表示例。
6. AI 学习助手：知识点上下文、快捷问题、对话窗口演示。
7. 桌面侧边导航与手机底部导航。

## D. 视觉系统（必须遵守）
- 背景：薄荷绿、浅青灰、淡粉色的柔和渐变。
- 内容卡片：白色，大圆角，轻阴影。
- 主文字：深蓝灰；主按钮：深海军蓝。
- 状态颜色：蓝色代表学习中；绿色代表已掌握；柔和粉红代表错误/需关注。
- 图标简洁，不堆叠装饰。
- 留白充足，标题层级明确，避免密集后台管理风格。
- 响应式：桌面端侧边导航，手机端底部导航；表格窄屏应变成两列关键信息布局。
- 不要擅自更换成紫色主色。

## E. AI 学习助手的产品要求
- 助手应当成为全站可用的学习工具，不只存在于独立聊天页。
- 学生在题目或知识点旁点击“问问 AI”，自动带入当前上下文，不需要复制粘贴。
- 上下文应尽可能包括：学科、题库、题型、题目原文、学生答案、参考答案、解析、知识点。
- 支持解释概念、分析错误、解释答案、翻译、Paraphrase 修改建议、生成练习题、整理双语笔记。
- 保留多轮对话能力，提供加载、失败、重试和清空状态。
- 当前版本聊天仅为演示；接入后端前不要声称 DeepSeek 已经可用。

## F. DeepSeek API 安全要求
- 不允许在前端源码中硬编码 API Key。
- 使用后端代理，例如 `POST /api/ai/chat`。
- Key 通过服务器环境变量 `DEEPSEEK_API_KEY` 注入。
- 前端仅访问自有后端，不直接访问 DeepSeek 并暴露密钥。
- 后端需处理超时、限流、错误、输入长度限制和必要的日志脱敏。
- 明确向用户展示 AI 内容仅供学习参考，课程标准答案以教师/教材为准。

## G. 数据模型建议（后续开发时可调整，但需保持一致）
- `QuestionBank`: id, name, subject, description, createdAt, updatedAt
- `Question`: id, bankId, type, stem, options, correctAnswer, explanation, knowledgePoint, difficulty, tags
- `Attempt`: id, questionId, studentAnswer, isCorrect, feedback, attemptedAt
- `Mistake`: id, questionId, latestAttemptId, errorReason, status, reviewCount, nextReviewAt
- `Favorite`: id, questionId, createdAt
- `StudySession`: id, startedAt, duration, questionCount, correctCount
- `AIConversation`: id, contextType, contextId, messages, createdAt, updatedAt

## H. 建议 API（尚未实现）
- `POST /api/ai/chat`：向 AI 助手发送问题与上下文。
- `GET /api/question-banks` / `POST /api/question-banks`：题库列表与创建。
- `GET /api/questions?bankId=...` / `POST /api/questions`：题目读取与创建。
- `POST /api/attempts`：提交作答记录。
- `GET /api/mistakes`：错题列表。
- `POST /api/favorites` / `DELETE /api/favorites/:id`：收藏管理。
以上仅为接口建议，不能假定服务端已存在。

## I. 继续开发的优先级
1. 在当前薄荷绿视觉系统上，把静态演示内容改成数据驱动。
2. 完成题库和六种题型的基础数据结构与管理。
3. 完成答题记录、错题自动归档、错题复习和收藏。
4. 把 AI 助手改成全站通用的上下文侧边面板。
5. 实现安全的 DeepSeek 后端代理。
6. 最后再做 OCR 导入、批量编辑和更完整的学习统计。

## J. 给接手 AI 的明确指令
你是接手 REVIEW LAB 的产品设计与前端/全栈开发助手。先完整阅读本文件和 `index.html`，不要让用户重复项目背景。先说明你理解的当前状态，再提出一个小而明确的下一步；用户确认后再改代码。修改时：
- 保持薄荷绿主题和现有页面风格。
- 不做考试模拟。
- 不要删除六种题型的产品方向。
- 不要将演示数据说成真实数据。
- 不要把 API 预留说成 API 已接通。
- 每次交付完整可运行代码，并说明变更文件和运行方式。
