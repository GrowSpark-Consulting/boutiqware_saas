# BoutiqueWare: notes for Claude Code

Architecture, decisions and progress live in `docs/` (ARCHITECTURE.md, TECHNICAL_DECISIONS.md, IMPLEMENTATION_PROGRESS.md). Read the relevant part before changing a module.

## Token use

Spend tokens where they improve the result, and skip the ones that don't.

1. **Look before adding.** Before writing a new component, library, hook or utility, search for an existing one. Common places:
   - Web: `apps/web/src/lib` (api, format, hooks, queries, styles, theme), `apps/web/src/components/ui` (Modal, FieldError, Pagination), and each module's `components/<module>/shared.tsx`.
   - API: `apps/api/src/common` (helpers such as audit, paged, likeTerm, todayInTz, redactSecrets; the Zod pipe; errors; rate limits).
   - Shared packages: `packages/contracts` (Zod schemas), `packages/domain` (money, dates, pricing, statuses, messages), `packages/db`.
2. **Reuse what's there.** Extend the existing architecture, shared components, hooks and services instead of adding parallel ones. A new dependency needs a reason recorded in TECHNICAL_DECISIONS.md.
3. **Skip skills the project already covers.** Don't load a specialised skill when project conventions already answer the question. Example: charts reuse the checked `CHART` colours and the shared chart components (decision 90), so the dataviz skill isn't needed for them.
4. **Don't repeat unchanged work.** Don't rerun a validation, build or test script when nothing it covers has changed since it last passed, and don't reread a file already read in the session unless it has changed. Do rerun whenever the code it covers has changed.
5. **Load a skill when it's genuinely needed.** New or complex work with no precedent in the project (a new chart type or colour palette, a new document format, an unfamiliar integration) should use the matching skill.
6. **Never trade quality for tokens.** Security rules (tenant isolation, integer paise for money, no secrets in source, migrations only with approval), tests for changed behaviour, maintainability and production reliability come first. When in doubt, spend the tokens.
