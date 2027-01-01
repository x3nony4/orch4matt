# orch4matt

This glossary defines terms used to coordinate repository engineering work.

## Language

**Integration Checkout**:
The designated worktree where topic branches are combined for integrated
verification and handoff.
_Avoid_: integration tree, merge checkout

**Integration Writer Lease**:
An exclusive claim that grants one actor temporary permission to mutate an
**Integration Checkout**.
_Avoid_: worktree lock, merge lock
