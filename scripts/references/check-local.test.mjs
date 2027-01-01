import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
const checkerPath = path.join(scriptDirectory, "check-local.mjs");
const worktreeRoot = path.resolve(scriptDirectory, "../..");

async function createFixture(t, files) {
  const root = await mkdtemp(path.join(tmpdir(), "orch4matt-references-"));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  for (const [relativePath, contents] of Object.entries(files)) {
    const file = path.join(root, relativePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents, "utf8");
  }

  return root;
}

function runChecker(root) {
  return spawnSync(process.execPath, [checkerPath, root], {
    encoding: "utf8",
  });
}

test("a broken local Markdown link fails with clear source and target diagnostics", async (t) => {
  const root = await createFixture(t, {
    "docs/guide.md": "# Guide\n\nSee [missing](missing.md).\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /docs\/guide\.md:3:/);
  assert.match(result.stderr, /missing\.md/);
  assert.match(result.stderr, /not found/i);
});

test("an unknown heading anchor fails for a linked Markdown document", async (t) => {
  const root = await createFixture(t, {
    "README.md":
      "# Project\n\nSee [the section](docs/guide.md#missing-section).\n",
    "docs/guide.md": "# Guide\n\n## Present section\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /docs\/guide\.md#missing-section/);
  assert.match(result.stderr, /heading anchor/i);
});

test("valid files, directories, encoded paths, and GitHub heading anchors pass", async (t) => {
  const root = await createFixture(t, {
    "README.md": [
      "# Project",
      "",
      "Read the [encoded guide](docs/My%20Guide.md#caf%C3%A9).",
      "Browse the [directory](docs/) and [same directory](docs).",
      "Repeat [the duplicate](docs/My%20Guide.md#repeat-1).",
      "Ignore [the query](docs/My%20Guide.md?view=source#caf%C3%A9).",
      "Use the [root path](/docs/My%20Guide.md).",
      "External [site](https://example.invalid/missing) and [mail](mailto:test@example.invalid) are separate.",
      "",
    ].join("\n"),
    "docs/My Guide.md": "# Caf\u00e9\n\n## Repeat\n\n## Repeat\n",
  });

  const result = runChecker(root);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /6 local reference/);
  assert.match(result.stdout, /no broken references/i);
});

test("a path segment with the wrong case fails and names the actual path", async (t) => {
  const root = await createFixture(t, {
    "README.md": "# Project\n\nSee [the guide](docs/guide.md).\n",
    "docs/Guide.md": "# Guide\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /docs\/guide\.md/);
  assert.match(result.stderr, /docs\/Guide\.md/);
  assert.match(result.stderr, /case mismatch/i);
});

test("a broken reference-style Markdown link fails at its definition", async (t) => {
  const root = await createFixture(t, {
    "README.md": [
      "# Project",
      "",
      "Read the [missing guide][guide].",
      "",
      "[guide]: docs/missing.md",
      "",
    ].join("\n"),
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:5:/);
  assert.match(result.stderr, /docs\/missing\.md/);
  assert.match(result.stderr, /not found/i);
});

test("command examples and absent optional domain documents are not false positives", async (t) => {
  const root = await createFixture(t, {
    "README.md": [
      "# Project",
      "",
      "Run `pnpm check [example](docs/missing.md)` from the repository root.",
      "",
      "```sh",
      "pnpm add 'example' # [not a link](docs/also-missing.md)",
      "```",
      "",
      "Optional domain files such as `GLOSSARY.md` and `docs/adr/0003-none.md` may be absent.",
      "",
    ].join("\n"),
  });

  const result = runChecker(root);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /0 local reference/);
});

test("a directory link fails when the target is a file", async (t) => {
  const root = await createFixture(t, {
    "README.md": "# Project\n\nSee [the guide](docs/Guide.md/).\n",
    "docs/Guide.md": "# Guide\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /docs\/Guide\.md/);
  assert.match(result.stderr, /not a directory/i);
});

test("an unknown same-document heading anchor fails", async (t) => {
  const root = await createFixture(t, {
    "README.md": "# Project\n\nJump to [nothing](#missing-heading).\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /#missing-heading/);
  assert.match(result.stderr, /heading anchor/i);
});

test("a local target with invalid URL encoding fails", async (t) => {
  const root = await createFixture(t, {
    "README.md": "# Project\n\nSee [the guide](docs/bad%ZZ.md).\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /docs\/bad%ZZ\.md/);
  assert.match(result.stderr, /invalid URL encoding/i);
});

test("a directory case mismatch reports the complete actual path", async (t) => {
  const root = await createFixture(t, {
    "README.md": "# Project\n\nSee [the guide](Docs/Guide.md).\n",
    "docs/Guide.md": "# Guide\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /Docs\/Guide\.md/);
  assert.match(result.stderr, /actual path is "docs\/Guide\.md"/i);
});

test("a relative path cannot escape the repository root", async (t) => {
  const root = await createFixture(t, {
    "README.md": "# Project\n\nSee [outside](../outside.md).\n",
  });

  const result = runChecker(root);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /README\.md:3:/);
  assert.match(result.stderr, /\.\.\/outside\.md/);
  assert.match(result.stderr, /outside the repository root/i);
});

test("an isolated copy fails each broken path and anchor, then passes after every repair", async (t) => {
  const root = await createFixture(t, {
    "README.md":
      "# Project\n\nSee [the guide](docs/Guide.md#usable-section).\n",
    "docs/Guide.md": "# Guide\n\n## Usable section\n",
  });
  const readme = path.join(root, "README.md");

  assert.equal(runChecker(root).status, 0);

  await writeFile(
    readme,
    "# Project\n\nSee [the guide](docs/missing.md).\n",
    "utf8",
  );
  const broken = runChecker(root);
  assert.notEqual(broken.status, 0);
  assert.match(broken.stderr, /README\.md:3:/);
  assert.match(broken.stderr, /docs\/missing\.md/);

  await writeFile(
    readme,
    "# Project\n\nSee [the guide](docs/guide.md#usable-section).\n",
    "utf8",
  );
  const wrongCase = runChecker(root);
  assert.notEqual(wrongCase.status, 0);
  assert.match(wrongCase.stderr, /README\.md:3:/);
  assert.match(wrongCase.stderr, /case mismatch/i);
  assert.match(wrongCase.stderr, /docs\/Guide\.md/);

  await writeFile(
    readme,
    "# Project\n\nSee [the guide](docs/Guide.md#missing-anchor).\n",
    "utf8",
  );
  const wrongAnchor = runChecker(root);
  assert.notEqual(wrongAnchor.status, 0);
  assert.match(wrongAnchor.stderr, /README\.md:3:/);
  assert.match(wrongAnchor.stderr, /#missing-anchor/);
  assert.match(wrongAnchor.stderr, /heading anchor/i);

  await writeFile(
    readme,
    "# Project\n\nSee [the guide](docs/Guide.md#usable-section).\n",
    "utf8",
  );
  const repaired = runChecker(root);
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.match(repaired.stdout, /no broken references/i);
});

test("repository scripts add local references while preserving Changesets and versioning entry points", async () => {
  const packageJson = JSON.parse(
    await readFile(path.join(worktreeRoot, "package.json"), "utf8"),
  );

  assert.equal(
    packageJson.scripts.check,
    "pnpm format:check && pnpm lint && pnpm references:local",
  );
  assert.equal(
    packageJson.scripts["references:local"],
    "node scripts/references/check-local.mjs",
  );
  assert.equal(
    packageJson.scripts["references:test"],
    "node --test scripts/references/check-local.test.mjs",
  );

  assert.deepEqual(
    {
      changeset: packageJson.scripts.changeset,
      "changeset:check": packageJson.scripts["changeset:check"],
      "version:prepare": packageJson.scripts["version:prepare"],
      "version:rehearse": packageJson.scripts["version:rehearse"],
      "version:verify": packageJson.scripts["version:verify"],
    },
    {
      changeset: "changeset",
      "changeset:check": "node scripts/versioning/check-pr.mjs",
      "version:prepare": "node scripts/versioning/prepare.mjs",
      "version:rehearse": "node --test scripts/versioning/rehearse.test.mjs",
      "version:verify": "node scripts/versioning/verify.mjs",
    },
  );

  assert.equal(packageJson.devDependencies["github-slugger"], "2.0.0");
  assert.equal(packageJson.devDependencies.remark, "15.0.1");
});

test("the external-link workflow is scheduled or manual, pinned, and publishes a report artifact", async () => {
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "external-links.yml"),
    "utf8",
  );

  assert.match(workflow, /^on:\n  schedule:\n    - cron: /m);
  assert.match(workflow, /^  workflow_dispatch:$/m);
  assert.doesNotMatch(workflow, /^\s+pull_request(?:_target)?:/m);
  assert.doesNotMatch(workflow, /^\s+push:/m);
  assert.match(workflow, /^permissions:\n  contents: read$/m);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(
    workflow,
    /uses: actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+/,
  );
  assert.match(
    workflow,
    /uses: lycheeverse\/lychee-action@[0-9a-f]{40} # v\d+\.\d+\.\d+/,
  );
  assert.match(
    workflow,
    /uses: actions\/upload-artifact@[0-9a-f]{40} # v\d+\.\d+\.\d+/,
  );
  assert.equal(
    workflow.match(/uses: [^@\s]+@[0-9a-f]{40} # v\d+\.\d+\.\d+/g)?.length,
    workflow.match(/^\s+uses:/gm)?.length,
  );
  assert.match(workflow, /--scheme https --scheme http/);
  assert.match(workflow, /output: lychee\/report\.md/);
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /path: lychee\/report\.md/);
});

test("quality, contracts, and reference checks run once in their assigned jobs", async () => {
  const workflow = await readFile(
    path.join(worktreeRoot, ".github", "workflows", "quality.yml"),
    "utf8",
  );
  const qualityStart = workflow.indexOf("\n  quality:\n");
  const contractsStart = workflow.indexOf("\n  contracts:\n");
  const referencesStart = workflow.indexOf("\n  references:\n");

  assert.ok(qualityStart >= 0, "quality job is missing");
  assert.ok(contractsStart > qualityStart, "contracts job is missing");
  assert.ok(referencesStart > contractsStart, "references job is missing");

  const qualityJob = workflow.slice(qualityStart, contractsStart);
  const contractsJob = workflow.slice(contractsStart, referencesStart);
  const referencesJob = workflow.slice(referencesStart);

  assert.match(qualityJob, /runs-on: ubuntu-latest/);
  assert.match(qualityJob, /run: pnpm check/);
  assert.doesNotMatch(
    qualityJob,
    /pnpm (?:git:rehearse|version:rehearse|release:rehearse|workflows:rehearse|rehearse|references:test)\b/,
  );
  assert.doesNotMatch(qualityJob, /matrix|windows|macos/);
  assert.equal(workflow.match(/run: pnpm check/g)?.length, 1);

  assert.match(contractsJob, /name: Contracts/);
  assert.match(contractsJob, /runs-on: ubuntu-latest/);
  assert.match(contractsJob, /run: pnpm rehearse/);
  assert.doesNotMatch(
    contractsJob,
    /pnpm (?:check|references:test|git:rehearse|version:rehearse|release:rehearse|workflows:rehearse)\b/,
  );
  assert.equal(workflow.match(/run: pnpm rehearse/g)?.length, 1);

  assert.match(
    referencesJob,
    /os: \[ubuntu-latest, windows-latest, macos-latest\]/,
  );
  assert.match(referencesJob, /runs-on: \$\{\{ matrix\.os \}\}/);
  assert.match(referencesJob, /run: pnpm references:test/);
  assert.doesNotMatch(referencesJob, /pnpm (?:check|rehearse)\b/);
  assert.equal(workflow.match(/run: pnpm references:test/g)?.length, 1);

  assert.equal(
    workflow.match(/uses: [^@\s]+@[0-9a-f]{40} # v\d+\.\d+\.\d+/g)?.length,
    workflow.match(/^\s+uses:/gm)?.length,
  );
});

test("the verification guide documents local reproduction, external reports, platforms, and limitations", async () => {
  const guidePath = path.join(worktreeRoot, "docs", "verification.md");
  const guide = await readFile(guidePath, "utf8");
  const commands = fencedCodeBlocks(guide).join("\n");
  const codeTokens = inlineCodeTokens(guide);

  assert.match(guide, /^# Verification$/m);
  for (const command of [
    "pnpm check",
    "pnpm rehearse",
    "pnpm verify",
    "pnpm references:local",
    "pnpm references:test",
    "pnpm release:rehearse",
    "pnpm workflows:rehearse",
    "git worktree add --detach",
    "gh workflow run external-links.yml --ref main",
  ]) {
    assert.ok(
      commands.includes(command),
      `missing verification command: ${command}`,
    );
  }
  for (const token of [
    "workflow_dispatch",
    "external-link-report",
    "lychee/report.md",
    ".github/required-checks.json",
  ]) {
    assert.ok(
      codeTokens.some((span) => span.includes(token)),
      `missing verification code token: ${token}`,
    );
  }
  await assertLocalLinksResolve(guidePath, guide);
  assert.doesNotMatch(guide, /pull_request_target/);
});

test("quality documentation links the verification guide and records platform coverage", async () => {
  const adr = await readFile(
    path.join(worktreeRoot, "docs", "adr", "0002-markdown-quality-strategy.md"),
    "utf8",
  );
  const linkedDocuments = await Promise.all(
    [
      path.join(worktreeRoot, "CONTRIBUTING.md"),
      path.join(worktreeRoot, "README.en.md"),
      path.join(worktreeRoot, "docs", "agents", "verification.md"),
    ].map(async (documentPath) => ({
      documentPath,
      markdown: await readFile(documentPath, "utf8"),
    })),
  );
  const adrCode = inlineCodeTokens(adr);

  assert.match(adr, /^# ADR 0002:/);
  for (const heading of [
    "## Context",
    "## Decision",
    "## Alternatives",
    "## Consequences",
  ]) {
    assert.match(adr, new RegExp(`^${heading}$`, "m"));
  }
  for (const token of ["pnpm references:local", "pnpm references:test"]) {
    assert.ok(
      adrCode.some((span) => span.includes(token)),
      `missing ADR code token: ${token}`,
    );
  }

  for (const { documentPath, markdown } of linkedDocuments) {
    assert.ok(
      markdownLinkTargets(markdown).some((target) =>
        target.endsWith("verification.md"),
      ),
      `missing verification guide link: ${documentPath}`,
    );
    await assertLocalLinksResolve(documentPath, markdown);
  }
});
