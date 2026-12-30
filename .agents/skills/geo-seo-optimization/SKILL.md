---
name: geo-seo-optimization
description: Maintain Prompt Kit's public search and AI discovery, including Firestore publication rules, server-rendered pages, sitemap, Markdown feeds, structured data, and verification.
---

# Prompt Kit GEO & SEO Standardization Guide

The canonical site is `https://www.205011.xyz`. Follow the repository's frontend design instructions when changing visible pages or their server-rendered previews.

## Public URL contract

- On Vercel, `api/discovery.ts` supplies the initial HTML for `/`, `/prompts`, and `/p/:id`, along with `/sitemap.xml`, `/llms.txt`, and `/llms-full.txt`. `/about` is prerendered at build time.
- Include a prompt when its `status` is `published` or `active`, its `visibility` is `public`, and its `isDeleted` field is `false`. Check current visibility on detail requests before including instructions, input requirements, expected output, or usage notes.
- Serve public detail HTML without caching. A missing or unpublished detail returns `404`. A data-store or template failure returns `503` with `Retry-After`. The homepage, unfiltered catalog, sitemap, and Markdown feeds can use the 60-second CDN cache.
- Keep dashboard, settings, admin, editor, and trial pages out of public indexes. `public/robots.txt` defines crawler-specific rules, while private routes rely on authorization and indexing directives where appropriate.

## Sitemap, Markdown, and structured data

- Use one canonical URL per indexable page. Use actual modification dates for prompt sitemap entries and article metadata. Filtered catalog views use `/prompts` as their canonical.
- Keep `llms.txt` as a short Markdown guide with public links and citation instructions. Use `llms-full.txt` for the full public catalog of titles, links, summaries, categories, and tags. Serve instruction bodies on the public detail pages. Standalone builds use a metadata-only snapshot.
- Match JSON-LD to visible content. Use `WebSite`, `Organization`, and `SoftwareApplication` on the homepage, `CollectionPage` and `ItemList` on the catalog, `AboutPage` on `/about`, and `Article` with breadcrumbs on public prompt details.
- Keep the collection criteria and citation guidance visible on `/about`. Use the prompt title, canonical detail URL, site name, and displayed update date for attribution.

## Verification

1. Run `npm run test:build`. For changes to Vercel routes or packaging, run a local production build and check the emitted routes and function bundle.
2. Fetch the public HTML without JavaScript and check the canonical, headings, body, and links. Render the same routes with JavaScript and compare metadata; use `npm run check:visual` for visible changes. Test a missing or unpublished prompt and a publication change with local fixtures.
3. After release, run `npm run check:discovery` to compare the live catalog, sitemap, and `llms-full.txt` URL sets, verify each detail's initial HTML and canonical, and check missing routes for `404`. Use mobile Lighthouse for lab metrics and Search Console for indexing and field data when available.
