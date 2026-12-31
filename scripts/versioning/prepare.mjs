import { spawnSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readChangesets } from "@changesets/read";
import {
  fileExists,
  findVersionDrift,
  syncVersionedMetadata,
  VERSIONED_METADATA,
} from "./metadata.mjs";

const CATEGORY_ORDER = ["新增", "变更", "修复", "破坏性变更"];
const cliPath = fileURLToPath(import.meta.resolve("@changesets/cli/bin.js"));

function parseChangeset(changeset) {
  const lines = changeset.summary.trim().split(/\r?\n/);
  const categoryLine = lines.find((line) => /^类别：/.test(line));
  const category = categoryLine?.replace(/^类别：/, "").trim();

  if (!CATEGORY_ORDER.includes(category)) {
    throw new Error(
      `Changeset "${changeset.id}" 必须包含类别：${CATEGORY_ORDER.join("、")} 之一。`,
    );
  }

  const references =
    lines
      .find((line) => /^关联：/.test(line))
      ?.replace(/^关联：/, "")
      .trim() ?? "无";
  const migration =
    lines
      .find((line) => /^迁移说明：/.test(line))
      ?.replace(/^迁移说明：/, "")
      .trim() ?? null;
  const summary = lines
    .filter(
      (line) =>
        !/^类别：/.test(line) &&
        !/^关联：/.test(line) &&
        !/^迁移说明：/.test(line),
    )
    .join("\n")
    .trim();

  if (!summary) {
    throw new Error(`Changeset "${changeset.id}" 缺少变更说明。`);
  }

  if (category === "破坏性变更" && !migration) {
    throw new Error(
      `Changeset "${changeset.id}" 属于破坏性变更，必须提供“迁移说明：...”。`,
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

function formatChangelogEntry(version, changesets) {
  const sections = [];

  for (const category of CATEGORY_ORDER) {
    const entries = changesets.filter(
      (changeset) => changeset.category === category,
    );
    if (entries.length === 0) {
      continue;
    }

    sections.push(`### ${category}`);
    sections.push(
      entries
        .map((changeset) => {
          const line = `- ${changeset.summary}（来源：\`${changeset.id}\`；关联：${changeset.references}）`;
          return changeset.migration
            ? `${line}\n  - 迁移说明：${changeset.migration}`
            : line;
        })
        .join("\n"),
    );
  }

  return `## ${version}\n\n${sections.join("\n\n")}`;
}

async function updateChangelog(root, version, changesets) {
  const changelogPath = path.join(root, "CHANGELOG.md");
  const entry = formatChangelogEntry(version, changesets);
  const current = (await fileExists(changelogPath))
    ? await readFile(changelogPath, "utf8")
    : "# orch4matt\n";
  const firstLineEnd = current.indexOf("\n");
  const updated =
    firstLineEnd === -1
      ? `# orch4matt\n\n${entry}\n`
      : `${current.slice(0, firstLineEnd + 1)}\n${entry}\n${current
          .slice(firstLineEnd + 1)
          .replace(/^\n/, "")}`;

  await writeFile(
    changelogPath,
    updated.endsWith("\n") ? updated : `${updated}\n`,
  );
}

async function snapshotFiles(root, changesets) {
  const files = [
    path.join(root, "package.json"),
    path.join(root, "CHANGELOG.md"),
    ...VERSIONED_METADATA.map((relativePath) =>
      path.join(root, relativePath),
    ),
    ...changesets.map((changeset) =>
      path.join(root, ".changeset", `${changeset.id}.md`),
    ),
  ];
  const snapshots = new Map();

  for (const file of files) {
    snapshots.set(file, (await fileExists(file)) ? await readFile(file) : null);
  }

  return snapshots;
}

async function restoreFiles(snapshots) {
  for (const [file, contents] of snapshots) {
    if (contents === null) {
      await rm(file, { force: true });
    } else {
      await writeFile(file, contents);
    }
  }
}

const root = process.cwd();
const pending = await readChangesets(root);

if (pending.length === 0) {
  console.log("没有待发布的 Changeset，版本保持不变。");
  process.exit(0);
}

const changesets = pending.map(parseChangeset);
const currentPackageJson = JSON.parse(
  await readFile(path.join(root, "package.json"), "utf8"),
);
const currentMajor = Number(currentPackageJson.version.split(".")[0]);
const requestsMajor = changesets.some((changeset) =>
  changeset.releases.some(
    (release) =>
      release.name === currentPackageJson.name && release.type === "major",
  ),
);

if (
  currentMajor === 0 &&
  requestsMajor &&
  !process.argv.includes("--approve-1-0")
) {
  console.error(
    "0.x 阶段不能自动生成 1.0.0；确认需要发布 1.0.0 时，显式传入 --approve-1-0。",
  );
  process.exit(1);
}

const snapshots = await snapshotFiles(root, changesets);

try {
  const result = spawnSync(process.execPath, [cliPath, "version"], {
    cwd: root,
    encoding: "utf8",
  });

  if (result.status !== 0) {
    throw new Error(
      `Changesets 版本准备失败：${result.stderr || result.stdout}`.trim(),
    );
  }

  const preparedPackageJson = JSON.parse(
    await readFile(path.join(root, "package.json"), "utf8"),
  );
  await updateChangelog(root, preparedPackageJson.version, changesets);
  await syncVersionedMetadata(root, preparedPackageJson.version);
  const drift = await findVersionDrift(root);
  if (drift.errors.length > 0) {
    throw new Error(`版本元数据漂移：${drift.errors.join(" ")}`);
  }
  console.log(
    `已准备 orch4matt@${preparedPackageJson.version} 的版本与中文日志。`,
  );
} catch (error) {
  await restoreFiles(snapshots);
  console.error(error.message);
  process.exit(1);
}
