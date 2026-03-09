# Novel Reader Implementation Steps

## Document Info

-   Version: v0.4
-   Date: 2026-03-05
-   Requirement Doc: `doc/novel-reader-requirements.md`

## Ordered Steps

1. Build runnable Web scaffold and shared parser/type contracts.
2. Implement TXT parsing pipeline (encoding detect + text normalize + chapter split v1).
3. Implement EPUB parsing pipeline (TOC first, body-rule fallback).
4. Implement DOC/DOCX parsing pipeline (frontend first, backend fallback interface reserved).
5. Implement reader UI (upload, TOC, chapter view, prev/next chapter).
6. Implement reading settings and persistence (font size, line height, theme, localStorage).
7. Complete error handling, performance optimization, and basic test verification.

## Progress

-   [x] Step 1 completed (2026-03-05)
-   [x] Step 2 completed (2026-03-05)
-   [x] Step 3 completed (2026-03-05)
-   [x] Step 4 completed (2026-03-05)
-   [x] Step 5 completed (2026-03-05)
-   [x] Step 6 completed (2026-03-05)
-   [x] Step 7 completed (2026-03-05)

## Step Highlights

-   Step 1:
    -   Added React + Vite + TypeScript scaffold in `apps/frontend/website`.
    -   Added shared contracts in `packages/types`.
    -   Added parser registry base in `packages/core`.
-   Step 2:
    -   Added TXT parser in `packages/core/src/parsers/txt.ts`.
    -   Added encoding detector in `packages/core/src/text/encoding.ts`.
    -   Registered TXT parser in default parser registry.
-   Step 3:
    -   Added EPUB parser in `packages/core/src/parsers/epub.ts`.
    -   Added ZIP reader utility in `packages/core/src/epub/zip-reader.ts`.
    -   Registered EPUB parser in default parser registry.
-   Step 4:
    -   Added DOCX parser in `packages/core/src/parsers/docx.ts`.
    -   Added DOC parser with backend fallback contract in `packages/core/src/parsers/doc.ts`.
    -   Added shared chapter split utility in `packages/core/src/text/chapter-split.ts`.
    -   Registered DOC and DOCX parsers in default parser registry.
-   Step 5:
    -   Implemented upload + parser invoke flow.
    -   Implemented TOC panel and chapter click navigation.
    -   Implemented chapter reading view and prev/next controls.
-   Step 6:
    -   Added reader settings (font size, line height, theme).
    -   Added localStorage persistence for settings and reading progress.
    -   Added chapter scroll restore by saved progress.
-   Step 7:
    -   Added file-size guard and parser error detail output.
    -   Added throttled chapter-scroll progress save.
    -   Added verification report `doc/novel-reader-step7-verification.md`.

## Post-Implementation Updates (2026-03-05)

-   Tailwind v4 PostCSS migration:
    -   Replaced `tailwindcss` plugin with `@tailwindcss/postcss` in `postcss.config.js`.
    -   Added `@tailwindcss/postcss` dependency in root `package.json`.
-   Reader layout and componentization:
    -   Updated Web layout to `100vh` and removed outer-page scrolling.
    -   Split UI into components:
        -   `apps/frontend/website/src/components/ReaderHeader.tsx`
        -   `apps/frontend/website/src/components/UploadToolbar.tsx`
        -   `apps/frontend/website/src/components/ReaderSettingsBar.tsx`
        -   `apps/frontend/website/src/components/TocPanel.tsx`
        -   `apps/frontend/website/src/components/ChapterView.tsx`
-   Chapter heading compatibility enhancement:
    -   Supports both numeric and Chinese-numeral chapter title styles.
    -   Enhanced regex to match mixed heading formats, including:
        -   chapter index + title without separator
        -   chapter index + title with separators (`:`, `：`, `.`, `-`, spaces)
        -   wrapped headings with brackets/parentheses
        -   full-width digit chapter indexes
    -   Updated fallback title behavior consistency across TXT/DOC/DOCX/EPUB parsers.

## Latest Iteration Updates (2026-03-05)

-   Storage and large-book performance:
    -   Migrated bookshelf persistence from `localStorage` to IndexedDB (split `books_meta` + `chapter_content`).
    -   Separated chapter metadata and chapter content storage to avoid quota overflow and reduce initial load pressure.
    -   Added import linear progress UI and large-file parsing feedback.
-   Reader caching and preload strategy:
    -   Added chapter cache with in-flight request deduplication.
    -   Added nearby chapter prefetch and background progressive prefetch scheduling.
    -   Added preview-first chapter rendering (`head+tail` preview) before full chapter content resolves.
-   Reader UX restructuring:
    -   Added bookshelf homepage and split bookshelf/reader pages.
    -   Completed Chinese UI localization for key reading interactions.
    -   Added immersive reader menu with TOC/font-size/line-height/settings entries and icon usage.
    -   Added reading settings panel for theme and reading mode switching.
-   Reading modes:
    -   Vertical mode: redesigned to chapter stream window behavior.
        -   Initial window loads previous + current chapter.
        -   Scroll down appends next chapter and trims the oldest chapter.
        -   Scroll up reveals previous chapter content naturally from stream, not forced jump.
    -   Horizontal mode: supports tap zones (left 30% previous / center menu / right 30% next), swipe paging, and wheel paging.
    -   Horizontal page index indicator moved to bottom and spacing/layout corrected.
-   Chapter title behavior:
    -   Reader menu title now tracks currently visible chapter in viewport.
    -   Vertical stream renders chapter titles inline at chapter starts.
    -   Horizontal mode shows chapter title on first page of a chapter.
-   Stability and bug fixes:
    -   Fixed repeated scroll reset caused by progress persistence effect dependency.
    -   Stabilized `onLoadChapterByIndex` callback to prevent repeated vertical stream re-initialization.
    -   Reduced jitter by tightening stream load triggers with scroll-direction checks.
    -   Removed passive-wheel `preventDefault` call to fix repeated runtime error:
        `Unable to preventDefault inside passive event listener invocation.`

## Rule

-   Execute strictly in order.
-   Validate build/typecheck after each step before moving on.
