import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  createFixture,
  runVersionScript,
  writeChangeset,
} from "./test-support.mjs";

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
