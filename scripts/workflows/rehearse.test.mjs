import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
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
const worktreeRoot = path.resolve(scriptDirectory, "../..");
const checkerPath = path.join(scriptDirectory, "check-contracts.mjs");
const pinnedCheckout =
  "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1";

function runChecker(root) {
  return spawnSync(process.execPath, [checkerPath, root], {
    cwd: worktreeRoot,
    encoding: "utf8",
  });
}

function runProcess(command, args, cwd, env = {}) {
  return spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
  });
}

function git(args, cwd) {
  const result = runProcess(
    "git",
    [
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.autocrlf=false",
      "-c",
      "user.name=Workflow Rehearsal",
      "-c",
      "user.email=workflow-rehearsal@example.invalid",
      ...args,
    ],
    cwd,
  );
  assert.equal(
    result.status,
    0,
    `git ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`,
  );
  return result.stdout.trim();
}

async function writeFixtureFile(root, relativePath, contents) {
  const file = path.join(root, relativePath);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
}

async function createContractFixture(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "orch4matt-workflows-"));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  await mkdir(path.join(root, ".github", "workflows"), { recursive: true });
  await writeFile(
    path.join(root, ".github", "required-checks.json"),
    `${JSON.stringify(
      {
        checks: [
          {
            name: "Required",
            workflow: ".github/workflows/required.yml",
            job: options.manifestJob ?? "required",
          },
        ],
      },
      null,
      2,
    )}\n`,
  );

  const trigger = options.trigger ?? "pull_request";
  const triggerLines = options.pullRequestTypes
    ? [
        "  pull_request:",
        "    types:",
        ...options.pullRequestTypes.map((type) => `      - ${type}`),
      ]
    : [`  ${trigger}:`];
  const permissions = options.permissions ?? "contents: read";
  const checkoutRef = options.checkoutRef
    ? `\n          ref: ${options.checkoutRef}`
    : "";
  const checkoutUses = options.checkoutUses ?? pinnedCheckout;
  const persistCredentials = options.persistCredentials ?? "false";
  const run = options.run ?? "echo ok";

  await writeFile(
    path.join(root, ".github", "workflows", "required.yml"),
    [
      "name: Required",
      "on:",
      ...triggerLines,
      "permissions:",
      `  ${permissions}`,
      "jobs:",
      "  required:",
      `    name: ${options.jobName ?? "Required"}`,
      ...(options.jobIf ? [`    if: ${options.jobIf}`] : []),
      "    runs-on: ubuntu-latest",
      "    steps:",
      `      - uses: ${checkoutUses}`,
      "        with:",
      `          persist-credentials: ${persistCredentials}${checkoutRef}`,
      ...(options.runStepIf
        ? [`      - if: ${options.runStepIf}`, `        run: ${run}`]
        : [`      - run: ${run}`]),
      ...(options.additionalSteps ?? []),
      "",
    ].join("\n"),
  );

  return root;
}

test("required checks are backed by parsed pull_request jobs and pinned tooling", async () => {
  const result = runChecker(worktreeRoot);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const manifest = JSON.parse(
    await readFile(
      path.join(worktreeRoot, ".github", "required-checks.json"),
      "utf8",
    ),
  );
  assert.deepEqual(
    manifest.checks.map((check) => check.name).sort(),
    [
      "Changeset Check",
      "Contracts",
      "PR title",
      "Quality checks (Ubuntu)",
      "Reference paths (macos-latest)",
      "Reference paths (ubuntu-latest)",
      "Reference paths (windows-latest)",
    ].sort(),
  );

  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );
  assert.equal(packageJson.devDependencies.yaml, "2.9.1");
  assert.equal(
    packageJson.scripts["workflows:rehearse"],
    "node --test scripts/workflows/rehearse.test.mjs",
  );
});

test("workflow contracts reject missing, post-merge, and misidentified checks", async (t) => {
  await t.test("a manifest entry without a matching job", async (t) => {
    const root = await createContractFixture(t, { manifestJob: "missing" });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no job missing/);
  });

  await t.test("a check that only exists after merge", async (t) => {
    const root = await createContractFixture(t, { trigger: "push" });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /pull_request/);
    assert.match(result.stderr, /push/);
  });

  await t.test(
    "a pull_request workflow that only runs when closed",
    async (t) => {
      const root = await createContractFixture(t, {
        pullRequestTypes: ["closed"],
      });
      const result = runChecker(root);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /closed/);
      assert.match(result.stderr, /before merge/i);
    },
  );

  await t.test(
    "a required job restricted to post-merge push runs",
    async (t) => {
      const root = await createContractFixture(t, {
        jobIf: "github.event_name == 'push'",
      });
      const result = runChecker(root);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /if|conditional/i);
    },
  );

  await t.test(
    "a required step restricted to closed pull requests",
    async (t) => {
      const root = await createContractFixture(t, {
        runStepIf: "github.event.action == 'closed'",
      });
      const result = runChecker(root);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /if|conditional/i);
    },
  );

  await t.test("a pull_request_target workflow", async (t) => {
    const root = await createContractFixture(t, {
      trigger: "pull_request_target",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /pull_request_target/);
  });

  await t.test("a mismatched job display name", async (t) => {
    const root = await createContractFixture(t, { jobName: "Other" });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /named "Other"/);
  });
});

test("a real pull request merge tree supplies the Changeset Check script and support files", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "orch4matt-merge-tree-"));
  const repo = path.join(root, "repo");
  const prRoot = path.join(root, "pr");
  const mergeBaseRoot = path.join(root, "merge-base");
  let nodeModulesLink = null;

  t.after(async () => {
    if (nodeModulesLink) {
      await rm(nodeModulesLink, { force: true }).catch(() => {});
    }
    await rm(root, { recursive: true, force: true });
  });

  await mkdir(repo, { recursive: true });
  git(["init", "--initial-branch=main"], repo);

  const packageJson = `${JSON.stringify(
    {
      name: "orch4matt",
      version: "0.1.0",
      private: true,
      type: "module",
    },
    null,
    2,
  )}\n`;
  const inheritedChangeset = `---
"orch4matt": patch
---

类别：修复
关联：#16

旧基础已经存在的变更记录。
`;
  const oldChecker = `import { readProjectChangesets } from "./changeset.mjs";

await readProjectChangesets(process.cwd());
console.log("OLD_BASE_CHECKER");
`;
  const oldChangeset = `export async function readProjectChangesets() {
  throw new Error("OLD_BASE_CHANGESET_SUPPORT");
}
`;
  const oldMetadata = `export async function readRootPackage() {
  throw new Error("OLD_BASE_METADATA_SUPPORT");
}
`;

  await writeFixtureFile(repo, "package.json", packageJson);
  await writeFixtureFile(
    repo,
    ".changeset/config.json",
    await readFile(
      path.join(worktreeRoot, ".changeset", "config.json"),
      "utf8",
    ),
  );
  await writeFixtureFile(repo, ".changeset/inherited.md", inheritedChangeset);
  await writeFixtureFile(repo, "scripts/versioning/check-pr.mjs", oldChecker);
  await writeFixtureFile(
    repo,
    "scripts/versioning/changeset.mjs",
    oldChangeset,
  );
  await writeFixtureFile(repo, "scripts/versioning/metadata.mjs", oldMetadata);
  git(["add", "--all"], repo);
  git(["commit", "-m", "chore: seed old base"], repo);
  const oldBase = git(["rev-parse", "HEAD"], repo);

  git(["switch", "-c", "pull-request"], repo);
  for (const relativePath of [
    "scripts/versioning/check-pr.mjs",
    "scripts/versioning/changeset.mjs",
    "scripts/versioning/metadata.mjs",
  ]) {
    await writeFixtureFile(
      repo,
      relativePath,
      await readFile(path.join(worktreeRoot, relativePath), "utf8"),
    );
  }
  await writeFixtureFile(
    repo,
    ".changeset/pr-scoped.md",
    `---
"orch4matt": patch
---

类别：修复
关联：#17

当前 PR 引入的变更记录。
`,
  );
  git(["add", "--all"], repo);
  git(["commit", "-m", "fix: add pull request scoped check"], repo);
  const pullRequestHead = git(["rev-parse", "HEAD"], repo);

  git(["switch", "main"], repo);
  await writeFixtureFile(repo, "default-branch.txt", "main only\n");
  git(["add", "--all"], repo);
  git(["commit", "-m", "chore: advance default branch"], repo);
  const advancedBase = git(["rev-parse", "HEAD"], repo);
  git(
    ["merge", "--no-ff", "pull-request", "-m", "test: build merge tree"],
    repo,
  );
  assert.equal(
    git(["rev-list", "--parents", "-n", "1", "HEAD"], repo),
    `${git(["rev-parse", "HEAD"], repo)} ${advancedBase} ${pullRequestHead}`,
  );
  assert.equal(
    await readFile(path.join(repo, "default-branch.txt"), "utf8"),
    "main only\n",
  );

  const baseParent = git(["rev-parse", "--verify", "HEAD^1"], repo);
  const prHead = git(["rev-parse", "--verify", "HEAD^2"], repo);
  const mergeBase = git(["merge-base", baseParent, prHead], repo);
  git(["worktree", "add", "--detach", prRoot, prHead], repo);
  git(["worktree", "add", "--detach", mergeBaseRoot, mergeBase], repo);

  for (const relativePath of [
    "scripts/versioning/check-pr.mjs",
    "scripts/versioning/changeset.mjs",
    "scripts/versioning/metadata.mjs",
  ]) {
    const oldBaseBlob = git(["rev-parse", `${oldBase}:${relativePath}`], repo);
    const baseParentBlob = git(
      ["rev-parse", `${baseParent}:${relativePath}`],
      repo,
    );
    const prBlob = git(["rev-parse", `${prHead}:${relativePath}`], repo);
    const mergeTreeBlob = git(["rev-parse", `HEAD:${relativePath}`], repo);
    assert.notEqual(
      mergeTreeBlob,
      oldBaseBlob,
      `${relativePath} must differ from the old base`,
    );
    assert.notEqual(
      mergeTreeBlob,
      baseParentBlob,
      `${relativePath} must differ from the pre-merge default branch`,
    );
    assert.equal(
      mergeTreeBlob,
      prBlob,
      `${relativePath} must come from the pull request merge tree`,
    );
  }

  const oldBaseResult = runProcess(
    process.execPath,
    ["scripts/versioning/check-pr.mjs"],
    mergeBaseRoot,
    {
      PR_BODY: "",
      PR_HEAD_REF: "fix/17-workflow-contract",
    },
  );
  assert.notEqual(oldBaseResult.status, 0);
  assert.match(
    `${oldBaseResult.stdout}\n${oldBaseResult.stderr}`,
    /OLD_BASE_CHANGESET_SUPPORT/,
  );

  nodeModulesLink = path.join(repo, "node_modules");
  await symlink(
    path.join(worktreeRoot, "node_modules"),
    nodeModulesLink,
    process.platform === "win32" ? "junction" : "dir",
  );
  const currentResult = runProcess(
    process.execPath,
    ["scripts/versioning/check-pr.mjs"],
    repo,
    {
      GITHUB_REPOSITORY: "x3nony4/orch4matt",
      PR_BODY: "",
      PR_HEAD_REF: "fix/17-workflow-contract",
      PR_HEAD_REPO: "x3nony4/orch4matt",
      PR_MERGE_BASE_ROOT: mergeBaseRoot,
      PR_ROOT: prRoot,
    },
  );
  assert.equal(
    currentResult.status,
    0,
    `${currentResult.stdout}\n${currentResult.stderr}`,
  );
  assert.match(currentResult.stdout, /pr-scoped/);
  assert.doesNotMatch(currentResult.stdout, /inherited/);
});

test("architecture and repository policy identify the manifest and changeset exemption", async () => {
  const [adr, policy] = await Promise.all([
    readFile(
      path.join(
        worktreeRoot,
        "docs",
        "adr",
        "0005-layered-verification-and-workflow-contracts.md",
      ),
      "utf8",
    ),
    readFile(path.join(worktreeRoot, "docs", "repository-policy.md"), "utf8"),
  ]);

  assert.match(adr, /`\.github\/required-checks\.json`/);
  assert.match(adr, /`skip-changeset`/);
  assert.match(adr, /`pnpm workflows:rehearse`/);

  assert.match(policy, /`\.github\/required-checks\.json`/);
  assert.match(policy, /`Contracts`/);
  assert.match(policy, /`pnpm workflows:rehearse`/);
});

test("workflow contracts reject unsafe required pull request checkouts", async (t) => {
  await t.test("a checkout pinned to the pull request base", async (t) => {
    const root = await createContractFixture(t, {
      checkoutRef: "${{ github.event.pull_request.base.sha }}",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ref/i);
    assert.match(result.stderr, /base|merge/i);
  });

  await t.test("a write-capable workflow token", async (t) => {
    const root = await createContractFixture(t, {
      permissions: "contents: write",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /permissions/i);
    assert.match(result.stderr, /read-only|write/i);
  });

  await t.test("broader read-all permissions", async (t) => {
    const root = await createContractFixture(t, {
      permissions: "read-all",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /contents: read|only contents/i);
  });

  await t.test("an unrelated read permission scope", async (t) => {
    const root = await createContractFixture(t, {
      permissions: "checks: read",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /contents: read|only contents/i);
  });

  await t.test("a secret expression in a pull request workflow", async (t) => {
    const root = await createContractFixture(t, {
      run: "echo ${{ secrets.RELEASE_TOKEN }}",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /secrets?/i);
  });

  await t.test("an index-style secret expression", async (t) => {
    const root = await createContractFixture(t, {
      run: "echo ${{ secrets['RELEASE_TOKEN'] }}",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /secrets?/i);
  });

  await t.test(
    "an Action reference that is not pinned to a full SHA",
    async (t) => {
      const root = await createContractFixture(t, {
        checkoutUses: "actions/checkout@v7",
      });
      const result = runChecker(root);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /40-character commit SHA/i);
    },
  );

  await t.test("an unpinned Action in a flow-mapped step", async (t) => {
    const root = await createContractFixture(t, {
      additionalSteps: ["      - { uses: actions/upload-artifact@v4 }"],
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /actions\/upload-artifact@v4/);
    assert.match(result.stderr, /40-character commit SHA/i);
  });

  await t.test("an unpinned Action in a folded scalar", async (t) => {
    const root = await createContractFixture(t, {
      additionalSteps: ["      - uses: >-", "          example/action@main"],
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /example\/action@main/);
    assert.match(result.stderr, /40-character commit SHA/i);
  });

  await t.test("persisted checkout credentials", async (t) => {
    const root = await createContractFixture(t, {
      persistCredentials: "true",
    });
    const result = runChecker(root);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /persist-credentials: false/);
  });
});
