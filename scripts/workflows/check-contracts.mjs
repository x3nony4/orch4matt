import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";

const root = path.resolve(process.argv[2] ?? process.cwd());
const errors = [];

function normalizeTriggers(on) {
  if (typeof on === "string") {
    return [on];
  }
  if (Array.isArray(on)) {
    return on.filter((trigger) => typeof trigger === "string");
  }
  if (on && typeof on === "object") {
    return Object.keys(on);
  }
  return [];
}

function pullRequestTypes(on) {
  if (!on || typeof on !== "object" || Array.isArray(on)) {
    return null;
  }
  const config = on.pull_request;
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return null;
  }
  if (Array.isArray(config.types)) {
    return config.types;
  }
  return typeof config.types === "string" ? [config.types] : null;
}

function renderJobName(name, matrix = {}) {
  if (typeof name !== "string") {
    return name;
  }

  return name.replaceAll(
    /\$\{\{\s*matrix\.([A-Za-z0-9_-]+)\s*\}\}/g,
    (expression, key) =>
      Object.hasOwn(matrix, key) ? String(matrix[key]) : expression,
  );
}

function containsSecretReference(value, key = "") {
  if (key === "secrets") {
    return true;
  }
  if (typeof value === "string") {
    return /\bsecrets\s*(?:\.|\[)/i.test(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsSecretReference(item));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).some(([childKey, childValue]) =>
      containsSecretReference(childValue, childKey),
    );
  }
  return false;
}

function validatePermissions(permissions, context) {
  if (
    !permissions ||
    typeof permissions !== "object" ||
    Array.isArray(permissions)
  ) {
    errors.push(
      `${context}: permissions must be read-only and exactly contents: read`,
    );
    return;
  }

  const entries = Object.entries(permissions);
  if (
    entries.length !== 1 ||
    entries[0][0] !== "contents" ||
    entries[0][1] !== "read"
  ) {
    errors.push(
      `${context}: permissions must be read-only and exactly contents: read`,
    );
  }
}

function collectActionReferences(value, references = []) {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectActionReferences(item, references);
    }
    return references;
  }
  if (!value || typeof value !== "object") {
    return references;
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === "uses" && typeof child === "string") {
      references.push(child);
    }
    collectActionReferences(child, references);
  }
  return references;
}

function validateWorkflowSecurity(workflow) {
  if (containsSecretReference(workflow.document)) {
    errors.push(
      `${workflow.relativePath}: pull request workflows must not use secrets`,
    );
  }

  validatePermissions(
    workflow.document?.permissions,
    `${workflow.relativePath} workflow`,
  );
  for (const [jobId, job] of Object.entries(workflow.document?.jobs ?? {})) {
    if (job && Object.hasOwn(job, "permissions")) {
      validatePermissions(
        job.permissions,
        `${workflow.relativePath} job ${jobId}`,
      );
    }
  }

  const actionReferences = collectActionReferences(workflow.document);
  if (actionReferences.length === 0) {
    errors.push(
      `${workflow.relativePath}: required workflows must pin Actions`,
    );
  }
  for (const reference of actionReferences) {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/.test(reference)) {
      errors.push(
        `${workflow.relativePath}: Action ${reference} must be pinned to a 40-character commit SHA`,
      );
    }
  }
}

let manifest;
try {
  manifest = JSON.parse(
    await readFile(path.join(root, ".github", "required-checks.json"), "utf8"),
  );
} catch (error) {
  console.error(`Unable to read required-check manifest: ${error.message}`);
  process.exit(1);
}

if (!Array.isArray(manifest.checks) || manifest.checks.length === 0) {
  errors.push("required-check manifest must contain a non-empty checks array");
}

const workflowDirectory = path.join(root, ".github", "workflows");
const workflowFiles = (await readdir(workflowDirectory))
  .filter((name) => /\.ya?ml$/.test(name))
  .sort();
const workflows = new Map();

for (const filename of workflowFiles) {
  const relativePath = `.github/workflows/${filename}`;
  const source = await readFile(path.join(workflowDirectory, filename), "utf8");

  try {
    const document = parse(source);
    workflows.set(relativePath, { relativePath, document });
  } catch (error) {
    errors.push(`${relativePath}: invalid YAML: ${error.message}`);
  }
}

for (const workflow of workflows.values()) {
  if (
    normalizeTriggers(workflow.document?.on).includes("pull_request_target")
  ) {
    errors.push(`${workflow.relativePath}: pull_request_target is not allowed`);
  }
}

const requiredWorkflowPaths = new Set();
for (const check of manifest.checks ?? []) {
  if (
    !check ||
    typeof check.name !== "string" ||
    typeof check.workflow !== "string" ||
    typeof check.job !== "string"
  ) {
    errors.push("each required check needs string name, workflow, and job");
    continue;
  }

  const workflow = workflows.get(check.workflow);
  if (!workflow) {
    errors.push(
      `${check.name}: workflow ${check.workflow} is missing or not a workflow file`,
    );
    continue;
  }

  const triggers = normalizeTriggers(workflow.document?.on);
  if (!triggers.includes("pull_request")) {
    errors.push(
      `${check.name}: ${check.workflow} must be produced by a pull_request job (found: ${triggers.join(", ") || "none"})`,
    );
    continue;
  }
  const prEventTypes = pullRequestTypes(workflow.document?.on);
  if (
    prEventTypes !== null &&
    !prEventTypes.some((eventType) => eventType !== "closed")
  ) {
    errors.push(
      `${check.name}: ${check.workflow} pull_request types ${prEventTypes.join(", ") || "(none)"} must include an event that runs before merge`,
    );
    continue;
  }
  requiredWorkflowPaths.add(check.workflow);

  const job = workflow.document?.jobs?.[check.job];
  if (!job) {
    errors.push(`${check.name}: ${check.workflow} has no job ${check.job}`);
    continue;
  }
  if (Object.hasOwn(job, "if")) {
    errors.push(
      `${check.name}: ${check.workflow} job ${check.job} must not use if to suppress or delay required execution`,
    );
  }
  for (const [index, step] of (job.steps ?? []).entries()) {
    if (step && Object.hasOwn(step, "if")) {
      errors.push(
        `${check.name}: ${check.workflow} job ${check.job} step ${index + 1} must not use if to suppress required execution`,
      );
    }
  }

  const actualName = renderJobName(job.name ?? check.job, check.matrix);
  if (actualName !== check.name) {
    errors.push(
      `${check.name}: ${check.workflow} job ${check.job} is named "${actualName}"`,
    );
  }

  if (/\$\{\{\s*matrix\./.test(actualName)) {
    errors.push(
      `${check.name}: manifest must supply every matrix value used by ${check.workflow} job ${check.job}`,
    );
  }

  for (const [key, value] of Object.entries(check.matrix ?? {})) {
    const configured = job.strategy?.matrix?.[key];
    if (
      !Array.isArray(configured) ||
      !configured.some((candidate) => String(candidate) === String(value))
    ) {
      errors.push(
        `${check.name}: ${check.workflow} job ${check.job} matrix ${key} does not include ${value}`,
      );
    }
  }

  const checkoutSteps = (job.steps ?? []).filter(
    (step) =>
      typeof step?.uses === "string" &&
      step.uses.startsWith("actions/checkout@"),
  );
  if (checkoutSteps.length === 0) {
    errors.push(
      `${check.name}: ${check.workflow} job ${check.job} must check out the pull request merge tree`,
    );
  }
  for (const step of checkoutSteps) {
    if (Object.hasOwn(step.with ?? {}, "ref")) {
      errors.push(
        `${check.name}: ${check.workflow} job ${check.job} required checkout must not set ref to an old base instead of the pull request merge tree`,
      );
    }
    if (step.with?.["persist-credentials"] !== false) {
      errors.push(
        `${check.name}: ${check.workflow} job ${check.job} checkout must set persist-credentials: false`,
      );
    }
  }
}

for (const workflowPath of requiredWorkflowPaths) {
  validateWorkflowSecurity(workflows.get(workflowPath));
}

if (errors.length > 0) {
  console.error(`Workflow contract violations:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}

console.log(
  `Validated ${manifest.checks.length} required checks across ${workflowFiles.length} workflow files.`,
);
