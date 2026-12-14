# secreview 🔍

**AI-assisted security code review CLI, powered by Claude.**
Point it at a folder; it finds vulnerabilities, maps each one to **CWE** and **OWASP Top 10**,
explains how it could be attacked, and suggests a fix.

Claudeを使ったセキュリティコードレビューツールです。脆弱性を見つけて、CWE / OWASP Top 10 に分類し、
攻撃シナリオと修正方法を日本語（または英語）でレポートにします。

## Example (real run)

```
$ node dist/cli.js samples/vulnerable-app
📂 1 file(s), ~423 tokens (rough estimate)
🔍 Reviewing with claude-opus-5-5 (effort: high)...

🟥 critical: 3   🟧 high: 3   🟨 medium: 4   🟦 low: 1   ⬜ info: 0

🟥 [CRITICAL] ログイン処理のSQLインジェクション
   server.js:21-22  (CWE-89, confidence: high)
🟥 [CRITICAL] 推測可能・改ざん可能なセッションCookie
   server.js:24  (CWE-565, confidence: high)
🟥 [CRITICAL] /ping のOSコマンドインジェクション
   server.js:48  (CWE-78, confidence: high)
🟧 [HIGH] MD5によるパスワードハッシュ
   server.js:20  (CWE-916, confidence: high)
🟧 [HIGH] ユーザープロフィールAPIのIDOR／認証欠如
   server.js:40-43  (CWE-639, confidence: high)
🟧 [HIGH] /files のパストラバーサル
   server.js:53-54  (CWE-22, confidence: high)
🟨 [MEDIUM] ハードコードされた秘密情報
   server.js:14-15  (CWE-798, confidence: high)
🟨 [MEDIUM] ログイン後のオープンリダイレクト
   server.js:25  (CWE-601, confidence: high)
🟨 [MEDIUM] 平文パスワードのログ出力
   server.js:27  (CWE-532, confidence: high)
🟨 [MEDIUM] /search の反射型XSS
   server.js:36  (CWE-79, confidence: high)
🟦 [LOW] CSRF対策の欠如
   server.js:18-25  (CWE-352, confidence: medium)

📝 Report: reports/secreview-2026-12-14-12-55-53.md
   Took 28.7s
```

Full reports with attack scenarios and fixes: [`examples/`](examples/)

## Features

- Scans a file or a whole folder (skips `node_modules`, build output, lock files, huge files)
- Structured findings: severity, confidence, CWE, OWASP category, exact file and line
- Attack scenario and concrete fix for each finding
- Markdown report for humans + JSON for tools
- `--fail-on high` for CI: exit code 1 when serious issues are found
- `--dry-run` to see what would be sent, without calling Claude

## Setup

Runs on your **Claude subscription through Claude Code**: no API key or API credits needed.

1. Install [Claude Code](https://claude.com/claude-code) and sign in (`claude` once, then `/login`).
2. Build:

```bash
npm install
npm run build
```

## Usage

```bash
node dist/cli.js <path> [options]

  -o, --out <dir>        report folder (default: reports)
  -l, --lang <language>  language for explanations (default: Japanese)
  -e, --effort <level>   low | medium | high | xhigh | max (default: high)
  --fail-on <severity>   critical | high | medium | low | none (default: none)
  --dry-run              list files only
```

## How it works

1. `collect.ts` picks source files: in a git repo, only files git considers part of the project (respects `.gitignore`).
2. Each file is sent with line numbers, so Claude can cite exact lines.
3. `review.ts` runs Claude Code in non-interactive mode (`claude -p`) with:
   - a security-reviewer system prompt,
   - **`--json-schema`** generated from a Zod schema, so Claude must answer in a fixed JSON shape,
   - no tools (`--tools ""`): Claude only reads the code it is given, it cannot run or change anything.
   The answer is validated again with Zod before it is used.
4. `report.ts` sorts by severity and writes Markdown + JSON.

## Measuring accuracy

`samples/vulnerable-app/` is a small, **intentionally vulnerable** app with 11 planted bugs.
`EXPECTED.md` is the answer key.

| Run | Date | Found (of 11) | False positives | Extra valid findings |
|---|---|---|---|---|
| opus-5-5, effort=high (run 1) | 2026-12-14 | **11** | 0 | CSRF (listed in EXPECTED.md as a bonus) |
| opus-5-5, effort=high (run 2) | 2026-12-14 | **11** | 0 | CSRF |

Notes:
- The two hardcoded secrets (#1, #2) came back as one finding covering lines 14-15.
- **Detection was stable, severity was not:** both runs found the same 11 issues, but two severities changed
  between runs (reflected XSS high → medium, hardcoded secrets high → medium). AI severity is a hint, not a score.
- **Caveat:** the sample says "INTENTIONALLY VULNERABLE" in a comment, which makes it easy.
  The next test should use code without hints, and real code (my own apps).

## Real-world test: my own app

I ran secreview on [training_app](https://github.com/naokiwork/training_app), a Next.js fitness app I built
(48 files, ~35k tokens, 37.7 s). Then I checked every finding by hand in the code.

| # | Finding | Severity | Location | Checked by hand |
|---|---|---|---|---|
| 1 | Missing Content-Security-Policy and clickjacking protection (no `frame-ancestors` / `X-Frame-Options`) | low | `next.config.ts:4-19` | ✅ real |
| 2 | Backup import only checks the top-level shape; the records themselves are restored without validation | low | `storage/indexeddb.ts:34-62` | ✅ real |
| 3 | Rate-limit key trusts the spoofable `X-Forwarded-For` header | low | `lib/rate-limit.ts:25-31` | ✅ real, but the function is never called (dead code) |
| 4 | CI uses tag refs (`@v4`) for actions and has no `permissions:` block for `GITHUB_TOKEN` | info | `.github/workflows/ci.yml:8-17` | ✅ real |

**4 of 4 findings were accurate, 0 false positives.** It also correctly concluded that the app has no
server API, no auth and no `dangerouslySetInnerHTML`, so there is no remote attack surface such as SQLi or XSS
(I confirmed with `grep`). This is a more useful result than the sample app: a real app that is mostly safe,
where the tool reports small hardening issues instead of inventing serious ones.

**Fixed:** all four are fixed in [naokiwork/training_app#50](https://github.com/naokiwork/training_app/pull/50)
(CSP + `frame-ancestors`, record-level backup validation, dead code removed, CI least privilege),
and tested in the browser, including importing a tampered backup that is now rejected.

**Re-scan after the fix** ([report](examples/training_app-after-fix-report.md)): the original findings 1, 3 and 4 are gone.
The re-scan reported 3 low findings, and I checked each by hand. All three are real:

- My backup validation is **only partly done**: it checks types, but not value ranges, the date format or the
  contents of `meta`. The scan also found a bug that predates my change: import never clears
  `courseEnrollments` / `courseProgresses`, so old course data survives an import.
- `'unsafe-inline'` is still in `script-src` (I left it on purpose and noted it in the PR as a follow-up: removing it
  needs nonce-based CSP).
- The free-plan 30-day limit is only enforced in the browser (expected for a local-first app; noted as a design limit).

Lesson: running the tool again after fixing is worth it. It caught gaps in my own fix.

**Round 3** ([naokiwork/training_app#52](https://github.com/naokiwork/training_app/pull/52)): I finished the backup validation
(ranges shared with the log forms, real dates, unique ids, references, known `meta` keys, course data).
Re-scanning that PR found **a bug in my new code**: `meta` validators were looked up on a plain object, so a key
like `"constructor"` found an inherited function that accepted any value (prototype-key bypass, CWE-1321).
I reproduced it, fixed it with a `Map`, and confirmed in the browser that `constructor`, `toString`,
`hasOwnProperty` and `__proto__` are now rejected.
Final scan ([report](examples/training_app-final-report.md)): only the known `'unsafe-inline'` item is left.

### A false positive, and the fix in secreview

One re-scan reported a "hardcoded secret" in `.open-next/`, the Cloudflare build output from my local test build.
That folder is in `.gitignore` and not part of the repo, so these were **false positives caused by secreview**,
which scanned every file on disk. secreview now asks git which files belong to the project
(`git ls-files --cached --others --exclude-standard`), so ignored build output is skipped.
Outside a git repo it skips common build folders (`.open-next`, `.vercel`, `.wrangler`, ...).

## Roadmap

- [x] Test on my own apps
- [x] Fix the training_app findings: [naokiwork/training_app#50](https://github.com/naokiwork/training_app/pull/50)
- [x] Finish the backup validation: [naokiwork/training_app#52](https://github.com/naokiwork/training_app/pull/52)
- [ ] Test on vulnerable code without hint comments
- [ ] Automatic scoring against `EXPECTED.md`
- [ ] Compare with Semgrep (rule-based) results
- [ ] Split large repos into chunks
- [ ] GitHub Action that comments on pull requests (needs an API key instead of Claude Code login)

## Disclaimer

For reviewing **your own code** or code you are authorized to test.
AI findings can be wrong: verify every finding before acting on it.
The sample app is vulnerable on purpose; never deploy it.
