# 用 Vercel 部署（支持私有仓库，无需公开源码）

Vercel 免费版**支持从私有仓库部署**，不要求把代码公开 —— 这是它相比 GitHub Pages 的最大优势。

---

## 前置条件

1. 代码已经在 GitHub 上（**私有仓库即可**）
2. 一个 Vercel 账号（可用 GitHub 登录）

> 如果代码还没推上 GitHub，先完成推送（见 `用GitHub-Desktop推送.md`）。
> 仓库保持 **Private** 就好，不用改成 Public。

---

## 步骤

### 1. 注册 / 登录 Vercel

打开 https://vercel.com/signup

选 **Continue with GitHub**，授权后自动登录。

> 国内访问 vercel.com 通常正常，但 `*.vercel.app` 的站点在某些网络下可能较慢。
> 如果控制台打不开，可以试 `vercel.com/login` 或用手机热点。

### 2. 导入项目

登录后进入 Dashboard，点 **Add New… → Project**。

会列出你 GitHub 上的仓库。找到 `chem-solver`（或你起的名字），点 **Import**。

> 如果列表里没有该仓库，点 **Adjust GitHub App Permissions**，
> 在 GitHub 授权页里勾选这个仓库，保存后返回刷新。

### 3. 配置（关键：留空）

Vercel 会自动识别这是个静态站点，看到这样的界面：

| 字段 | 填什么 |
| --- | --- |
| Framework Preset | **Other**（自动识别） |
| Root Directory | `./`（默认，不动） |
| Build Command | **留空**（不要填！） |
| Output Directory | **留空**（不要填！） |
| Install Command | **留空** |

**为什么留空**：这个项目没有构建步骤，是纯静态文件。
填了 `npm run build` 之类反而会报错（因为没有 `package.json`）。

### 4. 部署

点 **Deploy**，等 20–60 秒。

成功后会出现：
```
🎉 Congratulations! Your project is now live.
https://chem-solver-xxxx.vercel.app
```

点 **Visit** 就能访问了。

---

## 部署后验证

打开网址，逐项确认：

- [ ] 页面正常显示，标题是「化学解析智能体」
- [ ] 输入题目 → 点「开始解析」→ 出现结果与「✓ 验真通过」
- [ ] 切到「三维动态视图」，3D 模型能旋转
- [ ] 切到「我的笔记」，元素周期表 118 个格子
- [ ] 点某个元素，能看到电子云和产物
- [ ] 「学习工具」里 53 条知识正常

如果某项异常，去 Vercel 项目的 **Deployments → 点最新一次 → Functions / Build Logs** 看日志。

---

## 关于 AI 功能

公网版**不内置 API Key**（这是有意的，避免泄露）。

用户打开「AI 接入」页，需要自己填：
- Base URL（如 `https://api.deepseek.com/v1`）
- API Key

填完保存在**用户自己的浏览器**里，不会上传到服务器。

> 页面加载时会请求 `/api/local-config.js`，Vercel 上返回 404，
> `onerror` 会兜底把 `window.HWLocalConfig.zhipu` 设为 `false`。
> 这是预期行为，控制台出现这一条 404 是正常的。

---

## 后续更新

改了代码后：

```bash
cd C:\Users\LENOVO\Desktop\部署包
git add -A
git commit -m "说明改了什么"
git push
```

Vercel 会**自动检测到推送并重新部署**，不需要手动操作。约 30 秒后网址内容更新。

---

## 自定义域名（可选）

Vercel 项目 → **Settings → Domains** → 输入你的域名 → 按提示在域名商处添加 DNS 记录。

免费版支持绑定自定义域名，自带 HTTPS 证书。

---

## 常见问题

**Q: 部署成功但页面空白**
A: 检查 `Output Directory` 是否被误填。必须是空，让 Vercel 用根目录。

**Q: 图片识别（OCR）报错**
A: `vercel.json` 已配置 `/vendor/ocr/` 的缓存头。若仍报错，
确认仓库里 `vendor/ocr/` 四个文件都提交了（`git ls-files vendor/` 可查）。

**Q: 国内访问慢**
A: `*.vercel.app` 域名在国内部分网络下不稳定。
可以在 Settings → Domains 绑定自己的域名，通常比默认域名快。

**Q: 想同时保留 GitHub Pages**
A: 可以。Vercel 和 Pages 互不影响，只是 Pages 需要仓库 Public。

---

## 本次部署涉及的文件

| 文件 | 作用 |
| --- | --- |
| `vercel.json` | 缓存策略 + 安全响应头 |
| `index.html` | 主页面 |
| `js/*.js` | 15 个功能模块 |
| `vendor/ocr/*` | 图片识别引擎（5.6 MB） |

`vercel.json` 内容说明：

- `/vendor/ocr/*` → 缓存 1 年（文件名带哈希特征，内容不变）
- `/js/*` → 缓存 1 小时并校验（改代码后能及时更新）
- 全站加 `X-Content-Type-Options: nosniff` 和 `Referrer-Policy`
