# Product simplification follow-up — 2026-10-18

Implementation model: `workbuddy-ai/deepseek-v4.1-flash` through the reusable Magpie CLI runner, no paid fallback. Per-run billing remains unknown.

Removed the library Random button, random-pick state/handler/preview modal and unused CSS/imports. The non-admin header no longer renders an empty actions wrapper. Removed the homepage Explore Ecosystem Services promotion section and its three cards, plus dedicated CSS/imports. Removed the sidebar exploration group (Skill Lab / DevLibrary / AI Insights), its state/imports/styles, and the empty non-admin footer wrapper. Core library/search/filters/details/trial/settings/about/admin/auth features remain. Backend `src/services` implementations and promotional page routes were not deleted.

Worker checks: `npx tsc -b`, `npm run lint`, `npm run test:trial` all passed. `git diff --check` passed. Source searches confirm no Random or ecosystem promotional entry remains in the three targeted UI modules. Existing mobile menu focus/Escape/inert/resize,44px controls and filtered detail return behavior were preserved.

Visual acceptance pending: the CUA inventory returned no available browsers; the selected IAB binding could not create a tab. No new screenshots were produced or represented as evidence of this follow-up. Earlier `*-after.jpg` files describe the previous batch and still include the now-removed Random entry.

## Next candidates (not implemented)

1. Unify home search with the full library. `DashboardHero.tsx` currently filters a maximum of three featured results locally while Enter opens all library results. One search destination and one clear result-count message would simplify finding a prompt.
2. Reduce homepage explanation and repeated library navigation. `DashboardHero.tsx` shows “管理员精选 / 管理员加星推荐…最多3条”; `Dashboard.tsx` repeats admin mechanics in its library banner and empty state. Show public visitors user-facing guidance and retain management instructions only for admins.
3. Move the technical “关于与 E-E-A-T” link to a secondary footer and shorten its label. It currently occupies the same main navigation level as library and model settings (`Layout.tsx`); the primary menu can focus on the prompt workflow while retaining the information page.

No commit, push or deployment performed.
