# Prompt Kit

Prompt Kit is a React and Vite prompt knowledge base with Firebase Firestore storage and same-origin Vercel functions for model execution.

## Runtime targets

| Target | Role |
| --- | --- |
| `https://www.205011.xyz` on Vercel | Canonical production SPA and same-origin `/api/*` functions |
| Firebase Hosting | Static fallback and demo build only, served with `X-Robots-Tag: noindex` |

Firebase Hosting does not host the model APIs. API paths on the static demo resolve to a controlled JSON response that directs clients to the canonical Vercel deployment. DNS and domain attachment are managed outside this repository.

## Local development

Use Node.js 20.19 or newer.

```bash
npm install
npm run dev
```

The Vite development server provides local middleware for the supported API handlers. Local browser data can use IndexedDB, while Firebase-backed data uses the existing Firestore configuration.

## Build modes

| Command | Behavior |
| --- | --- |
| `npm run build` | Normal build. Strict SEO fetching is enabled automatically when `VERCEL_ENV=production` |
| `npm run build:production` | Explicit strict build for local preflight |
| `npm run build:offline` | Clears Firebase build credentials, uses an empty public snapshot, and requires no network data access |
| `npm run build:firebase-static` | Adds the controlled JSON response used by Firebase API-path rewrites |
| `npm run seo:snapshot` | Fetches one metadata-only snapshot for sitemap and prerender output |
| `npm run generate:sitemap` | Creates a snapshot and writes `public/sitemap.xml` |
| `npm run prerender` | Rebuilds static route output from the existing snapshot and `dist/index.html` |

Strict production builds fail when Firebase credentials are missing or the prompt query fails. Offline builds are intended for pull requests and local checks. A valid snapshot with zero public prompts produces a static sitemap and zero `/p/:id` prerendered detail pages.

The sitemap and prerender scripts read the same snapshot at `node_modules/.cache/prompt-kit/seo-prompts.json`. Override the location with `SEO_SNAPSHOT_PATH` when running isolated checks.

## Checks

```bash
npm run typecheck
npm run typecheck:api
npm run lint
npm run test:build
npm run check:design
npm run build:offline
```

`typecheck:api` is independent of the browser TypeScript project. It checks the current Vercel Web Fetch handlers and the Node-style platform configuration handler.

The GitHub Actions workflow runs these checks on pull requests and pushes to `main`. It does not use deployment credentials and does not deploy.

For frontend changes, follow [DESIGN.md](./DESIGN.md) and the [project design skill](./.agents/skills/prompt-kit-design/SKILL.md). Run `npx playwright install --only-shell chromium` once and then `npm run check:visual` to render the fixture routes locally. CI uploads its rendered screenshots as a workflow artifact.

## Public prompt contract

A prompt is eligible for the sitemap and prerendered detail page only when all three fields are explicit.

| Field | Required value |
| --- | --- |
| `status` | `published` or `active` |
| `visibility` | `public` |
| `isDeleted` | `false` |

Legacy records with missing fields are not treated as public by the build scripts. The migration below fills only missing fields on records that the current application already treats as public. It does not change explicit values.

## Legacy metadata migration

The migration is dry-run by default and is never run by CI or a build.

```bash
npm run migrate:prompts:public-fields
```

Review the proposed updates and take a Firestore backup before applying them. The apply command requires a separate reviewed-publication confirmation flag.

The dry run writes the exact review artifact to `node_modules/.cache/prompt-kit/public-prompt-migration-plan.json`, including the target project ID. Use `npm run migrate:prompts:public-fields -- --plan <path>` to choose another path.

```bash
npm run migrate:prompts:public-fields:apply
```

For an eligible legacy record, the migration sets a missing `visibility` to `public`, a missing `status` to `active`, and a missing `isDeleted` to `false`. Explicit `draft`, `private`, `team`, archived, or deleted values are left untouched.

Apply reads that exact reviewed file and does not query for a new plan. Each write uses the document `updateTime` recorded in the reviewed plan as a Firestore precondition. A concurrent edit aborts the atomic batch, so the plan must be generated and reviewed again.

## SEO build behavior

The build snapshot contains public title, summary, category, language, tags, update time, and visibility fields. Prompt content is not copied into the snapshot, JSON-LD, sitemap, or prerendered fallback body.

Public prompt detail pages use the stored summary for their description. If a summary is absent, the build creates a metadata-only description from the title, category, and tags. Public metadata refreshes on the next production build. The interactive app continues to enforce current Firestore visibility at runtime.

The root page remains public and indexable. `/dashboard` and `/settings` receive both prerendered `noindex, nofollow` metadata and response-header protection. Other internal workspaces are also excluded from the sitemap.

Vercel serves hashed files under `/assets/` with a one-year immutable cache. HTML, `robots.txt`, `sitemap.xml`, and unhashed public files use short cache lifetimes. Firebase Hosting applies the same short-cache approach for its static demo.

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the production sequence. Vercel is the canonical runtime. Firestore rules and indexes are deployed explicitly, and Firebase Hosting remains a static fallback or demo target.

## Project layout

```text
api/                    Vercel functions
public/                 Static files, robots, generated sitemap
scripts/                Build, SEO, migration, and local test scripts
src/                    React application
firebase.json           Static demo and explicit Firestore resources
vercel.json             Production SPA, functions, headers, and rewrites
```
