# orch4matt

[简体中文](README.md)

orch4matt is an engineering workflow orchestration tool for Matt Pocock Skills. The repository is currently in the infrastructure stage; product capabilities have not been implemented.

## Available now

- A single private package and the MIT license, preventing accidental publication to npm.
- Exact Node.js and pnpm versions plus a reproducible dependency lockfile.
- Cross-platform conventions for text, Markdown, binary assets, and local outputs.
- Offline-repeatable verification layers: fast read-only `pnpm check`,
  behavior-contract `pnpm rehearse`, complete `pnpm verify`, a Contracts job,
  and a three-platform reference matrix.
- Husky and lint-staged commit hooks that preserve partially staged work,
  Commitlint message validation, and read-only PR title checks.
- A read-only `Changeset Check` that requires a PR-scoped valid
  `.changeset/*.md` record, or the reasoned `skip-changeset: <reason>` exemption
  in the pull request body for internal maintenance.
- Agent collaboration guidance under `docs/agents/`.

There is no installable Skill, CLI, scheduler, or npm release yet.

## Planned capabilities

Future work will deliver Agent Skills as the unit of distribution, bringing engineering workflow orchestration to hosts such as Codex and Claude Code. These capabilities are not available yet and the current repository is not a usable product.

## Development environment

### Prerequisites

- Node.js 26.15.1, recorded in `.nvmrc` and `package.json`.
- pnpm 12.31.0, recorded in the `packageManager` field of `package.json`.

### Installation

1. Install Node.js 26.15.1, or use a version manager to select the version in `.nvmrc`.
2. Install the exact pnpm version with the npm bundled with Node.js:

   ```sh
   npm install --global pnpm@12.31.0
   ```

3. Run a frozen install from the repository root:

   ```sh
   pnpm install --frozen-lockfile
   ```

`pnpm install --frozen-lockfile` compares `package.json` with `pnpm-lock.yaml`. If they disagree, installation fails with an explanation and does not rewrite the lockfile.

### Quality checks

After installing dependencies, run the fast, offline, read-only quality gate
from the repository root:

```sh
pnpm check
```

It runs Prettier format checking, markdownlint document checking, and the
offline local reference check, matching the `Quality` CI job. Use
`pnpm rehearse` for Git, version, release, and workflow contracts. Before
handoff, `pnpm verify` composes `check`, `rehearse`, and `references:test`:

```sh
pnpm rehearse
pnpm verify
```

Every focused entry point remains directly callable:

```sh
pnpm format       # write formatting fixes
pnpm format:check # check formatting only
pnpm lint         # check Markdown only
pnpm lint:fix     # fix automatically fixable lint issues
pnpm fix          # run format followed by lint:fix
pnpm references:local # check local files, paths, and heading anchors
pnpm references:test  # run path-sensitive reference contracts
pnpm git:rehearse     # rehearse commit hooks and PR title checks in clones
pnpm version:rehearse # rehearse version preparation and metadata contracts
pnpm version:verify   # check version metadata drift
pnpm release:rehearse # rehearse the manual release contract
pnpm workflows:rehearse # validate required-check and workflow YAML contracts
```

Quality, Contracts, and the three-platform reference matrix run on pull request
updates and pushes to `main`; their responsibilities do not overlap, and
superseded pull request runs are cancelled. See the
[Markdown quality strategy](docs/adr/0002-markdown-quality-strategy.md) and
[layered verification ADR](docs/adr/0005-layered-verification-and-workflow-contracts.md)
for the full policy. The [verification guide](docs/verification.md) covers
local failure reproduction, workflow contracts, cross-platform coverage, and
the separate weekly/manual external-link report.
See the [Git workflow ADR](docs/adr/0003-git-workflow.md) for branch, commit,
PR title, and Squash Merge rules.

## Future Skill installation requirements

No Skill is available to install yet. When user-facing Skills are released, they will require a supported agent host and a compatible, separately installed copy of Matt Pocock Skills. Tested host and version combinations will be documented for each release. Node.js and pnpm are contributor development tools and will not be runtime prerequisites for Skill users.
