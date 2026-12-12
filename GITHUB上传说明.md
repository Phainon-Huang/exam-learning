# 上传到 GitHub 步骤

## 准备
1. 解压本压缩包，得到一个文件夹。
2. 打开 https://github.com/new 新建仓库，**不要**勾选 README / .gitignore / License。

## 上传
3. 进入新仓库，点 Add file → Upload files。
4. 把解压出来的所有文件（含 .gitignore、.env.example 这类点开头的）拖进去。
5. 底部 Commit changes。

## 开启网页
6. Settings → Pages → Source 选 "Deploy from a branch" → Branch 选 main、目录 /(root) → Save。
7. 约 1-2 分钟后访问 https://<用户名>.github.io/<仓库名>/
8. 页面会自动进入静态模式：可粘贴文字或上传 txt 拆题；图片识别、AI、账号同步不可用。

## 注意
- 不要上传 .env（含密钥），本包已排除。
- 不要上传 data/（含账号密码哈希），本包已排除。
- 要完整功能需另外部署 server.mjs 到 Render 等平台，见 README「部署」章节。
