import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readdir,
  realpath,
  rm,
  rmdir,
  unlink,
} from "node:fs/promises";
import { hostname, userInfo } from "node:os";
import path from "node:path";

const INTEGRATION_NAME = "integration";
const INTEGRATION_BRANCH = "integration";
const MANAGED_ROOT_SEGMENTS = [".cache", "worktrees"];
const STATUS_SCHEMA_VERSION = 1;

class CliError extends Error {}

function run(command, args, cwd, options = {}) {
  return spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
    },
    input: options.input,
    maxBuffer: 10 * 1024 * 1024,
    windowsHide: true,
  });
}

function git(cwd, args, options = {}) {
  const result = run(
    "git",
    ["-c", "core.quotepath=false", ...args],
    cwd,
    options,
  );

  if (!options.allowFailure && result.status !== 0) {
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
    throw new CliError(
      `git ${args.join(" ")} failed${output ? `: ${output}` : ""}`,
    );
  }

  return result;
}

async function canonicalPath(targetPath) {
  const absolutePath = path.resolve(targetPath);
  try {
    return await realpath(absolutePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return absolutePath;
    }
    throw error;
  }
}

function comparePaths(left, right) {
  const normalizedLeft =
    process.platform === "win32" ? left.toLowerCase() : left;
  const normalizedRight =
    process.platform === "win32" ? right.toLowerCase() : right;
  if (normalizedLeft < normalizedRight) {
    return -1;
  }
  if (normalizedLeft > normalizedRight) {
    return 1;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

function isWithinRoot(root, target) {
  const relative = path.relative(root, target);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function parseWorktrees(output) {
  const worktrees = [];
  let current = null;

  for (const rawLine of output.replaceAll("\r\n", "\n").split("\n")) {
    const line = rawLine.trimEnd();
    if (line === "") {
      if (current) {
        worktrees.push(current);
        current = null;
      }
      continue;
    }

    if (line.startsWith("worktree ")) {
      if (current) {
        worktrees.push(current);
      }
      current = {
        branch: null,
        bare: false,
        detached: false,
        head: null,
        path: line.slice("worktree ".length),
        prunable: false,
      };
      continue;
    }

    if (!current) {
      continue;
    }
    if (line === "bare") {
      current.bare = true;
    } else if (line === "detached") {
      current.detached = true;
    } else if (line.startsWith("prunable")) {
      current.prunable = true;
    } else if (line.startsWith("HEAD ")) {
      current.head = line.slice("HEAD ".length);
    } else if (line.startsWith("branch refs/heads/")) {
      current.branch = line.slice("branch refs/heads/".length);
    }
  }

  if (current) {
    worktrees.push(current);
  }

  return worktrees;
}

async function inspectRepository(cwd) {
  const topLevelResult = git(cwd, ["rev-parse", "--show-toplevel"]);
  const repositoryRoot = await canonicalPath(topLevelResult.stdout.trim());
  const worktreeResult = git(cwd, ["worktree", "list", "--porcelain"]);
  const registered = parseWorktrees(worktreeResult.stdout);

  if (registered.length === 0) {
    throw new CliError("Git did not report a primary worktree.");
  }

  const mainWorktree = await canonicalPath(registered[0].path);
  const managedRoot = path.join(mainWorktree, ...MANAGED_ROOT_SEGMENTS);
  const integrationPath = path.join(managedRoot, INTEGRATION_NAME);

  return {
    integrationPath,
    managedRoot,
    mainWorktree,
    registered,
    repositoryRoot,
  };
}

async function pathExists(targetPath) {
  try {
    await lstat(targetPath);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function ensureManagedRoot(context) {
  const directories = [path.dirname(context.managedRoot), context.managedRoot];

  for (const directory of directories) {
    try {
      const metadata = await lstat(directory);
      if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
        throw new CliError(
          `Managed root conflict: "${directory}" must be a real directory.`,
        );
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
      await mkdir(directory);
    }
  }
}

function branchExists(repositoryRoot, branch) {
  const result = git(
    repositoryRoot,
    ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`],
    { allowFailure: true },
  );
  if (result.status === 0) {
    return true;
  }
  if (result.status === 1) {
    return false;
  }
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  throw new CliError(
    `Unable to check local branch "${branch}"${output ? `: ${output}` : ""}`,
  );
}

function resolveCommit(repositoryRoot, reference) {
  const result = git(
    repositoryRoot,
    ["rev-parse", "--verify", "--end-of-options", `${reference}^{commit}`],
    { allowFailure: true },
  );
  if (result.status !== 0) {
    throw new CliError(
      `Cannot resolve base reference "${reference}" to a commit.`,
    );
  }
  return result.stdout.trim();
}

function registeredWorktreeAt(context, targetPath) {
  return context.registered.find((entry) => {
    return comparePaths(path.resolve(entry.path), targetPath) === 0;
  });
}

function normalizeOwner(owner) {
  const normalized = owner.trim();
  if (normalized === "" || /[\r\n]/.test(normalized)) {
    throw new CliError("Lease owner must be a non-empty single line.");
  }
  return normalized;
}

function defaultOwner() {
  try {
    return `${userInfo().username}@${hostname()}:${process.pid}`;
  } catch {
    return `worktree-cli:${process.pid}`;
  }
}

function leaseKey(targetPath) {
  let normalized = path.resolve(targetPath);
  if (process.platform === "win32") {
    normalized = normalized.toLowerCase();
  }
  return createHash("sha256").update(normalized).digest("hex");
}

function leaseRefName(targetPath) {
  return `refs/orch4matt/worktree-leases/${leaseKey(targetPath)}`;
}

async function readLeaseRecord(context, targetPath = context.integrationPath) {
  const ref = leaseRefName(targetPath);
  const objectResult = git(
    context.mainWorktree,
    ["rev-parse", "--verify", "--quiet", ref],
    { allowFailure: true },
  );
  if (objectResult.status !== 0) {
    return null;
  }

  const objectId = objectResult.stdout.trim();
  const contentResult = git(
    context.mainWorktree,
    ["cat-file", "blob", objectId],
    { allowFailure: true },
  );
  if (contentResult.status !== 0) {
    return {
      objectId,
      owner: "(unknown)",
      ref,
      repositoryRoot: context.mainWorktree,
    };
  }

  try {
    const parsed = JSON.parse(contentResult.stdout);
    return {
      objectId,
      owner:
        typeof parsed.owner === "string" && parsed.owner.trim() !== ""
          ? parsed.owner
          : "(unknown)",
      ref,
      repositoryRoot: context.mainWorktree,
    };
  } catch {
    return {
      objectId,
      owner: "(unknown)",
      ref,
      repositoryRoot: context.mainWorktree,
    };
  }
}

async function readLeaseOwner(context, targetPath = context.integrationPath) {
  const record = await readLeaseRecord(context, targetPath);
  return record ? record.owner : null;
}

async function acquireLease(context, owner) {
  const record = {
    createdAt: new Date().toISOString(),
    owner,
    path: context.integrationPath,
    token: randomUUID(),
  };
  const blobResult = git(
    context.mainWorktree,
    ["hash-object", "-w", "--stdin"],
    { input: `${JSON.stringify(record)}\n` },
  );
  const objectId = blobResult.stdout.trim();
  const ref = leaseRefName(context.integrationPath);
  const absentValue = "0".repeat(objectId.length);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const update = git(
      context.mainWorktree,
      ["update-ref", ref, objectId, absentValue],
      { allowFailure: true },
    );
    if (update.status === 0) {
      return {
        objectId,
        path: context.integrationPath,
        ref,
        repositoryRoot: context.mainWorktree,
      };
    }

    const holder = await readLeaseOwner(context);
    if (holder !== null) {
      throw new CliError(
        `Integration Checkout "${context.integrationPath}" is leased by ${holder}.`,
      );
    }
  }

  throw new CliError("Unable to acquire the Integration Writer Lease.");
}

async function releaseLease(lease) {
  const deletion = git(
    lease.repositoryRoot,
    ["update-ref", "-d", lease.ref, lease.objectId],
    { allowFailure: true },
  );
  return deletion.status === 0;
}

async function withLease(context, owner, operation) {
  const lease = await acquireLease(context, owner);
  let primaryError;
  try {
    return await operation();
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    const released = await releaseLease(lease);
    if (!released) {
      const message = `Failed to release Integration Writer Lease owned by ${owner}.`;
      if (primaryError) {
        console.error(message);
      } else {
        throw new CliError(message);
      }
    }
  }
}

function normalizeTopicName(slug, issue) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new CliError(
      `Topic name "${slug}" must use lowercase ASCII kebab-case.`,
    );
  }

  if (issue === undefined) {
    return slug;
  }
  if (!/^[1-9]\d*$/.test(issue)) {
    throw new CliError(`Issue number "${issue}" must be a positive integer.`);
  }
  return slug.startsWith(`${issue}-`) ? slug : `${issue}-${slug}`;
}

function parseCreateArguments(args) {
  const positionals = [];
  let base = null;
  let issue;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--base") {
      base = args[index + 1];
      if (!base) {
        throw new CliError("--base requires a Git reference.");
      }
      index += 1;
    } else if (argument === "--issue") {
      issue = args[index + 1];
      if (!issue) {
        throw new CliError("--issue requires a positive integer.");
      }
      index += 1;
    } else if (argument.startsWith("--")) {
      throw new CliError(`Unknown create option: ${argument}`);
    } else {
      positionals.push(argument);
    }
  }

  if (positionals.length !== 1) {
    throw new CliError(
      "Usage: pnpm worktree -- create <slug> [--issue <n>] [--base <ref>]",
    );
  }

  return { base, issue, slug: positionals[0] };
}

async function createCommand(args) {
  const parsed = parseCreateArguments(args);
  const context = await inspectRepository(process.cwd());
  const creatingIntegration =
    parsed.slug === INTEGRATION_NAME && parsed.issue === undefined;

  if (creatingIntegration) {
    const branch = INTEGRATION_BRANCH;
    const targetPath = context.integrationPath;
    if (await pathExists(targetPath)) {
      throw new CliError(`Target path already exists: "${targetPath}".`);
    }
    if (branchExists(context.mainWorktree, branch)) {
      throw new CliError(`Local branch already exists: "${branch}".`);
    }

    const baseCommit = resolveCommit(
      context.repositoryRoot,
      parsed.base ?? "HEAD",
    );
    await ensureManagedRoot(context);
    git(context.mainWorktree, [
      "worktree",
      "add",
      "-b",
      branch,
      targetPath,
      baseCommit,
    ]);
    console.log(`Created Integration Checkout at ${targetPath} on ${branch}.`);
    return;
  }

  const integration = registeredWorktreeAt(context, context.integrationPath);
  if (!integration) {
    throw new CliError(
      `Integration Checkout is missing at "${context.integrationPath}". Run "pnpm worktree -- create integration" first.`,
    );
  }

  const leaseOwner = await readLeaseOwner(context);
  if (leaseOwner !== null) {
    throw new CliError(`Integration Checkout is leased by ${leaseOwner}.`);
  }

  const topicName = normalizeTopicName(parsed.slug, parsed.issue);
  const branch = `feat/${topicName}`;
  const targetPath = path.join(context.managedRoot, topicName);
  if (await pathExists(targetPath)) {
    throw new CliError(`Target path already exists: "${targetPath}".`);
  }
  if (branchExists(context.mainWorktree, branch)) {
    throw new CliError(`Local branch already exists: "${branch}".`);
  }

  const baseCommit = parsed.base
    ? resolveCommit(context.repositoryRoot, parsed.base)
    : git(context.integrationPath, ["rev-parse", "HEAD"]).stdout.trim();
  await ensureManagedRoot(context);
  git(context.mainWorktree, [
    "worktree",
    "add",
    "-b",
    branch,
    targetPath,
    baseCommit,
  ]);
  console.log(`Created topic worktree at ${targetPath} on ${branch}.`);
}

function parseExpectedHead(value) {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)) {
    throw new CliError(
      "--expected-head requires a full 40- or 64-character commit SHA.",
    );
  }
  return value.toLowerCase();
}

function parseMergeArguments(args) {
  const positionals = [];
  let expectedHead;
  let owner;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--expected-head") {
      expectedHead = args[index + 1];
      if (!expectedHead) {
        throw new CliError("--expected-head requires a commit SHA.");
      }
      index += 1;
    } else if (argument === "--owner") {
      owner = args[index + 1];
      if (!owner) {
        throw new CliError("--owner requires a non-empty identifier.");
      }
      index += 1;
    } else if (argument.startsWith("--")) {
      throw new CliError(`Unknown merge option: ${argument}`);
    } else {
      positionals.push(argument);
    }
  }

  if (positionals.length !== 1) {
    throw new CliError(
      "Usage: pnpm worktree -- merge <branch-or-commit> --expected-head <sha> [--owner <id>]",
    );
  }
  if (!expectedHead) {
    throw new CliError("merge requires --expected-head <sha>.");
  }

  return {
    expectedHead: parseExpectedHead(expectedHead),
    owner: normalizeOwner(owner ?? defaultOwner()),
    source: positionals[0],
  };
}

async function requireManagedIntegration(context) {
  const registered = registeredWorktreeAt(context, context.integrationPath);
  if (!registered) {
    throw new CliError(
      `Integration Checkout is not registered at "${context.integrationPath}".`,
    );
  }

  const targetPath = await canonicalPath(context.integrationPath);
  if (
    !isWithinRoot(context.managedRoot, targetPath) ||
    comparePaths(targetPath, context.integrationPath) !== 0
  ) {
    throw new CliError(
      `Integration Checkout "${targetPath}" is outside the managed root.`,
    );
  }
  return targetPath;
}

async function mergeCommand(args) {
  const parsed = parseMergeArguments(args);
  const context = await inspectRepository(process.cwd());
  const targetPath = await requireManagedIntegration(context);

  await withLease(context, parsed.owner, async () => {
    const fresh = await inspectRepository(targetPath);
    const integration = registeredWorktreeAt(fresh, targetPath);
    if (!integration || !isWorktreeAvailable(integration)) {
      throw new CliError("Integration Checkout disappeared before merging.");
    }
    if (integration.branch !== INTEGRATION_BRANCH) {
      throw new CliError(
        `Integration Checkout must be on "${INTEGRATION_BRANCH}"; found "${integration.branch ?? "(detached)"}".`,
      );
    }

    const currentHead = git(targetPath, ["rev-parse", "HEAD"]).stdout.trim();
    if (currentHead.toLowerCase() !== parsed.expectedHead) {
      throw new CliError(
        `Integration Checkout HEAD is ${currentHead}, expected ${parsed.expectedHead}.`,
      );
    }
    if (readDirtyState(targetPath)) {
      throw new CliError(
        "Integration Checkout is dirty; merge refused without changing files.",
      );
    }

    const sourceCommit = resolveCommit(targetPath, parsed.source);
    const merge = git(targetPath, ["merge", "--no-edit", sourceCommit], {
      allowFailure: true,
    });
    if (merge.status !== 0) {
      const output = `${merge.stdout ?? ""}${merge.stderr ?? ""}`;
      if (output) {
        process.stderr.write(output);
      }
      throw new CliError(
        `Merging ${parsed.source} failed. Any conflict was left in place, and the lease was released.`,
      );
    }

    const mergedHead = git(targetPath, ["rev-parse", "HEAD"]).stdout.trim();
    console.log(
      `Merged ${parsed.source} into ${INTEGRATION_BRANCH} at ${mergedHead}.`,
    );
  });
}

function parseLeaseArguments(args) {
  if (args[0] !== "break") {
    throw new CliError(
      "Usage: pnpm worktree -- lease break <integration-path> --owner <id>",
    );
  }

  const positionals = [];
  let owner;
  for (let index = 1; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--owner") {
      owner = args[index + 1];
      if (!owner) {
        throw new CliError("--owner requires a non-empty identifier.");
      }
      index += 1;
    } else if (argument.startsWith("--")) {
      throw new CliError(`Unknown lease option: ${argument}`);
    } else {
      positionals.push(argument);
    }
  }

  if (positionals.length !== 1) {
    throw new CliError(
      "Usage: pnpm worktree -- lease break <integration-path> --owner <id>",
    );
  }
  if (!owner) {
    throw new CliError("lease break requires --owner <id>.");
  }

  return {
    owner: normalizeOwner(owner),
    target: positionals[0],
  };
}

async function leaseCommand(args) {
  const parsed = parseLeaseArguments(args);
  const context = await inspectRepository(process.cwd());
  const requested =
    parsed.target === INTEGRATION_NAME
      ? context.integrationPath
      : path.resolve(process.cwd(), parsed.target);
  const targetPath = await canonicalPath(requested);
  const integrationPath = await canonicalPath(context.integrationPath);

  if (!isWithinRoot(context.managedRoot, targetPath)) {
    throw new CliError(
      `Refusing to break a lease outside the managed root: "${targetPath}".`,
    );
  }
  if (comparePaths(targetPath, integrationPath) !== 0) {
    throw new CliError(
      `Integration Writer Leases apply only to the Integration Checkout: "${integrationPath}".`,
    );
  }

  const record = await readLeaseRecord(context, targetPath);
  if (!record) {
    throw new CliError("No Integration Writer Lease is held.");
  }
  if (record.owner !== parsed.owner) {
    throw new CliError(
      `Integration Writer Lease is held by ${record.owner}, not ${parsed.owner}.`,
    );
  }

  const deletion = git(
    context.mainWorktree,
    ["update-ref", "-d", record.ref, record.objectId],
    { allowFailure: true },
  );
  if (deletion.status !== 0) {
    const current = await readLeaseRecord(context, targetPath);
    const holder = current ? ` to ${current.owner}` : "";
    throw new CliError(
      `Integration Writer Lease holder changed${holder}; nothing was broken.`,
    );
  }
  console.log(`Broke Integration Writer Lease held by ${parsed.owner}.`);
}

function parseRemoveArguments(args) {
  const positionals = [];
  let deleteBranch = false;
  let expectedHead;
  let owner;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--expected-head") {
      expectedHead = args[index + 1];
      if (!expectedHead) {
        throw new CliError("--expected-head requires a commit SHA.");
      }
      index += 1;
    } else if (argument === "--delete-branch") {
      deleteBranch = true;
    } else if (argument === "--owner") {
      owner = args[index + 1];
      if (!owner) {
        throw new CliError("--owner requires a non-empty identifier.");
      }
      index += 1;
    } else if (argument.startsWith("--")) {
      throw new CliError(`Unknown remove option: ${argument}`);
    } else {
      positionals.push(argument);
    }
  }

  if (positionals.length !== 1) {
    throw new CliError(
      "Usage: pnpm worktree -- remove <path-or-slug> --expected-head <sha> [--delete-branch] [--owner <id>]",
    );
  }
  if (!expectedHead) {
    throw new CliError("remove requires --expected-head <sha>.");
  }

  return {
    deleteBranch,
    expectedHead: parseExpectedHead(expectedHead),
    owner: normalizeOwner(owner ?? defaultOwner()),
    target: positionals[0],
  };
}

async function resolveRemoveTarget(context, target) {
  let requested;
  const simpleName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(target);
  if (target === INTEGRATION_NAME) {
    requested = context.integrationPath;
  } else if (
    simpleName &&
    !path.isAbsolute(target) &&
    !target.includes("/") &&
    !target.includes("\\")
  ) {
    const shorthand = path.join(context.managedRoot, target);
    requested = (await pathExists(shorthand))
      ? shorthand
      : path.resolve(process.cwd(), target);
  } else {
    requested = path.resolve(process.cwd(), target);
  }

  const targetPath = await canonicalPath(requested);
  if (!isWithinRoot(context.managedRoot, targetPath)) {
    throw new CliError(
      `Refusing to manage a worktree outside the managed root: "${targetPath}".`,
    );
  }
  if (!registeredWorktreeAt(context, targetPath)) {
    throw new CliError(`Target worktree is not registered: "${targetPath}".`);
  }

  return targetPath;
}

async function cleanupRemovedWorktree(targetPath) {
  let metadata;
  try {
    metadata = await lstat(targetPath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
    throw new CliError(
      `Removed worktree path "${targetPath}" became a non-directory residual. Refusing cleanup.`,
    );
  }

  let residualEntries;
  try {
    residualEntries = await readdir(targetPath, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }
    throw error;
  }

  if (residualEntries.length === 0) {
    await rmdir(targetPath);
    return;
  }

  const names = residualEntries
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  if (names.length !== 1 || names[0] !== "node_modules") {
    throw new CliError(
      `Removed worktree "${targetPath}" contains unexpected residual content: ${names.join(", ")}. Refusing broad cleanup.`,
    );
  }

  const nodeModulesPath = path.join(targetPath, "node_modules");
  const nodeModulesMetadata = await lstat(nodeModulesPath);
  if (nodeModulesMetadata.isSymbolicLink()) {
    await unlink(nodeModulesPath);
  } else if (nodeModulesMetadata.isDirectory()) {
    await rm(nodeModulesPath, { force: false, recursive: true });
  } else {
    throw new CliError(
      `Unexpected residual file at "${nodeModulesPath}"; refusing cleanup.`,
    );
  }
  await rmdir(targetPath);
}

async function removeCommand(args) {
  const parsed = parseRemoveArguments(args);
  const context = await inspectRepository(process.cwd());
  const targetPath = await resolveRemoveTarget(context, parsed.target);

  await withLease(context, parsed.owner, async () => {
    const fresh = await inspectRepository(context.mainWorktree);
    const registered = registeredWorktreeAt(fresh, targetPath);
    if (!registered || !isWorktreeAvailable(registered)) {
      throw new CliError(
        `Target worktree is no longer available: "${targetPath}".`,
      );
    }

    if (comparePaths(targetPath, fresh.integrationPath) !== 0) {
      const integration = registeredWorktreeAt(fresh, fresh.integrationPath);
      if (
        integration &&
        isWorktreeAvailable(integration) &&
        readDirtyState(fresh.integrationPath)
      ) {
        throw new CliError(
          "Integration Checkout is dirty; remove refused without changing worktrees.",
        );
      }
    }

    const currentHead = git(targetPath, ["rev-parse", "HEAD"]).stdout.trim();
    if (currentHead.toLowerCase() !== parsed.expectedHead) {
      throw new CliError(
        `Target worktree HEAD is ${currentHead}, expected ${parsed.expectedHead}.`,
      );
    }
    if (readDirtyState(targetPath)) {
      throw new CliError(
        "Target worktree is dirty or has untracked files; remove refused without changing it.",
      );
    }
    if (parsed.deleteBranch && !registered.branch) {
      throw new CliError("Cannot delete a branch from a detached worktree.");
    }

    const removal = git(
      fresh.mainWorktree,
      ["worktree", "remove", targetPath],
      { allowFailure: true },
    );
    if (removal.status !== 0) {
      const output = `${removal.stdout ?? ""}${removal.stderr ?? ""}`;
      if (output) {
        process.stderr.write(output);
      }
      throw new CliError(
        `Git refused to remove worktree "${targetPath}" without force.`,
      );
    }

    await cleanupRemovedWorktree(targetPath);

    if (parsed.deleteBranch) {
      let branchCwd = fresh.mainWorktree;
      const integration =
        comparePaths(targetPath, fresh.integrationPath) === 0
          ? null
          : registeredWorktreeAt(fresh, fresh.integrationPath);
      if (integration && isWorktreeAvailable(integration)) {
        branchCwd = fresh.integrationPath;
      }

      const deletion = git(branchCwd, ["branch", "-d", registered.branch], {
        allowFailure: true,
      });
      if (deletion.status !== 0) {
        const output = `${deletion.stdout ?? ""}${deletion.stderr ?? ""}`;
        if (output) {
          process.stderr.write(output);
        }
        throw new CliError(
          `Worktree was removed, but branch "${registered.branch}" was not deleted because it is not safely merged.`,
        );
      }
    }

    console.log(`Removed managed worktree at ${targetPath}.`);
  });
}

function isWorktreeAvailable(worktree) {
  if (worktree.prunable || worktree.bare) {
    return false;
  }
  const result = run(
    "git",
    ["rev-parse", "--is-inside-work-tree"],
    worktree.path,
  );
  return result.status === 0 && result.stdout.trim() === "true";
}

function readDirtyState(worktreePath) {
  const result = git(worktreePath, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  return result.stdout.length > 0;
}

function readIntegrationDistance(worktreePath) {
  const result = git(
    worktreePath,
    ["rev-list", "--left-right", "--count", `${INTEGRATION_BRANCH}...HEAD`],
    { allowFailure: true },
  );
  if (result.status !== 0) {
    return { aheadOfIntegration: null, behindIntegration: null };
  }

  const [behind, ahead] = result.stdout
    .trim()
    .split(/\s+/)
    .map((value) => Number.parseInt(value, 10));
  return {
    aheadOfIntegration: Number.isNaN(ahead) ? null : ahead,
    behindIntegration: Number.isNaN(behind) ? null : behind,
  };
}

async function statusData(context) {
  const worktrees = [];
  const leaseOwner = await readLeaseOwner(context);

  for (const registered of context.registered) {
    const worktreePath = await canonicalPath(registered.path);
    const managed = isWithinRoot(context.managedRoot, worktreePath);
    const integration =
      managed && comparePaths(worktreePath, context.integrationPath) === 0;
    const available = isWorktreeAvailable(registered);
    const distance = available
      ? readIntegrationDistance(worktreePath)
      : { aheadOfIntegration: null, behindIntegration: null };

    worktrees.push({
      aheadOfIntegration: distance.aheadOfIntegration,
      behindIntegration: distance.behindIntegration,
      branch: registered.branch,
      dirty: available ? readDirtyState(worktreePath) : null,
      github: null,
      head: registered.head,
      leaseOwner: integration ? leaseOwner : null,
      location: managed ? "managed-root" : "outside-root",
      path: worktreePath,
      role: integration ? "integration" : managed ? "topic" : "outside-root",
    });
  }

  worktrees.sort((left, right) => comparePaths(left.path, right.path));

  return {
    github: null,
    integrationPath: context.integrationPath,
    leaseOwner,
    managedRoot: context.managedRoot,
    schemaVersion: STATUS_SCHEMA_VERSION,
    worktrees,
  };
}

function runGh(args, cwd) {
  const result = spawnSync("gh", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: "1",
    },
    maxBuffer: 5 * 1024 * 1024,
    shell: process.platform === "win32",
    timeout: 15000,
    windowsHide: true,
  });

  if (result.error) {
    throw new CliError(`GitHub status unavailable: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
    throw new CliError(
      `GitHub status unavailable${output ? `: ${output}` : ` (exit ${result.status ?? "unknown"})`}`,
    );
  }

  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new CliError("GitHub status unavailable: gh returned invalid JSON.");
  }
}

function issueNumberForWorktree(worktreePath) {
  const match = /^(\d+)(?:-|$)/.exec(path.basename(worktreePath))?.[1];
  if (!match) {
    return null;
  }
  const number = Number.parseInt(match, 10);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function addGitHubStatus(context, status) {
  const repositoryPayload = runGh(
    ["repo", "view", "--json", "nameWithOwner"],
    context.repositoryRoot,
  );
  const repository = repositoryPayload?.nameWithOwner;
  if (
    typeof repository !== "string" ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)
  ) {
    throw new CliError(
      "GitHub status unavailable: gh did not return a valid repository name.",
    );
  }

  status.github = { repository };
  const issues = new Map();

  for (const worktree of status.worktrees) {
    if (worktree.role !== "topic") {
      continue;
    }
    const issueNumber = issueNumberForWorktree(worktree.path);
    if (issueNumber === null) {
      continue;
    }

    if (!issues.has(issueNumber)) {
      const issue = runGh(
        [
          "issue",
          "view",
          String(issueNumber),
          "--repo",
          repository,
          "--json",
          "number,title,state,assignees",
        ],
        context.repositoryRoot,
      );
      issues.set(issueNumber, {
        assignees: Array.isArray(issue?.assignees)
          ? issue.assignees
              .map((assignee) => assignee?.login)
              .filter((login) => typeof login === "string")
          : [],
        number:
          Number.isSafeInteger(issue?.number) && issue.number > 0
            ? issue.number
            : issueNumber,
        state: typeof issue?.state === "string" ? issue.state : null,
        title: typeof issue?.title === "string" ? issue.title : null,
      });
    }

    worktree.github = { issue: issues.get(issueNumber) };
  }
}

function printStatus(status, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    return;
  }

  console.log(`Managed root: ${status.managedRoot}`);
  console.log(`Integration checkout: ${status.integrationPath}`);
  console.log(`Lease holder: ${status.leaseOwner ?? "none"}`);
  for (const worktree of status.worktrees) {
    const branch = worktree.branch ?? "(detached)";
    const dirty =
      worktree.dirty === null ? "unknown" : worktree.dirty ? "dirty" : "clean";
    const distance =
      worktree.aheadOfIntegration === null
        ? "n/a"
        : `+${worktree.aheadOfIntegration}/-${worktree.behindIntegration}`;
    const lease = worktree.leaseOwner ? ` lease=${worktree.leaseOwner}` : "";
    const issue = worktree.github?.issue
      ? ` github=${worktree.github.issue.state ?? "unknown"}:${worktree.github.issue.assignees.join(",") || "unassigned"}`
      : "";
    console.log(
      `${worktree.location}\t${worktree.role}\t${worktree.path}\t[${branch}] ${worktree.head ?? "(none)"} ${dirty} ${distance}${lease}${issue}`,
    );
  }
}

function parseStatusArguments(args) {
  let github = false;
  let json = false;

  for (const argument of args) {
    if (argument === "--json") {
      json = true;
    } else if (argument === "--github") {
      github = true;
    } else {
      throw new CliError(`Unknown status option: ${argument}`);
    }
  }

  return { github, json };
}

async function statusCommand(args) {
  const parsed = parseStatusArguments(args);
  const context = await inspectRepository(process.cwd());
  const status = await statusData(context);
  if (parsed.github) {
    addGitHubStatus(context, status);
  }
  printStatus(status, parsed.json);
}

async function main() {
  let args = process.argv.slice(2);
  if (args[0] === "--") {
    args = args.slice(1);
  }

  const [command, ...rest] = args;
  if (command === "create") {
    await createCommand(rest);
    return;
  }
  if (command === "merge") {
    await mergeCommand(rest);
    return;
  }
  if (command === "lease") {
    await leaseCommand(rest);
    return;
  }
  if (command === "remove") {
    await removeCommand(rest);
    return;
  }
  if (command === "status") {
    await statusCommand(rest);
    return;
  }
  if (!command) {
    throw new CliError(
      "Usage: pnpm worktree -- <create|merge|remove|status|lease break> ...",
    );
  }
  throw new CliError(`Unknown worktree command: ${command}`);
}

try {
  await main();
} catch (error) {
  if (error instanceof CliError) {
    console.error(error.message);
  } else {
    console.error(error.stack ?? String(error));
  }
  process.exitCode = 1;
}
