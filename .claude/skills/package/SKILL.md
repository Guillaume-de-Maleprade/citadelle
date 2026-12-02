---
name: package
description: Build the Citadelle app and CLI and hand over a downloadable zip. Use when asked to package, bundle, zip or ship a build.
---

1. Run `powershell -File scripts/package-release.ps1`. Its last line is the zip's absolute path.
2. On failure, reply with the failing line and its cause. Nothing else.
3. On success, reply with only the link: `[<zip name>](<absolute path>)`. No summary, no build log.
