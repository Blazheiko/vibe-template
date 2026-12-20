# feat-492 progress

- Guard lists linted files by walking the disk (skips .git, node_modules and directories ESLint ignores), no Git call.
- Same set as the old Git listing on this tree: 1692 = 1692 files, none only on one side.
- `GIT_DIR=/nonexistent node --test scripts/eslint-guard.test.mjs`: old code fails ("not a git repository"), new code 8/8 pass.
