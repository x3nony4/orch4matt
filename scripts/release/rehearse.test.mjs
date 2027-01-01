import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(scriptDirectory, "../..");
const releaseScript = path.join(scriptDirectory, "release.mjs");

const CHANGELOG = `# orch4matt

## 0.1.0

### 新增

- 提供人工发布的版本预览。

### 修复

- 修正发布标签校验。

## 0.0.1

### 修复

- 旧版本说明不应进入发布说明。
`;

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

function runGit(fixture, args) {
  const result = runProcess("git", args, fixture.repo);
  assert.equal(
    result.status,
    0,
    `git ${args.join(" ")} failed:\n${result.stderr || result.stdout}`,
  );
  return result.stdout.trim();
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function createReleaseFixture(t, options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "orch4matt-release-"));
  const repo = path.join(directory, "repo");
  const remote = path.join(directory, "origin.git");
  const version = options.version ?? "0.1.0";

  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  await mkdir(repo, { recursive: true });
  let fixture = { directory, repo, remote, targetCommit: "" };

  let result = runProcess(
    "git",
    ["init", "--bare", "--initial-branch=main", remote],
    directory,
  );
  assert.equal(result.status, 0, result.stderr);
  result = runProcess("git", ["init", "--initial-branch=main"], repo);
  assert.equal(result.status, 0, result.stderr);

  runGit(fixture, ["config", "user.name", "Release Rehearsal"]);
  runGit(fixture, ["config", "user.email", "release@example.invalid"]);
  runGit(fixture, ["config", "commit.gpgsign", "false"]);
  runGit(fixture, ["config", "tag.gpgsign", "false"]);
  runGit(fixture, ["remote", "add", "origin", remote]);

  await writeJson(path.join(repo, "package.json"), {
    name: "orch4matt",
    version,
    private: true,
    type: "module",
  });
  await writeFile(
    path.join(repo, "CHANGELOG.md"),
    options.changelog ?? CHANGELOG.replaceAll("0.1.0", version),
  );
  await writeJson(path.join(repo, ".claude-plugin", "plugin.json"), {
    name: "orch4matt",
    version,
  });
  await writeJson(path.join(repo, ".codex-plugin", "plugin.json"), {
    name: "orch4matt",
    version,
  });

  runGit(fixture, ["add", "."]);
  runGit(fixture, ["commit", "-m", "chore: release rehearsal fixture"]);
  runGit(fixture, ["push", "--set-upstream", "origin", "main"]);
  fixture.targetCommit = runGit(fixture, ["rev-parse", "HEAD"]);

  return fixture;
}

async function createFakeGitHubApi(
  t,
  { permission = "write", roleName = "write", releases = [] } = {},
) {
  const state = {
    releases: new Map(releases.map((release) => [release.tag_name, release])),
    requests: [],
    posts: [],
  };

  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) {
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const body = rawBody ? JSON.parse(rawBody) : null;
    const url = new URL(request.url, "http://127.0.0.1");
    const record = {
      method: request.method,
      path: url.pathname,
      headers: request.headers,
      body,
    };
    state.requests.push(record);

    const sendJson = (status, payload) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };

    if (
      request.method === "GET" &&
      /\/collaborators\/[^/]+\/permission$/.test(url.pathname)
    ) {
      sendJson(200, { permission, role_name: roleName });
      return;
    }

    const releaseTagMatch = url.pathname.match(/\/releases\/tags\/(.+)$/);
    if (request.method === "GET" && releaseTagMatch) {
      const tag = decodeURIComponent(releaseTagMatch[1]);
      const release = state.releases.get(tag);
      if (release) {
        sendJson(200, release);
      } else {
        sendJson(404, { message: "Not Found" });
      }
      return;
    }

    if (request.method === "POST" && url.pathname.endsWith("/releases")) {
      state.posts.push(record);
      if (state.releases.has(body.tag_name)) {
        sendJson(422, { message: "already_exists" });
        return;
      }
      const release = {
        ...body,
        html_url: `https://github.com/x3nony4/orch4matt/releases/tag/${body.tag_name}`,
      };
      state.releases.set(body.tag_name, release);
      sendJson(201, release);
      return;
    }

    sendJson(404, { message: "Not Found" });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  const address = server.address();

  return {
    state,
    url: `http://127.0.0.1:${address.port}`,
  };
}

function releaseEnvironment(fixture, api, overrides = {}) {
  return {
    RELEASE_ACTOR: "maintainer",
    RELEASE_API_URL: api.url,
    RELEASE_DEFAULT_BRANCH: "main",
    RELEASE_REF: "refs/heads/main",
    RELEASE_REPOSITORY: "x3nony4/orch4matt",
    RELEASE_TARGET_COMMIT: fixture.targetCommit,
    RELEASE_TOKEN: "test-token",
    ...overrides,
  };
}

function runRelease(fixture, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [releaseScript, ...args], {
      cwd: fixture.repo,
      env: {
        ...process.env,
        ...env,
      },
    });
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
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}

async function commitAndPush(fixture, relativePath, contents) {
  const file = path.join(fixture.repo, relativePath);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
  runGit(fixture, ["add", relativePath]);
  runGit(fixture, ["commit", "-m", `test: update ${relativePath}`]);
  runGit(fixture, ["push", "origin", "main"]);
  fixture.targetCommit = runGit(fixture, ["rev-parse", "HEAD"]);
  return fixture.targetCommit;
}

test("dry-run previews the validated commit, tag, and Chinese release notes without side effects", async (t) => {
  const fixture = await createReleaseFixture(t);
  const api = await createFakeGitHubApi(t);

  const result = await runRelease(
    fixture,
    ["--dry-run"],
    releaseEnvironment(fixture, api),
  );

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Dry run only/);
  assert.match(
    result.stdout,
    new RegExp(`Target commit: ${fixture.targetCommit}`),
  );
  assert.match(result.stdout, /Tag: v0\.1\.0/);
  assert.match(result.stdout, /### 新增/);
  assert.match(result.stdout, /提供人工发布的版本预览。/);
  assert.match(result.stdout, /### 修复/);
  assert.match(result.stdout, /修正发布标签校验。/);
  assert.doesNotMatch(result.stdout, /旧版本说明不应进入发布说明。/);
  assert.equal(api.state.posts.length, 0);
  assert.equal(api.state.releases.size, 0);
  assert.equal(
    runGit(fixture, ["ls-remote", "--tags", "origin", "refs/tags/v0.1.0"]),
    "",
  );
});

test("publish mode creates the release only on an explicit invocation and rejects duplicates", async (t) => {
  const fixture = await createReleaseFixture(t);
  const api = await createFakeGitHubApi(t);
  const environment = releaseEnvironment(fixture, api);

  const noMode = await runRelease(fixture, [], environment);
  assert.notEqual(noMode.status, 0);
  assert.match(noMode.stderr, /--dry-run or --publish/);
  assert.equal(api.state.posts.length, 0);

  const published = await runRelease(fixture, ["--publish"], environment);
  assert.equal(published.status, 0, published.stderr);
  assert.match(published.stdout, /Created tag v0\.1\.0 and GitHub Release/);
  assert.equal(api.state.posts.length, 1);

  const request = api.state.posts[0];
  assert.equal(request.headers.authorization, "Bearer test-token");
  assert.deepEqual(request.body, {
    tag_name: "v0.1.0",
    target_commitish: fixture.targetCommit,
    name: "v0.1.0",
    body: `### 新增

- 提供人工发布的版本预览。

### 修复

- 修正发布标签校验。`,
    draft: false,
    prerelease: false,
    make_latest: "true",
  });

  const duplicate = await runRelease(fixture, ["--publish"], environment);
  assert.notEqual(duplicate.status, 0);
  assert.match(duplicate.stderr, /already exists|duplicate/i);
  assert.equal(api.state.posts.length, 1);
});

test("release validation rejects unauthorized, mismatched, and duplicate candidates before mutation", async (t) => {
  await t.test("non-maintainer actor", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t, {
      permission: "read",
      roleName: "read",
    });

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not a maintainer/i);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("workflow dispatched outside the default branch", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api, {
        RELEASE_REF: "refs/heads/feature",
      }),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refs\/heads\/main/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("target commit outside the default branch", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t);
    runGit(fixture, ["switch", "-c", "feature"]);
    await writeFile(path.join(fixture.repo, "feature.txt"), "not merged\n");
    runGit(fixture, ["add", "feature.txt"]);
    runGit(fixture, ["commit", "-m", "test: unmerged release candidate"]);
    const sideCommit = runGit(fixture, ["rev-parse", "HEAD"]);
    runGit(fixture, ["switch", "main"]);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api, {
        RELEASE_TARGET_COMMIT: sideCommit,
      }),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not on the main branch/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("target value is not a full commit SHA", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api, {
        RELEASE_TARGET_COMMIT: fixture.targetCommit.slice(0, 12),
      }),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /full 40-character commit SHA/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("unstable root package version", async (t) => {
    const fixture = await createReleaseFixture(t, {
      version: "0.1.0-beta.1",
    });
    const api = await createFakeGitHubApi(t);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /stable SemVer/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("plugin metadata drift", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t);
    await commitAndPush(
      fixture,
      ".codex-plugin/plugin.json",
      `${JSON.stringify({ name: "orch4matt", version: "0.0.9" }, null, 2)}\n`,
    );

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /\.codex-plugin\/plugin\.json/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("missing changelog", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t);
    await rm(path.join(fixture.repo, "CHANGELOG.md"));
    runGit(fixture, ["add", "-A"]);
    runGit(fixture, ["commit", "-m", "test: remove changelog"]);
    runGit(fixture, ["push", "origin", "main"]);
    fixture.targetCommit = runGit(fixture, ["rev-parse", "HEAD"]);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CHANGELOG\.md/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("changelog version mismatch", async (t) => {
    const fixture = await createReleaseFixture(t, {
      changelog: `# orch4matt

## 0.2.0

### 新增

- 日志版本与根包不一致。
`,
    });
    const api = await createFakeGitHubApi(t);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CHANGELOG\.md/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("duplicate changelog version section", async (t) => {
    const fixture = await createReleaseFixture(t, {
      changelog: `# orch4matt

## 0.1.0

### 新增

- 第一份说明。

## 0.1.0

### 修复

- 第二份说明。
`,
    });
    const api = await createFakeGitHubApi(t);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /duplicate sections/i);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("changelog without Chinese impact headings", async (t) => {
    const fixture = await createReleaseFixture(t, {
      changelog: `# orch4matt

## 0.1.0

### Added

- English-only notes are not the approved release format.
`,
    });
    const api = await createFakeGitHubApi(t);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Chinese impact headings/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test("existing remote tag", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t);
    runGit(fixture, ["tag", "v0.1.0"]);
    runGit(fixture, ["push", "origin", "v0.1.0"]);

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Tag v0\.1\.0 already exists/);
    assert.equal(api.state.posts.length, 0);
  });

  await t.test(
    "version is not newer than an existing release tag",
    async (t) => {
      const fixture = await createReleaseFixture(t);
      const api = await createFakeGitHubApi(t);
      runGit(fixture, ["tag", "v0.2.0"]);
      runGit(fixture, ["push", "origin", "v0.2.0"]);

      const result = await runRelease(
        fixture,
        ["--publish"],
        releaseEnvironment(fixture, api),
      );

      assert.notEqual(result.status, 0);
      assert.match(
        result.stderr,
        /not newer than existing release tag v0\.2\.0/,
      );
      assert.equal(api.state.posts.length, 0);
    },
  );

  await t.test("existing GitHub Release", async (t) => {
    const fixture = await createReleaseFixture(t);
    const api = await createFakeGitHubApi(t, {
      releases: [{ tag_name: "v0.1.0", name: "v0.1.0" }],
    });

    const result = await runRelease(
      fixture,
      ["--publish"],
      releaseEnvironment(fixture, api),
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /GitHub Release for v0\.1\.0 already exists/);
    assert.equal(api.state.posts.length, 0);
  });
});

test("manual release workflow is dispatch-only, least-privileged, and pinned", async () => {
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "release.yml"),
    "utf8",
  );
  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );

  assert.match(workflow, /^name: Manual Release$/m);
  assert.match(workflow, /^on:\n  workflow_dispatch:$/m);
  assert.doesNotMatch(
    workflow,
    /^  (?:push|pull_request|pull_request_target|workflow_run|repository_dispatch|schedule|release):/m,
  );
  assert.match(workflow, /^permissions:\n  contents: read$/m);
  assert.match(workflow, /^concurrency:\n  group: official-release$/m);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /target_commit:/);
  assert.match(workflow, /dry_run:/);
  assert.match(workflow, /default: true/);

  const validateStart = workflow.indexOf("  validate:\n");
  const publishStart = workflow.indexOf("  publish:\n");
  assert.ok(validateStart >= 0, "missing validate job");
  assert.ok(publishStart > validateStart, "missing publish job");
  const validateJob = workflow.slice(validateStart, publishStart);
  const publishJob = workflow.slice(publishStart);

  assert.match(validateJob, /^    permissions:\n      contents: read$/m);
  assert.doesNotMatch(validateJob, /contents: write/);
  assert.match(validateJob, /run: pnpm release:rehearse/);
  assert.doesNotMatch(validateJob, /node --test scripts\/release/);
  assert.match(validateJob, /^          cache: true$/m);
  assert.match(validateJob, /^          install: false$/m);
  assert.equal(
    packageJson.scripts["release:rehearse"],
    "node --test scripts/release/rehearse.test.mjs",
  );
  assert.match(publishJob, /^    needs: validate$/m);
  assert.match(publishJob, /inputs\.dry_run == false/);
  assert.match(publishJob, /^    permissions:\n      contents: write$/m);
  assert.equal((workflow.match(/contents:\s*write/g) ?? []).length, 1);

  assert.match(validateJob, /--dry-run/);
  assert.match(publishJob, /--publish/);
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(workflow, /persist-credentials: false/);
  assert.equal((workflow.match(/fetch-depth: 0/g) ?? []).length, 2);
  assert.equal((workflow.match(/persist-credentials: false/g) ?? []).length, 2);
  for (const environmentName of [
    "RELEASE_TARGET_COMMIT",
    "RELEASE_REPOSITORY",
    "RELEASE_ACTOR",
    "RELEASE_API_URL",
    "RELEASE_DEFAULT_BRANCH",
    "RELEASE_REF",
    "RELEASE_TOKEN",
  ]) {
    assert.match(workflow, new RegExp(`${environmentName}:`));
  }
  assert.match(workflow, /inputs\.target_commit/);
  assert.match(workflow, /github\.event\.repository\.default_branch/);
  assert.match(workflow, /github\.actor/);
  assert.match(workflow, /github\.ref/);
  assert.match(workflow, /github\.token/);

  const uses = [
    ...workflow.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)(?:\s+#\s*(.*))?$/gm),
  ];
  assert.ok(uses.length >= 2, "expected pinned checkout and Node actions");
  for (const [, reference, comment] of uses) {
    assert.match(reference, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/);
    assert.match(comment ?? "", /^v\d+\.\d+\.\d+$/);
  }
  assert.ok(
    uses.some(([, reference]) =>
      reference.startsWith(
        "pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1",
      ),
    ),
    "manual release should use pnpm to invoke the shared rehearsal command",
  );

  assert.doesNotMatch(workflow, /\b(?:npm|pnpm|yarn)\s+publish\b/i);
});

test("manual release runbook documents tags, retries, immutability, and channel checks", async () => {
  const runbook = await readFile(
    path.join(worktreeRoot, "docs", "manual-release.md"),
    "utf8",
  );

  for (const required of [
    "# Manual release runbook",
    "## Development branch and official tags",
    "`main`",
    "`v<major>.<minor>.<patch>`",
    "## Manual release",
    "workflow_dispatch",
    "`target_commit`",
    "`dry_run`",
    "full 40-character commit SHA",
    "## Retry and failure handling",
    "## Immutable release history",
    "## Pre-release channel verification",
    "Codex Marketplace",
    "Claude Code Marketplace",
    "skills.sh",
    "not verified",
    "No npm publication occurs.",
  ]) {
    assert.ok(
      runbook.includes(required),
      `runbook is missing required text: ${required}`,
    );
  }
});
