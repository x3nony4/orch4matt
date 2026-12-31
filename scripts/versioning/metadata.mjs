import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const VERSIONED_METADATA = [
  ".claude-plugin/plugin.json",
  ".codex-plugin/plugin.json",
];

export async function fileExists(file) {
  try {
    await access(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

export async function readRootVersion(root) {
  const packageJson = JSON.parse(
    await readFile(path.join(root, "package.json"), "utf8"),
  );

  if (typeof packageJson.version !== "string") {
    throw new Error("根 package.json 缺少 version 字段。");
  }

  return packageJson.version;
}

export async function syncVersionedMetadata(root, version) {
  const updated = [];

  for (const relativePath of VERSIONED_METADATA) {
    const file = path.join(root, relativePath);
    if (!(await fileExists(file))) {
      continue;
    }

    const metadata = JSON.parse(await readFile(file, "utf8"));
    if (metadata.version === version) {
      continue;
    }

    metadata.version = version;
    await writeFile(file, `${JSON.stringify(metadata, null, 2)}\n`);
    updated.push(relativePath);
  }

  return updated;
}

export async function findVersionDrift(root) {
  const rootVersion = await readRootVersion(root);
  const errors = [];
  const changelogPath = path.join(root, "CHANGELOG.md");

  if (await fileExists(changelogPath)) {
    const changelog = await readFile(changelogPath, "utf8");
    const latest = changelog.match(/^##\s+([^\s]+)/m)?.[1];

    if (!latest) {
      errors.push("CHANGELOG.md 缺少版本标题。");
    } else if (latest !== rootVersion) {
      errors.push(
        `CHANGELOG.md 最新版本是 ${latest}，根 package.json 是 ${rootVersion}。`,
      );
    }
  }

  for (const relativePath of VERSIONED_METADATA) {
    const file = path.join(root, relativePath);
    if (!(await fileExists(file))) {
      continue;
    }

    try {
      const metadata = JSON.parse(await readFile(file, "utf8"));
      if (metadata.version !== rootVersion) {
        errors.push(
          `${relativePath} 的 version 是 ${metadata.version ?? "缺失"}，根 package.json 是 ${rootVersion}。`,
        );
      }
    } catch (error) {
      errors.push(`${relativePath} 无法解析：${error.message}`);
    }
  }

  return { rootVersion, errors };
}
