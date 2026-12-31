import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { findVersionDrift, readRootPackage } from "../versioning/metadata.mjs";

const STABLE_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RELEASE_NOTES_CATEGORY = /^###\s+(新增|变更|修复|破坏性变更)\s*$/m;

function runGit(args, { allowFailure = false } = {}) {
  const result = spawnSync("git", args, {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  if (!allowFailure && result.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`,
    );
  }
  return result;
}

function requiredEnvironment(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
}

function parseMode(argv) {
  const modes = argv.filter(
    (argument) => argument === "--dry-run" || argument === "--publish",
  );
  if (
    modes.length !== 1 ||
    argv.some(
      (argument) => argument !== "--dry-run" && argument !== "--publish",
    )
  ) {
    throw new Error("Use exactly one mode: --dry-run or --publish.");
  }
  return modes[0] === "--publish" ? "publish" : "dry-run";
}

function validateTargetCommit(rawCommit, defaultBranch) {
  const commit = rawCommit.toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(
      `RELEASE_TARGET_COMMIT must be a full 40-character commit SHA; received "${rawCommit}".`,
    );
  }

  const object = runGit(["cat-file", "-e", `${commit}^{commit}`], {
    allowFailure: true,
  });
  if (object.status !== 0) {
    throw new Error(`Target commit ${commit} does not exist.`);
  }

  const mainRef = `refs/remotes/origin/${defaultBranch}`;
  const mainCommit = runGit(["rev-parse", "--verify", `${mainRef}^{commit}`], {
    allowFailure: true,
  });
  if (mainCommit.status !== 0) {
    throw new Error(
      `Cannot resolve ${mainRef}; fetch the default branch before validating a release.`,
    );
  }

  const ancestry = runGit(["merge-base", "--is-ancestor", commit, mainRef], {
    allowFailure: true,
  });
  if (ancestry.status === 1) {
    throw new Error(
      `Target commit ${commit} is not on the ${defaultBranch} branch.`,
    );
  }
  if (ancestry.status !== 0) {
    throw new Error(
      `Cannot verify whether ${commit} is on ${defaultBranch}: ${(ancestry.stderr || ancestry.stdout).trim()}`,
    );
  }

  return commit;
}

function parseStableVersion(version) {
  if (typeof version !== "string" || !STABLE_SEMVER.test(version)) {
    throw new Error(
      `Root package version "${version ?? ""}" must be a stable SemVer value such as 0.1.0.`,
    );
  }
  return version;
}

function parseChangelogVersionSections(changelog) {
  const lines = changelog.split(/\r?\n/);
  const headings = [];

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^##\s+(.+?)\s*$/);
    if (match) {
      headings.push({ index, version: match[1] });
    }
  }

  return headings.map((heading, headingIndex) => {
    const next = headings[headingIndex + 1];
    return {
      version: heading.version,
      notes: lines
        .slice(heading.index + 1, next?.index ?? lines.length)
        .join("\n")
        .trim(),
    };
  });
}

function extractReleaseNotes(changelog, version) {
  const sections = parseChangelogVersionSections(changelog);
  const matching = sections.filter((section) => section.version === version);

  if (matching.length === 0) {
    throw new Error(`CHANGELOG.md has no section for version ${version}.`);
  }
  if (matching.length > 1) {
    throw new Error(
      `CHANGELOG.md contains duplicate sections for version ${version}.`,
    );
  }
  if (sections[0]?.version !== version) {
    throw new Error(
      `CHANGELOG.md must list version ${version} as its latest section.`,
    );
  }
  if (!matching[0].notes) {
    throw new Error(`CHANGELOG.md section for ${version} is empty.`);
  }
  if (!RELEASE_NOTES_CATEGORY.test(matching[0].notes)) {
    throw new Error(
      `CHANGELOG.md section for ${version} must use Chinese impact headings.`,
    );
  }

  return matching[0].notes;
}

function compareVersions(left, right) {
  return left
    .split(".")
    .map(Number)
    .reduce((result, part, index) => {
      if (result !== 0) {
        return result;
      }
      return part - Number(right.split(".")[index]);
    }, 0);
}

function validateRemoteTags(version, tag) {
  const result = runGit(["ls-remote", "--tags", "origin"]);
  const tags = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/)[1])
    .filter(Boolean)
    .map((ref) => ref.replace(/^refs\/tags\//, ""))
    .filter((name) => !name.endsWith("^{}"));

  if (tags.includes(tag)) {
    throw new Error(
      `Tag ${tag} already exists on origin; existing tags are rejected.`,
    );
  }

  const releasedVersions = tags
    .map((name) => name.match(/^v(\d+\.\d+\.\d+)$/)?.[1])
    .filter(Boolean);
  const newer = releasedVersions.find(
    (releasedVersion) => compareVersions(version, releasedVersion) <= 0,
  );
  if (newer) {
    throw new Error(
      `Version ${version} is not newer than existing release tag v${newer}; duplicate or out-of-order versions are rejected.`,
    );
  }
}

async function withTargetCheckout(commit, callback) {
  const parent = await mkdtemp(
    path.join(tmpdir(), "orch4matt-release-target-"),
  );
  const target = path.join(parent, "target");

  try {
    runGit(["worktree", "add", "--detach", target, commit]);
    return await callback(target);
  } finally {
    runGit(["worktree", "remove", "--force", target], {
      allowFailure: true,
    });
    await rm(parent, { recursive: true, force: true });
  }
}

async function readTargetRelease(root) {
  const packageJson = await readRootPackage(root);
  const version = parseStableVersion(packageJson.version);
  const drift = await findVersionDrift(root);
  if (drift.errors.length > 0) {
    throw new Error(`Release metadata drift:\n- ${drift.errors.join("\n- ")}`);
  }

  let changelog;
  try {
    changelog = await readFile(path.join(root, "CHANGELOG.md"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("CHANGELOG.md is required for an official release.");
    }
    throw error;
  }

  return {
    version,
    tag: `v${version}`,
    releaseNotes: extractReleaseNotes(changelog, version),
  };
}

async function githubRequest(apiUrl, repository, route, token, options = {}) {
  let response;
  try {
    response = await fetch(
      `${apiUrl.replace(/\/$/, "")}/repos/${repository}${route}`,
      {
        method: options.method ?? "GET",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": "orch4matt-manual-release",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      },
    );
  } catch (error) {
    throw new Error(
      `GitHub API request failed for ${route}: ${error.cause?.message ?? error.message}`,
    );
  }
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { message: text };
    }
  }
  return { status: response.status, ok: response.ok, payload };
}

async function verifyMaintainer(apiUrl, repository, actor, token) {
  const result = await githubRequest(
    apiUrl,
    repository,
    `/collaborators/${encodeURIComponent(actor)}/permission`,
    token,
  );
  if (!result.ok) {
    throw new Error(
      `Cannot verify maintainer permission for ${actor}: GitHub returned ${result.status}.`,
    );
  }

  const permission = result.payload?.permission;
  const roleName = result.payload?.role_name;
  if (
    !["admin", "write"].includes(permission) &&
    !["admin", "maintain", "write"].includes(roleName)
  ) {
    throw new Error(
      `Actor ${actor} is not a maintainer (permission: ${permission ?? "unknown"}, role: ${roleName ?? "unknown"}).`,
    );
  }
}

async function verifyReleaseDoesNotExist(apiUrl, repository, tag, token) {
  const result = await githubRequest(
    apiUrl,
    repository,
    `/releases/tags/${encodeURIComponent(tag)}`,
    token,
  );
  if (result.status === 200) {
    throw new Error(
      `GitHub Release for ${tag} already exists; duplicate versions are rejected.`,
    );
  }
  if (result.status !== 404) {
    throw new Error(
      `Cannot verify whether GitHub Release ${tag} exists: GitHub returned ${result.status}.`,
    );
  }
}

async function publishRelease(
  apiUrl,
  repository,
  token,
  { commit, tag, releaseNotes },
) {
  const result = await githubRequest(apiUrl, repository, "/releases", token, {
    method: "POST",
    body: {
      tag_name: tag,
      target_commitish: commit,
      name: tag,
      body: releaseNotes,
      draft: false,
      prerelease: false,
      make_latest: "true",
    },
  });
  if (result.status !== 201) {
    throw new Error(
      `GitHub Release creation failed with status ${result.status}: ${result.payload?.message ?? "unknown error"}.`,
    );
  }
  return result.payload;
}

function printPreview({ commit, tag, releaseNotes }) {
  console.log(
    "Dry run only; no tag, GitHub Release, or npm package was created.",
  );
  console.log(`Target commit: ${commit}`);
  console.log(`Tag: ${tag}`);
  console.log(`Release title: ${tag}`);
  console.log("Release notes:");
  console.log("---");
  console.log(releaseNotes);
  console.log("---");
}

async function main() {
  const mode = parseMode(process.argv.slice(2));
  const targetInput = requiredEnvironment("RELEASE_TARGET_COMMIT");
  const repository = requiredEnvironment("RELEASE_REPOSITORY");
  const actor = requiredEnvironment("RELEASE_ACTOR");
  const apiUrl = requiredEnvironment("RELEASE_API_URL");
  const defaultBranch = requiredEnvironment("RELEASE_DEFAULT_BRANCH");
  const ref = requiredEnvironment("RELEASE_REF");
  const token =
    process.env.RELEASE_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim();

  if (!token) {
    throw new Error("RELEASE_TOKEN or GITHUB_TOKEN is required.");
  }
  if (ref !== `refs/heads/${defaultBranch}`) {
    throw new Error(
      `Official releases must be dispatched from refs/heads/${defaultBranch}; received ${ref}.`,
    );
  }

  const commit = validateTargetCommit(targetInput, defaultBranch);
  await verifyMaintainer(apiUrl, repository, actor, token);

  const target = await withTargetCheckout(commit, readTargetRelease);
  validateRemoteTags(target.version, target.tag);
  await verifyReleaseDoesNotExist(apiUrl, repository, target.tag, token);

  if (mode === "publish") {
    const release = await publishRelease(apiUrl, repository, token, {
      commit,
      ...target,
    });
    console.log(
      `Created tag ${target.tag} and GitHub Release ${release.html_url ?? target.tag}.`,
    );
    return;
  }

  printPreview({ commit, ...target });
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
