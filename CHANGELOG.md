# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Repository documents for public use: license, English and Russian READMEs, contributing guide, and security policy.

### Fixed

- doctor `merge_rule` check: false positives removed. The check compared the latest raw listing state against current object values instead of the state at merge time (`first_matched_at`), so the violation count grew with source data drift (335 at audit, 588 at fix time, with the merged count nearly unchanged). Rewritten to a per-link as-of reconstruction of the R2.5 merge rule (Order 1 / unfalsifiable Order 2; NULL = unknown = not a refutation) with the live test `TestCheckMergeRuleLive`. doctor: OK — 0 violations among 6417 evaluated merge links (4 links unevaluable by construction, count reported).
- doctor `web` check: compares build trees, not commits. The check compared the commit hash stamped in `dist/.build-info.json` against `git rev-parse --short HEAD`, so after every squash-merge — where the commit changes while the tree (content) does not — it false-FAILed on identical content (audit D-02: dist built from `c7680e7`, HEAD `907ea80`, `git diff` between them empty). The builder now stamps `git rev-parse HEAD^{tree}` as `tree` in `.build-info.json`, and `/api/meta` exposes it as `ui_build.tree`. The check compares trees; the `-dirty` check and the mtime grace are preserved; a build-info without a tree hash (pre-C44 build) fails with an actionable message. Tests: `TestEvalWebSquashMergeSameTree` (same tree, different commit → OK), `TestEvalWeb` (tree mismatch → FAIL; build-info without tree → FAIL).

No version has been tagged yet.
