<p align="center">
  <img src="packages/design/brand/export/readme-banner.png" alt="NooDL: friends, dates and more. On your terms, with consent built in." width="100%">
</p>

# NooDL

NooDL is a free, inclusive, adults-only service for friendship, chat, dating, relationships and hookups. It is built around consent that the server enforces, privacy by default, and verification that does not require a public face photo.

> **Status: early development.** Nothing here is ready for real users. There is no public deployment, and the verification process is a prototype that has not been independently assessed. Do not use it with real personal data, identity documents or health information.

## Principles

- **Consent is enforced, not just requested.** People decide who can contact them and what can reach them. Intimate images are held back before delivery unless the recipient has opted in to that conversation.
- **Private by default.** Nicknames are fine, face photos are optional, and every profile field has its own visibility setting. Location is only ever stored as a coarse area, and distances are shown as bands.
- **Adults only.** 18 or over everywhere, higher where local law requires. No weaker account tier for any country.
- **No public scores.** Verification badges say exactly what was checked. Feedback about meetings stays private and goes only to the trust and safety team.
- **Friendship is a real mode.** Unwanted sexual approaches in friendship or chat contexts are reportable.
- **Free core service.** Health, encounter, identity and precise location data are never used for advertising.

## What is in this repository

| Path              | Contents                                                                             |
| ----------------- | ------------------------------------------------------------------------------------ |
| `apps/api`        | HTTP API (Fastify, Drizzle ORM, PostgreSQL)                                          |
| `apps/mobile`     | Android, iOS and web app (Expo and React Native), in progress                        |
| `apps/admin`      | Staff console for moderation and verification review, planned                        |
| `apps/website`    | Public website for noodl.fireburn.co.uk, planned                                     |
| `packages/shared` | Schemas, enumerations, country rules and consent policy shared by server and clients |
| `packages/design` | Design tokens, logo, app icons and illustrations (SVG sources and PNG exports)       |

## Getting started

Requirements: Node.js 24 or later. No Docker or system database is needed for development; the API uses PGlite (PostgreSQL compiled to WebAssembly) unless `DATABASE_URL` is set.

```sh
npm install
npm test                 # all workspaces
npm run check            # formatting, lint, type check and tests
npm run dev -w @noodl/api
```

The development API sends email to a local outbox instead of a mail provider. Recent messages are available at `GET /dev/outbox`, which is disabled in production.

Brand artwork is exported from the SVG sources with `npm run build:brand -w @noodl/design` (requires `rsvg-convert` from librsvg).

## Working on NooDL

- **Before you start:** `npm install` builds the shared packages. `npm run check` must pass before every commit.
- **Seed data:** `npm run seed -w @noodl/api` creates fictitious members (password `noodl development password`) and a staff account; it prints a TOTP secret for the staff sign-in. Never use real people's details.
- **Apps:** API `node --env-file=.env --import tsx src/server.ts` (in `apps/api`), web app `npm run web -w @noodl/mobile`, staff console `npm run dev -w @noodl/admin`, website `npm run dev -w @noodl/website`, Android debug build `npm run build:android -w @noodl/mobile`.
- **Tests:** unit and integration tests sit next to the code (`*.test.ts`). End-to-end journeys: `npm run e2e -w @noodl/mobile`.
- **Rules that tests enforce:** consent, visibility and account state are decided on the server; clients only explain. New routes are open only to active accounts unless they opt out explicitly. Any route that takes an ID must answer 404 to people who may not see it.
- **Style:** strict TypeScript, British English, no commentary in comments (explain why, not what), no silent catch blocks.
- **Commits:** small and focused, imperative subjects in the form `feat(scope): …`, `fix(scope): …`, `test(scope): …`.
- **Database:** change `apps/api/src/db/schema.ts`, then `npm run db:generate -w @noodl/api`. Until the first deployment the single initial migration is regenerated; afterwards migrations are append-only.

## Security

Please report security problems privately to the maintainer rather than opening a public issue. A formal disclosure address will be published before launch.

## Licence

Copyright © 2026 Mike Lothian.

NooDL is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License, version 3, as published by the Free Software Foundation. See [LICENSE](LICENSE).

The NooDL name, logo and artwork identify this project. The typefaces referenced by the design system are licensed separately under the SIL Open Font License.
