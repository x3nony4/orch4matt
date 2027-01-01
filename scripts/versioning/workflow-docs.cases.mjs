import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertLocalLinksResolve,
  fencedCodeBlocks,
  inlineCodeTokens,
} from "../test/markdown.mjs";
import {
  readVersionFixture,
  runVersionScript,
  writeChangeset,
  writeRepositoryFixture,
} from "./test-support.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(scriptDirectory, "../..");

test("pull request guidance exposes Changeset Check and the reasoned skip marker", async () => {
  const documents = await Promise.all([
    readFile(path.join(worktreeRoot, "CONTRIBUTING.md"), "utf8"),
    readFile(
      path.join(worktreeRoot, ".github", "pull_request_template.md"),
      "utf8",
    ),
    readFile(path.join(worktreeRoot, "README.md"), "utf8"),
    readFile(path.join(worktreeRoot, "README.en.md"), "utf8"),
  ]);

  for (const document of documents) {
    assert.match(document, /Changeset Check/);
    assert.match(document, /skip-changeset: <reason>/);
  }
});

test("version PR automation is trusted, least-privilege, pinned, and non-publishing", async () => {
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "version-pr.yml"),
    "utf8",
  );

  assert.match(workflow, /^name: Version PR$/m);

  const triggerSection = workflow.slice(
    workflow.indexOf("on:"),
    workflow.indexOf("permissions:"),
  );
  assert.match(
    triggerSection,
    /^on:\n  push:\n    branches:\n      - main\n*$/m,
  );
  for (const untrustedTrigger of [
    "pull_request:",
    "pull_request_target:",
    "workflow_run:",
    "issue_comment:",
    "repository_dispatch:",
  ]) {
    assert.ok(
      !triggerSection.includes(untrustedTrigger),
      `unexpected trigger: ${untrustedTrigger}`,
    );
  }

  const workflowDefaults = workflow.slice(0, workflow.indexOf("\njobs:\n"));
  assert.match(workflowDefaults, /^permissions:\n  contents: read$/m);
  assert.equal(workflowDefaults.match(/^permissions:/gm)?.length, 1);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(
    workflow,
    /^    permissions:\n      contents: write\n      pull-requests: write$/m,
  );
  assert.equal(workflow.match(/^\s*permissions:/gm)?.length, 2);
  assert.match(workflow, /timeout-minutes: 10/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /node-version-file: \.nvmrc/);
  assert.match(workflow, /cache: true/);
  assert.match(workflow, /install: false/);
  assert.match(workflow, /pnpm install --frozen-lockfile --ignore-scripts/);

  const actionUses = [...workflow.matchAll(/^\s+uses: (\S+)(.*)$/gm)];
  assert.equal(actionUses.length, 3);
  for (const [, reference, comment] of actionUses) {
    assert.match(reference, /@[0-9a-f]{40}$/);
    assert.match(comment.trim(), /^# v\d+\.\d+\.\d+$/);
  }
  assert.ok(
    actionUses.some(
      ([, reference, comment]) =>
        reference.startsWith(
          "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        ) && comment.trim() === "# v7.0.1",
    ),
  );
  assert.ok(
    actionUses.some(
      ([, reference, comment]) =>
        reference.startsWith(
          "pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1",
        ) && comment.trim() === "# v3.2.0",
    ),
  );
  assert.ok(
    actionUses.some(
      ([, reference, comment]) =>
        reference.startsWith(
          "changesets/action@8e7ff653316c02f4d48119ea3c54515d9625d65a",
        ) && comment.trim() === "# v2.2.0",
    ),
  );

  assert.match(workflow, /github-token: \$\{\{ github\.token \}\}/);
  assert.match(workflow, /version-script: pnpm version:prepare/);
  assert.match(workflow, /pr-base-branch: main/);
  assert.match(workflow, /create-github-releases: false/);
  assert.match(workflow, /push-git-tags: false/);

  const pullRequestTitle = workflow.match(/^\s+pr-title: "([^"]+)"$/m)?.[1];
  const commitMessage = workflow.match(/^\s+commit-message: "([^"]+)"$/m)?.[1];
  assert.ok(pullRequestTitle);
  assert.match(pullRequestTitle, /^chore\(release\): .{1,80}$/u);
  assert.equal(commitMessage, pullRequestTitle);

  for (const forbidden of [
    "publish-script:",
    "changeset publish",
    "npm publish",
    "pnpm publish",
    "gh pr merge",
    "gh pr review",
    "--admin",
    "--auto",
    "bypass",
    "secrets.",
  ]) {
    assert.ok(
      !workflow.includes(forbidden),
      `forbidden release capability: ${forbidden}`,
    );
  }
});

test("release PR operations guide records behavior, activation, approval, and rechecks", async () => {
  const guidePath = path.join(worktreeRoot, "docs", "release-pr-automation.md");
  const guide = await readFile(guidePath, "utf8");
  const codeTokens = inlineCodeTokens(guide);
  const shellCommands = fencedCodeBlocks(guide, "sh").join("\n");

  assert.match(guide, /^# Release PR automation$/m);
  for (const token of [
    "changeset-release/main",
    "pnpm version:prepare",
    "pnpm version:rehearse",
    "pnpm check",
    "can_approve_pull_request_reviews",
    "GITHUB_TOKEN",
    "pull_request_target",
  ]) {
    assert.ok(
      codeTokens.some((span) => span.includes(token)),
      `missing inline code token: ${token}`,
    );
  }
  assert.match(shellCommands, /gh api repos\/x3nony4\/orch4matt/);
  assert.match(shellCommands, /actions\/permissions\/workflow/);
  await assertLocalLinksResolve(guidePath, guide);
  assert.doesNotMatch(guide, /`can_approve_pull_request_reviews`: `false`/);
});

test("offline release PR rehearsal keeps one PR across empty, first, additional, and repeated triggers", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "orch4matt-release-pr-"));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const remote = path.join(root, "origin.git");
  const seed = path.join(root, "seed");
  const gitConfig = path.join(root, "empty.gitconfig");
  await writeFile(gitConfig, "");

  function runGit(args, cwd) {
    const result = spawnSync(
      "git",
      [
        "-c",
        "commit.gpgsign=false",
        "-c",
        "tag.gpgsign=false",
        "-c",
        "core.autocrlf=false",
        ...args,
      ],
      {
        cwd,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_EMAIL: "release-pr@example.invalid",
          GIT_AUTHOR_NAME: "Release PR rehearsal",
          GIT_COMMITTER_EMAIL: "release-pr@example.invalid",
          GIT_COMMITTER_NAME: "Release PR rehearsal",
          GIT_CONFIG_GLOBAL: gitConfig,
          GIT_CONFIG_NOSYSTEM: "1",
        },
      },
    );

    assert.equal(
      result.status,
      0,
      `git ${args.join(" ")} failed:\n${result.stderr}`,
    );
    return result.stdout.trim();
  }

  async function pendingChangesetIds(directory) {
    return (await readdir(path.join(directory, ".changeset")))
      .filter((name) => name.endsWith(".md"))
      .sort();
  }

  runGit(["init", "--bare", remote], root);
  runGit(["init", "-b", "main", seed], root);
  await writeRepositoryFixture(seed, { pluginManifests: true });
  runGit(["add", "--all"], seed);
  runGit(["commit", "-m", "chore: seed release rehearsal"], seed);
  runGit(["remote", "add", "origin", remote], seed);
  runGit(["push", "-u", "origin", "main"], seed);

  const pullRequests = [];
  let triggerCount = 0;

  async function triggerVersionPr() {
    triggerCount += 1;
    const runDirectory = path.join(root, `run-${triggerCount}`);
    runGit(
      ["clone", "--quiet", "--branch", "main", remote, runDirectory],
      root,
    );

    const pending = await pendingChangesetIds(runDirectory);
    if (pending.length === 0) {
      return {
        pending,
        pullRequest: null,
        created: false,
        runDirectory,
      };
    }

    const prepared = runVersionScript("prepare.mjs", runDirectory);
    assert.equal(prepared.status, 0, prepared.stderr);
    runGit(["add", "--all"], runDirectory);
    runGit(
      ["commit", "-m", "chore(release): 更新版本与变更日志"],
      runDirectory,
    );
    runGit(
      ["push", "--force", "origin", "HEAD:refs/heads/changeset-release/main"],
      runDirectory,
    );

    let pullRequest = pullRequests.find(
      (candidate) =>
        candidate.state === "open" &&
        candidate.head === "changeset-release/main" &&
        candidate.base === "main",
    );
    let created = false;
    if (!pullRequest) {
      created = true;
      pullRequest = {
        number: pullRequests.length + 1,
        title: "chore(release): 更新版本与变更日志",
        base: "main",
        head: "changeset-release/main",
        state: "open",
        updates: 0,
      };
      pullRequests.push(pullRequest);
    }
    pullRequest.updates += 1;

    return {
      pending,
      pullRequest,
      created,
      runDirectory,
      version: await readVersionFixture(runDirectory),
    };
  }

  const noChange = await triggerVersionPr();
  assert.deepEqual(noChange.pending, []);
  assert.equal(noChange.pullRequest, null);
  assert.equal(pullRequests.length, 0);
  assert.equal(
    runGit(["ls-remote", "--heads", remote, "changeset-release/main"], root),
    "",
  );

  await writeChangeset(
    seed,
    "compatible-fix",
    "patch",
    `
类别：修复
关联：#11

修正版本 PR 演练中的兼容性问题。
`,
  );
  runGit(["add", "--all"], seed);
  runGit(["commit", "-m", "fix: record first release change"], seed);
  runGit(["push", "origin", "main"], seed);

  const firstChange = await triggerVersionPr();
  assert.equal(firstChange.created, true);
  assert.equal(firstChange.pullRequest.number, 1);
  assert.equal(firstChange.version, "0.1.1");
  assert.equal(pullRequests.length, 1);
  assert.match(
    await readFile(path.join(firstChange.runDirectory, "CHANGELOG.md"), "utf8"),
    /## 0\.1\.1[\s\S]*### 修复[\s\S]*修正版本 PR 演练中的兼容性问题。/,
  );
  assert.equal(
    JSON.parse(
      await readFile(
        path.join(firstChange.runDirectory, ".claude-plugin", "plugin.json"),
        "utf8",
      ),
    ).version,
    "0.1.1",
  );

  await writeChangeset(
    seed,
    "new-capability",
    "minor",
    `
类别：新增
关联：#11

增加追加变更的演练能力。
`,
  );
  runGit(["add", "--all"], seed);
  runGit(["commit", "-m", "feat: record additional release change"], seed);
  runGit(["push", "origin", "main"], seed);

  const additionalChange = await triggerVersionPr();
  assert.equal(additionalChange.created, false);
  assert.equal(additionalChange.pullRequest, firstChange.pullRequest);
  assert.equal(additionalChange.version, "0.2.0");
  assert.equal(pullRequests.length, 1);
  const combinedChangelog = await readFile(
    path.join(additionalChange.runDirectory, "CHANGELOG.md"),
    "utf8",
  );
  assert.match(combinedChangelog, /^## 0\.2\.0$/m);
  assert.match(combinedChangelog, /增加追加变更的演练能力。/);
  assert.match(combinedChangelog, /修正版本 PR 演练中的兼容性问题。/);
  assert.equal(
    JSON.parse(
      await readFile(
        path.join(
          additionalChange.runDirectory,
          ".claude-plugin",
          "plugin.json",
        ),
        "utf8",
      ),
    ).version,
    "0.2.0",
  );
  const codexPlugin = JSON.parse(
    await readFile(
      path.join(additionalChange.runDirectory, ".codex-plugin", "plugin.json"),
      "utf8",
    ),
  );
  assert.equal(Object.hasOwn(codexPlugin, "version"), false);
  const versionBranches = runGit(["ls-remote", "--heads", remote], root)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split(/\s+/)[1])
    .filter((ref) => ref.startsWith("refs/heads/changeset-release/"));
  assert.deepEqual(versionBranches, ["refs/heads/changeset-release/main"]);

  const repeatedTrigger = await triggerVersionPr();
  assert.equal(repeatedTrigger.created, false);
  assert.equal(repeatedTrigger.pullRequest, firstChange.pullRequest);
  assert.equal(repeatedTrigger.version, "0.2.0");
  assert.equal(pullRequests.length, 1);
  assert.equal(repeatedTrigger.pullRequest.updates, 3);

  const mergeDirectory = path.join(root, "merge");
  runGit(
    [
      "clone",
      "--quiet",
      "--branch",
      "changeset-release/main",
      remote,
      mergeDirectory,
    ],
    root,
  );
  runGit(["push", "origin", "HEAD:main"], mergeDirectory);
  firstChange.pullRequest.state = "merged";

  const afterMerge = await triggerVersionPr();
  assert.deepEqual(afterMerge.pending, []);
  assert.equal(afterMerge.pullRequest, null);
  assert.equal(pullRequests.length, 1);
  assert.equal(
    pullRequests.filter((pullRequest) => pullRequest.state === "open").length,
    0,
  );
});

test("repository wiring exposes separate entry points and a pinned read-only PR check", async () => {
  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );
  assert.equal(packageJson.version, "0.1.0");
  assert.equal(packageJson.private, true);
  assert.equal(packageJson.scripts.changeset, "changeset");
  assert.equal(
    packageJson.scripts["version:prepare"],
    "node scripts/versioning/prepare.mjs",
  );

  const changesetsConfig = JSON.parse(
    await readFile(
      path.join(worktreeRoot, ".changeset", "config.json"),
      "utf8",
    ),
  );
  assert.equal(changesetsConfig.privatePackages.version, true);
  assert.equal(changesetsConfig.privatePackages.tag, false);

  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "changeset-check.yml"),
    "utf8",
  );
  const triggerSection = workflow.slice(
    workflow.indexOf("on:"),
    workflow.indexOf("permissions:"),
  );
  assert.match(triggerSection, /^  pull_request:$/m);
  assert.doesNotMatch(workflow, /pull_request_target/);
  for (const eventType of ["opened", "synchronize", "reopened", "edited"]) {
    assert.match(triggerSection, new RegExp(`^      - ${eventType}$`, "m"));
  }
  assert.match(workflow, /^permissions:\n  contents: read$/m);
  assert.doesNotMatch(workflow, /^\s+[a-z-]+:\s+write$/m);
  assert.doesNotMatch(workflow, /\bsecrets\./);
  assert.match(workflow, /cancel-in-progress: true/);

  const checkoutInputs = workflow.match(
    /- name: [^\n]+\n        uses: actions\/checkout@[^\n]+\n        with:\n((?:          [^\n]+\n)+)/,
  )?.[1];
  assert.ok(checkoutInputs, "actions/checkout inputs were not found");
  assert.match(checkoutInputs, /^          fetch-depth: 0$/m);
  assert.match(checkoutInputs, /^          persist-credentials: false$/m);
  assert.doesNotMatch(checkoutInputs, /^          ref:/m);
  assert.doesNotMatch(
    workflow,
    /github\.event\.pull_request\.base\.sha|refs\/pull\/\$\{PR_NUMBER\}\/head/,
  );

  const actionUses = [...workflow.matchAll(/^\s+uses: (\S+)(.*)$/gm)];
  assert.equal(actionUses.length, 3);
  for (const [, reference, comment] of actionUses) {
    assert.match(reference, /@[0-9a-f]{40}$/);
    assert.match(comment.trim(), /^# v\d+\.\d+\.\d+$/);
  }
  assert.ok(
    actionUses.some(([, reference]) =>
      reference.startsWith(
        "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      ),
    ),
  );
  assert.ok(
    actionUses.some(([, reference]) =>
      reference.startsWith(
        "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce",
      ),
    ),
  );
  assert.ok(
    actionUses.some(([, reference]) =>
      reference.startsWith(
        "pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115",
      ),
    ),
  );

  assert.match(
    workflow,
    /WORKTREE_ROOT: \$\{\{ runner\.temp \}\}\/changeset-check/,
  );
  assert.match(workflow, /git rev-parse --verify HEAD\^1/);
  assert.match(workflow, /git rev-parse --verify HEAD\^2/);
  assert.match(workflow, /git merge-base "\$\{base_parent\}" "\$\{pr_head\}"/);
  assert.match(
    workflow,
    /git worktree add --detach "\$\{WORKTREE_ROOT\}\/pr" "\$\{pr_head\}"/,
  );
  assert.match(
    workflow,
    /git worktree add --detach "\$\{WORKTREE_ROOT\}\/merge-base" "\$\{merge_base\}"/,
  );

  const installCommands = [...workflow.matchAll(/pnpm install[^\n]*/g)];
  assert.equal(installCommands.length, 1);
  assert.match(installCommands[0][0], /--frozen-lockfile/);
  assert.match(installCommands[0][0], /--ignore-scripts/);
  assert.equal(
    workflow.match(
      /working-directory: \$\{\{ runner\.temp \}\}\/changeset-check\/pr/g,
    )?.length,
    2,
  );
  assert.match(workflow, /run: node scripts\/versioning\/check-pr\.mjs/);
  assert.match(
    workflow,
    /PR_ROOT: \$\{\{ runner\.temp \}\}\/changeset-check\/pr/,
  );
  assert.match(
    workflow,
    /PR_MERGE_BASE_ROOT: \$\{\{ runner\.temp \}\}\/changeset-check\/merge-base/,
  );
  assert.doesNotMatch(
    workflow,
    /node base\/scripts\/versioning\/check-pr\.mjs/,
  );
  assert.equal(workflow.match(/uses: actions\/checkout@/g)?.length, 1);
});

test("Changeset Check uses the exact repository Node pin", async () => {
  const nodePin = (
    await readFile(path.join(worktreeRoot, ".nvmrc"), "utf8")
  ).trim();
  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "changeset-check.yml"),
    "utf8",
  );
  const setupNodeInputs = workflow.match(
    /- name: Set up Node\.js\n        uses: actions\/setup-node@[^\n]+\n        with:\n((?:          [^\n]+\n)+)/,
  )?.[1];

  assert.match(nodePin, /^\d+\.\d+\.\d+$/);
  assert.equal(packageJson.engines?.node, nodePin);
  assert.ok(setupNodeInputs, "actions/setup-node inputs were not found");
  assert.doesNotMatch(setupNodeInputs, /node-version-file:/);
  assert.match(
    setupNodeInputs,
    new RegExp(
      `^          node-version: ${nodePin.replaceAll(".", "\\.")}$`,
      "m",
    ),
  );
});

test("Changeset Check derives pnpm from packageManager without an independent pin", async () => {
  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "changeset-check.yml"),
    "utf8",
  );
  const pnpmSetup = workflow.match(
    /- name: Set up pnpm\n        uses: pnpm\/action-setup@[^\n]+\n(?:        with:\n(?:          [^\n]+\n)*)?/,
  )?.[0];

  assert.match(packageJson.packageManager, /^pnpm@\d+\.\d+\.\d+$/);
  assert.ok(pnpmSetup, "pnpm/action-setup step was not found");
  assert.doesNotMatch(pnpmSetup, /^          version:/m);
});

test("repository policy records the live six-check protected-branch state", async () => {
  const guide = await readFile(
    path.join(worktreeRoot, "docs", "repository-policy.md"),
    "utf8",
  );
  const jsonBlocks = fencedCodeBlocks(guide, "json").map((block) =>
    JSON.parse(block),
  );
  const protection = jsonBlocks.find(
    (block) => block.required_status_checks !== undefined,
  );
  const mergeSettings = jsonBlocks.find(
    (block) => block.allow_squash_merge !== undefined,
  );

  assert.match(guide, /^# Repository merge policy$/m);
  assert.ok(protection, "branch-protection JSON payload is missing");
  assert.ok(mergeSettings, "merge-settings JSON payload is missing");
  assert.deepEqual(mergeSettings, {
    allow_squash_merge: true,
    allow_merge_commit: false,
    allow_rebase_merge: false,
    squash_merge_commit_title: "PR_TITLE",
    delete_branch_on_merge: true,
    allow_auto_merge: false,
  });
  assert.equal(protection.required_status_checks.strict, false);
  assert.deepEqual(
    [...protection.required_status_checks.contexts].sort(),
    [
      "PR title",
      "Quality checks (Ubuntu)",
      "Reference paths (ubuntu-latest)",
      "Reference paths (windows-latest)",
      "Reference paths (macos-latest)",
      "Changeset Check",
    ].sort(),
  );
  assert.equal(protection.enforce_admins, true);
  assert.deepEqual(protection.required_pull_request_reviews, {
    dismiss_stale_reviews: false,
    require_code_owner_reviews: false,
    required_approving_review_count: 0,
    require_last_push_approval: false,
  });
  assert.equal(protection.required_linear_history, true);
  assert.equal(protection.required_conversation_resolution, true);
  assert.equal(protection.allow_force_pushes, false);
  assert.equal(protection.allow_deletions, false);
  assert.doesNotMatch(
    guide,
    /not implied that they are already active|proposed branch-protection|not required until/i,
  );
});

test("release documentation records the commands, metadata contract, and tradeoffs", async () => {
  const guidePath = path.join(worktreeRoot, "docs", "agents", "release.md");
  const guide = await readFile(guidePath, "utf8");
  const codeTokens = inlineCodeTokens(guide);

  for (const token of [
    "pnpm changeset",
    "pnpm version:prepare",
    "--approve-1-0",
    "pnpm version:verify",
    "pnpm version:rehearse",
    "skip-changeset",
    "pull_request",
    "--ignore-scripts",
    "changeset-release/",
    ".claude-plugin/plugin.json",
    ".codex-plugin/plugin.json",
  ]) {
    assert.ok(
      codeTokens.some((span) => span.includes(token)),
      `missing release guide token: ${token}`,
    );
  }
  assert.ok(
    fencedCodeBlocks(guide).some((block) =>
      block.includes("skip-changeset: <reason>"),
    ),
  );
  await assertLocalLinksResolve(guidePath, guide);

  const adr = await readFile(
    path.join(worktreeRoot, "docs", "adr", "0004-version-and-release.md"),
    "utf8",
  );
  assert.match(adr, /^# ADR 0004:/);
  for (const heading of [
    "## Context",
    "## Decision",
    "## Alternatives",
    "## Consequences",
  ]) {
    assert.match(adr, new RegExp(`^${heading}$`, "m"));
  }
  assert.ok((adr.match(/^\d+\. \*\*/gm) ?? []).length >= 7);
  for (const token of [
    "@changesets/cli",
    "package.json",
    "CHANGELOG.md",
    "pnpm version:prepare",
    ".github/workflows/version-pr.yml",
    ".github/workflows/release.yml",
  ]) {
    assert.ok(adr.includes(token), `missing ADR token: ${token}`);
  }
  assert.doesNotMatch(guide, /pull_request_target/);
  assert.doesNotMatch(adr, /pull_request_target/);
  assert.doesNotMatch(
    guide,
    /trusted base (?:lockfile|revision|SHA)|base revision's checker/,
  );
  assert.doesNotMatch(
    adr,
    /trusted base (?:lockfile|revision|SHA)|base revision's checker/,
  );
});

test("skill evaluation uses the canonical report vocabulary", async () => {
  const guide = await readFile(
    path.join(worktreeRoot, "docs", "skill-evaluation.md"),
    "utf8",
  );

  for (const result of ["Pass", "Fail", "Not run", "Not applicable"]) {
    assert.match(guide, new RegExp(`^\\| \`${result}\`\\s+\\|`, "m"));
  }
  assert.doesNotMatch(guide, /\b(?:PASS|FAIL|NOT RUN|N\/A)\b/);
});
