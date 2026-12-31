import {
  readProjectChangesets,
  validateChangeset,
} from "./changeset.mjs";
import { readRootPackage } from "./metadata.mjs";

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

function fingerprint(changeset) {
  return JSON.stringify({
    releases: changeset.releases,
    summary: changeset.summary,
  });
}

const root = process.env.PR_ROOT || process.cwd();
const mergeBaseRoot = process.env.PR_MERGE_BASE_ROOT || null;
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

let pullRequestChangesets;
let baseChangesets = [];

try {
  pullRequestChangesets = await readProjectChangesets(root);
  if (mergeBaseRoot) {
    baseChangesets = await readProjectChangesets(mergeBaseRoot);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const baseFingerprints = new Map(
  baseChangesets.map((changeset) => [changeset.id, fingerprint(changeset)]),
);
const introducedChangesets = mergeBaseRoot
  ? pullRequestChangesets.filter(
      (changeset) =>
        baseFingerprints.get(changeset.id) !== fingerprint(changeset),
    )
  : pullRequestChangesets;

if (introducedChangesets.length > 0) {
  const packageJson = await readRootPackage(root);

  try {
    const validated = introducedChangesets.map((changeset) =>
      validateChangeset(changeset, {
        allowOnePointZero: true,
        currentVersion: packageJson.version,
        packageName: packageJson.name,
      }),
    );
    console.log(
      `发现有效的 Changeset：${validated.map(({ id }) => id).join("、")}。`,
    );
    process.exit(0);
  } catch (error) {
    console.error(`Changeset 无效：${error.message}`);
    process.exit(1);
  }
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
    "未发现本次 PR 新增或修改的 Changeset。",
    "用户可感知的行为、安装方式或兼容性变化需要新增 Changeset。",
    "纯内部维护请在 PR 正文添加一行 `skip-changeset: 原因`。",
  ].join("\n"),
);
process.exit(1);
