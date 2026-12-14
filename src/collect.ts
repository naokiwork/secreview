// Collects the source files to review from a directory.
import fs from "node:fs";
import path from "node:path";

export interface SourceFile {
  /** Path relative to the scan root, with forward slashes. */
  path: string;
  content: string;
}

const CODE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".rb", ".php", ".java", ".kt", ".go", ".rs",
  ".c", ".h", ".cpp", ".hpp", ".cs",
  ".html", ".vue", ".svelte", ".sql", ".sh",
  ".yml", ".yaml", ".json", ".toml", ".env", ".ini", ".conf",
]);

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "out", ".next", "coverage",
  "vendor", "__pycache__", ".venv", "venv", "reports",
]);

const SKIP_FILES = new Set(["package-lock.json", "yarn.lock", "pnpm-lock.yaml"]);

/** Files larger than this are skipped (usually generated or minified). */
const MAX_FILE_BYTES = 200_000;

export interface CollectResult {
  files: SourceFile[];
  skipped: { path: string; reason: string }[];
}

export function collectFiles(root: string): CollectResult {
  const files: SourceFile[] = [];
  const skipped: { path: string; reason: string }[] = [];
  const absRoot = path.resolve(root);

  if (fs.statSync(absRoot).isFile()) {
    return {
      files: [{ path: path.basename(absRoot), content: fs.readFileSync(absRoot, "utf8") }],
      skipped,
    };
  }

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(absRoot, abs).split(path.sep).join("/");
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const isEnvFile = entry.name.startsWith(".env");
      if (SKIP_FILES.has(entry.name)) continue;
      if (!CODE_EXTENSIONS.has(ext) && !isEnvFile && entry.name !== "Dockerfile") continue;
      const size = fs.statSync(abs).size;
      if (size > MAX_FILE_BYTES) {
        skipped.push({ path: rel, reason: `too large (${size} bytes)` });
        continue;
      }
      files.push({ path: rel, content: fs.readFileSync(abs, "utf8") });
    }
  };
  walk(absRoot);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, skipped };
}

/** Renders files with line numbers so Claude can cite exact lines. */
export function renderForPrompt(files: SourceFile[]): string {
  return files
    .map((f) => {
      const numbered = f.content
        .split("\n")
        .map((line, i) => `${String(i + 1).padStart(4, " ")} | ${line}`)
        .join("\n");
      return `<file path="${f.path}">\n${numbered}\n</file>`;
    })
    .join("\n\n");
}
