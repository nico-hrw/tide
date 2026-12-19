---
name: tide-git-branching
description: Enforces Tide's Git branching rule: all changes must be developed on a dedicated new branch created from main. Always apply before editing files or committing.
---

# Tide Git Branching Rule

## Mandatory Rule

Every code, config, skill, or documentation change in Tide **MUST** be made on a dedicated new branch created from `main` (for example `feat/<short-name>`, `fix/<short-name>`, `chore/<short-name>`, or `docs/<short-name>`).

- **Never** commit changes directly to `main` (except explicit release/merge workflows such as `tide-deploy` or `tide-safe-deploy`).
- Before making the first file edit:
  1. Check the current branch: `git branch --show-current`.
  2. If on `main` (or an unrelated feature/fix branch), create and switch to a new branch from `main` first:
     ```bash
     git checkout -b <type>/<short-name> main
     ```
- Stage **only** the files belonging to the current task. Never commit unrelated dirty or untracked files from the working tree.
