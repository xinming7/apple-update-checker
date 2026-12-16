# apple-update-checker

## 先看哪里
- 代码与测试是行为契约的单一事实源：`src/`、`scripts/repo-lint.js`、`test/invariants.test.js`。提交前先跑 `npm run lint && npm test`。
- GitHub Actions 的真实状态不在 git 里；涉及 workflow 或通知链路时先跑 `npm run verify:remote`。
- 命令、依赖和编译设置以 `package.json`、`tsconfig.json` 与 `.github/workflows/` 为准，不要在本文件重复。

## 用户明确要求的门禁
**每次改完代码，在 commit / push 之前先告诉用户 `README.md` 要不要更新、具体改哪几行、改成什么，等用户确认后再提交。** 这是用户流程要求，无法由仓库测试代替；PR 模板中的 `README impact` 只记录结果。

## 仅剩的非本地事实
- GitHub Actions 的 `schedule` 可能延迟或丢弃；判断是否运行看 `gh run list`，不要按 cron 名义时间推断。
- `daily-digest.yml` 与 update-hub 自带 digest 二选一；线上启停状态用 `npm run verify:remote` 核验，不要根据 YAML 文件猜测。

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
- Codex review status (requested / completed / user-waived / unavailable)
- Check status (CI check names and results, or local commands and results)
- Whether all review threads are resolved

### Code Review Rules

- Prioritize correctness, edge cases, error handling, data consistency, and regression risk.
- Report only issues that can cause incorrect behavior, security exposure, data loss, or interface breakage.
- New behavior must have tests that verify real behavior, not only mock calls.
- Leave formatting and mechanical checks to CI.
- Do not treat personal preference as a blocking issue.
- Call out breaking changes explicitly.

### Merge gate

- When GitHub-native Codex Review is available, actually request it and wait for completion; a local self-review, Copilot review, or PR comment does not substitute for it.
- After changing code in response to review, request a fresh review by default; skip it only when the user explicitly waives it for this change and record the waiver in the PR.
- If PR checks are configured, they must pass on the current head.
- If no PR checks are configured, run and record documented local verification, including the repository's existing test command when one exists.
- State clearly that GitHub CI was not run; never describe local verification as GitHub CI passing.
- All review threads must be resolved and the PR description must match the final diff.
- The merge confirmation must explicitly record whether the head branch will be deleted or kept.
<!-- github-delivery-workflow:end -->
