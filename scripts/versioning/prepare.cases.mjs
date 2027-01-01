import assert from "node:assert/strict";
import {
  access,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  createFixture,
  readVersionFixture,
  runVersionScript,
  writeChangeset,
} from "./test-support.mjs";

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
