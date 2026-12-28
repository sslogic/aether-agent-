import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { ALLOWED_COLLECTIONS } from "../server/store.mjs";

const ROOT = process.cwd();
let failed = false;

// 1. Verify every /store/<collection> call in src/ is registered in ALLOWED_COLLECTIONS
const allowed = ALLOWED_COLLECTIONS;

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      [
        "node_modules",
        "dist",
        "dist-electron",
        "release",
        "models",
        "outputs",
        "bin",
        "data",
        "colab_local",
      ].includes(entry.name)
    )
      continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, exts, out);
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

for (const file of walk(path.join(ROOT, "src"), [".ts", ".tsx"])) {
  const text = fs.readFileSync(file, "utf-8");
  for (const m of text.matchAll(/\/store\/([a-z0-9_]+)/gi)) {
    const col = m[1];
    if (!allowed.has(col)) {
      console.error(
        `ERROR: "${col}" used in ${path.relative(ROOT, file)} is missing from ALLOWED_COLLECTIONS in server/store.mjs`
      );
      failed = true;
    }
  }
}

// 2. Verify zero personal path/secret leaks in source files
const structuralLeaks = [
  /C:\\\\?Users\\\\?(?!Public|Default)[A-Za-z0-9._-]+\\\\?/i,
  /\bhf_[A-Za-z0-9]{20,}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9]{20,}\b/,
  /\bghp_[A-Za-z0-9]{20,}\b/,
];
const extraPatterns = (process.env.AETHER_LEAK_PATTERNS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
const leakPatterns = [...structuralLeaks, ...extraPatterns];

for (const file of walk(ROOT, [
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
  ".py",
  ".ipynb",
  ".iss",
  ".ps1",
  ".bat",
])) {
  if (file.endsWith("check.mjs")) continue;
  const text = fs.readFileSync(file, "utf-8");
  if (leakPatterns.some((re) => re.test(text))) {
    console.error(
      `ERROR: Personal path or secret pattern found in ${path.relative(ROOT, file)}`
    );
    failed = true;
  }
}

// 3. Verify no orphaned localStorage.setItem('aether_...') keys without a matching getItem in src/
const setKeys = new Map();
const getKeys = new Set();
for (const file of walk(path.join(ROOT, "src"), [".ts", ".tsx"])) {
  const text = fs.readFileSync(file, "utf-8");
  for (const m of text.matchAll(
    /localStorage\.setItem\(\s*['"](aether_[a-z0-9_]+)['"]/gi
  )) {
    if (!setKeys.has(m[1])) setKeys.set(m[1], path.relative(ROOT, file));
  }
  for (const m of text.matchAll(
    /localStorage\.getItem\(\s*['"](aether_[a-z0-9_]+)['"]/gi
  )) {
    getKeys.add(m[1]);
  }
}
for (const [key, relFile] of setKeys.entries()) {
  if (!getKeys.has(key)) {
    console.error(
      `ERROR: Orphaned localStorage key "${key}" set in ${relFile} has no getItem() reader in src/`
    );
    failed = true;
  }
}

// 4. Syntax-check Python files in colab/ and server/ when Python is available (without writing __pycache__)
const pyFiles = [
  ...walk(path.join(ROOT, "colab"), [".py"]),
  ...walk(path.join(ROOT, "server"), [".py"]),
];
if (pyFiles.length > 0) {
  const pyCheck = spawnSync(
    "python",
    [
      "-B",
      "-c",
      "import ast, sys; [ast.parse(open(f, encoding='utf-8').read(), filename=f) for f in sys.argv[1:]]",
      ...pyFiles,
    ],
    { encoding: "utf-8" }
  );
  if (!pyCheck.error && pyCheck.status !== 0) {
    console.error(
      `ERROR: Python syntax check failed:\n${pyCheck.stderr || pyCheck.stdout}`
    );
    failed = true;
  }
}

if (failed) process.exit(1);
console.log(
  "✓ Aether repo checks passed (collections + zero personal leaks + localStorage + python)."
);
