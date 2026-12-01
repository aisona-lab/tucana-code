import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const REQUIRED_SCHEMAS = [
  "schemas/decision-trace.schema.json",
  "schemas/feedback.schema.json",
  "schemas/policy-calibration.schema.json",
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const currentRepoRoot = path.resolve(__dirname, "..");
const workspaceRoot = path.dirname(currentRepoRoot);

const labRoot = path.resolve(
  process.env.TUCANA_LAB_ROOT ?? path.join(workspaceRoot, "tucana-lab"),
);
const codeRoot = path.resolve(
  process.env.TUCANA_CODE_ROOT ?? path.join(workspaceRoot, "tucana-code"),
);

function sha256File(filePath) {
  const bytes = fs.readFileSync(filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

function collectRelativeFiles(dirPath, baseDir, out = []) {
  if (!fs.existsSync(dirPath)) return out;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectRelativeFiles(fullPath, baseDir, out);
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, fullPath).split(path.sep).join("/"));
    }
  }
  return out;
}

if (!fs.existsSync(labRoot)) {
  console.error(`Missing tucana-lab repo at: ${labRoot}`);
  process.exit(1);
}
if (!fs.existsSync(codeRoot)) {
  console.error(`Missing tucana-code repo at: ${codeRoot}`);
  process.exit(1);
}

const labJevFiles = collectRelativeFiles(path.join(labRoot, "packages/jev-core/src"), labRoot);
const codeJevFiles = collectRelativeFiles(path.join(codeRoot, "packages/jev-core/src"), codeRoot);

const allTargets = Array.from(
  new Set([...REQUIRED_SCHEMAS, ...labJevFiles, ...codeJevFiles]),
).sort();

let failures = 0;

for (const relPath of allTargets) {
  const labPath = path.join(labRoot, relPath);
  const codePath = path.join(codeRoot, relPath);
  const labExists = fs.existsSync(labPath);
  const codeExists = fs.existsSync(codePath);

  if (!labExists || !codeExists) {
    failures += 1;
    console.error(
      `[MISSING] ${relPath} (tucana-lab=${labExists ? "present" : "missing"}, tucana-code=${codeExists ? "present" : "missing"})`,
    );
    continue;
  }

  const labHash = sha256File(labPath);
  const codeHash = sha256File(codePath);

  if (labHash !== codeHash) {
    failures += 1;
    console.error(
      `[MISMATCH] ${relPath}\n  tucana-lab:  ${labHash}\n  tucana-code: ${codeHash}`,
    );
    continue;
  }

  console.log(`[OK] ${relPath}  sha256=${labHash}`);
}

if (failures > 0) {
  console.error(`\nContract parity check failed (${failures} issue(s)).`);
  process.exit(1);
}

console.log(`\nContract parity verified across ${allTargets.length} shared files.`);
