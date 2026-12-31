import { readdir } from "node:fs/promises";
import path from "node:path";

const ignoredMarkdown = new Set([
  "readme.md",
  "agents.md",
  "claude.md",
  "gemini.md",
]);

async function findChangesets(root) {
  try {
    const entries = await readdir(path.join(root, ".changeset"), {
      withFileTypes: true,
    });

    return entries
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.endsWith(".md") &&
          !ignoredMarkdown.has(entry.name.toLowerCase()),
      )
      .map((entry) => entry.name.replace(/\.md$/, ""));
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function parseSkipExemption(body) {
  for (const line of body.split(/\r?\n/)) {
    const match = line
      .trim()
      .match(/^skip-changeset(?:\s*[:：]\s*(.*))?$/i);
    if (match) {
      return {
        mentioned: true,
        reason: match[1]?.trim() || null,
      };
    }
  }

  return { mentioned: false, reason: null };
}

const root = process.cwd();
const author = process.env.PR_AUTHOR ?? "";
const headRepository = process.env.PR_HEAD_REPO ?? "";
const headRef = process.env.PR_HEAD_REF ?? "";
const body = process.env.PR_BODY ?? "";
const repository = process.env.GITHUB_REPOSITORY ?? "";

if (
  headRef.startsWith("changeset-release/") &&
  author === "github-actions[bot]" &&
  headRepository !== "" &&
  headRepository === repository
) {
  console.log("自动版本 PR 不需要新增 Changeset。");
  process.exit(0);
}

const changesets = await findChangesets(root);
if (changesets.length > 0) {
  console.log(`发现 Changeset：${changesets.join("、")}。`);
  process.exit(0);
}

const skipExemption = parseSkipExemption(body);
if (skipExemption.mentioned) {
  if (!skipExemption.reason) {
    console.error(
      "PR 正文包含 skip-changeset，但缺少说明；请写成 `skip-changeset: 原因`。",
    );
    process.exit(1);
  }

  console.log(`skip-changeset 豁免：${skipExemption.reason}`);
  process.exit(0);
}

console.error(
  [
    "未发现 Changeset。",
    "用户可感知的行为、安装方式或兼容性变化需要新增 Changeset。",
    "纯内部维护请在 PR 正文添加一行 `skip-changeset: 原因`。",
  ].join("\n"),
);
process.exit(1);
