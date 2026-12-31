import { spawnSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATEGORY_ORDER,
  readProjectChangesets,
  validateChangeset,
} from "./changeset.mjs";
import {
  fileExists,
  findVersionDrift,
  syncVersionedMetadata,
  VERSIONED_METADATA,
} from "./metadata.mjs";

const cliPath = fileURLToPath(import.meta.resolve("@changesets/cli/bin.js"));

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
const pending = await readProjectChangesets(root);

if (pending.length === 0) {
  console.log("没有待发布的 Changeset，版本保持不变。");
  process.exit(0);
}

const currentPackageJson = JSON.parse(
  await readFile(path.join(root, "package.json"), "utf8"),
);
let changesets;
try {
  changesets = pending.map((changeset) =>
    validateChangeset(changeset, {
      allowOnePointZero: process.argv.includes("--approve-1-0"),
      currentVersion: currentPackageJson.version,
      packageName: currentPackageJson.name,
    }),
  );
} catch (error) {
  console.error(error.message);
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
