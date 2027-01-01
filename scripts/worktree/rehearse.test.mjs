import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, watch, writeFileSync } from "node:fs";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "../..");
const cliPath = path.join(scriptDirectory, "cli.mjs").replaceAll("\\", "/");

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      ...options.env,
    },
    maxBuffer: 5 * 1024 * 1024,
  });

  if (options.expectFailure) {
    assert.notEqual(
      result.status,
      0,
      `${command} ${args.join(" ")} unexpectedly succeeded`,
    );
  } else {
    assert.equal(
      result.status,
      0,
      `${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`,
    );
  }

  return result;
}

function git(fixture, args, options = {}) {
  return run(
    "git",
    [
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.autocrlf=false",
      "-c",
      "safe.directory=*",
      ...args,
    ],
    options.cwd ?? fixture.repo,
    {
      ...options,
      env: {
        GIT_CONFIG_NOSYSTEM: "1",
        ...options.env,
      },
    },
  );
}

function runPnpm(args, cwd, options = {}) {
  const environment = pnpmEnvironment(options.env);
  const invocation = pnpmInvocation(args);

  return run(invocation.command, invocation.args, cwd, {
    ...options,
    env: environment,
  });
}

function pnpmEnvironment(overrides = {}) {
  return {
    COREPACK_ENABLE_PROJECT_SPEC: "0",
    NO_COLOR: "1",
    pnpm_config_pm_on_fail: "ignore",
    pnpm_config_verify_deps_before_run: "false",
    ...overrides,
  };
}

function pnpmInvocation(args) {
  const pnpmExecutable = process.env.npm_execpath;

  if (pnpmExecutable) {
    if (/\.[cm]?js$/i.test(pnpmExecutable)) {
      return {
        args: [pnpmExecutable, ...args],
        command: process.execPath,
      };
    }
    return { args, command: pnpmExecutable };
  }

  if (process.platform === "win32") {
    return {
      args: ["/d", "/s", "/c", ["pnpm", ...args].join(" ")],
      command: process.env.ComSpec ?? "cmd.exe",
    };
  }

  return { args, command: "pnpm" };
}

function runWorktree(fixture, args, options = {}) {
  return runPnpm(
    ["worktree", "--", ...args],
    options.cwd ?? fixture.repo,
    options,
  );
}

function captureChild(child) {
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  const result = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stderr, stdout }));
  });

  return { child, result };
}

function launchPnpm(args, cwd, options = {}) {
  const invocation = pnpmInvocation(args);
  return captureChild(
    spawn(invocation.command, invocation.args, {
      cwd,
      env: {
        ...process.env,
        ...pnpmEnvironment(options.env),
      },
      windowsHide: true,
    }),
  );
}

function launchCli(fixture, args, options = {}) {
  return captureChild(
    spawn(process.execPath, [cliPath, ...args], {
      cwd: options.cwd ?? fixture.repo,
      env: {
        ...process.env,
        ...pnpmEnvironment(options.env),
      },
      windowsHide: true,
    }),
  );
}

function startPnpm(args, cwd, options = {}) {
  return launchPnpm(args, cwd, options).result;
}

function startWorktree(fixture, args, options = {}) {
  return startPnpm(
    ["worktree", "--", ...args],
    options.cwd ?? fixture.repo,
    options,
  );
}

async function waitForPath(targetPath, timeoutMilliseconds = 15000) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (Date.now() < deadline) {
    try {
      await access(targetPath);
      return;
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error(`Timed out waiting for ${targetPath}`);
}

async function createFixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "orch4matt-worktree-"));
  const repo = path.join(directory, "repo");
  const managedRoot = path.join(repo, ".cache", "worktrees");
  const integrationPath = path.join(managedRoot, "integration");

  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  await mkdir(repo, { recursive: true });
  git({ repo }, ["init", "--initial-branch=main"]);
  git({ repo }, ["config", "user.name", "Worktree Rehearsal"]);
  git({ repo }, ["config", "user.email", "worktree-rehearsal@example.invalid"]);
  git({ repo }, ["config", "commit.gpgsign", "false"]);
  git({ repo }, ["config", "core.autocrlf", "false"]);

  await writeFile(
    path.join(repo, "package.json"),
    `${JSON.stringify(
      {
        name: "worktree-rehearsal-fixture",
        private: true,
        scripts: {
          worktree: `node "${cliPath}"`,
        },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(path.join(repo, ".gitignore"), ".cache/\nnode_modules/\n");
  await writeFile(path.join(repo, "README.md"), "# Fixture\n\nBaseline.\n");
  git({ repo }, ["add", "."]);
  git({ repo }, ["commit", "-m", "chore: seed worktree fixture"]);
  const head = git({ repo }, ["rev-parse", "HEAD"]).stdout.trim();

  return {
    directory,
    head,
    integrationPath,
    managedRoot,
    outsidePath: path.join(directory, "legacy"),
    path: repo,
    repo,
  };
}

async function createFakeGh(fixture, mode) {
  const fakeBin = path.join(fixture.directory, "fake-gh-bin");
  const logPath = path.join(fixture.directory, "fake-gh.log");
  const scriptPath = path.join(fixture.directory, "fake-gh.mjs");
  await mkdir(fakeBin, { recursive: true });
  await writeFile(
    scriptPath,
    [
      'import { appendFileSync } from "node:fs";',
      "const args = process.argv.slice(2);",
      "appendFileSync(process.env.FAKE_GH_LOG, `${JSON.stringify(args)}\\n`);",
      'if (process.env.FAKE_GH_MODE === "fail") {',
      '  console.error("not logged in to GitHub");',
      "  process.exit(1);",
      "}",
      'if (args[0] === "repo" && args[1] === "view") {',
      '  console.log(JSON.stringify({ nameWithOwner: "example/fixture" }));',
      "  process.exit(0);",
      "}",
      'if (args[0] === "issue" && args[1] === "view") {',
      "  const number = Number.parseInt(args[2], 10);",
      "  console.log(JSON.stringify({",
      '    assignees: [{ login: "octocat" }],',
      "    number,",
      '    state: "OPEN",',
      "    title: `Fixture issue ${number}`,",
      "  }));",
      "  process.exit(0);",
      "}",
      "process.exit(2);",
      "",
    ].join("\n"),
  );

  if (process.platform === "win32") {
    await writeFile(
      path.join(fakeBin, "gh.cmd"),
      `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`,
    );
  } else {
    const ghPath = path.join(fakeBin, "gh");
    await writeFile(
      ghPath,
      `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`,
    );
    await chmod(ghPath, 0o755);
  }

  const pathKey =
    Object.keys(process.env).find((key) => key.toLowerCase() === "path") ??
    "PATH";
  return {
    env: {
      [pathKey]: `${fakeBin}${path.delimiter}${process.env[pathKey] ?? ""}`,
      FAKE_GH_LOG: logPath,
      FAKE_GH_MODE: mode,
    },
    logPath,
  };
}

test("package scripts expose one lifecycle entry point and one focused rehearsal", async () => {
  const packageJson = JSON.parse(
    await readFile(path.join(repositoryRoot, "package.json"), "utf8"),
  );

  assert.equal(packageJson.scripts.worktree, "node scripts/worktree/cli.mjs");
  assert.equal(
    packageJson.scripts["worktree:rehearse"],
    "node --test scripts/worktree/rehearse.test.mjs",
  );
  assert.deepEqual(
    Object.keys(packageJson.scripts)
      .filter((name) => name.startsWith("worktree"))
      .sort(),
    ["worktree", "worktree:rehearse"],
  );
});

test("status --json inventories every registered worktree without GitHub access", async (t) => {
  const fixture = await createFixture(t);
  await mkdir(fixture.managedRoot, { recursive: true });
  git(fixture, [
    "worktree",
    "add",
    "-b",
    "integration",
    fixture.integrationPath,
    fixture.head,
  ]);
  const topicPath = path.join(fixture.managedRoot, "18-status");
  git(fixture, [
    "worktree",
    "add",
    "-b",
    "feat/18-status",
    topicPath,
    fixture.head,
  ]);
  await writeFile(path.join(topicPath, "topic.txt"), "topic commit\n");
  git(fixture, ["add", "topic.txt"], { cwd: topicPath });
  git(fixture, ["commit", "-m", "test: add topic commit"], { cwd: topicPath });
  const topicHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: topicPath,
  }).stdout.trim();

  git(fixture, [
    "worktree",
    "add",
    "-b",
    "legacy",
    fixture.outsidePath,
    fixture.head,
  ]);
  await writeFile(
    path.join(fixture.outsidePath, "README.md"),
    "# Fixture\n\nDirty legacy worktree.\n",
  );

  const result = runWorktree(fixture, ["status", "--json"]);
  const status = JSON.parse(result.stdout);

  assert.equal(status.schemaVersion, 1);
  assert.equal(
    path.resolve(status.managedRoot),
    path.resolve(fixture.managedRoot),
  );
  assert.equal(
    path.resolve(status.integrationPath),
    path.resolve(fixture.integrationPath),
  );
  assert.equal(status.worktrees.length, 4);

  const byPath = new Map(
    status.worktrees.map((entry) => [path.resolve(entry.path), entry]),
  );
  const integration = byPath.get(path.resolve(fixture.integrationPath));
  const topic = byPath.get(path.resolve(topicPath));
  const main = byPath.get(path.resolve(fixture.repo));
  const legacy = byPath.get(path.resolve(fixture.outsidePath));

  assert.equal(integration.branch, "integration");
  assert.equal(integration.head, fixture.head);
  assert.equal(integration.dirty, false);
  assert.equal(integration.location, "managed-root");
  assert.equal(integration.role, "integration");
  assert.equal(integration.aheadOfIntegration, 0);
  assert.equal(integration.behindIntegration, 0);
  assert.equal(integration.leaseOwner, null);

  assert.equal(topic.branch, "feat/18-status");
  assert.equal(topic.head, topicHead);
  assert.equal(topic.dirty, false);
  assert.equal(topic.location, "managed-root");
  assert.equal(topic.role, "topic");
  assert.equal(topic.aheadOfIntegration, 1);
  assert.equal(topic.behindIntegration, 0);
  assert.equal(topic.leaseOwner, null);

  assert.equal(main.branch, "main");
  assert.equal(main.location, "outside-root");
  assert.equal(main.role, "outside-root");

  assert.equal(legacy.branch, "legacy");
  assert.equal(legacy.head, fixture.head);
  assert.equal(legacy.dirty, true);
  assert.equal(legacy.location, "outside-root");
  assert.equal(legacy.role, "outside-root");
  assert.equal(legacy.leaseOwner, null);
});

test("status queries GitHub only with explicit --github and reports remote failures", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "github-topic", "--issue", "23"]);
  const topicPath = path.join(fixture.managedRoot, "23-github-topic");

  const offlineGh = await createFakeGh(fixture, "fail");
  const offline = runWorktree(fixture, ["status", "--json"], {
    env: offlineGh.env,
  });
  const offlineStatus = JSON.parse(offline.stdout);
  assert.equal(offlineStatus.github, null);
  assert.equal(
    offlineStatus.worktrees.find(
      (entry) => path.resolve(entry.path) === path.resolve(topicPath),
    ).github,
    null,
  );
  await assert.rejects(access(offlineGh.logPath), { code: "ENOENT" });

  const failedGithub = runWorktree(fixture, ["status", "--json", "--github"], {
    env: offlineGh.env,
    expectFailure: true,
  });
  assert.match(
    `${failedGithub.stdout}\n${failedGithub.stderr}`,
    /not logged in|GitHub status unavailable/i,
  );
  await access(offlineGh.logPath);

  const onlineGh = await createFakeGh(fixture, "success");
  const online = JSON.parse(
    runWorktree(fixture, ["status", "--json", "--github"], {
      env: onlineGh.env,
    }).stdout,
  );
  assert.equal(online.github.repository, "example/fixture");
  const githubTopic = online.worktrees.find(
    (entry) => path.resolve(entry.path) === path.resolve(topicPath),
  );
  assert.deepEqual(githubTopic.github, {
    issue: {
      assignees: ["octocat"],
      number: 23,
      state: "OPEN",
      title: "Fixture issue 23",
    },
  });
  assert.equal(
    online.worktrees.find((entry) => entry.role === "integration").github,
    null,
  );
});

test("create initializes the integration checkout and branches topics from its current HEAD", async (t) => {
  const fixture = await createFixture(t);

  runWorktree(fixture, ["create", "integration"]);
  assert.equal(
    git(fixture, ["branch", "--show-current"], {
      cwd: fixture.integrationPath,
    }).stdout.trim(),
    "integration",
  );

  await writeFile(
    path.join(fixture.integrationPath, "integration.txt"),
    "integration baseline\n",
  );
  git(fixture, ["add", "integration.txt"], {
    cwd: fixture.integrationPath,
  });
  git(fixture, ["commit", "-m", "test: advance integration"], {
    cwd: fixture.integrationPath,
  });
  const integrationHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();

  runWorktree(fixture, ["create", "topic", "--issue", "23"]);
  const topicPath = path.join(fixture.managedRoot, "23-topic");
  assert.equal(
    git(fixture, ["branch", "--show-current"], {
      cwd: topicPath,
    }).stdout.trim(),
    "feat/23-topic",
  );
  assert.equal(
    git(fixture, ["rev-parse", "HEAD"], { cwd: topicPath }).stdout.trim(),
    integrationHead,
  );

  const status = JSON.parse(runWorktree(fixture, ["status", "--json"]).stdout);
  const topic = status.worktrees.find(
    (entry) => path.resolve(entry.path) === path.resolve(topicPath),
  );
  assert.equal(topic.role, "topic");
  assert.equal(topic.location, "managed-root");
  assert.equal(topic.aheadOfIntegration, 0);
});

test("create honors explicit bases and rejects path, branch, and managed-root conflicts", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  await writeFile(path.join(fixture.integrationPath, "next.txt"), "next\n");
  git(fixture, ["add", "next.txt"], { cwd: fixture.integrationPath });
  git(fixture, ["commit", "-m", "test: advance integration"], {
    cwd: fixture.integrationPath,
  });

  runWorktree(fixture, ["create", "from-main", "--base", fixture.head]);
  const fromMainPath = path.join(fixture.managedRoot, "from-main");
  assert.equal(
    git(fixture, ["rev-parse", "HEAD"], { cwd: fromMainPath }).stdout.trim(),
    fixture.head,
  );

  const pathConflict = path.join(fixture.managedRoot, "path-conflict");
  await mkdir(pathConflict);
  await writeFile(path.join(pathConflict, "keep.txt"), "keep\n");
  const pathRejected = runWorktree(fixture, ["create", "path-conflict"], {
    expectFailure: true,
  });
  assert.match(
    `${pathRejected.stdout}\n${pathRejected.stderr}`,
    /already exists/i,
  );
  assert.equal(
    await readFile(path.join(pathConflict, "keep.txt"), "utf8"),
    "keep\n",
  );
  git(
    fixture,
    ["show-ref", "--verify", "--quiet", "refs/heads/feat/path-conflict"],
    { expectFailure: true },
  );

  git(fixture, ["branch", "feat/branch-conflict", "HEAD"]);
  const branchRejected = runWorktree(fixture, ["create", "branch-conflict"], {
    expectFailure: true,
  });
  assert.match(
    `${branchRejected.stdout}\n${branchRejected.stderr}`,
    /branch.*exists/i,
  );
  await assert.rejects(
    access(path.join(fixture.managedRoot, "branch-conflict")),
    { code: "ENOENT" },
  );

  await t.test("managed-root target conflict", async (t) => {
    const blocked = await createFixture(t);
    await mkdir(path.dirname(blocked.managedRoot), { recursive: true });
    await writeFile(blocked.managedRoot, "not a directory\n");
    const result = runWorktree(blocked, ["create", "integration"], {
      expectFailure: true,
    });
    assert.match(
      `${result.stdout}\n${result.stderr}`,
      /managed root conflict/i,
    );
    assert.equal(
      await readFile(blocked.managedRoot, "utf8"),
      "not a directory\n",
    );
  });
});

test("merge advances the integration checkout and releases its lease", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "merge-me"]);
  const topicPath = path.join(fixture.managedRoot, "merge-me");
  await writeFile(path.join(topicPath, "feature.txt"), "feature\n");
  git(fixture, ["add", "feature.txt"], { cwd: topicPath });
  git(fixture, ["commit", "-m", "feat: add merged feature"], {
    cwd: topicPath,
  });
  const topicHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: topicPath,
  }).stdout.trim();
  const beforeMerge = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();

  runWorktree(fixture, [
    "merge",
    "feat/merge-me",
    "--expected-head",
    beforeMerge,
    "--owner",
    "rehearsal:merge",
  ]);

  const afterMerge = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();
  assert.notEqual(afterMerge, beforeMerge);
  git(fixture, ["merge-base", "--is-ancestor", topicHead, afterMerge], {
    cwd: fixture.repo,
  });
  assert.equal(
    git(fixture, ["status", "--porcelain"], {
      cwd: fixture.integrationPath,
    }).stdout,
    "",
  );

  const status = JSON.parse(runWorktree(fixture, ["status", "--json"]).stdout);
  const integration = status.worktrees.find(
    (entry) => entry.role === "integration",
  );
  assert.equal(integration.head, afterMerge);
  assert.equal(integration.dirty, false);
  assert.equal(integration.leaseOwner, null);
});

test("merge rejects missing or mismatched expected HEAD and dirty integration", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "guarded"]);
  const topicPath = path.join(fixture.managedRoot, "guarded");
  await writeFile(path.join(topicPath, "guarded.txt"), "guarded\n");
  git(fixture, ["add", "guarded.txt"], { cwd: topicPath });
  git(fixture, ["commit", "-m", "test: guarded merge"], { cwd: topicPath });
  const before = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();

  const missing = runWorktree(fixture, ["merge", "feat/guarded"], {
    expectFailure: true,
  });
  assert.match(`${missing.stdout}\n${missing.stderr}`, /expected-head/i);

  const mismatch = runWorktree(
    fixture,
    ["merge", "feat/guarded", "--expected-head", "0".repeat(40)],
    { expectFailure: true },
  );
  assert.match(`${mismatch.stdout}\n${mismatch.stderr}`, /HEAD.*expected/i);
  assert.equal(
    git(fixture, ["rev-parse", "HEAD"], {
      cwd: fixture.integrationPath,
    }).stdout.trim(),
    before,
  );

  await writeFile(
    path.join(fixture.integrationPath, "untracked.txt"),
    "do not remove\n",
  );
  const dirty = runWorktree(
    fixture,
    ["merge", "feat/guarded", "--expected-head", before],
    { expectFailure: true },
  );
  assert.match(`${dirty.stdout}\n${dirty.stderr}`, /dirty/i);
  assert.equal(
    await readFile(path.join(fixture.integrationPath, "untracked.txt"), "utf8"),
    "do not remove\n",
  );
  await assert.rejects(
    access(path.join(fixture.integrationPath, "guarded.txt")),
    { code: "ENOENT" },
  );

  const status = JSON.parse(runWorktree(fixture, ["status", "--json"]).stdout);
  const integration = status.worktrees.find(
    (entry) => entry.role === "integration",
  );
  assert.equal(integration.leaseOwner, null);
});

test("a merge conflict stays in place, releases the lease, and blocks the next mutation", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "conflict-a"]);
  runWorktree(fixture, ["create", "conflict-b"]);
  const firstPath = path.join(fixture.managedRoot, "conflict-a");
  const secondPath = path.join(fixture.managedRoot, "conflict-b");

  await writeFile(path.join(firstPath, "README.md"), "# First branch\n");
  git(fixture, ["add", "README.md"], { cwd: firstPath });
  git(fixture, ["commit", "-m", "test: first conflict side"], {
    cwd: firstPath,
  });
  await writeFile(path.join(secondPath, "README.md"), "# Second branch\n");
  git(fixture, ["add", "README.md"], { cwd: secondPath });
  git(fixture, ["commit", "-m", "test: second conflict side"], {
    cwd: secondPath,
  });

  const baseline = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();
  runWorktree(fixture, [
    "merge",
    "feat/conflict-a",
    "--expected-head",
    baseline,
  ]);
  const firstHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();

  const conflicted = runWorktree(
    fixture,
    ["merge", "feat/conflict-b", "--expected-head", firstHead],
    { expectFailure: true },
  );
  assert.match(`${conflicted.stdout}\n${conflicted.stderr}`, /merge|conflict/i);
  assert.equal(
    git(fixture, ["rev-parse", "HEAD"], {
      cwd: fixture.integrationPath,
    }).stdout.trim(),
    firstHead,
  );
  assert.match(
    git(fixture, ["status", "--porcelain"], {
      cwd: fixture.integrationPath,
    }).stdout,
    /UU README\.md|AA README\.md/,
  );
  const conflictedReadme = await readFile(
    path.join(fixture.integrationPath, "README.md"),
    "utf8",
  );
  assert.match(conflictedReadme, /<<<<<<<|=======|>>>>>>>/);

  const status = JSON.parse(runWorktree(fixture, ["status", "--json"]).stdout);
  const integration = status.worktrees.find(
    (entry) => entry.role === "integration",
  );
  assert.equal(integration.dirty, true);
  assert.equal(integration.leaseOwner, null);

  const next = runWorktree(
    fixture,
    ["merge", "feat/conflict-a", "--expected-head", firstHead],
    { expectFailure: true },
  );
  assert.match(`${next.stdout}\n${next.stderr}`, /dirty/i);
  assert.equal(
    git(fixture, ["rev-parse", "HEAD"], {
      cwd: fixture.integrationPath,
    }).stdout.trim(),
    firstHead,
  );
});

test("concurrent lifecycle operations allow at most one Integration Writer Lease holder", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "merge-one"]);
  runWorktree(fixture, ["create", "merge-two"]);
  const firstPath = path.join(fixture.managedRoot, "merge-one");
  const secondPath = path.join(fixture.managedRoot, "merge-two");

  await writeFile(path.join(firstPath, "one.txt"), "one\n");
  git(fixture, ["add", "one.txt"], { cwd: firstPath });
  git(fixture, ["commit", "-m", "test: first concurrent branch"], {
    cwd: firstPath,
  });
  await writeFile(path.join(secondPath, "two.txt"), "two\n");
  git(fixture, ["add", "two.txt"], { cwd: secondPath });
  git(fixture, ["commit", "-m", "test: second concurrent branch"], {
    cwd: secondPath,
  });
  const secondTopicHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: secondPath,
  }).stdout.trim();

  await writeFile(
    path.join(fixture.integrationPath, "integration-only.txt"),
    "integration\n",
  );
  git(fixture, ["add", "integration-only.txt"], {
    cwd: fixture.integrationPath,
  });
  git(fixture, ["commit", "-m", "test: integration baseline"], {
    cwd: fixture.integrationPath,
  });
  const integrationHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();

  const hooksPath = path.join(fixture.directory, "hooks");
  const readyPath = path.join(fixture.directory, "merge-ready");
  await mkdir(hooksPath);
  const hookPath = path.join(hooksPath, "pre-merge-commit");
  await writeFile(
    hookPath,
    [
      "#!/bin/sh",
      'printf ready > "$WORKTREE_MERGE_READY"',
      "sleep 3",
      "exit 0",
      "",
    ].join("\n"),
  );
  await chmod(hookPath, 0o755);
  git(fixture, ["config", "core.hooksPath", hooksPath]);

  const firstMerge = startWorktree(
    fixture,
    [
      "merge",
      "feat/merge-one",
      "--expected-head",
      integrationHead,
      "--owner",
      "rehearsal:holder-a",
    ],
    {
      env: {
        WORKTREE_MERGE_READY: readyPath,
      },
    },
  );
  await waitForPath(readyPath);

  const observed = JSON.parse(
    runWorktree(fixture, ["status", "--json"], { cwd: secondPath }).stdout,
  );
  const integration = observed.worktrees.find(
    (entry) => entry.role === "integration",
  );
  assert.equal(integration.leaseOwner, "rehearsal:holder-a");

  const blockedCreate = runWorktree(fixture, ["create", "blocked-by-lease"], {
    expectFailure: true,
  });
  assert.match(
    `${blockedCreate.stdout}\n${blockedCreate.stderr}`,
    /leased by rehearsal:holder-a/i,
  );

  const secondMerge = runWorktree(
    fixture,
    [
      "merge",
      "feat/merge-two",
      "--expected-head",
      integrationHead,
      "--owner",
      "rehearsal:holder-b",
    ],
    { expectFailure: true },
  );
  assert.match(
    `${secondMerge.stdout}\n${secondMerge.stderr}`,
    /leased by rehearsal:holder-a/i,
  );

  const blockedRemove = runWorktree(
    fixture,
    [
      "remove",
      secondPath,
      "--expected-head",
      secondTopicHead,
      "--owner",
      "rehearsal:holder-b",
    ],
    { expectFailure: true },
  );
  assert.match(
    `${blockedRemove.stdout}\n${blockedRemove.stderr}`,
    /leased by rehearsal:holder-a/i,
  );
  await access(secondPath);

  const firstResult = await firstMerge;
  assert.equal(
    firstResult.status,
    0,
    `${firstResult.stdout}\n${firstResult.stderr}`,
  );
  assert.equal(
    await readFile(path.join(fixture.integrationPath, "one.txt"), "utf8"),
    "one\n",
  );
  await assert.rejects(access(path.join(fixture.integrationPath, "two.txt")), {
    code: "ENOENT",
  });

  const after = JSON.parse(runWorktree(fixture, ["status", "--json"]).stdout);
  assert.equal(
    after.worktrees.find((entry) => entry.role === "integration").leaseOwner,
    null,
  );
});

test("a crashed operation leaves a lease that only the matching owner can break", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "crash-a"]);
  runWorktree(fixture, ["create", "crash-b"]);
  const firstPath = path.join(fixture.managedRoot, "crash-a");
  const secondPath = path.join(fixture.managedRoot, "crash-b");

  await writeFile(path.join(firstPath, "crash-a.txt"), "a\n");
  git(fixture, ["add", "crash-a.txt"], { cwd: firstPath });
  git(fixture, ["commit", "-m", "test: stale lease first branch"], {
    cwd: firstPath,
  });
  await writeFile(path.join(secondPath, "crash-b.txt"), "b\n");
  git(fixture, ["add", "crash-b.txt"], { cwd: secondPath });
  git(fixture, ["commit", "-m", "test: stale lease second branch"], {
    cwd: secondPath,
  });
  await writeFile(
    path.join(fixture.integrationPath, "integration-only.txt"),
    "integration\n",
  );
  git(fixture, ["add", "integration-only.txt"], {
    cwd: fixture.integrationPath,
  });
  git(fixture, ["commit", "-m", "test: integration ahead of stale merge"], {
    cwd: fixture.integrationPath,
  });
  const integrationHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();

  const hooksPath = path.join(fixture.directory, "stale-hooks");
  const readyPath = path.join(fixture.directory, "stale-ready");
  await mkdir(hooksPath);
  const hookPath = path.join(hooksPath, "pre-merge-commit");
  await writeFile(
    hookPath,
    [
      "#!/bin/sh",
      'printf ready > "$WORKTREE_MERGE_READY"',
      "sleep 3",
      "exit 0",
      "",
    ].join("\n"),
  );
  await chmod(hookPath, 0o755);
  git(fixture, ["config", "core.hooksPath", hooksPath]);

  const handle = launchCli(
    fixture,
    [
      "merge",
      "feat/crash-a",
      "--expected-head",
      integrationHead,
      "--owner",
      "rehearsal:stale-owner",
    ],
    {
      env: {
        WORKTREE_MERGE_READY: readyPath,
      },
    },
  );
  await waitForPath(readyPath);
  handle.child.kill("SIGKILL");
  await handle.result;

  const staleStatus = JSON.parse(
    runWorktree(fixture, ["status", "--json"]).stdout,
  );
  assert.equal(
    staleStatus.worktrees.find((entry) => entry.role === "integration")
      .leaseOwner,
    "rehearsal:stale-owner",
  );

  const blocked = runWorktree(
    fixture,
    [
      "merge",
      "feat/crash-b",
      "--expected-head",
      integrationHead,
      "--owner",
      "rehearsal:new-owner",
    ],
    { expectFailure: true },
  );
  assert.match(
    `${blocked.stdout}\n${blocked.stderr}`,
    /leased by rehearsal:stale-owner/i,
  );

  const wrongOwner = runWorktree(
    fixture,
    [
      "lease",
      "break",
      fixture.integrationPath,
      "--owner",
      "rehearsal:new-owner",
    ],
    { expectFailure: true },
  );
  assert.match(
    `${wrongOwner.stdout}\n${wrongOwner.stderr}`,
    /rehearsal:stale-owner/,
  );

  runWorktree(fixture, [
    "lease",
    "break",
    fixture.integrationPath,
    "--owner",
    "rehearsal:stale-owner",
  ]);
  const afterBreak = JSON.parse(
    runWorktree(fixture, ["status", "--json"]).stdout,
  );
  assert.equal(
    afterBreak.worktrees.find((entry) => entry.role === "integration")
      .leaseOwner,
    null,
  );

  const interruptedState = git(fixture, ["status", "--porcelain"], {
    cwd: fixture.integrationPath,
  }).stdout;
  if (interruptedState.length > 0) {
    git(fixture, ["merge", "--abort"], { cwd: fixture.integrationPath });
  }
  git(fixture, ["config", "--unset", "core.hooksPath"]);
  const resumedHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();
  runWorktree(fixture, [
    "merge",
    "feat/crash-b",
    "--expected-head",
    resumedHead,
    "--owner",
    "rehearsal:recovered",
  ]);
  assert.equal(
    await readFile(path.join(fixture.integrationPath, "crash-b.txt"), "utf8"),
    "b\n",
  );
});

test("remove deletes clean worktrees without forcing branches or an implicit integration removal", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "disposable"]);
  const disposablePath = path.join(fixture.managedRoot, "disposable");
  const disposableHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: disposablePath,
  }).stdout.trim();

  runWorktree(fixture, [
    "remove",
    disposablePath,
    "--expected-head",
    disposableHead,
  ]);
  await assert.rejects(access(disposablePath), { code: "ENOENT" });
  git(fixture, ["show-ref", "--verify", "refs/heads/feat/disposable"]);

  runWorktree(fixture, ["create", "delete-branch"]);
  const deleteBranchPath = path.join(fixture.managedRoot, "delete-branch");
  const deleteBranchHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: deleteBranchPath,
  }).stdout.trim();
  runWorktree(fixture, [
    "remove",
    deleteBranchPath,
    "--expected-head",
    deleteBranchHead,
    "--delete-branch",
  ]);
  await assert.rejects(access(deleteBranchPath), { code: "ENOENT" });
  git(
    fixture,
    ["show-ref", "--verify", "--quiet", "refs/heads/feat/delete-branch"],
    { expectFailure: true },
  );

  runWorktree(fixture, ["create", "unmerged"]);
  const unmergedPath = path.join(fixture.managedRoot, "unmerged");
  await writeFile(path.join(unmergedPath, "unmerged.txt"), "unmerged\n");
  git(fixture, ["add", "unmerged.txt"], { cwd: unmergedPath });
  git(fixture, ["commit", "-m", "test: keep unmerged branch"], {
    cwd: unmergedPath,
  });
  const unmergedHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: unmergedPath,
  }).stdout.trim();
  const unsafeDelete = runWorktree(
    fixture,
    [
      "remove",
      unmergedPath,
      "--expected-head",
      unmergedHead,
      "--delete-branch",
    ],
    { expectFailure: true },
  );
  assert.match(
    `${unsafeDelete.stdout}\n${unsafeDelete.stderr}`,
    /not fully merged|branch/i,
  );
  await assert.rejects(access(unmergedPath), { code: "ENOENT" });
  git(fixture, ["show-ref", "--verify", "refs/heads/feat/unmerged"]);

  const integrationHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: fixture.integrationPath,
  }).stdout.trim();
  runWorktree(fixture, [
    "remove",
    "integration",
    "--expected-head",
    integrationHead,
  ]);
  await assert.rejects(access(fixture.integrationPath), { code: "ENOENT" });
  git(fixture, ["show-ref", "--verify", "refs/heads/integration"]);
});

test("remove refuses dirty, mismatched, outside-root, and unregistered targets", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "guarded-remove"]);
  const topicPath = path.join(fixture.managedRoot, "guarded-remove");
  const topicHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: topicPath,
  }).stdout.trim();

  const missingHead = runWorktree(fixture, ["remove", topicPath], {
    expectFailure: true,
  });
  assert.match(
    `${missingHead.stdout}\n${missingHead.stderr}`,
    /expected-head/i,
  );

  const wrongHead = runWorktree(
    fixture,
    ["remove", topicPath, "--expected-head", "0".repeat(40)],
    { expectFailure: true },
  );
  assert.match(`${wrongHead.stdout}\n${wrongHead.stderr}`, /HEAD.*expected/i);
  assert.equal(
    git(fixture, ["rev-parse", "HEAD"], { cwd: topicPath }).stdout.trim(),
    topicHead,
  );

  await writeFile(path.join(topicPath, "untracked.txt"), "keep untracked\n");
  const untracked = runWorktree(
    fixture,
    ["remove", topicPath, "--expected-head", topicHead],
    { expectFailure: true },
  );
  assert.match(`${untracked.stdout}\n${untracked.stderr}`, /dirty/i);
  assert.equal(
    await readFile(path.join(topicPath, "untracked.txt"), "utf8"),
    "keep untracked\n",
  );

  await rm(path.join(topicPath, "untracked.txt"));
  await writeFile(path.join(topicPath, "README.md"), "# Modified\n");
  const modified = runWorktree(
    fixture,
    ["remove", topicPath, "--expected-head", topicHead],
    { expectFailure: true },
  );
  assert.match(`${modified.stdout}\n${modified.stderr}`, /dirty/i);
  assert.equal(
    await readFile(path.join(topicPath, "README.md"), "utf8"),
    "# Modified\n",
  );
  git(fixture, ["restore", "README.md"], { cwd: topicPath });

  const nonIntegrationBreak = runWorktree(
    fixture,
    ["lease", "break", topicPath, "--owner", "rehearsal:any"],
    { expectFailure: true },
  );
  assert.match(
    `${nonIntegrationBreak.stdout}\n${nonIntegrationBreak.stderr}`,
    /only.*Integration Checkout/i,
  );

  git(fixture, [
    "worktree",
    "add",
    "-b",
    "legacy",
    fixture.outsidePath,
    fixture.head,
  ]);
  const outside = runWorktree(
    fixture,
    ["remove", fixture.outsidePath, "--expected-head", fixture.head],
    { expectFailure: true },
  );
  assert.match(
    `${outside.stdout}\n${outside.stderr}`,
    /outside.*managed root/i,
  );
  await access(fixture.outsidePath);

  const outsideBreak = runWorktree(
    fixture,
    ["lease", "break", fixture.outsidePath, "--owner", "rehearsal:any"],
    { expectFailure: true },
  );
  assert.match(
    `${outsideBreak.stdout}\n${outsideBreak.stderr}`,
    /outside.*managed root/i,
  );

  const unregisteredPath = path.join(fixture.managedRoot, "not-registered");
  await mkdir(unregisteredPath);
  await writeFile(path.join(unregisteredPath, "keep.txt"), "keep\n");
  const unregistered = runWorktree(
    fixture,
    ["remove", unregisteredPath, "--expected-head", fixture.head],
    { expectFailure: true },
  );
  assert.match(
    `${unregistered.stdout}\n${unregistered.stderr}`,
    /not registered/i,
  );
  assert.equal(
    await readFile(path.join(unregisteredPath, "keep.txt"), "utf8"),
    "keep\n",
  );

  const status = JSON.parse(runWorktree(fixture, ["status", "--json"]).stdout);
  assert.equal(
    status.worktrees.find((entry) => entry.role === "integration").leaseOwner,
    null,
  );
});

test("remove cleans only residual node_modules and fails on any other residual content", async (t) => {
  const fixture = await createFixture(t);
  runWorktree(fixture, ["create", "integration"]);
  runWorktree(fixture, ["create", "deps-residual"]);
  runWorktree(fixture, ["create", "unknown-residual"]);
  const depsPath = path.join(fixture.managedRoot, "deps-residual");
  const unknownPath = path.join(fixture.managedRoot, "unknown-residual");
  const depsHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: depsPath,
  }).stdout.trim();
  const unknownHead = git(fixture, ["rev-parse", "HEAD"], {
    cwd: unknownPath,
  }).stdout.trim();

  function watchForResidual(targetPath, createResidual) {
    const state = { count: 0 };
    const watcher = watch(fixture.managedRoot, (_event, filename) => {
      if (state.count > 0) {
        return;
      }
      const changed = filename?.toString();
      if (changed && path.basename(changed) !== path.basename(targetPath)) {
        return;
      }
      if (existsSync(targetPath)) {
        return;
      }
      state.count += 1;
      createResidual(targetPath);
    });
    return {
      close: () => watcher.close(),
      state,
    };
  }

  const depsWatcher = watchForResidual(depsPath, (targetPath) => {
    const directory = path.join(targetPath, "node_modules", "pkg");
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, "index.js"), "residual\n");
  });
  t.after(() => depsWatcher.close());
  const depsResult = await startWorktree(fixture, [
    "remove",
    depsPath,
    "--expected-head",
    depsHead,
  ]);
  depsWatcher.close();
  assert.equal(
    depsResult.status,
    0,
    `${depsResult.stdout}\n${depsResult.stderr}`,
  );
  assert.equal(depsWatcher.state.count, 1);
  await assert.rejects(access(depsPath), { code: "ENOENT" });

  const unknownWatcher = watchForResidual(unknownPath, (targetPath) => {
    const directory = path.join(targetPath, "vendor");
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, "keep.txt"), "keep\n");
  });
  t.after(() => unknownWatcher.close());
  const unknownResult = await startWorktree(fixture, [
    "remove",
    unknownPath,
    "--expected-head",
    unknownHead,
  ]);
  unknownWatcher.close();
  assert.notEqual(unknownResult.status, 0);
  assert.equal(unknownWatcher.state.count, 1);
  assert.match(
    `${unknownResult.stdout}\n${unknownResult.stderr}`,
    /unexpected residual.*vendor/i,
  );
  assert.equal(
    await readFile(path.join(unknownPath, "vendor", "keep.txt"), "utf8"),
    "keep\n",
  );
});

test("lifecycle mutations refuse an integration path that resolves outside the managed root", async (t) => {
  const fixture = await createFixture(t);
  const externalIntegration = path.join(
    fixture.directory,
    "external-integration",
  );
  git(fixture, [
    "worktree",
    "add",
    "-b",
    "integration",
    externalIntegration,
    fixture.head,
  ]);
  await mkdir(fixture.managedRoot, { recursive: true });
  await symlink(
    externalIntegration,
    fixture.integrationPath,
    process.platform === "win32" ? "junction" : "dir",
  );

  const merge = runWorktree(
    fixture,
    [
      "merge",
      "main",
      "--expected-head",
      fixture.head,
      "--owner",
      "rehearsal:outside",
    ],
    { expectFailure: true },
  );
  assert.match(
    `${merge.stdout}\n${merge.stderr}`,
    /not registered|outside.*managed root/i,
  );

  const removal = runWorktree(
    fixture,
    ["remove", fixture.integrationPath, "--expected-head", fixture.head],
    { expectFailure: true },
  );
  assert.match(
    `${removal.stdout}\n${removal.stderr}`,
    /outside.*managed root/i,
  );

  const leaseBreak = runWorktree(
    fixture,
    ["lease", "break", fixture.integrationPath, "--owner", "rehearsal:outside"],
    { expectFailure: true },
  );
  assert.match(
    `${leaseBreak.stdout}\n${leaseBreak.stderr}`,
    /outside.*managed root/i,
  );
  await access(externalIntegration);
});
