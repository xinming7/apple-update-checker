# Apple Update Checker

通过 GitHub Actions 定时检查苹果系统更新（iOS、macOS、watchOS、tvOS、visionOS），结果自动保存到仓库，有新版本时自动创建 Issue 和 Telegram 通知。

## 功能特性

### 🔔 通知与订阅
- 每 6 小时自动检查更新（Node.js 22）。调度名义上为 UTC 18/00/06/12，但 GitHub Actions 的
  `schedule` 实际会延迟数小时（实测偏晚 5~7 小时），不保证准时
- 检测到新版本自动创建 GitHub Issue 通知
- 通知优先走 Apprise API 网关（`APPRISE_URL` + `APPRISE_KEY`，424/5xx 按 5s、15s 退避重试，404 不重试）
- 未配置网关或投递失败时回退直连 Telegram Bot（HTML 安全截断，3 次重试）
- **RSS Feed** 输出（Atom 格式），可用任意 RSS 阅读器订阅
- 每日汇总推送由 Update Hub 负责（本仓库的 `daily-digest.yml` 已禁用，避免两条链路重复推送）
- Beta 版本变更检测（仅在 Beta 版本升级时通知，避免重复）

### 📱 平台支持
- iOS、macOS、watchOS、tvOS、visionOS 五大平台
- 支持平台过滤，只关注你关心的平台（`PLATFORMS` 环境变量）
- 过滤时自动保留其余平台历史数据，避免误报

### 🔒 安全特性
- **CVE 安全漏洞追踪**，自动抓取 Apple Security Updates 页面
- **release notes 摘要**，显示每次更新修复的安全问题
- **安全更新 vs 功能更新分类**（大版本/小版本/安全响应 RSR）

### 📊 分析功能
- **更新间隔统计**，显示各平台平均更新频率
- **固件下载链接**（Apple 官方 OTA，仅 iOS/watchOS/tvOS 有）
- 请求超时 30s + 失败自动重试（3 次，指数退避）
- **curl fallback**：Apple CDN 证书链不被 Node.js fetch 信任，自动降级到 curl（系统证书库）

## 数据源架构

| 数据源 | 类型 | 用途 | 覆盖平台 |
|--------|------|------|----------|
| `gdmf.apple.com/v2/pmv` | JSON（主源） | 版本 / Build / PostingDate / RSR 标记 | 全 5 平台 |
| `mesu.apple.com` OTA feed | XML plist（辅助） | 补充固件下载链接与大小 | iOS / watchOS / tvOS |
| Apple Developer Docs | JSON（Beta） | Beta 版本检测 | 全 5 平台 |

- gdmf/pmv 通过 `PublicAssetSets` 和 `PublicBackgroundSecurityImprovements` 分别提供正式版本和 RSR
- mesu feed 的 `OSVersion` 带 `9.9.` 打码前缀（如 `9.9.27.0` 实为 `27.0`），脚本自动归一化
- macOS / visionOS 无公开 mesu XML feed，固件链接正确留空
- 所有 Apple CDN 请求使用 `curlFallback`：Node.js fetch/undici 无法信任 Apple CDN 证书链，自动降级到 curl（使用系统证书库）

### 更新类型分类

| 标记 | 类型 | 判断规则 |
|------|------|----------|
| 🔴 | 安全响应 (RSR) | 标题含 `Rapid Security Response`、`ProductVersionExtra` 或版本形如 `(a)` / `(b)` |
| 🟢 | 大版本更新 | 纯主版本 `x` 或 `x.0` |
| 🔵 | 小版本更新 | `x.y` / `x.y.z` |
| 🛡️ | XProtect 更新 | macOS 安全签名（当前暂不可用，见下方说明） |
| 🧪 | Beta 版本 | 从 Apple Developer Docs 提取（见下方说明） |

### Beta 版本检测

通过 Apple Developer Docs 的 release-notes JSON 端点检测各平台最新 Beta 版本。每个平台的页面标题包含版本信息（如 `iOS & iPadOS 27.2 Beta 2 Release Notes`），脚本自动提取并展示在 Telegram 通知的对应平台 Tag 下。

变更检测：与上次检查的 `betaUpdates` 对比，仅在 Beta 版本升级（如 Beta 2 → Beta 3）时发送通知，避免每天重复通知同一批 Beta。

覆盖平台：iOS、macOS、watchOS、tvOS、visionOS。

### XProtect 说明

gdmf/pmv 不含 XProtect 数据，需接入 Pallas（`gdmf/v2/assets` + `XProtectPlistConfigData` 的 AssetAudience）。当前检测会自动跳过并保留旧记录。

## 更新状态

- [UPDATE_STATUS.md](./UPDATE_STATUS.md) — 系统更新状态
- [SECURITY_STATUS.md](./SECURITY_STATUS.md) — 安全公告追踪
- [feed.xml](./feed.xml) — RSS Feed

## 配置

### 通知 Secrets（二选一，Apprise 优先）

在 GitHub 仓库 → Settings → Secrets and variables → Actions 中添加：

| Secret | 用途 |
|--------|------|
| `APPRISE_URL` | Apprise 网关地址，如 `https://apprise.example.com`；Actions Runner 访问不到 `127.0.0.1`，需公网可 HTTPS 入口 |
| `APPRISE_KEY` | 网关配置 key，缺省 `tg` |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot Token（未配置 Apprise 或投递失败时回退直连） |
| `TELEGRAM_CHAT_ID` | Telegram Chat ID（同上） |

### 可选 Secrets

| Secret | 用途 |
|--------|------|
| `UPDATE_HUB_URL` | Update Hub 仪表盘地址（上报时分批 3 个/批，避免限流） |
| `UPDATE_HUB_TOKEN` | Update Hub 访问 Token |

### 可选 Variables

| Variable | 用途 | 示例 |
|----------|------|------|
| `PLATFORMS` | 只检查指定平台（逗号分隔） | `ios,macos` |

## 本地测试

```bash
# 首次本地运行 / CI 安装开发依赖
npm ci

# 类型检查 + 仓库契约 lint
npm run lint

# 行为测试与不变量测试（内部会先编译）
npm test

# 编译 TypeScript 源码到 dist/
npm run build

# 检查所有平台
npm run check

# 只检查 iOS 和 macOS
PLATFORMS="ios,macos" npm run check

# 指定仓库地址（用于生成链接）
REPO_URL="https://github.com/你的用户名/apple-update-checker" npm run check

# 通过 Apprise 网关发通知（优先）
APPRISE_URL="http://127.0.0.1:8000" APPRISE_KEY="tg" npm run check

# 未配置 Apprise 时回退直连 Telegram
TELEGRAM_BOT_TOKEN="token" TELEGRAM_CHAT_ID="chat_id" npm run check

# 扫描安全公告
npm run security

# 生成 RSS Feed
npm run rss

# 手动发送每日汇总（对应 workflow 仍禁用）
npm run digest
```

> GitHub Actions 环境中 `REPO_URL` 自动从 `github.repository` 注入，本地运行需手动设置。

## 开发检查

- `npm run lint`：TypeScript 类型检查 + 仓库契约 lint
- `npm test`：行为测试与不变量测试
- `npm run verify:remote`：通过 `gh` 核验 GitHub 上 workflow 的真实启停状态
- `npm run prove:context`：在临时副本注入 19 个违规变异，确认机器约束会拒绝

## 手动触发

在 GitHub 仓库 → Actions → "Check Apple Updates" → "Run workflow"

## 项目结构

```
apple-update-checker/
├── src/
│   ├── cli/
│   │   ├── check-updates.ts       # 系统更新检查入口
│   │   ├── security-scanner.ts    # 安全公告扫描入口
│   │   ├── generate-rss.ts        # Atom Feed 生成入口
│   │   └── daily-digest.ts        # 每日汇总入口（workflow 仍禁用）
│   ├── sources/
│   │   ├── pmv.ts
│   │   ├── mesu.ts
│   │   ├── beta.ts
│   │   ├── xprotect.ts
│   │   └── apple-security.ts
│   ├── contracts/
│   │   └── output-markers.ts
│   ├── services/
│   │   ├── change-detector.ts
│   │   ├── history.ts
│   │   ├── apprise.ts
│   │   ├── notifier.ts
│   │   ├── platform-state.ts
│   │   ├── update-hub.ts
│   │   ├── security-scan.ts
│   │   └── daily-digest.ts
│   ├── renderers/
│   │   ├── update-status.ts
│   │   ├── security-status.ts
│   │   └── atom.ts
│   ├── utils/
│   └── types.ts
├── scripts/
│   ├── repo-lint.js
│   ├── verify-remote-state.js
│   └── prove-context-contracts.js
├── test/                    # Node 内置 test runner 行为与不变量测试
├── tsconfig.json            # TypeScript 编译配置
├── package-lock.json        # TypeScript 开发依赖锁定文件
├── .github/
│   └── workflows/
│       ├── check-update.yml  # 主定时任务（更新检查 + 安全扫描 + RSS）
│       ├── pr-ci.yml         # PR / main 的 lint 与测试
│       └── daily-digest.yml  # 每日汇总推送（Apprise 优先，回退 Telegram）
├── data/
│   ├── updates.json          # 更新数据（自动生成）
│   ├── security.json         # 安全数据（自动生成）
│   └── xprotect.json         # XProtect 记录（自动生成）
├── UPDATE_STATUS.md          # 更新状态（自动生成）
├── SECURITY_STATUS.md        # 安全追踪（自动生成）
├── feed.xml                  # RSS Feed（自动生成）
└── README.md
```

### 数据文件说明

| 文件 | 说明 |
|------|------|
| `data/updates.json` | 系统更新数据（含更新类型、固件链接、间隔统计、firstSeen、betaUpdates） |
| `data/security.json` | 安全公告数据（CVE 列表、release notes 摘要） |
| `data/xprotect.json` | XProtect 版本记录（当前不可用时保留旧记录） |

## 已知限制

1. **XProtect 检测暂不可用** — gdmf/pmv 不含 XProtect 数据，需接入 Pallas AssetAudience
2. **固件链接覆盖不全** — macOS / visionOS 无公开 mesu feed，Apple TV 4K（型号 A1842 等）不在 mesu feed 中
3. **安全公告扫描依赖 HTML 正则** — Apple 改版会失效，建议后续换官方结构化数据
4. **mesu feed ENOBUFS** — 部分环境下 mesu XML feed 的 curl 请求可能因缓冲区溢出失败（不影响主流程，主版本/Build 数据来自 gdmf/pmv）

## License

MIT
