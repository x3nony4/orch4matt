# Development guidance

Read the [Skill-first architecture ADR](../adr/0001-skill-first-architecture.md)
before changing product boundaries or packaging. It governs what users
receive and what remains contributor tooling.

## Architecture boundaries

- Treat each Skill as an independently distributable unit. A user must be able
  to install one without this repository's development dependencies.
- Keep Matt Pocock Skills as an external, user-installed dependency. Do not
  vendor, fork, or copy upstream instructions into this repository. Document
  validated compatibility and state the required user action when a capability
  is missing.
- Keep one canonical instruction set in this repository. `AGENTS.md` is the
  agent entry point; host-specific adapters may only translate host mechanics
  and must link to the canonical rules instead of duplicating them.
- Separate distributable Skill files from development tooling. Toolchain
  configuration, hooks, CI, tests, repository guides, and release automation
  must not become runtime prerequisites for using a Skill.
- Create directories and abstractions only when real content needs them. Do
  not prebuild empty product, runtime, or evaluation structures.

## Focused changes

- Make the smallest coherent change that satisfies the acceptance criteria.
  Avoid unrelated refactors, broad formatting, renames, and dependency
  upgrades.
- Respect the single-context domain layout. Use existing glossary terms when
  `GLOSSARY.md` exists; if terminology is missing, flag the gap instead of
  inventing a parallel vocabulary. If a proposal conflicts with an ADR, cite
  the record and explain the conflict.
- Preserve semantic Markdown line breaks, existing language, and untouched
  paragraphs. Update only sections affected by the task.
- When behavior or a process contract changes, update the corresponding
  documentation and verification evidence in the same change.
- Do not add tests, scripts, or configuration for speculative behavior. Add a
  check when it protects an observable requirement or reproduces an actual
  failure.

## Decision records

Record a significant architecture choice when it changes module boundaries,
dependencies, distribution, or another decision that would be costly to
reverse. Capture context, decision, alternatives, and consequences in
`docs/adr/` using the next sequence number. Small local implementation choices
belong in the Issue, PR, or code rather than a new ADR.
