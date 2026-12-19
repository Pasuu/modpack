# Modpack Hub 部署包

这个文件夹本身就是网站项目根目录，可作为新的 GitHub 仓库内容并连接到 Vercel。

## 上传到 GitHub

- 新建 GitHub 仓库后，把 github-deploy 文件夹里的内容上传到仓库根目录。
- 如果把整个 github-deploy 文件夹放进已有仓库，Vercel 的 Root Directory 需要设为 github-deploy。
- 不要上传 .env、真实密钥、node_modules 或 .vercel。.gitignore 已排除这些内容。

## Vercel 环境变量

在 Vercel 项目 Settings → Environment Variables 中配置：

- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_KEY：只放服务端环境变量，不要写入网页或提交到仓库。
- ADMIN_TOKEN_SECRET：填写长随机字符串。
- SUPABASE_STORAGE_BUCKET：可选，默认 modpacks。
- PUBLIC_SITE_URL：可选；设置自定义域名后填写完整网址，例如 https://example.com。

.env.example 只有示例占位值，不能直接用于部署。部署平台里填写的值需要与已经可用的 Supabase 项目相对应。

## 数据库更新

部署网站代码不会自动修改 Supabase 数据库。请先在 Supabase SQL Editor 中按需运行：

1. scripts/add-community-features.sql
2. scripts/add-submission-tracking-code.sql

SQL 只执行在 Supabase SQL Editor，不要粘贴到 Vercel 环境变量中。migrate.js 没放进这个部署包；它会把 client/modpacks.json 的旧数据插入数据库，已有数据库时贸然运行可能产生重复数据。

## 本地预览

在这个文件夹内运行 npm install 后运行 npm start，再打开 http://localhost:3000。
