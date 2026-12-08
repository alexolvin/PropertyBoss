# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Repository documents for public use: license, English and Russian READMEs, contributing guide, and security policy.
- LLM extraction evidence guards and post-validation (C49). Every extracted value must carry a quote that is a substring of the normalized listing text; an empty or unfindable quote drops the value, which eliminates default-fill guessing. Paired-attribute rules drop both members when inconsistent (`floor` > `floors`, `area_sqm` > `total_area`). Enum values normalize to the registry's canonical form (case-insensitive match) instead of being lowercased. The system prompt gains entity-disambiguation blocks — floor vs floors, ownership vs seller, operating costs vs rent, unit vs building condition — plus a "no phrase in text — omit the attribute, do not fill a default" rule and a re-read-every-quote instruction. `label_en` for five CZ registry attributes now names the entity (e.g. "Floor of the unit", "Monthly operating costs — not rent") so the labels disambiguate in the prompt.
- `llm_extractions.raw_response` column stores the raw model JSON response, so a re-run adjudication can inspect every value's quote (mining templates do not retain numeric quotes). `money.Currency.Scale()` returns the currency's decimal scale (100 for CZK/EUR, 1 for JPY); the operating-costs-equals-rent guard uses it instead of a literal.

### Fixed

- doctor `merge_rule` check: false positives removed. The check compared the latest raw listing state against current object values instead of the state at merge time (`first_matched_at`), so the violation count grew with source data drift (335 at audit, 588 at fix time, with the merged count nearly unchanged). Rewritten to a per-link as-of reconstruction of the R2.5 merge rule (Order 1 / unfalsifiable Order 2; NULL = unknown = not a refutation) with the live test `TestCheckMergeRuleLive`. doctor: OK — 0 violations among 6417 evaluated merge links (4 links unevaluable by construction, count reported).
- doctor `web` check: compares build trees, not commits. The check compared the commit hash stamped in `dist/.build-info.json` against `git rev-parse --short HEAD`, so after every squash-merge — where the commit changes while the tree (content) does not — it false-FAILed on identical content (audit D-02: dist built from `c7680e7`, HEAD `907ea80`, `git diff` between them empty). The builder now stamps `git rev-parse HEAD^{tree}` as `tree` in `.build-info.json`, and `/api/meta` exposes it as `ui_build.tree`. The check compares trees; the `-dirty` check and the mtime grace are preserved; a build-info without a tree hash (pre-C44 build) fails with an actionable message. Tests: `TestEvalWebSquashMergeSameTree` (same tree, different commit → OK), `TestEvalWeb` (tree mismatch → FAIL; build-info without tree → FAIL).
- LLM extraction correctness gate passed (C49). After the prompt and post-validation rework above, a fresh re-adjudication of the 30-object gate sample scores 30/30 = 100% (threshold ≥ 95%), up from 21/30 = 70.0% at C48.2. The C48.2 defect patterns — monthly_expenses default-fill, key conflation (floor/floors, ownership/seller, rent vs costs), building-to-unit attribute transfer, and self-contradicting quotes — are all eliminated; the evidence guards fire 0/0/0 across all 30 objects. This unblocks C48.4 (daily token-budget config) and C48.5 (queued processing under budget).

No version has been tagged yet.
