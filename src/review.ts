// Sends the code to Claude (through Claude Code's non-interactive mode, `claude -p`)
// and gets back structured security findings. Runs on your Claude subscription:
// no API key or API credits needed.
import { spawn } from "node:child_process";
import os from "node:os";
import { z } from "zod";
import { renderForPrompt, type SourceFile } from "./collect.js";

export const MODEL = "claude-opus-5-5";

export const Severity = z.enum(["critical", "high", "medium", "low", "info"]);
export type Severity = z.infer<typeof Severity>;

export const FindingSchema = z.object({
  title: z.string().describe("Short name of the issue, e.g. 'SQL injection in login query'"),
  severity: Severity,
  confidence: z.enum(["high", "medium", "low"]),
  cwe: z.string().describe("CWE id, e.g. 'CWE-89'"),
  owasp: z.string().describe("OWASP Top 10 2021 category, e.g. 'A03:2021 Injection'"),
  file: z.string(),
  line_start: z.number().int(),
  line_end: z.number().int(),
  description: z.string().describe("What is wrong and why it is dangerous"),
  attack_scenario: z.string().describe("How an attacker could abuse it, in 1-3 sentences"),
  fix: z.string().describe("Concrete fix, with a short corrected code snippet when helpful"),
});
export type Finding = z.infer<typeof FindingSchema>;

export const ReviewSchema = z.object({
  summary: z.string().describe("2-4 sentence overall assessment of the code's security"),
  findings: z.array(FindingSchema),
});
export type Review = z.infer<typeof ReviewSchema>;

const SYSTEM_PROMPT = `You are a senior application security engineer doing a defensive code review.
The developer who owns this code asked for the review so they can fix the problems before shipping.

Find real, exploitable security weaknesses: injection (SQL, command, template), XSS, broken authentication
or session handling, broken access control / IDOR, hardcoded secrets, weak cryptography or hashing,
insecure deserialization, SSRF, path traversal, open redirects, CSRF, missing input validation,
sensitive data in logs, insecure defaults and configuration, and vulnerable patterns in dependencies files.

Rules:
- Report only issues you can point to in the given code, with the exact file and line numbers shown in the left margin.
- Prefer precision over volume: do not report style issues or purely theoretical concerns. If you are unsure, lower the confidence instead of inventing details.
- Severity reflects realistic impact for a typical web app (critical = remote takeover or mass data leak without auth).
- Write the summary, title, description, attack_scenario and fix in {LANG}. Keep CWE and OWASP ids in English.
- If you find nothing, return an empty findings list and say so in the summary.`;

export interface ReviewOptions {
  language: string; // language for the explanations, e.g. "Japanese"
  effort: "low" | "medium" | "high" | "xhigh" | "max";
}

export interface ReviewResult {
  review: Review;
  model: string;
  durationMs: number;
}

/** Runs `claude -p` with the prompt on stdin and returns its JSON result object. */
function runClaude(args: string[], input: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    // Run from the temp folder so the review isn't influenced by any CLAUDE.md in the scanned project.
    const child = spawn("claude", args, { cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) =>
      reject(
        (err as NodeJS.ErrnoException).code === "ENOENT"
          ? new Error("Claude Code (`claude`) was not found. Install it and sign in first.")
          : err,
      ),
    );
    child.on("close", (code) => {
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`claude exited with code ${code}.\n${stderr || stdout}`.trim()));
      }
    });
    child.stdin.end(input);
  });
}

export async function reviewCode(files: SourceFile[], opts: ReviewOptions): Promise<ReviewResult> {
  // Claude Code's validator doesn't know the draft-2020-12 meta-schema URL, so drop "$schema".
  const { $schema: _unused, ...schema } = z.toJSONSchema(ReviewSchema);
  const prompt = `Review the following ${files.length} file(s) for security vulnerabilities.\n\n${renderForPrompt(files)}`;

  const result = await runClaude(
    [
      "-p",
      "--model", MODEL,
      "--effort", opts.effort,
      "--output-format", "json",
      "--json-schema", JSON.stringify(schema),
      "--system-prompt", SYSTEM_PROMPT.replace("{LANG}", opts.language),
      "--tools", "", // the code is in the prompt; Claude needs no tools
      "--no-session-persistence",
    ],
    prompt,
  );

  if (result.is_error) {
    throw new Error(`Claude Code returned an error: ${String(result.result ?? result.subtype)}`);
  }
  // Validate again on our side so a bad response can't produce a broken report.
  const parsed = ReviewSchema.safeParse(result.structured_output);
  if (!parsed.success) {
    throw new Error(`Claude's answer did not match the review format:\n${parsed.error.message}`);
  }
  return { review: parsed.data, model: MODEL, durationMs: Number(result.duration_ms ?? 0) };
}
