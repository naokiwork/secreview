#!/usr/bin/env node
// secreview: AI-assisted security code review with Claude.
import fs from "node:fs";
import path from "node:path";
import { Command, Option } from "commander";
import { collectFiles } from "./collect.js";
import { reviewCode, MODEL } from "./review.js";
import { countBySeverity, toMarkdown, toTerminal } from "./report.js";

const program = new Command();

program
  .name("secreview")
  .description("Review source code for security vulnerabilities with Claude")
  .argument("<path>", "file or folder to review")
  .option("-o, --out <dir>", "folder to write the reports to", "reports")
  .option("-l, --lang <language>", "language for the explanations", "Japanese")
  .addOption(
    new Option("-e, --effort <level>", "how hard Claude thinks")
      .choices(["low", "medium", "high", "xhigh", "max"])
      .default("high"),
  )
  .addOption(
    new Option("--fail-on <severity>", "exit with code 1 if a finding is at or above this severity (for CI)")
      .choices(["critical", "high", "medium", "low", "none"])
      .default("none"),
  )
  .option("--dry-run", "list the files that would be sent, without calling Claude")
  .action(async (target: string, opts) => {
    if (!fs.existsSync(target)) {
      console.error(`Not found: ${target}`);
      process.exit(2);
    }

    const { files, skipped } = collectFiles(target);
    const totalChars = files.reduce((n, f) => n + f.content.length, 0);
    console.log(`📂 ${files.length} file(s), ~${Math.round(totalChars / 4).toLocaleString()} tokens (rough estimate)`);
    for (const s of skipped) console.log(`   skipped ${s.path}: ${s.reason}`);

    if (files.length === 0) {
      console.error("No source files found.");
      process.exit(2);
    }

    if (opts.dryRun) {
      for (const f of files) console.log(`   ${f.path}`);
      console.log("\n(dry run: nothing was sent to Claude)");
      return;
    }

    console.log(`🔍 Reviewing with ${MODEL} (effort: ${opts.effort})...`);
    let result;
    try {
      result = await reviewCode(files, { language: opts.lang, effort: opts.effort });
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      process.exit(2);
    }

    console.log(toTerminal(result.review));

    const date = new Date().toISOString();
    const stamp = date.slice(0, 19).replace(/[:T]/g, "-");
    fs.mkdirSync(opts.out, { recursive: true });
    const base = path.join(opts.out, `secreview-${stamp}`);
    const targetName = path.basename(path.resolve(target));
    fs.writeFileSync(`${base}.md`, toMarkdown(result.review, { target: targetName, model: result.model, date }));
    fs.writeFileSync(`${base}.json`, JSON.stringify({ target: targetName, model: result.model, date, ...result.review }, null, 2));

    console.log(`\n📝 Report: ${base}.md`);
    console.log(`   Took ${(result.durationMs / 1000).toFixed(1)}s`);

    if (opts.failOn !== "none") {
      const order = ["critical", "high", "medium", "low"];
      const counts = countBySeverity(result.review.findings);
      const failing = order.slice(0, order.indexOf(opts.failOn) + 1).some((s) => counts[s as keyof typeof counts] > 0);
      if (failing) process.exit(1);
    }
  });

program.parseAsync();
