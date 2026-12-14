# apple-update-checker

## 这是什么
定期抓 Apple 各平台（iOS / macOS / watchOS / tvOS / visionOS）的系统更新与安全公告，把增量变成可订阅的产物：
GitHub Issue + Telegram 推送、`UPDATE_STATUS.md`、`SECURITY_STATUS.md`、Atom `feed.xml`，同时把新版本上报给
update-hub，让所有订阅源汇到一个仪表盘。自用项目，当前在线上运行（GitHub Actions 名义每 6 小时执行一次并回写仓库，
实际有 5~7 小时漂移，见下方「关于 cron 时间」）。
入口文件：`src/cli/check-updates.ts`（由 `npm run check` 编译后执行；旧 `scripts/check-updates.js` 仅保留为迁移期 parity oracle）。

## 技术栈
Node.js 22 + CommonJS。运行时仍为零依赖，只用 Node 内置模块加 `fetch` / `curl` fallback；
TypeScript 迁移期间允许开发依赖 `typescript` 和 `@types/node`，源码编译后以普通 JS 运行。
**不是 Cloudflare Worker**：没有 `wrangler.toml`，没有任何 CF 绑定，全部逻辑跑在 GitHub Actions 上。
check、安全扫描与 RSS 主入口已切换到 `src/cli/check-updates.ts`、
`src/cli/security-scanner.ts`、`src/cli/generate-rss.ts`；daily digest 仍使用
`scripts/daily-digest.js`。`scripts/utils.js`、`scripts/check-updates.js`、
`scripts/security-scanner.js` 与 `scripts/generate-rss.js` 保留为迁移期 parity oracle。

## 常用命令
- 安装依赖：`npm ci`（仅安装 TypeScript 开发依赖；运行时仍无依赖）
- 构建：`npm run build`（= `tsc -p tsconfig.json`）
- 本地开发：`npm run check`（先编译，再执行 `dist/cli/check-updates.js`）。以下环境变量均为可选：
  `PLATFORMS` 过滤平台；`TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` 不配则跳过 Telegram；
  `UPDATE_HUB_URL` / `UPDATE_HUB_TOKEN` 不配则跳过上报；`REPO_URL` 影响生成产物里的链接
- 测试：`npm test`（先编译，再用 Node 内置 test runner 跑原有逻辑测试与 TypeScript 对照测试；当前 66 个用例）
- 部署：（无）——本项目没有部署动作，见下
- 其它真实脚本：`npm run security`、`npm run rss`（均先编译）、`npm run digest`（`daily-digest` 对应的工作流已手动禁用，见下）

## 改动流程（用户明确要求）
**每次改完代码，在 commit / push 之前先告诉用户 `README.md` 要不要更新、具体改哪几行、改成什么，
等用户确认后再提交。** README 里的部署方式、配置项、API 端点、可靠性行为都可能随改动过期。

同理，`AGENTS.md` 本身记录的环境事实（部署方式、凭据状态、已知坑）如果被改动影响，也要一并更新。

## 部署与 CI
没有部署环节，CI 就是运行本体，两个工作流：

**关于 cron 时间：别信名义值。** GitHub Actions 的 `schedule` 会延迟，官方文档说高负载时
「delayed or dropped entirely」。实测本仓库 2026-10-01 ~ 10-14 的 12 次调度运行，名义 UTC 02:00
的 cron 实际都落在 UTC 07:15~09:05，稳定偏晚 5~7 小时。所以判断"跑没跑"要看
`gh run list`，不要按 cron 名义时间推断；也别按"每天固定某点"去设计依赖。

- `.github/workflows/check-update.yml`（active）：`schedule: cron '0 18,0,6,12 * * *'`
  （名义每 6 小时）+ `workflow_dispatch`；
  `concurrency: check-apple-updates`；权限 `contents: write, issues: write`。安装依赖后依次跑 check → security → rss，
  检测到新版本（输出含 `NEW UPDATES DETECTED`）时用 `actions/github-script` 建 Issue（同名去重），
  最后把 `data/`、`UPDATE_STATUS.md`、`SECURITY_STATUS.md`、`feed.xml` 以
  `chore: update Apple system info [date]` 提交回 `main`。
- `.github/workflows/daily-digest.yml`（**已手动禁用 `disabled_manually`**，2026-09-25 后无运行）：
  `cron '0 12 * * *'` + `workflow_dispatch`，跑 `scripts/daily-digest.js` 拉 update-hub 的
  `/api/daily-digest` 再推 Telegram。禁用原因是与 update-hub 自己的 digest 重复推送
  （见下方坑列表那条「两条链路」）。要改回这里推，先在 GitHub 上重新启用。
仓库 Secret：`TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID`，可选 `UPDATE_HUB_URL`、`UPDATE_HUB_TOKEN`；
仓库 Variable：`PLATFORMS`。无 Cloudflare 凭据，无 `wrangler deploy`。

## 改这个项目时的坑
- **别当 Worker 改**：不存在 `wrangler.toml`、KV/D1 绑定或 `wrangler deploy` 这条路径。
- 主数据源 `https://gdmf.apple.com/v2/pmv` 必须保留 `curlFallback: true`——Node fetch 不信任 Apple CDN
  证书链，去掉 fallback 会直接抓不到数据。XProtect 检查**永远不可用**（需要 Apple Pallas 的
  `AssetAudience`），代码只记日志跳过，不是待修 bug。
- 安全扫描（`src/cli/security-scanner.ts`）靠正则解析 `https://support.apple.com/en-us/100100` 的 HTML 并逐个跟进公告页，
  Apple 一改版它会解析不出条目。已加护栏：零条目时**保留上一份公告文件**并打印
  `=== SECURITY SCAN DEGRADED ===`，`check-update.yml` 检测到该字样会写进 Step Summary 告警
  （故意不 exit 非零，避免整条工作流失败）。mesu plist 抓取在部分环境会撞 `ENOBUFS` 类缓冲溢出
  （设计上非致命，返回 `null`），而且只有 iOS/watchOS/tvOS 有 mesu 源，macOS 与 visionOS 没有。
- 工作流结尾会 `git push` 回 `main`，分支保护开启会让这一步失败；本地跑 `npm run check` 同样会改写
  `data/` 与状态文件。
- Telegram 推送有两条链路：这里的 `daily-digest.yml` 与 update-hub 自己的 cron digest。update-hub 的
  `wrangler.toml` 注释写明二选一，改动前先确认哪条在生效。
- 上游依赖 update-hub 的 `POST /api/projects/ios-update-check/updates`（项目名 `ios-update-check`）与
  `GET /api/daily-digest`；改 update-hub 的接口契约会打断这里（404 时自动注册项目再重试一次，
  这个语义别乱改）。

<!-- github-delivery-workflow:start -->
## GitHub Delivery Workflow

This managed section applies to all non-trivial code changes. Pure typos, formatting, or one-line documentation fixes may skip the Issue but still require a PR. When unsure, treat the change as non-trivial.

1. Search for an existing Issue before development; create one when none exists.
2. Never push directly to the default branch. Create a branch named `<type>/<issue-number>-<short-slug>`.
3. Open a Draft PR after the first meaningful commit.
4. Link the PR to its Issue with `Closes #<issue-number>` and include a summary, verification, and risk/rollback.
5. Record material decisions, test results, and blockers in the PR description or comments, not only in chat.
6. Before completion, run relevant tests, review the complete diff, update the PR description, and handle every review comment.
7. Do not merge without explicit user confirmation.
8. Do not report completion without the Issue and PR links.

### Issue minimum

- Background or problem
- Goal
- In scope
- Out of scope
- Acceptance criteria
- Risk

### PR minimum

- `Closes #<issue-number>`
- Change summary
- Verification performed
- Risk and rollback

### Code Review Rules

- Prioritize correctness, edge cases, error handling, data consistency, and regression risk.
- Report only issues that can cause incorrect behavior, security exposure, data loss, or interface breakage.
- New behavior must have tests that verify real behavior, not only mock calls.
- Leave formatting and mechanical checks to CI.
- Do not treat personal preference as a blocking issue.
- Call out breaking changes explicitly.
- Before merge: CI passes, all review threads are resolved, and the PR description matches the final diff.
<!-- github-delivery-workflow:end -->

<!-- apple-update-checker:github-delivery-supplement:start -->
### 本仓库合并门禁补充：无 PR CI 时怎么办

本仓库现有工作流只在 `schedule` 和 `workflow_dispatch` 触发，没有 `pull_request` 检查。因此 managed block 中的“CI passes”按以下规则执行：

1. PR 若配置了检查，必须通过。
2. PR 若没有配置检查，必须在本地运行并记录相关验证，至少包括 `npm test`。
3. 只有本地验证通过、review threads 全部解决，且用户明确确认后，才可合并。
4. 不得把“本地验证通过”描述成“GitHub CI 通过”。
<!-- apple-update-checker:github-delivery-supplement:end -->
