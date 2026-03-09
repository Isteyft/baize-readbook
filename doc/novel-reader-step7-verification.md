# Step7 Verification Report

## Date

-   2026-03-05

## Scope

-   Error handling hardening
-   Performance tuning
-   Basic verification

## Implemented

-   Added max file size guard in Web UI: `50MB`.
-   Improved parser error message rendering with `code + detail`.
-   Added throttled chapter-scroll progress save (`120ms`) to reduce frequent state/storage writes.
-   Kept stable local persistence for reader settings and reading progress.

## Basic Verification Results

-   `pnpm --filter @baize/types typecheck`: passed
-   `pnpm --filter @baize/core typecheck`: passed
-   `pnpm --filter @baize/website typecheck`: failed in current environment
    -   Reason: missing frontend dependencies and related types (`react`, `react-dom`, `vite`, `@vitejs/plugin-react`)
    -   Note: install workspace dependencies first, then rerun

## Known Gaps

-   Frontend runtime verification is blocked in current environment before dependency install.
-   No automated parser unit tests added yet; current verification is typecheck + manual code path review.

## Incremental Updates After Step7

-   PostCSS/Tailwind v4 compatibility fix has been applied:
    -   `postcss.config.js` now uses `@tailwindcss/postcss`.
    -   root `package.json` now includes `@tailwindcss/postcss`.
-   Reader UI has been componentized and constrained to `100vh` without outer scrollbars.
-   Chapter splitter regex has been enhanced to recognize mixed heading styles (numeric/chinese numeral + optional subtitle).
