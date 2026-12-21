# Continuous Improvement Queue

This document defines the no-idle work loop for Codex after the major delivery phases are complete.

## Working rule

For every block:

1. update from current `master`;
2. read `AGENTS.md`, the relevant spec, and current execution plan;
3. create a dedicated branch;
4. implement the block;
5. run lint, typecheck, build, tests and any block-specific checks;
6. push the branch and open a PR;
7. publish a concise completion report;
8. if there is no blocker requiring owner input, start the next queued block immediately.

Do not deploy to production automatically.

## Queue

### Q1 — Production defect burn-down

Source: defects from post-launch verification and operational hardening.

Exit:

- P0/P1 resolved;
- P2 triaged;
- regression tests added.

### Q2 — Search relevance and catalog quality

**21.12.2026 · approved 30-day plan, local implementation only.** Start with occupied result sets in Dolgoprudny. The local candidate links the home page to published listings in server HTML, traverses the complete list through the paged HTML sitemap, and adds rental move-in cost, author type and last explicit confirmation. Long-term housing filters cover move-in ceiling and zero tenant commission alongside owner selection. Missing inputs are not zero. Never count month one twice. Reconfirm after material changes.

- Before any rollout, verify migration 142 on a restored copy, coordinate API and search worker, rebuild the search index and compare list, map, saved searches and cards. Do not enable the new filters against an old index. Separate release approval required.
- Review non-hotel Search Console cohorts at 7, 14 and 28 days after rollout. The 13–19 December baseline of 4,951 impressions and zero clicks belongs to the whole property, not to housing. Compare like queries, URLs and devices. Measure contacts and completed publications.
- Target three independent, consented active suppliers with original listings in Dolgoprudny. At approval there are zero newly verified suppliers. Distinguish sales and rentals, avoid duplicates and obtain permission before contacting anyone. No advertising. Warehouse and industrial area templates stay unpublished until 10–15 real offers and a separate decision.

- ranking/relevance review;
- stale listing handling;
- duplicate reduction;
- missing-field quality checks;
- indexing correctness.

### Q3 — Performance optimization

- API latency hotspots;
- slow queries and indexes;
- frontend loading;
- media pipeline throughput;
- cache opportunities.

### Q4 — Security hardening

- permission regression tests;
- auth/session review;
- rate limits;
- dependency audit;
- secret/config review;
- abuse-path tests.

### Q5 — Operational automation

- health checks;
- scheduled verification jobs;
- backup verification;
- alert validation;
- repeatable incident diagnostics.

### Q6 — Product polish

**21.12.2026 · approved 30-day plan, local implementation only.** «Знайте до звонка, сколько платить, кто сдаёт и свободен ли объект». Show move-in costs and their breakdown, the author’s role and dated confirmation, or an explicit unknown state. Keep the calculator separate from the advertised terms. Check both themes at 320, 390, 768 and 1280 px. Physical phone, keyboard, map and the signed-in flow on a test stand still require verification. Keep original 2018 materials as references only. New copy needs owner approval before publication. The local review evidence is in the workspace folder `bug-evidence/growth30-20261221`.

- UX defects;
- accessibility;
- mobile/responsive behavior;
- error/empty states;
- analytics consistency.

### Q7 — Technical debt

- remove dead code;
- simplify duplicated modules;
- improve test fixtures;
- documentation drift cleanup;
- dependency maintenance.

## Prioritization

Use this order:

1. security or data-loss risk;
2. production outage/reliability;
3. broken critical user journey;
4. performance regression;
5. quality/UX;
6. technical debt.

## Stop conditions

Codex should stop and request owner input only when:

- a production deployment approval is required;
- credentials/secrets are required;
- destructive data migration is required;
- a product/business decision is genuinely ambiguous;
- repository permissions block progress.

Otherwise, continue to the next queue item.
