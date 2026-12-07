# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Repository documents for public use: license, English and Russian READMEs, contributing guide, and security policy.

### Fixed

- doctor `merge_rule` check: false positives removed. The check compared the latest raw listing state against current object values instead of the state at merge time (`first_matched_at`), so the violation count grew with source data drift (335 at audit, 588 at fix time, with the merged count nearly unchanged). Rewritten to a per-link as-of reconstruction of the R2.5 merge rule (Order 1 / unfalsifiable Order 2; NULL = unknown = not a refutation) with the live test `TestCheckMergeRuleLive`. doctor: OK — 0 violations among 6417 evaluated merge links (4 links unevaluable by construction, count reported).

No version has been tagged yet.
