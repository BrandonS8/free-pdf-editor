# Free PDF Editor

A free, MIT-licensed PDF editor that runs entirely in your browser. No server, no
uploads, no accounts, no analytics.

## Privacy promise

Your files never leave your device. All processing happens locally in the browser. The app
makes no network requests other than loading its own static files, and ships with a strict
Content-Security-Policy (see `public/.htaccess`) to enforce that.

## Planned features

- View, zoom and navigate PDFs on desktop and mobile
- Annotate: freehand ink, highlighter, text, shapes, arrows, notes, stamps, images
- Highlight, underline, strikethrough and squiggly markup
- Edit existing text and white-out content
- True redaction (removes underlying text and image pixels)
- Fill forms and sign (draw, type or upload a signature; initials)
- Page tools: reorder, rotate, delete, insert blank pages, merge and split
- Links, metadata, password protection and removal
- Unlimited undo/redo and autosave to your browser (IndexedDB)
- Export flattened or with real PDF annotations; optionally embed editor state

Status: early scaffolding. See `docs/ARCHITECTURE.md`.

## Development

Requires Node 22 (see `.nvmrc`).

```sh
npm install
npm run dev          # start the dev server
npm run typecheck    # tsc -b
npm run lint         # eslint
npm run format       # prettier --write
npm test             # unit tests (vitest)
npm run test:e2e     # Playwright (run `npx playwright install` once)
npm run build        # type-check and build to dist/
npm run preview      # serve dist/ locally
```

## Deploy

It is a static site. Run `npm run build` and upload the contents of `dist/` to any static
host, including a subfolder (the build uses relative paths and hash routing). On
Apache/DreamHost the included `.htaccess` sets MIME types, caching and security headers.

## License

MIT, see `LICENSE`.
