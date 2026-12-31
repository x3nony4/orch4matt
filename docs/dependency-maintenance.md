# Dependency maintenance

This guide covers development tool updates, Dependabot review, and rollback.
It does not change the rule that repository settings need explicit maintainer
authorization.

## Sources of truth

- **Node.js:** pinned in `.nvmrc` and `package.json` `engines.node` to one
  exact stable version.
- **pnpm:** pinned in `package.json` `packageManager` as one exact
  `pnpm@<version>`.
- **pnpm dependency graph:** recorded in `pnpm-lock.yaml`, generated with the
  pinned pnpm and never edited by hand.
- **Direct dependencies:** pinned to exact versions in `package.json` when
  dependencies are introduced.
- **GitHub Actions:** pinned in workflow `uses:` references to the full
  40-character commit SHA with an adjacent version comment.

## Automated updates

[`.github/dependabot.yml`](../.github/dependabot.yml) asks Dependabot to check
pnpm dependencies and GitHub Actions every week. Dependabot's `npm` ecosystem
reads `package.json` and `pnpm-lock.yaml`.

Patch and minor updates are grouped by ecosystem. Major updates are excluded
from those groups so each major upgrade receives an individual review.
`open-pull-requests-limit: 5` limits concurrent version-update pull requests
for each ecosystem.

Every update pull request needs applicable successful checks and a human
review before merge. Automatic security updates may open or update a pull
request, but they do not approve, merge, or bypass checks. Keep GitHub
auto-merge disabled.

For each update:

1. Review the dependency diff, release notes, compatibility impact, and any
   security advisory.
2. Review major updates as separate pull requests and record the migration
   impact before merging.
3. Confirm GitHub Actions remain pinned to full commit SHAs with accurate
   version comments, for example:

   ```yaml
   uses: owner/action@0123456789abcdef0123456789abcdef01234567 # v1.2.3
   ```

4. Run the applicable checks, including a frozen pnpm install when the
   lockfile or tool versions change.
5. Follow the [release and changesets policy](agents/release.md) when an
   update changes installation, compatibility, or other public configuration.
   Internal-only tooling updates have no user-visible effect and do not need a
   changeset.

## Node.js and pnpm review

Review the latest stable Node.js and pnpm releases at least once per calendar
month. Exclude nightly builds, release candidates, and other prereleases.
Keep toolchain updates isolated from product changes.

1. Read the current exact versions from `.nvmrc`, `package.json`, and
   `pnpm-lock.yaml`. Compare them with the latest official stable releases.
2. Create an isolated branch and update `.nvmrc`, `engines.node`, and
   `packageManager` together. Do not widen a range or update only one of the
   duplicate Node.js pins.
3. Install the selected pnpm version and regenerate `pnpm-lock.yaml`; do not
   hand-edit lockfile metadata or package resolutions.
4. In a clean checkout of the candidate commit, confirm `node --version` and
   `pnpm --version` match the exact pins. Run `pnpm install --frozen-lockfile`,
   confirm it succeeds without changing the worktree, and run the applicable
   repository checks, including `pnpm check` when that gate is available.
5. Verify the applicable Ubuntu, Windows, and macOS checks. Exercise workflow
   or release commands that depend on the toolchain. Record every executed
   command and any limitation in the pull request.

### Rollback

If an upgrade breaks installation, checks, or supported workflows, revert the
complete tool update through a new pull request. Restore `.nvmrc`,
`package.json`, `pnpm-lock.yaml`, and any coupled workflow pins together; do
not hand-edit the lockfile or combine the rollback with unrelated changes.

Run a frozen install and the applicable checks on the rollback. For a
security-motivated rollback, coordinate privately through the reporting
channel in [SECURITY.md](../SECURITY.md) and prefer a patched compatible
release over reintroducing a known vulnerability.

## Dependabot activation and verification

GitHub reads `.github/dependabot.yml` only after it reaches the default branch.
Before merge, validate the file against the
[public Dependabot configuration schema](https://json.schemastore.org/dependabot-2.0.json)
and review the resulting diff.

After receiving explicit authorization to change repository settings, a
maintainer with admin access can enable Dependabot alerts and Dependabot
security updates in **Settings > Code security and analysis**, or with:

```sh
gh api --method PUT repos/x3nony4/orch4matt/vulnerability-alerts
gh api --method PUT repos/x3nony4/orch4matt/automated-security-fixes
```

Read the settings back and verify that auto-merge remains disabled:

```sh
gh api repos/x3nony4/orch4matt/vulnerability-alerts --include
gh api repos/x3nony4/orch4matt/automated-security-fixes
gh api repos/x3nony4/orch4matt --jq .allow_auto_merge
```

The vulnerability-alert endpoint returns HTTP 204 when enabled and 404 when
disabled. The automated-security-fixes endpoint returns
`{"enabled":true,"paused":false}` when active. The repository query must return
`false` for auto-merge.

After the configuration is on `main`, review Dependabot jobs in GitHub
Actions, its alerts, and the first version-update and security-update pull
requests. Do not create a security issue or vulnerability to test the
automation.

## Activation state

The current repository state was read from GitHub on 2026-12-31 UTC. Review
and update this operational record when repository settings or default-branch
configuration change.

- **Configuration validation:** Pass on this branch. The committed
  `.github/dependabot.yml` matches the public Dependabot configuration schema.
  GitHub-side recognition has not been observed because the file is absent
  from `main`; recheck Dependabot after the default-branch merge.
- **Dependabot alerts:** Enabled. The GitHub API returned HTTP 204 on readback,
  with zero open alerts at the time of the check.
- **Dependabot security updates:** Enabled. Readback returned
  `{"enabled":true,"paused":false}`.
- **Auto-merge:** Disabled as required. Repository metadata reported
  `allow_auto_merge: false`.
- **Scheduled version updates:** Pending post-default-branch verification.
  `.github/dependabot.yml` is absent from `main`.
- **Security-update pull requests:** The setting is enabled and unpaused; no
  open alerts or Dependabot pull requests were observed at the time of the
  check. The first real security-update pull request remains a
  post-default-branch recheck; do not synthesize one.
