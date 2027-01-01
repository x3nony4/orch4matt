import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  access,
  copyFile,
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
import {
  assertLocalLinksResolve,
  fencedCodeBlocks,
  inlineCodeTokens,
  markdownLinkTargets,
} from "../test/markdown.mjs";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(scriptDirectory, "../..");

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      ...options.env,
    },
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

function git(args, cwd, options = {}) {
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
    cwd,
    options,
  );
}

function runPnpm(args, cwd, options = {}) {
  const pnpmExecutable = process.env.npm_execpath;

  if (pnpmExecutable) {
    if (/\.[cm]?js$/i.test(pnpmExecutable)) {
      return run(process.execPath, [pnpmExecutable, ...args], cwd, options);
    }
    return run(pnpmExecutable, args, cwd, options);
  }

  if (process.platform === "win32") {
    return run(
      process.env.ComSpec ?? "cmd.exe",
      ["/d", "/s", "/c", ["pnpm", ...args].join(" ")],
      cwd,
      options,
    );
  }

  return run("pnpm", args, cwd, options);
}

function listCandidateFiles() {
  const changed = git(["diff", "--name-only", "-z", "HEAD"], worktreeRoot)
    .stdout.split("\0")
    .filter(Boolean);
  const untracked = git(
    ["ls-files", "--others", "--exclude-standard", "-z"],
    worktreeRoot,
  )
    .stdout.split("\0")
    .filter(Boolean);

  return [...new Set([...changed, ...untracked])];
}

async function createCandidateClone(t) {
  const root = await mkdtemp(path.join(tmpdir(), "orch4matt-git-"));
  const clone = path.join(root, "candidate");
  const gitConfig = path.join(root, "empty.gitconfig");

  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  await writeFile(gitConfig, "[safe]\n\tdirectory = *\n");
  const env = {
    GIT_AUTHOR_EMAIL: "git-rehearsal@example.invalid",
    GIT_AUTHOR_NAME: "Git rehearsal",
    GIT_COMMITTER_EMAIL: "git-rehearsal@example.invalid",
    GIT_COMMITTER_NAME: "Git rehearsal",
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    pnpm_config_verify_deps_before_run: "false",
  };

  git(["clone", "--quiet", "--no-hardlinks", worktreeRoot, clone], root, {
    env,
  });

  for (const relativePath of listCandidateFiles()) {
    const destination = path.join(clone, relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(worktreeRoot, relativePath), destination);
  }

  git(["add", "--all"], clone, { env });
  git(
    [
      "commit",
      "--allow-empty",
      "--no-verify",
      "-m",
      "chore: prepare isolated git rehearsal candidate",
    ],
    clone,
    { env },
  );

  await symlink(
    path.join(worktreeRoot, "node_modules"),
    path.join(clone, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  runPnpm(["exec", "husky"], clone, { env });

  return { clone, env };
}

function commit(clone, message, env, options = {}) {
  return git(["commit", "--allow-empty", "-m", message], clone, {
    env,
    ...options,
  });
}

test("real commits enforce Conventional Commits across supported message styles", async (t) => {
  const { clone, env } = await createCandidateClone(t);

  for (const message of [
    "feat: 支持中文提交说明",
    "fix(cli): 保留 mixed 英文术语",
    "chore(deps): Bump pnpm from 12.30.0 to 12.31.0",
    "feat(api)!: 移除旧接口",
    "refactor: 重构提交校验\n\nBREAKING CHANGE: 调用方需要迁移到新入口。",
    `feat: ${"中".repeat(94)}`,
  ]) {
    commit(clone, message, env);
  }

  for (const scenario of [
    {
      message: "实现 ticket 8",
      diagnosis: /type/i,
    },
    {
      message: "Feat: uppercase type",
      diagnosis: /type-case|lower-case/i,
    },
    {
      message: "feat(API): uppercase scope",
      diagnosis: /scope-case|lower-case/i,
    },
    {
      message: `feat: ${"a".repeat(95)}`,
      diagnosis: /100/,
    },
  ]) {
    const before = git(["rev-parse", "HEAD"], clone, { env }).stdout.trim();
    const result = commit(clone, scenario.message, env, {
      expectFailure: true,
    });
    const after = git(["rev-parse", "HEAD"], clone, { env }).stdout.trim();

    assert.equal(after, before);
    assert.match(`${result.stdout}\n${result.stderr}`, scenario.diagnosis);
  }

  git(["config", "commit.gpgsign", "true"], clone, { env });
  git(["config", "gpg.program", "orch4matt-missing-gpg-for-rehearsal"], clone, {
    env,
  });
  const beforeSigningProbe = git(["rev-parse", "HEAD"], clone, {
    env,
  }).stdout.trim();
  const signedAttempt = run(
    "git",
    ["commit", "--allow-empty", "-m", "chore: prove signing remains enabled"],
    clone,
    { env, expectFailure: true },
  );

  assert.match(`${signedAttempt.stdout}\n${signedAttempt.stderr}`, /gpg|sign/i);
  assert.equal(
    git(["rev-parse", "HEAD"], clone, { env }).stdout.trim(),
    beforeSigningProbe,
  );
  assert.equal(
    run("git", ["config", "--get", "commit.gpgsign"], clone, {
      env,
    }).stdout.trim(),
    "true",
  );
});

async function seedPartialStagingFixture(clone, env) {
  await writeFile(path.join(clone, "guide.md"), "# Guide\n\nBaseline.\n");
  await writeFile(
    path.join(clone, "unrelated.json"),
    '{\n  "baseline": true\n}\n',
  );
  git(["add", "guide.md", "unrelated.json"], clone, { env });
  git(
    ["commit", "--no-verify", "-m", "chore: seed partial staging fixture"],
    clone,
    { env },
  );
}

test("a successful partial commit formats staged content and preserves unstaged work", async (t) => {
  const { clone, env } = await createCandidateClone(t);
  await seedPartialStagingFixture(clone, env);

  const stagedGuide = [
    "# Guide",
    "",
    "Original introduction.",
    "",
    "First stable paragraph.",
    "",
    "Second stable paragraph.",
    "",
    "Third stable paragraph.",
    "",
    "|Name|Value|",
    "|-|-|",
    "|alpha|1|",
    "|beta|2|",
    "",
  ].join("\n");
  const formattedStagedGuide = [
    "# Guide",
    "",
    "Original introduction.",
    "",
    "First stable paragraph.",
    "",
    "Second stable paragraph.",
    "",
    "Third stable paragraph.",
    "",
    "| Name  | Value |",
    "| ----- | ----- |",
    "| alpha | 1     |",
    "| beta  | 2     |",
    "",
  ].join("\n");
  const workingGuide = stagedGuide.replace(
    "Original introduction.",
    "KEEP_UNSTAGED introduction.",
  );
  const expectedWorkingGuide = formattedStagedGuide.replace(
    "Original introduction.",
    "KEEP_UNSTAGED introduction.",
  );
  const workingUnrelated = '{"baseline":true,"unstaged":"KEEP_UNRELATED"}\n';

  await writeFile(path.join(clone, "guide.md"), stagedGuide);
  git(["add", "guide.md"], clone, { env });
  await writeFile(path.join(clone, "guide.md"), workingGuide);
  await writeFile(path.join(clone, "unrelated.json"), workingUnrelated);
  await mkdir(path.join(clone, "notes"), { recursive: true });
  await writeFile(
    path.join(clone, "notes", "unrelated.txt"),
    "KEEP_UNTRACKED\n",
  );

  git(["commit", "-m", "docs: 格式化部分暂存内容"], clone, { env });

  const committedGuide = git(["show", "HEAD:guide.md"], clone, { env }).stdout;
  const workingGuideAfter = await readFile(
    path.join(clone, "guide.md"),
    "utf8",
  );
  const status = git(
    ["status", "--porcelain", "--untracked-files=all"],
    clone,
    { env },
  ).stdout.replace(/\r\n/g, "\n");

  assert.equal(committedGuide, formattedStagedGuide);
  assert.doesNotMatch(committedGuide, /KEEP_UNSTAGED/);
  assert.equal(workingGuideAfter, expectedWorkingGuide);
  assert.equal(
    await readFile(path.join(clone, "unrelated.json"), "utf8"),
    workingUnrelated,
  );
  assert.equal(
    git(["show", "HEAD:unrelated.json"], clone, { env }).stdout,
    '{\n  "baseline": true\n}\n',
  );
  assert.equal(
    git(["diff", "--cached", "--name-only"], clone, { env }).stdout,
    "",
  );
  assert.match(status, /^ M guide\.md$/m);
  assert.match(status, /^ M unrelated\.json$/m);
  assert.match(status, /^\?\? notes\/unrelated\.txt$/m);
  git(["cat-file", "-e", "HEAD:notes/unrelated.txt"], clone, {
    env,
    expectFailure: true,
  });
});

test("a failed staged-content check preserves partial staging and unrelated work", async (t) => {
  const { clone, env } = await createCandidateClone(t);
  await seedPartialStagingFixture(clone, env);

  const stagedGuide = "# Guide\n\n### Skipped heading\n";
  const workingGuide = `${stagedGuide}\n## Unstaged section\n\nKEEP_UNSTAGED_FAILURE\n`;
  const workingUnrelated = '{"baseline":true,"unstaged":"KEEP_FAILURE"}\n';
  const before = git(["rev-parse", "HEAD"], clone, { env }).stdout.trim();

  await writeFile(path.join(clone, "guide.md"), stagedGuide);
  git(["add", "guide.md"], clone, { env });
  await writeFile(path.join(clone, "guide.md"), workingGuide);
  await writeFile(path.join(clone, "unrelated.json"), workingUnrelated);
  await mkdir(path.join(clone, "notes"), { recursive: true });
  await writeFile(
    path.join(clone, "notes", "unrelated.txt"),
    "KEEP_UNTRACKED_FAILURE\n",
  );

  const result = git(["commit", "-m", "docs: 尝试提交无效格式"], clone, {
    env,
    expectFailure: true,
  });
  const after = git(["rev-parse", "HEAD"], clone, { env }).stdout.trim();
  const status = git(
    ["status", "--porcelain", "--untracked-files=all"],
    clone,
    { env },
  ).stdout.replace(/\r\n/g, "\n");

  assert.equal(after, before);
  assert.match(`${result.stdout}\n${result.stderr}`, /MD001|heading/i);
  assert.equal(git(["show", ":guide.md"], clone, { env }).stdout, stagedGuide);
  assert.equal(
    await readFile(path.join(clone, "guide.md"), "utf8"),
    workingGuide,
  );
  assert.equal(
    await readFile(path.join(clone, "unrelated.json"), "utf8"),
    workingUnrelated,
  );
  assert.match(status, /^MM guide\.md$/m);
  assert.match(status, /^ M unrelated\.json$/m);
  assert.match(status, /^\?\? notes\/unrelated\.txt$/m);
});

test("a rejected commit message preserves partial staging and unrelated work", async (t) => {
  const { clone, env } = await createCandidateClone(t);
  await seedPartialStagingFixture(clone, env);

  const stagedGuide = [
    "# Guide",
    "",
    "Original introduction.",
    "",
    "First stable paragraph.",
    "",
    "Second stable paragraph.",
    "",
    "Third stable paragraph.",
    "",
  ].join("\n");
  const workingGuide = stagedGuide.replace(
    "Original introduction.",
    "KEEP_UNSTAGED_INVALID_MESSAGE",
  );
  const workingUnrelated =
    '{"baseline":true,"unstaged":"KEEP_INVALID_MESSAGE"}\n';
  const before = git(["rev-parse", "HEAD"], clone, { env }).stdout.trim();

  await writeFile(path.join(clone, "guide.md"), stagedGuide);
  git(["add", "guide.md"], clone, { env });
  await writeFile(path.join(clone, "guide.md"), workingGuide);
  await writeFile(path.join(clone, "unrelated.json"), workingUnrelated);
  await mkdir(path.join(clone, "notes"), { recursive: true });
  await writeFile(
    path.join(clone, "notes", "unrelated.txt"),
    "KEEP_UNTRACKED_INVALID_MESSAGE\n",
  );

  const result = git(["commit", "-m", "missing type"], clone, {
    env,
    expectFailure: true,
  });
  const after = git(["rev-parse", "HEAD"], clone, { env }).stdout.trim();
  const status = git(
    ["status", "--porcelain", "--untracked-files=all"],
    clone,
    { env },
  ).stdout.replace(/\r\n/g, "\n");

  assert.equal(after, before);
  assert.match(`${result.stdout}\n${result.stderr}`, /type/i);
  assert.equal(git(["show", ":guide.md"], clone, { env }).stdout, stagedGuide);
  assert.equal(
    await readFile(path.join(clone, "guide.md"), "utf8"),
    workingGuide,
  );
  assert.equal(
    await readFile(path.join(clone, "unrelated.json"), "utf8"),
    workingUnrelated,
  );
  assert.match(status, /^MM guide\.md$/m);
  assert.match(status, /^ M unrelated\.json$/m);
  assert.match(status, /^\?\? notes\/unrelated\.txt$/m);
});

function runPrTitleChecker(cwd, title) {
  return spawnSync(
    process.execPath,
    [path.join(scriptDirectory, "check-pr-title.mjs")],
    {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        PR_TITLE: title,
      },
    },
  );
}

test("PR title validation rejects invalid titles and treats shell-like text as data", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "orch4matt-pr-title-"));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const valid = runPrTitleChecker(
    root,
    "feat(pr-title): 支持中文与 mixed prose",
  );
  assert.equal(valid.status, 0, `${valid.stdout}\n${valid.stderr}`);

  const missingType = runPrTitleChecker(root, "更新 PR 标题检查");
  assert.notEqual(missingType.status, 0);
  assert.match(`${missingType.stdout}\n${missingType.stderr}`, /type/i);

  const tooLong = runPrTitleChecker(root, `feat: ${"a".repeat(95)}`);
  assert.notEqual(tooLong.status, 0);
  assert.match(`${tooLong.stdout}\n${tooLong.stderr}`, /100/);

  const shellLike = runPrTitleChecker(
    root,
    "feat: $(touch pr-title-injected.txt)",
  );
  assert.equal(shellLike.status, 0, `${shellLike.stdout}\n${shellLike.stderr}`);
  await assert.rejects(access(path.join(root, "pr-title-injected.txt")));

  const multiline = runPrTitleChecker(
    root,
    "feat: valid header\n\nBREAKING CHANGE: injected second line",
  );
  assert.notEqual(multiline.status, 0);
  assert.match(
    `${multiline.stdout}\n${multiline.stderr}`,
    /single line|newline/i,
  );
});

test("the PR title workflow runs on pull_request read-only, secret-free, and SHA-pinned", async () => {
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "pr-title.yml"),
    "utf8",
  );

  assert.match(workflow, /^name: PR Title$/m);
  assert.match(workflow, /^  pull_request:$/m);
  assert.doesNotMatch(workflow, /pull_request_target/);
  for (const eventType of ["opened", "synchronize", "edited"]) {
    assert.match(workflow, new RegExp(`^      - ${eventType}$`, "m"));
  }
  assert.match(workflow, /^permissions:\n  contents: read$/m);
  assert.doesNotMatch(workflow, /^\s+[a-z-]+:\s+write$/m);
  assert.doesNotMatch(workflow, /\bsecrets\./);
  assert.match(workflow, /cancel-in-progress: true/);
  assert.match(workflow, /timeout-minutes: \d+/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /^\s+ref:\s/m);
  assert.match(workflow, /pnpm install --frozen-lockfile --ignore-scripts/);
  assert.match(
    workflow,
    /PR_TITLE: \$\{\{ github\.event\.pull_request\.title \}\}/,
  );
  assert.match(workflow, /run: pnpm pr-title:check/);
  assert.doesNotMatch(workflow, /run:.*github\.event\.pull_request\.title/);

  const actionUses = [...workflow.matchAll(/^\s+uses: (\S+)(.*)$/gm)];
  assert.ok(actionUses.length >= 2);
  for (const [, reference, comment] of actionUses) {
    assert.match(reference, /@[0-9a-f]{40}$/);
    assert.match(comment.trim(), /^# v\d+\.\d+\.\d+$/);
  }
});

test("repository wiring preserves existing checks and omits a pre-push hook", async () => {
  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );

  const expectedScripts = {
    changeset: "changeset",
    "changeset:check": "node scripts/versioning/check-pr.mjs",
    check: "pnpm format:check && pnpm lint && pnpm references:local",
    fix: "pnpm format && pnpm lint:fix",
    format: "prettier --write .",
    "format:check": "prettier --check .",
    "git:rehearse": "node --test scripts/git/rehearse.test.mjs",
    lint: "markdownlint-cli2",
    "lint:fix": "markdownlint-cli2 --fix",
    prepare: "husky",
    "pr-title:check": "node scripts/git/check-pr-title.mjs",
    "references:local": "node scripts/references/check-local.mjs",
    "references:test": "node --test scripts/references/check-local.test.mjs",
    "release:rehearse": "node --test scripts/release/rehearse.test.mjs",
    rehearse:
      "pnpm git:rehearse && pnpm version:rehearse && pnpm version:verify && pnpm release:rehearse && pnpm workflows:rehearse",
    verify: "pnpm check && pnpm rehearse && pnpm references:test",
    "version:prepare": "node scripts/versioning/prepare.mjs",
    "version:rehearse": "node --test scripts/versioning/rehearse.test.mjs",
    "version:verify": "node scripts/versioning/verify.mjs",
    "workflows:rehearse": "node --test scripts/workflows/rehearse.test.mjs",
  };

  for (const [name, command] of Object.entries(expectedScripts)) {
    assert.equal(packageJson.scripts[name], command, `script ${name}`);
  }

  const expectedDependencies = {
    "@changesets/cli": "3.2.0",
    "@changesets/read": "1.1.0",
    "@commitlint/cli": "21.3.0",
    "@commitlint/config-conventional": "21.3.0",
    "github-slugger": "2.0.0",
    husky: "9.1.7",
    "lint-staged": "17.7.1",
    "markdownlint-cli2": "0.25.0",
    prettier: "3.10.3",
    remark: "15.0.1",
    yaml: "2.9.1",
  };

  for (const [name, version] of Object.entries(expectedDependencies)) {
    assert.equal(
      packageJson.devDependencies[name],
      version,
      `dependency ${name}`,
    );
  }

  const preCommit = (
    await readFile(path.join(worktreeRoot, ".husky", "pre-commit"), "utf8")
  ).trim();
  const commitMessage = (
    await readFile(path.join(worktreeRoot, ".husky", "commit-msg"), "utf8")
  ).trim();

  assert.equal(preCommit, "pnpm exec lint-staged");
  assert.equal(commitMessage, 'pnpm exec commitlint --edit "$1"');
  await assert.rejects(access(path.join(worktreeRoot, ".husky", "pre-push")));
  for (const hook of [preCommit, commitMessage]) {
    assert.doesNotMatch(hook, /--no-verify|--no-gpg-sign|commit\.gpgsign/i);
  }

  const qualityWorkflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "quality.yml"),
    "utf8",
  );
  assert.doesNotMatch(qualityWorkflow, /run: pnpm git:rehearse/);
  assert.match(qualityWorkflow, /run: pnpm check/);
  assert.match(qualityWorkflow, /run: pnpm rehearse/);
});

test("the Git workflow ADR and contributor guides document policy and reproduction", async () => {
  const adrPath = path.join(
    worktreeRoot,
    "docs",
    "adr",
    "0003-git-workflow.md",
  );
  const agentGuidePath = path.join(
    worktreeRoot,
    "docs",
    "agents",
    "git-workflow.md",
  );
  const contributingPath = path.join(worktreeRoot, "CONTRIBUTING.md");
  const readmeEnglishPath = path.join(worktreeRoot, "README.en.md");
  const readmeChinesePath = path.join(worktreeRoot, "README.md");
  const [adr, agentGuide, contributing, readmeEnglish, readmeChinese] =
    await Promise.all([
      readFile(adrPath, "utf8"),
      readFile(agentGuidePath, "utf8"),
      readFile(contributingPath, "utf8"),
      readFile(readmeEnglishPath, "utf8"),
      readFile(readmeChinesePath, "utf8"),
    ]);

  assert.match(adr, /^# ADR 0003: Git workflow$/m);
  assert.doesNotMatch(adr, /[\u3400-\u9fff]/);
  for (const heading of [
    "## Context",
    "## Decision",
    "## Alternatives",
    "## Consequences",
  ]) {
    assert.match(adr, new RegExp(`^${heading}$`, "m"));
  }
  assert.ok((adr.match(/^\d+\. \*\*/gm) ?? []).length >= 6);
  const adrCode = inlineCodeTokens(adr);
  const adrFences = fencedCodeBlocks(adr);
  for (const token of ["pull_request", "contents: read", "pnpm git:rehearse"]) {
    assert.ok(
      adrCode.some((span) => span.includes(token)),
      `ADR code token: ${token}`,
    );
  }
  assert.match(adrFences.join("\n"), /PR_TITLE=.*pnpm pr-title:check/);
  await assertLocalLinksResolve(adrPath, adr);
  assert.doesNotMatch(adr, /pull_request_target/);

  const contributingFences = fencedCodeBlocks(contributing).join("\n");
  const contributingCode = inlineCodeTokens(contributing);
  for (const token of [
    "Changeset Check",
    "skip-changeset: <reason>",
    "Squash Merge",
  ]) {
    assert.ok(
      contributingCode.some((span) => span.includes(token)) ||
        contributing.includes(token),
      `CONTRIBUTING contract: ${token}`,
    );
  }
  for (const command of [
    "pnpm git:rehearse",
    "pnpm pr-title:check",
    "git clone",
    "git add",
  ]) {
    assert.match(
      contributingFences,
      new RegExp(command.replaceAll(".", "\\.")),
    );
  }
  await assertLocalLinksResolve(contributingPath, contributing);
  assert.doesNotMatch(contributing, /pull_request_target/);

  const agentCode = inlineCodeTokens(agentGuide);
  for (const token of ["lint-staged", "commit-msg", "pull_request"]) {
    assert.ok(
      agentCode.some((span) => span.includes(token)),
      `Git guide code token: ${token}`,
    );
  }
  assert.ok(
    markdownLinkTargets(agentGuide).includes("../adr/0003-git-workflow.md"),
  );
  await assertLocalLinksResolve(agentGuidePath, agentGuide);
  assert.doesNotMatch(agentGuide, /pull_request_target/);

  for (const [readmePath, readme] of [
    [readmeEnglishPath, readmeEnglish],
    [readmeChinesePath, readmeChinese],
  ]) {
    assert.ok(
      inlineCodeTokens(readme).some((span) =>
        span.includes("skip-changeset: <reason>"),
      ),
    );
    assert.match(
      fencedCodeBlocks(readme, "sh").join("\n"),
      /pnpm git:rehearse/,
    );
    await assertLocalLinksResolve(readmePath, readme);
  }
});
