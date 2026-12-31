# ADR 0001: Skill-first architecture

- Status: Accepted
- Scope: Product boundaries, external dependencies, and distribution

## Context

orch4matt orchestrates engineering workflows for Matt Pocock Skills. Users may
run those workflows from more than one agent host, while contributors need
their own development toolchain. Mixing upstream instructions, host-specific
copies, and contributor tooling would create drift, unclear ownership, and
runtime prerequisites that users should not need.

The product also needs an independent design and release lifecycle. It should
compose with Matt Pocock Skills without forking them or letting either
project's implementation details dictate the other's distribution.

## Decision

1. **Use an independent, Skill-first product.** Each delivered Agent Skill is
   designed by orch4matt for its own lifecycle. Compatibility is documented
   against validated upstream versions; orch4matt does not become a fork or
   maintained copy of the upstream repository.
2. **Depend on externally installed Matt Pocock Skills.** Users obtain those
   Skills separately. If a required upstream capability is missing, the
   product explains the required user action instead of silently embedding a
   private replacement.
3. **Maintain one canonical instruction set.** `AGENTS.md` and its linked
   repository guides are authoritative. Host adapters are thin, created only
   for a verified host gap, and point to the canonical rules rather than
   duplicating them.
4. **Distribute only user-facing Skill content.** A distributable Skill
   contains its own instructions, required metadata, referenced resources, and
   only the host manifest needed for installation. It must install and work
   without repository-only material.
5. **Keep the development toolchain outside the delivered Skill.** Package
   scripts, hooks, CI, tests, evaluation scaffolding, release automation, and
   contributor documentation stay in the source repository. They support
   authoring and verification but are not runtime prerequisites for users.

## Alternatives

- **Vendor or fork the upstream Skills.** This could simplify offline
  installation, but it would transfer maintenance, obscure upstream changes,
  create licensing and attribution overhead, and make compatibility claims
  ambiguous.
- **Build around one host and copy rules to others.** This could shorten the
  first integration, but host lock-in and duplicated instructions would drift
  as workflows evolve.
- **Ship the contributor toolchain with each Skill.** This could make a single
  download look self-contained, but it would impose Node.js, package-manager,
  and repository assumptions on users and couple user releases to contributor
  upgrades.
- **Implement orchestration without a Skill interface.** A private runtime or
  one-off plugin could be convenient, but it would not be independently
  installable or portable across supported agent hosts.

## Consequences

- Users must install Matt Pocock Skills separately, and orch4matt must state
  validated compatibility and a clear remedy when an upstream Skill is absent.
- Release notes and tests must check the independently installable Skill
  contents; repository docs and development tools are not part of that
  artifact.
- Instruction changes have one canonical owner, which reduces cross-host
  duplication but requires adapters to be deliberate and minimal.
- Development tools can evolve without forcing user-facing upgrades, and a
  Skill release does not need to expose or bundle those tools.
- Product code added later must keep domain decisions separate from external
  side effects and remain outside the development-only toolchain.

Revisit this decision if supported hosts require incompatible instruction
semantics or if upstream Matt Pocock Skills cannot provide a capability that
orch4matt must rely on.
