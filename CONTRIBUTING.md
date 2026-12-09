# Contributing

Thanks for helping. Free PDF Editor is a small, static, browser-only app. Keep changes small,
keep files private to the browser, and keep the code easy to read.

## Setup

Requires Node 22 (see `.nvmrc`).

```sh
npm ci --ignore-scripts
npm run dev
```

`--ignore-scripts` is required. The lockfile pins exact versions, and install scripts are
not needed.

## Before you open a PR

Run these and make sure they pass:

```sh
npm run typecheck
npm run lint
npm test
```

Run `npm run test:e2e` too if you touched the UI (run `npx playwright install` once first).
Run `npm run format` to keep the code formatted with Prettier.

## Conventions

- **Commits**: [Conventional Commits](https://www.conventionalcommits.org/), for example
  `feat(forms): ...`, `fix(export): ...`, `test: ...`, `docs: ...`, `chore: ...`.
- **Tests** live next to the code as `*.test.ts` (or `*.test.tsx`). Use jsdom where DOM is
  needed. End-to-end specs live in `tests/e2e`.
- **TypeScript** in strict mode. Avoid `any`. If you must use it, add a comment explaining why.
- **Small modules.** Put UI in `src/features/*` or `src/ui`, tools in `src/tools/*`, and
  PDF logic in `src/core/*`. `src/core` should not import React.
- **Coordinates**: store object geometry in PDF points, page-local, y-down. See
  [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **UI text** goes in `src/ui/strings.ts` (or the feature's own strings file), so it can be translated.
- **No network calls** from the app. Files must never leave the user's device. Do not add
  analytics, CDN scripts or fonts from external hosts. Fonts are bundled.

## Dependencies

- Only MIT, Apache-2.0, ISC or BSD licenses. No GPL, AGPL or SSPL, including transitive
  dependencies.
- Adding or upgrading a dependency needs a row in [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md)
  with its license, purpose and any security notes. Pin exact versions.
- Check for security advisories before adding a package, and run `npm audit`.

## Pull requests

- Keep one topic per PR. Describe what changed and how you tested it.
- Say what you checked manually, especially on a phone or in Safari, if the change affects layout or input.
- Don't commit generated output: `dist/` stays out of git.

## Security issues

Do not open a public issue for a security problem. See [SECURITY.md](SECURITY.md).
