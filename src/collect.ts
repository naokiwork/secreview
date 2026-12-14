// Collects the source files to review from a directory.
import { execFileSync } from "node:child_process";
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
  // Build output of common deploy tools (used when the folder is not a git repo).
  ".open-next", ".vercel", ".wrangler", ".svelte-kit", ".nuxt", ".output",
]);

const SKIP_FILES = new Set(["package-lock.json", "yarn.lock", "pnpm-lock.yaml"]);

/** Files larger than this are skipped (usually generated or minified). */
const MAX_FILE_BYTES = 200_000;

/**
 * Files git considers part of the project under `dir` (tracked + untracked, minus .gitignore),
 * relative to `dir`. Returns null when `dir` is not inside a git repository.
 */
function listGitFiles(dir: string): string[] | null {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
    return out.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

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

  const consider = (abs: string) => {
    const rel = path.relative(absRoot, abs).split(path.sep).join("/");
    const name = path.basename(abs);
    if (rel.split("/").slice(0, -1).some((dir) => SKIP_DIRS.has(dir))) return;
    const ext = path.extname(name).toLowerCase();
    const isEnvFile = name.startsWith(".env");
    if (SKIP_FILES.has(name)) return;
    if (!CODE_EXTENSIONS.has(ext) && !isEnvFile && name !== "Dockerfile") return;
    const size = fs.statSync(abs).size;
    if (size > MAX_FILE_BYTES) {
      skipped.push({ path: rel, reason: `too large (${size} bytes)` });
      return;
    }
    files.push({ path: rel, content: fs.readFileSync(abs, "utf8") });
  };

  const gitFiles = listGitFiles(absRoot);
  if (gitFiles) {
    // In a git repo, review what belongs to the project: tracked files plus new,
    // untracked ones, but nothing .gitignore excludes (build output, caches, ...).
    for (const rel of gitFiles) {
      const abs = path.join(absRoot, rel);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) consider(abs);
    }
  } else {
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(abs);
        } else if (entry.isFile()) {
          consider(abs);
        }
      }
    };
    walk(absRoot);
  }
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
