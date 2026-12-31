import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(scriptDirectory, "../..");

async function createFixture(t, version = "0.1.0") {
  const directory = await mkdtemp(path.join(tmpdir(), "orch4matt-versioning-"));

  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });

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

  return directory;
}

async function writeChangeset(directory, id, bump, body) {
  await writeFile(
    path.join(directory, ".changeset", `${id}.md`),
    `---\n"orch4matt": ${bump}\n---\n\n${body.trim()}\n`,
  );
}

function runVersionScript(script, cwd, args = [], env = {}) {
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

async function readVersionFixture(directory) {
  const packageJson = JSON.parse(
    await readFile(path.join(directory, "package.json"), "utf8"),
  );
  return packageJson.version;
}

test("version preparation is a no-op when there are no pending changesets", async (t) => {
  const fixture = await createFixture(t);

  const result = runVersionScript("prepare.mjs", fixture);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /没有待发布的 Changeset/);
  assert.equal(await readVersionFixture(fixture), "0.1.0");
  await assert.rejects(access(path.join(fixture, "CHANGELOG.md")));
});

test("a compatible fix bumps the 0.x patch version and is consumed once", async (t) => {
  const fixture = await createFixture(t);
  await writeChangeset(
    fixture,
    "compatible-fix",
    "patch",
    `
类别：修复
关联：#10

修正兼容性问题。
`,
  );

  const firstRun = runVersionScript("prepare.mjs", fixture);

  assert.equal(firstRun.status, 0, firstRun.stderr);
  assert.equal(await readVersionFixture(fixture), "0.1.1");
  await assert.rejects(
    access(path.join(fixture, ".changeset", "compatible-fix.md")),
  );

  const changelog = await readFile(path.join(fixture, "CHANGELOG.md"), "utf8");
  assert.match(changelog, /^# orch4matt\n/);
  assert.match(changelog, /^## 0\.1\.1$/m);
  assert.match(changelog, /^### 修复$/m);
  assert.match(changelog, /修正兼容性问题。/);
  assert.match(changelog, /来源：`compatible-fix`/);
  assert.match(changelog, /关联：#10/);

  const secondRun = runVersionScript("prepare.mjs", fixture);

  assert.equal(secondRun.status, 0, secondRun.stderr);
  assert.match(secondRun.stdout, /没有待发布的 Changeset/);
  assert.equal(await readVersionFixture(fixture), "0.1.1");
  assert.equal(
    (await readdir(path.join(fixture, ".changeset"))).filter((name) =>
      name.endsWith(".md"),
    ).length,
    0,
  );
  assert.equal(
    (await readFile(path.join(fixture, "CHANGELOG.md"), "utf8")).match(
      /^## 0\.1\.1$/gm,
    )?.length,
    1,
  );
});

test("successive releases keep separate changelog sections", async (t) => {
  const fixture = await createFixture(t);
  await writeChangeset(
    fixture,
    "first-release",
    "patch",
    `
类别：修复
关联：#10

首批用户修复。
`,
  );

  const firstRun = runVersionScript("prepare.mjs", fixture);
  assert.equal(firstRun.status, 0, firstRun.stderr);

  await writeChangeset(
    fixture,
    "second-release",
    "minor",
    `
类别：新增
关联：x3nony4/orch4matt#10

第二批用户能力。
`,
  );

  const secondRun = runVersionScript("prepare.mjs", fixture);
  assert.equal(secondRun.status, 0, secondRun.stderr);
  assert.equal(await readVersionFixture(fixture), "0.2.0");

  const changelog = await readFile(path.join(fixture, "CHANGELOG.md"), "utf8");
  assert.match(
    changelog,
    /## 0\.2\.0[\s\S]*第二批用户能力。[\s\S]*\n\n## 0\.1\.1\n/,
  );
  assert.match(changelog, /首批用户修复。/);
});

test("0.x capabilities and breaking changes bump minor and organize the Chinese changelog", async (t) => {
  const fixture = await createFixture(t);
  await writeChangeset(
    fixture,
    "new-capability",
    "minor",
    `
类别：新增
关联：#10

提供独立的版本准备入口。
`,
  );
  await writeChangeset(
    fixture,
    "behavior-adjustment",
    "minor",
    `
类别：变更
关联：#10

统一版本相关的提示信息。
`,
  );
  await writeChangeset(
    fixture,
    "compatibility-fix",
    "patch",
    `
类别：修复
关联：#10

修正兼容性问题。
`,
  );
  await writeChangeset(
    fixture,
    "breaking-change",
    "minor",
    `
类别：破坏性变更
关联：#10

移除旧的发布入口。
迁移说明：改用 \`pnpm version:prepare\` 准备候选版本。
`,
  );

  const result = runVersionScript("prepare.mjs", fixture);

  assert.equal(result.status, 0, result.stderr);
  assert.equal(await readVersionFixture(fixture), "0.2.0");
  const changelog = await readFile(path.join(fixture, "CHANGELOG.md"), "utf8");
  const headings = ["新增", "变更", "修复", "破坏性变更"].map((category) =>
    changelog.indexOf(`### ${category}`),
  );

  assert.ok(
    headings.every((index) => index >= 0),
    changelog,
  );
  assert.deepEqual(
    [...headings].sort((left, right) => left - right),
    headings,
  );
  assert.match(changelog, /提供独立的版本准备入口。/);
  assert.match(changelog, /统一版本相关的提示信息。/);
  assert.match(changelog, /修正兼容性问题。/);
  assert.match(changelog, /移除旧的发布入口。/);
  assert.match(
    changelog,
    /迁移说明：改用 `pnpm version:prepare` 准备候选版本。/,
  );
  assert.equal(
    (await readdir(path.join(fixture, ".changeset"))).filter((name) =>
      name.endsWith(".md"),
    ).length,
    0,
  );
});

test("impact categories must match their required SemVer bump", async (t) => {
  const cases = [
    {
      id: "breaking-with-patch",
      bump: "patch",
      category: "破坏性变更",
      migration: "迁移说明：改用新的公共接口。",
    },
    {
      id: "feature-with-patch",
      bump: "patch",
      category: "新增",
      migration: "",
    },
    {
      id: "change-with-patch",
      bump: "patch",
      category: "变更",
      migration: "",
    },
    {
      id: "fix-with-minor",
      bump: "minor",
      category: "修复",
      migration: "",
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.id, async (t) => {
      const fixture = await createFixture(t);
      await writeChangeset(
        fixture,
        scenario.id,
        scenario.bump,
        `
类别：${scenario.category}
关联：#10

影响说明。
${scenario.migration}
`,
      );

      const result = runVersionScript("prepare.mjs", fixture);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /类别/);
      assert.equal(await readVersionFixture(fixture), "0.1.0");
      await access(path.join(fixture, ".changeset", `${scenario.id}.md`));
      await assert.rejects(access(path.join(fixture, "CHANGELOG.md")));
    });
  }
});

test("changeset metadata must lead the summary and include an association", async (t) => {
  await t.test("category after body text", async (t) => {
    const fixture = await createFixture(t);
    await writeChangeset(
      fixture,
      "late-category",
      "patch",
      `
先写说明。

类别：修复
关联：#10
`,
    );

    const result = runVersionScript("prepare.mjs", fixture);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /类别/);
    assert.equal(await readVersionFixture(fixture), "0.1.0");
  });

  await t.test("missing association", async (t) => {
    const fixture = await createFixture(t);
    await writeChangeset(
      fixture,
      "missing-association",
      "patch",
      `
类别：修复

缺少关联行。
`,
    );

    const result = runVersionScript("prepare.mjs", fixture);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /关联/);
    assert.equal(await readVersionFixture(fixture), "0.1.0");
  });

  await t.test("malformed association", async (t) => {
    const fixture = await createFixture(t);
    await writeChangeset(
      fixture,
      "malformed-association",
      "patch",
      `
类别：修复
关联：not-an-issue

关联必须指向 Issue 或 PR。
`,
    );

    const result = runVersionScript("prepare.mjs", fixture);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /关联/);
    assert.equal(await readVersionFixture(fixture), "0.1.0");
  });
});

test("a breaking change without migration notes is rejected before files change", async (t) => {
  const fixture = await createFixture(t);
  await writeChangeset(
    fixture,
    "missing-migration",
    "minor",
    `
类别：破坏性变更
关联：#10

移除旧的发布入口。
`,
  );

  const result = runVersionScript("prepare.mjs", fixture);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /迁移说明/);
  assert.equal(await readVersionFixture(fixture), "0.1.0");
  await access(path.join(fixture, ".changeset", "missing-migration.md"));
  await assert.rejects(access(path.join(fixture, "CHANGELOG.md")));
});

test("a post-CLI metadata failure restores versions, changelog, and consumed records", async (t) => {
  const fixture = await createFixture(t);
  await mkdir(path.join(fixture, ".claude-plugin"));
  await writeFile(
    path.join(fixture, ".claude-plugin", "plugin.json"),
    "{ invalid json\n",
  );
  await writeChangeset(
    fixture,
    "rollback-after-version",
    "patch",
    `
类别：修复
关联：#10

验证失败时恢复完整状态。
`,
  );

  const result = runVersionScript("prepare.mjs", fixture);

  assert.notEqual(result.status, 0);
  assert.equal(await readVersionFixture(fixture), "0.1.0");
  await access(path.join(fixture, ".changeset", "rollback-after-version.md"));
  await assert.rejects(access(path.join(fixture, "CHANGELOG.md")));
  assert.equal(
    await readFile(path.join(fixture, ".claude-plugin", "plugin.json"), "utf8"),
    "{ invalid json\n",
  );
});

test("1.0.0 requires an explicit decision while later major bumps follow SemVer", async (t) => {
  const fixture = await createFixture(t);
  await writeChangeset(
    fixture,
    "one-point-zero",
    "major",
    `
类别：破坏性变更
关联：#10

发布稳定的 1.0.0 公共接口。
迁移说明：升级前查看完整迁移指南。
`,
  );

  const blocked = runVersionScript("prepare.mjs", fixture);

  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stderr, /--approve-1-0/);
  assert.equal(await readVersionFixture(fixture), "0.1.0");
  await access(path.join(fixture, ".changeset", "one-point-zero.md"));

  const approved = runVersionScript("prepare.mjs", fixture, ["--approve-1-0"]);

  assert.equal(approved.status, 0, approved.stderr);
  assert.equal(await readVersionFixture(fixture), "1.0.0");
  await assert.rejects(
    access(path.join(fixture, ".changeset", "one-point-zero.md")),
  );

  const stableFixture = await createFixture(t, "1.0.0");
  await writeChangeset(
    stableFixture,
    "stable-major",
    "major",
    `
类别：破坏性变更
关联：#10

移除已弃用的公共接口。
迁移说明：改用新的公共接口。
`,
  );

  const stableResult = runVersionScript("prepare.mjs", stableFixture);

  assert.equal(stableResult.status, 0, stableResult.stderr);
  assert.equal(await readVersionFixture(stableFixture), "2.0.0");
});

test("existing plugin metadata follows the root version and drift is detectable", async (t) => {
  const fixture = await createFixture(t);
  await mkdir(path.join(fixture, ".claude-plugin"));
  await mkdir(path.join(fixture, ".codex-plugin"));
  await writeFile(
    path.join(fixture, ".claude-plugin", "plugin.json"),
    `${JSON.stringify(
      {
        name: "orch4matt",
        version: "0.1.0",
        description: "Claude plugin metadata",
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    path.join(fixture, ".codex-plugin", "plugin.json"),
    `${JSON.stringify(
      {
        name: "orch4matt",
        description: "Codex plugin metadata",
      },
      null,
      2,
    )}\n`,
  );
  await writeChangeset(
    fixture,
    "metadata-sync",
    "patch",
    `
类别：修复
关联：#10

同步现有的插件版本字段。
`,
  );

  const prepare = runVersionScript("prepare.mjs", fixture);

  assert.equal(prepare.status, 0, prepare.stderr);
  const claudePlugin = JSON.parse(
    await readFile(path.join(fixture, ".claude-plugin", "plugin.json"), "utf8"),
  );
  const codexPlugin = JSON.parse(
    await readFile(path.join(fixture, ".codex-plugin", "plugin.json"), "utf8"),
  );
  assert.equal(claudePlugin.version, "0.1.1");
  assert.equal(claudePlugin.description, "Claude plugin metadata");
  assert.equal(Object.hasOwn(codexPlugin, "version"), false);
  await assert.rejects(
    access(path.join(fixture, ".codex-plugin", "marketplace.json")),
  );

  const verified = runVersionScript("verify.mjs", fixture);
  assert.equal(verified.status, 0, verified.stderr);

  const changelogPath = path.join(fixture, "CHANGELOG.md");
  const changelog = await readFile(changelogPath, "utf8");
  await rm(changelogPath);
  const missingChangelog = runVersionScript("verify.mjs", fixture);
  assert.notEqual(missingChangelog.status, 0);
  assert.match(missingChangelog.stderr, /CHANGELOG\.md/);
  await writeFile(changelogPath, changelog);

  const packageJson = JSON.parse(
    await readFile(path.join(fixture, "package.json"), "utf8"),
  );
  packageJson.version = "0.1.2";
  await writeFile(
    path.join(fixture, "package.json"),
    `${JSON.stringify(packageJson, null, 2)}\n`,
  );

  const drifted = runVersionScript("verify.mjs", fixture);
  assert.notEqual(drifted.status, 0);
  assert.match(drifted.stderr, /\.claude-plugin\/plugin\.json/);
  assert.doesNotMatch(drifted.stderr, /\.codex-plugin\/plugin\.json/);
  assert.match(drifted.stderr, /CHANGELOG\.md/);
});

test("the PR check requires a changeset or an explained skip exemption", async (t) => {
  const fixture = await createFixture(t);

  const missing = runVersionScript("check-pr.mjs", fixture);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Changeset/);
  assert.match(missing.stderr, /skip-changeset/);
  assert.match(missing.stderr, /skip-changeset: 原因/);

  const unexplainedSkip = runVersionScript("check-pr.mjs", fixture, [], {
    PR_BODY: "这是一次纯内部维护。",
    PR_HEAD_REF: "chore/internal-cleanup",
  });
  assert.notEqual(unexplainedSkip.status, 0);
  assert.match(unexplainedSkip.stderr, /未发现本次 PR 新增或修改的 Changeset/);

  const skipWithoutReason = runVersionScript("check-pr.mjs", fixture, [], {
    PR_BODY: "skip-changeset:",
    PR_HEAD_REF: "chore/internal-cleanup",
  });
  assert.notEqual(skipWithoutReason.status, 0);
  assert.match(skipWithoutReason.stderr, /缺少说明/);

  const explainedSkip = runVersionScript("check-pr.mjs", fixture, [], {
    PR_BODY: "skip-changeset: 仅调整内部脚本结构。",
    PR_HEAD_REF: "chore/internal-cleanup",
  });
  assert.equal(explainedSkip.status, 0, explainedSkip.stderr);
  assert.match(explainedSkip.stdout, /skip-changeset/);

  const versionPullRequest = runVersionScript("check-pr.mjs", fixture, [], {
    PR_BODY: "",
    PR_AUTHOR: "github-actions[bot]",
    PR_HEAD_REPO: "x3nony4/orch4matt",
    PR_HEAD_REF: "changeset-release/main",
    GITHUB_REPOSITORY: "x3nony4/orch4matt",
  });
  assert.equal(versionPullRequest.status, 0, versionPullRequest.stderr);
  assert.match(versionPullRequest.stdout, /自动版本 PR/);

  const spoofedVersionPullRequest = runVersionScript(
    "check-pr.mjs",
    fixture,
    [],
    {
      PR_BODY: "",
      PR_AUTHOR: "contributor",
      PR_HEAD_REPO: "x3nony4/orch4matt",
      PR_HEAD_REF: "changeset-release/main",
      GITHUB_REPOSITORY: "x3nony4/orch4matt",
    },
  );
  assert.notEqual(spoofedVersionPullRequest.status, 0);

  await writeChangeset(
    fixture,
    "documented-change",
    "patch",
    `
类别：修复
关联：#10

记录用户可感知的修复。
`,
  );
  const withChangeset = runVersionScript("check-pr.mjs", fixture, [], {
    PR_BODY: "Refs #10",
    PR_HEAD_REF: "fix/10-release-check",
  });
  assert.equal(withChangeset.status, 0, withChangeset.stderr);
  assert.match(withChangeset.stdout, /documented-change/);
});

test("the PR check only accepts valid changesets introduced since the merge-base", async (t) => {
  const mergeBaseFixture = await createFixture(t);
  const pullRequestFixture = await createFixture(t);
  const earlierChange = `
类别：新增
关联：#9

这是 base 上已有的待发布记录。
`;
  await writeChangeset(
    mergeBaseFixture,
    "earlier-change",
    "minor",
    earlierChange,
  );
  await writeChangeset(
    pullRequestFixture,
    "earlier-change",
    "minor",
    earlierChange,
  );

  const environment = {
    PR_MERGE_BASE_ROOT: mergeBaseFixture,
    PR_BODY: "",
    PR_HEAD_REF: "fix/10-follow-up",
    PR_ROOT: pullRequestFixture,
  };
  const inherited = runVersionScript(
    "check-pr.mjs",
    pullRequestFixture,
    [],
    environment,
  );

  assert.notEqual(inherited.status, 0);
  assert.match(inherited.stderr, /未发现本次 PR 新增或修改的 Changeset/);

  await writeFile(
    path.join(pullRequestFixture, ".changeset", "empty.md"),
    "\n",
  );
  const malformed = runVersionScript(
    "check-pr.mjs",
    pullRequestFixture,
    [],
    environment,
  );

  assert.notEqual(malformed.status, 0);
  assert.match(malformed.stderr, /类别/);

  await rm(path.join(pullRequestFixture, ".changeset", "empty.md"));
  await writeChangeset(
    pullRequestFixture,
    "pull-request-change",
    "patch",
    `
类别：修复
关联：#10

只校验本次 PR 引入的有效记录。
`,
  );
  const valid = runVersionScript(
    "check-pr.mjs",
    pullRequestFixture,
    [],
    environment,
  );

  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /pull-request-change/);
  assert.doesNotMatch(valid.stdout, /earlier-change/);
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
  const guide = await readFile(
    path.join(worktreeRoot, "docs", "release-pr-automation.md"),
    "utf8",
  );

  assert.match(guide, /^# Release PR automation$/m);
  for (const heading of [
    "## Verified behavior",
    "## Permissions and repository setting",
    "## Isolation and trust boundary",
    "## Manual approval and reruns",
    "## Post-default-branch verification",
    "## Known limitations",
  ]) {
    assert.match(guide, new RegExp(`^${heading}$`, "m"));
  }

  const normalizedGuide = guide.replace(/\*\*/g, "").replace(/\s+/g, " ");
  for (const required of [
    ".github/workflows/version-pr.yml",
    "changeset-release/main",
    "changesets/action",
    "v2.2.0",
    "8e7ff653316c02f4d48119ea3c54515d9625d65a",
    "chore(release): 更新版本与变更日志",
    "pnpm version:prepare",
    "pnpm version:rehearse",
    "pnpm check",
    "contents: read",
    "contents: write",
    "pull-requests: write",
    "Allow GitHub Actions to create and approve pull requests",
    "Settings > Actions > General",
    "can_approve_pull_request_reviews",
    "GITHUB_TOKEN",
    "pull_request_target",
    "pull request merge commit",
    "merge commit parents",
    "PR tree",
    "lifecycle scripts disabled",
    "full-SHA",
    "Approve and run workflows",
    "Re-run all jobs",
    "Close pull request",
    "Reopen pull request",
    "untrusted",
    "No workflow run or pull request",
  ]) {
    assert.ok(
      normalizedGuide.includes(required),
      `missing operations guide term: ${required}`,
    );
  }
  assert.doesNotMatch(normalizedGuide, /trusted base revision/);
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
  await writeFile(
    path.join(seed, "package.json"),
    `${JSON.stringify(
      {
        name: "orch4matt",
        version: "0.1.0",
        private: true,
        type: "module",
      },
      null,
      2,
    )}\n`,
  );
  await mkdir(path.join(seed, ".changeset"));
  await writeFile(
    path.join(seed, ".changeset", "config.json"),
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
  await mkdir(path.join(seed, ".claude-plugin"));
  await writeFile(
    path.join(seed, ".claude-plugin", "plugin.json"),
    `${JSON.stringify(
      {
        name: "orch4matt",
        version: "0.1.0",
      },
      null,
      2,
    )}\n`,
  );
  await mkdir(path.join(seed, ".codex-plugin"));
  await writeFile(
    path.join(seed, ".codex-plugin", "plugin.json"),
    `${JSON.stringify(
      {
        name: "orch4matt",
      },
      null,
      2,
    )}\n`,
  );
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

test("repository merge policy records merge settings, observed checks, and rechecks", async () => {
  const guide = await readFile(
    path.join(worktreeRoot, "docs", "repository-policy.md"),
    "utf8",
  );

  assert.match(guide, /^# Repository merge policy$/m);
  for (const heading of [
    "## Merge settings",
    "## Branch protection",
    "## Proposed branch-protection payload",
    "## Post-default-branch rechecks",
  ]) {
    assert.match(guide, new RegExp(`^${heading}$`, "m"));
  }

  for (const required of [
    "allow_squash_merge: true",
    "allow_merge_commit: false",
    "allow_rebase_merge: false",
    'squash_merge_commit_title: "PR_TITLE"',
    "delete_branch_on_merge: true",
    "allow_auto_merge: false",
    "required_approving_review_count: 0",
    "required_conversation_resolution: true",
    "required_linear_history: true",
    "allow_force_pushes: false",
    "allow_deletions: false",
    "enforce_admins: true",
    "signatures",
    "merge queue",
    "`Changeset Check` is not required until",
    "PR title",
    "Quality checks (Ubuntu)",
    "Reference paths (ubuntu-latest)",
    "Reference paths (windows-latest)",
    "Reference paths (macos-latest)",
    "read back",
  ]) {
    assert.ok(
      guide.includes(required),
      `missing merge policy term: ${required}`,
    );
  }
});

test("release documentation records the commands, metadata contract, and tradeoffs", async () => {
  const guide = await readFile(
    path.join(worktreeRoot, "docs", "agents", "release.md"),
    "utf8",
  );

  for (const required of [
    "pnpm changeset",
    "类别：",
    "关联：",
    "迁移说明：",
    "pnpm version:prepare",
    "--approve-1-0",
    "pnpm version:verify",
    "pnpm version:rehearse",
    "skip-changeset",
    "skip-changeset: <reason>",
    "merge-base",
    "pull_request",
    "pull request merge commit",
    "full history",
    "parents",
    "detached worktrees",
    "--ignore-scripts",
    "changeset-release/",
    ".claude-plugin/plugin.json",
    ".codex-plugin/plugin.json",
  ]) {
    assert.ok(
      guide.includes(required),
      `missing release guide term: ${required}`,
    );
  }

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
  for (const term of ["@changesets/cli", "package.json", "CHANGELOG.md"]) {
    assert.ok(adr.includes(term), `missing ADR term: ${term}`);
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
