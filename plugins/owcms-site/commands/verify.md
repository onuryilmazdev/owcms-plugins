---
description: Verify the owCms site in this project before calling any work done
---

Verify the site in the current project with the `dogrula` skill:

1. Run `pnpm owcms:typegen` when the structure changed, and commit `owcms/`.
2. Run `pnpm owcms:verify` until it passes. Fix the step it names (`file:line` or the page) and run it again; do not stop at a red result.
3. Start the built site and take a screenshot of every page you changed at 1440 px and at 390 px.
4. Report each command with its result, the screenshots, what you could not check and why, and the open questions for the owner. Say nothing is done while a check is red or was not run.

$ARGUMENTS
