import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "../..");
const commitlintCli = path.join(
  repositoryRoot,
  "node_modules",
  "@commitlint",
  "cli",
  "cli.js",
);
const title = process.env.PR_TITLE;

if (typeof title !== "string" || title.trim() === "") {
  console.error("PR_TITLE is required.");
  process.exitCode = 1;
} else if (/[\r\n]/.test(title)) {
  console.error("Pull request title must be a single line.");
  process.exitCode = 1;
} else {
  const result = spawnSync(process.execPath, [commitlintCli, "--color=false"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    env: process.env,
    input: title,
  });

  if (result.error) {
    console.error(`Unable to run Commitlint: ${result.error.message}`);
    process.exitCode = 1;
  } else {
    if (result.stdout) {
      process.stdout.write(result.stdout);
    }
    if (result.stderr) {
      process.stderr.write(result.stderr);
    }
    process.exitCode = result.status ?? 1;
  }
}
