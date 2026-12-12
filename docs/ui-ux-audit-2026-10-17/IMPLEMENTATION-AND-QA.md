# UI/UX implementation and acceptance — 2026-10-18

## Model responsibilities

Design/supervision: parent Astra. Application implementation: explicitly selected `workbuddy-ai/deepseek-v4.1-flash` through Magpie CLI workers. Browser acceptance and final checks: GPT-6.1 Sol. No paid implementation fallback was configured. Actual per-run billing could not be attributed and remains unknown; the worker name reflects its original identifier and is not a verified cost statement.

## Completed changes

1. Mobile library filters collapse by default, show selected conditions and expose clear-all. Desktop retains expanded filters. Collapsed controls use `hidden`, leave tab order, and keep an existing ARIA target. The prior empty-result clear behavior is preserved.
2. Library card summary/metadata are more readable; action controls and mobile filters have 44px targets and Chinese accessible names. Existing homepage card behavior is preserved.
3. Public details preserve validated library/home context with q/category/tags/usage; direct access defaults to the library. Mobile copy/more have names, More closes on Escape and restores focus, and a visible primary trial/guide action appears under the summary. Runner-to-detail links preserve the same state. Existing login and trial gating remains.
4. Settings display all six supported provider labels even when cloud configuration omits entries. Main interface wording is Chinese; labels/hints/forms use larger text, stronger semantic colors, focus rings and mobile 44px controls. Navigation resources are collapsed and subordinate. The decorative mascot is hidden at <=768px.

The original mobile menu accessibility fixes and all preexisting working changes were retained. No commits, pushes, deployment, backend/auth/billing or generation changes were performed.

## Browser acceptance (CUA only)

- 390×844 library: no horizontal overflow; collapsed filter panel 54px; first card begins around y378 (prior audit around y890). Main content is visible in the first screen.
- Expanded mobile category/tag/toggle controls measured >=44px. Card detail/guide/copy measured44×44. Finance selection updates the summary; clearing removes the URL filters and collapsed controls disappear from the accessible control set.
- 1280×900 desktop: filters expanded; no horizontal overflow. 844×390 landscape: document width844, no horizontal overflow; main content remains in the584px content region next to the260px sidebar.
- A list filtered by `category=finance&q=Grok` opens its detail and returns to the same URL with the query and selected summary retained.
- Mobile detail: named copy/more controls measured at least44px; More→Escape restores the More trigger. A directly loaded prompt returns to `/prompts`.
- A trial-enabled Feynman detail visibly shows 在线试用. Clicking it while signed out opens the existing login dialog; the dialog was closed without sign-in or a generation call.
- 375×812 settings: no horizontal overflow; both selects measure44px high; helper text13px, `rgb(148,163,184)`; all six provider options have nonempty labels. Mascot computes to `display:none`.
- Mobile navigation regression: Escape closes the drawer and restores focus to 打开导航.
- Temporary viewport was reset and the test tab closed.

Screenshots: `sol-library-mobile-after.jpg`, `sol-library-desktop-after.jpg`, `sol-detail-mobile-after.jpg`, `sol-trial-mobile-after.jpg`, `sol-settings-mobile-after.jpg`.

## Final checks on combined tree

- `npx tsc -b`: exit0.
- `npm run lint`: exit0.
- `npm run test:trial`: exit0; prompt usage / all46 reviewed records and stream/SSE/error/search cases passed.
- `git diff --check`: exit0.
- `bash -n scripts/run-deepseek-free-worker.sh`: exit0.
- Project agent TOML parsed successfully; no provider/sandbox/approval override keys.
- Free worker also ran an ad-hoc return-path validation harness and a Vite production build successfully.

Coverage limits: signed-in trial generation and API credential save/test were not invoked. Reduced-motion emulation and maximum OS text scaling were not available through the exposed CUA controls and were not claimed as tested. The current app has no exposed alternate light-theme UI. Desktop mascot behavior remains intentional and unchanged.

## Free-worker registration

See [FREE-WORKER.md](FREE-WORKER.md). A project custom-agent definition exists, and the CLI runner was actually used for batches2/4/final integration. This chat's native spawn model list did not include DeepSeek; no native in-app spawn validation is claimed and no global default/provider was changed.
