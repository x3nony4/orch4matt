import { readChangesets } from "@changesets/read";

export const CATEGORY_ORDER = ["新增", "变更", "修复", "破坏性变更"];
const ISSUE_OR_PR_REFERENCE =
  String.raw`(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#[1-9]\d*`;
const REFERENCES_PATTERN = new RegExp(
  String.raw`^(?:无|${ISSUE_OR_PR_REFERENCE}(?:(?:\s*[,，、]\s*|\s+)${ISSUE_OR_PR_REFERENCE})*)$`,
);

export async function readProjectChangesets(root) {
  try {
    return await readChangesets(root);
  } catch (error) {
    if (error.cause?.code === "ENOENT") {
      return [];
    }
    throw new Error(
      `Changeset 格式无效；摘要必须以“类别：...”开头。${error.message}`,
      { cause: error },
    );
  }
}

function allowedReleaseTypes(category, currentMajor, allowOnePointZero) {
  if (category === "修复") {
    return ["patch"];
  }

  if (category !== "破坏性变更") {
    return ["minor"];
  }

  if (currentMajor >= 1) {
    return ["major"];
  }

  return allowOnePointZero ? ["minor", "major"] : ["minor"];
}

export function validateChangeset(
  changeset,
  { allowOnePointZero = false, currentVersion, packageName },
) {
  const lines = changeset.summary.trim().split(/\r?\n/);
  const category = lines[0]?.match(/^类别：(.+)$/)?.[1].trim();

  if (!CATEGORY_ORDER.includes(category)) {
    throw new Error(
      `Changeset "${changeset.id}" 必须以“类别：${CATEGORY_ORDER.join("、")}”开头。`,
    );
  }

  const references = lines[1]?.match(/^关联：(.+)$/)?.[1].trim();
  if (!references) {
    throw new Error(
      `Changeset "${changeset.id}" 的类别后必须紧跟“关联：<Issue/PR 或 无>”。`,
    );
  }
  if (!REFERENCES_PATTERN.test(references)) {
    throw new Error(
      `Changeset "${changeset.id}" 的关联必须为“无”、#<编号> 或 <owner>/<repo>#<编号>。`,
    );
  }

  const contentLines = lines.slice(2);
  const migrationLines = contentLines.filter((line) =>
    /^迁移说明：/.test(line),
  );
  if (migrationLines.length > 1) {
    throw new Error(`Changeset "${changeset.id}" 只能包含一行“迁移说明：”。`);
  }

  const migration = migrationLines[0]
    ?.replace(/^迁移说明：/, "")
    .trim();
  if (category === "破坏性变更" && !migration) {
    throw new Error(
      `Changeset "${changeset.id}" 属于破坏性变更，必须提供“迁移说明：...”。`,
    );
  }
  if (category !== "破坏性变更" && migrationLines.length > 0) {
    throw new Error(
      `Changeset "${changeset.id}" 只有“类别：破坏性变更”可以包含迁移说明。`,
    );
  }

  const summary = contentLines
    .filter((line) => !/^迁移说明：/.test(line))
    .join("\n")
    .trim();
  if (!summary) {
    throw new Error(`Changeset "${changeset.id}" 缺少变更说明。`);
  }

  if (
    changeset.releases.length !== 1 ||
    changeset.releases[0].name !== packageName
  ) {
    throw new Error(
      `Changeset "${changeset.id}" 必须且只能声明根包 "${packageName}"。`,
    );
  }

  const currentMajor = Number(currentVersion.split(".")[0]);
  const releaseType = changeset.releases[0].type;

  if (
    category === "破坏性变更" &&
    currentMajor === 0 &&
    releaseType === "major" &&
    !allowOnePointZero
  ) {
    throw new Error(
      `0.x 阶段不能自动生成 1.0.0；确认需要发布 1.0.0 时，显式传入 --approve-1-0。`,
    );
  }

  const allowedTypes = allowedReleaseTypes(
    category,
    currentMajor,
    allowOnePointZero,
  );

  if (!allowedTypes.includes(releaseType)) {
    throw new Error(
      `Changeset "${changeset.id}" 的类别“${category}”在根版本 ${currentVersion} 只能使用 ${allowedTypes.join(" 或 ")}，当前为 ${releaseType}。`,
    );
  }

  return {
    ...changeset,
    category,
    migration,
    references,
    summary,
  };
}
