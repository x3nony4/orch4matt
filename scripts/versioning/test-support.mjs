import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));

export async function writeRepositoryFixture(directory, options = {}) {
  const version = options.version ?? "0.1.0";
  await writeFile(
    path.join(directory, "package.json"),
    `${JSON.stringify(
      {
        name: "orch4matt",
        version,
        private: true,
        type: "module",
      },
      null,
      2,
    )}\n`,
  );

  await mkdir(path.join(directory, ".changeset"));
  await writeFile(
    path.join(directory, ".changeset", "config.json"),
    `${JSON.stringify(
      {
        changelog: false,
        commit: false,
        fixed: [],
        linked: [],
        access: "restricted",
        baseBranch: "main",
        updateInternalDependents: "out-of-range",
        privatePackages: {
          version: true,
          tag: false,
        },
      },
      null,
      2,
    )}\n`,
  );

  if (options.pluginManifests) {
    await mkdir(path.join(directory, ".claude-plugin"));
    await writeFile(
      path.join(directory, ".claude-plugin", "plugin.json"),
      `${JSON.stringify(
        {
          name: "orch4matt",
          version,
        },
        null,
        2,
      )}\n`,
    );
    await mkdir(path.join(directory, ".codex-plugin"));
    await writeFile(
      path.join(directory, ".codex-plugin", "plugin.json"),
      `${JSON.stringify(
        {
          name: "orch4matt",
        },
        null,
        2,
      )}\n`,
    );
  }
}

export async function createFixture(t, version = "0.1.0") {
  const directory = await mkdtemp(path.join(tmpdir(), "orch4matt-versioning-"));

  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  await writeRepositoryFixture(directory, { version });

  return directory;
}

export async function writeChangeset(directory, id, bump, body) {
  await writeFile(
    path.join(directory, ".changeset", `${id}.md`),
    `---\n"orch4matt": ${bump}\n---\n\n${body.trim()}\n`,
  );
}

export function runVersionScript(script, cwd, args = [], env = {}) {
  return spawnSync(
    process.execPath,
    [path.join(scriptDirectory, script), ...args],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        ...env,
      },
    },
  );
}

export async function readVersionFixture(directory) {
  const packageJson = JSON.parse(
    await readFile(path.join(directory, "package.json"), "utf8"),
  );
  return packageJson.version;
}
