# 用 GitHub Desktop 推送（方案 D）

仓库已经初始化好，只差推送。当前网络连不上 GitHub（所有域名都返回 000），
**换一个能访问 GitHub 的网络**（手机热点最有效）后再执行下面的步骤。

---

## 前提检查

仓库位置：`C:\Users\LENOVO\Desktop\部署包`

已有 2 个提交：
```
393dda7 chore: 忽略所有本地批处理脚本
eb8858e 化学解析智能体：离线化学题目解析与可视化
```

分支 `main`，26 个文件，工作区干净，**无密钥泄露**。

---

## 步骤

### 1. 打开 GitHub Desktop 并登录

开始菜单搜索 `GitHub Desktop` 打开。

如果是首次使用，会提示 **Sign in to GitHub.com**：
- 点 `Sign in` → 浏览器弹出授权页 → 点 `Authorize desktop` → 自动跳回
- 若浏览器也打不开 GitHub，说明网络还没好，先解决网络

> 你机器上有一条残留凭据 `GitHub - https://api.github.com/yuy0yu`，
> 但 GitHub Desktop 的登录状态文件 `accounts.json` 不存在，所以仍需重新登录。

### 2. 添加本地仓库

菜单 **File → Add local repository…**

路径填：
```
C:\Users\LENOVO\Desktop\部署包
```

点 `Add repository`。

> 如果提示 "This directory does not appear to be a Git repository"，
> 说明路径选错，确认是 `部署包` 这一层（里面有 `.git` 文件夹）。

### 3. 发布到 GitHub

添加成功后，界面上方会出现 **Publish repository** 按钮，点击它：

| 字段 | 填写 |
| --- | --- |
| Name | `chem-solver`（或你喜欢的名字） |
| Description | 化学解析智能体 · 离线化学题目解析与可视化 |
| Keep this code private | 按需勾选（**Pages 需要 Public，除非你是 Pro 账号**） |

点 **Publish repository**，等进度条走完。

### 4. 开启 GitHub Pages

推送成功后，浏览器打开：
```
https://github.com/yuy0yu/chem-solver
```

进入 **Settings → Pages**：

- **Source**：`Deploy from a branch`
- **Branch**：`main`，目录选 `/ (root)`
- 点 **Save**

等 1–2 分钟（首次部署较慢），访问：
```
https://yuy0yu.github.io/chem-solver/
```

---

## 如果 GitHub Desktop 也连不上

说明网络对 GitHub 全域封锁，需要：

1. **手机热点**（最有效，能绕过校园网/公司网的限制）
2. 或者用代理软件，并在 GitHub Desktop 里配置：
   `File → Options → Git → 勾选 "Use a proxy"` 填入代理地址

---

## 备选：Gitee（国内网络友好）

如果 GitHub 实在不通，可以改推 Gitee：

1. 在 https://gitee.com 注册并新建仓库 `chem-solver`（不要初始化 README）
2. 在 `部署包` 目录打开终端，执行：

```bash
git remote add origin https://gitee.com/你的用户名/chem-solver.git
git push -u origin main
```

3. Gitee Pages：仓库 → 服务 → Gitee Pages → 部署（需实名认证）

---

## 推送后想更新内容

改了代码后，在 `部署包` 目录：

```bash
git add -A
git commit -m "说明这次改了什么"
git push
```

或者在 GitHub Desktop 里：左下角填 Summary → `Commit to main` → 右上角 `Push origin`。

---

## 注意事项

- **不要把 `api-key.local.json` 加进来**。`.gitignore` 已经拦住它，
  但如果你手动往目录里放了新密钥文件，记得先确认 `git status` 里没有它。
- `vendor/ocr/` 有 5.6MB 二进制文件，第一次推送会稍慢，属正常。
- 部署后 AI 功能需要用户自己填 API Key（公网版没有内置密钥，这是有意为之）。
