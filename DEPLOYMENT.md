# Deployment Guide

## Production topology

Vercel is the canonical production target for `https://www.205011.xyz`. It serves the Vite SPA and same-origin `/api/*` functions. Firestore remains the data service.

Firebase Hosting is a static fallback and demo target. It receives the Vite output only and is marked `X-Robots-Tag: noindex`. It does not host model functions, does not deploy Firestore resources implicitly, and is not the public production URL.

DNS and custom-domain attachment are external operations. This repository contains no command that changes DNS.

## Required environment

Configure these values in the Vercel project as appropriate. Do not commit service account JSON or provider API keys.

| Variable | Use |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Strict build-time Firestore metadata query and server-side Firebase Admin |
| `GOOGLE_APPLICATION_CREDENTIALS` | Alternative build-time credential file path |
| Provider API keys | Same-origin Vercel model functions |
| `PROMPT_KIT_ACCOUNT_DAILY_TURNS` | Platform-funded turns per account per UTC day, defaults to 20 |
| `PROMPT_KIT_PLATFORM_DAILY_TURNS` | Total platform-funded turns per UTC day, defaults to 1000 |
| `FIREBASE_PROJECT_ID` | Optional project override, defaults to the existing Prompt Kit project |
| `VITE_FIREBASE_CONFIG` | Public Firebase Web App JSON when using a staging project. Match the Firebase project used by the API and build. |

The standalone `build:production` command checks Firebase credentials and the public metadata query. Vercel packages the SPA offline and needs the server-side credential when processing live data requests.

## Trial quotas

Platform trials require a Firebase ID token and a public runnable prompt. Each trial has five reserved turns. A new trial shares the same account and platform allowances until the next UTC day. Each reservation is charged against the allowance before contacting the provider, including attempts that fail or disconnect after admission. The same request ID cannot reserve twice. Set either daily limit to `0` to pause platform-funded trials. BYOK requires an explicit user key and uses the same prompt and input limits.

Deploy the Firestore indexes to activate TTL for expired quota and request records. Provider keys from earlier Vercel deployments should be retired or rotated after cutover if those deployments had public endpoints using them.

## Preflight

Run the local gates before publishing.

```bash
npm ci
npm run typecheck
npm run typecheck:api
npm run lint
npm test
npm run build:offline
```

The offline build clears Firebase credentials and produces zero dynamic prompt pages. This is expected for pull requests and local checks. Run `npm run test:rules` before rollout with Firebase CLI and the Auth and Firestore emulators installed. That suite uses the isolated `demo-prompt-kit` project and loopback fixtures.

For a credential-backed preflight, use a non-production service account that can read prompt metadata.

```bash
npm run build:production
```

The strict build must complete the shared metadata query and produce both the sitemap and prerendered routes from the same snapshot.

## Firestore migration and explicit deployment

The public build contract requires explicit values.

| Field | Public value |
| --- | --- |
| `status` | `published` or `active` |
| `visibility` | `public` |
| `isDeleted` | `false` |

Review the migration plan first. This command reads Firestore and performs no writes.

```bash
npm run migrate:prompts:public-fields
```

The review artifact is written to `node_modules/.cache/prompt-kit/public-prompt-migration-plan.json`, including the intended project ID. Pass `-- --plan <path>` to use a different path.

Back up Firestore and review every proposed record before applying.

```bash
npm run migrate:prompts:public-fields:apply
```

The apply command includes `--confirm-reviewed-publication`. It reads the exact reviewed plan file and does not create a fresh query. It only targets legacy records that the application already treats as public. It fills missing `visibility`, `status`, and `isDeleted` values with `public`, `active`, and `false`. Explicit values are preserved.

Each write carries the `updateTime` captured in the reviewed plan as a precondition. If any planned document changes before the batch commits, Firestore rejects the batch. Generate and review a fresh plan after resolving the concurrent edit.

The reviewed plan is committed as one atomic batch and is limited to 450 records to remain below Firestore's batch ceiling.

Deploy rules and indexes as an explicit operation. Apply the reviewed backfill and wait for the public composite index before cutting over the client and rules. Older clients query the full collection, so use a coordinated cutover window.

```bash
npm run deploy:firestore
```

That command maps to `firebase deploy --only firestore:rules,firestore:indexes`. It does not deploy Hosting or functions.

## Vercel production publish

Use the Vercel Git integration or an authenticated Vercel CLI session. The repository command is:

```bash
npm run deploy
```

It maps to `vercel --prod`. The CLI must be authenticated and the checkout linked to the intended project. Vercel uses an offline build to package the SPA and uses the existing server-side Firebase credential to read current public data at request time.

Publish order:

1. Stage the Firestore indexes with `firebase deploy --only firestore:indexes`, then review and apply the legacy metadata migration.
2. Wait for the public composite index and run the strict preflight.
3. Verify a Vercel preview against staging rules and an isolated Firebase project.
4. Coordinate Vercel production and Firestore rule cutover. Existing client bundles may require a reload.
5. Verify the Vercel deployment, API routes, headers, sitemap, and canonical domain.

## Firebase static fallback and demo

The existing hosting command remains available for a static demo build.

```bash
npm run deploy:hosting
```

It runs the offline build, which writes `dist/api-unavailable.json`, and then deploys Hosting only. `/api/**` and `/_nvidia/**` rewrites return that controlled JSON response instead of presenting a model function as available. It does not deploy functions, Firestore rules, or indexes. Firebase responses include `X-Prompt-Kit-Runtime: firebase-static-demo` and `X-Robots-Tag: noindex, nofollow`.

The Firebase target is for static presentation and fallback checks. Model execution and other same-origin API behavior are verified on Vercel.

## Cache policy

Vercel and Firebase cache hashed Vite assets under `/assets/` for one year with `immutable`. HTML is revalidated immediately. `robots.txt`, `sitemap.xml`, manifests, icons, social images, and mascot images use short cache lifetimes because their filenames are not content-hashed.

## SEO publication behavior

The Vercel public discovery function serves current public pages, the sitemap, and the Markdown feeds from the same Firestore visibility contract. Prompt bodies are sent on public detail requests after checking current visibility. Those detail responses use `no-store`. Discovery lists can be cached at Vercel for 60 seconds. A missing or unpublished detail returns 404. A data-store failure returns 503 with `Retry-After`.

The offline and standalone builds still generate a metadata-only snapshot for static checks. The Vercel packaging step retains a template with resolved asset URLs and lets runtime routes handle public content. `/dashboard`, settings, the editor, and other internal routes remain noindex.

## CI

`.github/workflows/ci.yml` runs type checks, lint, mock SEO/build checks, and an offline build for pull requests and pushes to `main`. It has read-only repository permissions and no deployment secrets. Firestore migration, rules, indexes, Hosting, Vercel, and DNS remain explicit operator actions.

## Verification after publishing

Run the public discovery check against the canonical domain after the discovery cache has refreshed.

```bash
npx playwright install --only-shell chromium
npm run check:discovery
```

The check compares the initial catalog HTML, sitemap, and full Markdown index, then requests every listed detail and two missing URLs. Pass `-- --expected-count <count>` when the current published count is known. Use `-- --origin <preview-origin>` for an accessible Vercel preview; the expected canonical host remains `https://www.205011.xyz`.

Check the remaining deployment behaviors as part of the release.

| Check | Expected result |
| --- | --- |
| `/` | Public page without a global noindex header |
| `/dashboard` and `/settings` | `noindex, nofollow` metadata and response header |
| `/api/*` | Same-origin function response from Vercel |
| `/sitemap.xml` | Core routes and current public prompt URLs |
| `/p/:id` | Public prompt body and self-canonical in initial HTML. Missing or unpublished IDs return 404. |
| `/llms.txt` and `/llms-full.txt` | Markdown links and summaries for current public prompts |
| `/robots.txt` | Canonical sitemap listed and APIs disallowed. Workspace pages remain crawlable so crawlers can read noindex. |
| `/assets/*` | One-year immutable cache |
| HTML, sitemap, robots, icons | Short-lived or revalidated cache |
| Zero-public-doc build | Valid sitemap and no `/p/:id` detail files |
| Firebase demo | Static response, noindex header, no model function dependency |

## Rollback

Keep the strict Firestore rules and new indexes during rollback. Roll back Vercel only to a release with the matching public queries and funded API controls. If no compatible release exists, put the site into maintenance and disable platform-funded trial traffic while preparing a fixed build. Revoke old public AI deployments or rotate their platform keys as part of cutover.

Public pages watch for unpublish events. Vercel detail requests check the current state on every request. Discovery lists reflect changes within their cache lifetime. Cloud-mode clients do not load legacy records from the IndexedDB prompt store. The store can contain old local-only prompts, so bulk deletion should follow a reviewed local export.
