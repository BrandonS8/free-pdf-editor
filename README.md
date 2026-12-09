# Free PDF Editor

A free, open-source PDF editor that runs entirely in your browser. No accounts, no
subscriptions, no ads. Open it on a phone, tablet or desktop, view and mark up a PDF,
fill and sign forms, redact sensitive text, and save a new PDF. Your files never leave
your device.

## Privacy

Your files never leave your device. All processing happens locally in the browser. The
app makes no network requests other than loading its own static files, and ships with a
strict Content-Security-Policy (see `public/.htaccess`) to enforce that. There are no
accounts, no uploads and no analytics.

## Features

- **View**: zoom, thumbnails, outline (bookmarks), search, hand tool for panning.
- **Annotate**: text markup (highlight, underline, strikethrough, squiggly), notes and
  comments, stamps, images, links.
- **Draw & shapes**: pen, highlighter, eraser, rectangle, ellipse, line, arrow, polygon,
  cloud and callout shapes.
- **Text & fonts**: text boxes with bundled fonts, character-level formatting, align text
  to form fields.
- **Edit existing text**: edit text already in a PDF, find and replace, white-out.
- **Forms & align-to-fields**: fill AcroForm fields, detect flat-form fields, snap objects
  to fields, autofill.
- **Signatures & auto-sign**: draw, type or upload a signature. Signatures are saved
  locally in your browser and can be placed automatically.
- **Redaction**: true redaction that removes the underlying text and image pixels on the
  selected pages.
- **Pages**: organize (reorder, rotate, delete), merge, split, crop and resize, page
  numbers, Bates numbering, headers/footers and watermarks.
- **Security**: password protection and removal, document metadata.
- **Convert**: images to PDF, scan (perspective correction and filters), PDF to text.
- **Save & autosave**: save as a new PDF, with flattened or real PDF annotations, and
  optionally embed the editor state so the file reopens with editable objects. Work is
  autosaved to your browser (IndexedDB). Download, share and print are available.

See [docs/FEATURES.md](docs/FEATURES.md) for the full list, keyboard shortcuts and known
limitations.

## Browser support

- Chrome, Edge and Firefox (desktop)
- Safari 16+ (macOS and iOS)
- Android Chrome

## Quick start (development)

Requires Node 22 (see `.nvmrc`).

```sh
npm ci --ignore-scripts   # install exact versions from the lockfile
npm run dev               # start the dev server
npm test                  # unit tests (vitest)
npm run build             # type-check and build to dist/
npm run fixtures          # regenerate the sample PDFs in tests/fixtures
```

Other scripts: `npm run typecheck`, `npm run lint`, `npm run format`,
`npm run test:e2e` (Playwright; run `npx playwright install` once), `npm run preview`.

## Deploy

The app is a static site. Run `npm run build` and upload the contents of `dist/` (including
the hidden `.htaccess` file) to any folder on your web host. It works from a subfolder and
must be served over HTTPS. See [docs/DEPLOY.md](docs/DEPLOY.md) for DreamHost/Apache,
Nginx, Netlify and Cloudflare notes.

## Documentation

- [docs/FEATURES.md](docs/FEATURES.md): features, keyboard shortcuts, known limitations
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): code layout, coordinate system, export pipeline
- [docs/DEPLOY.md](docs/DEPLOY.md): hosting and troubleshooting
- [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md): dependency and license policy

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before
opening a PR. To report a security issue, see [SECURITY.md](SECURITY.md) and do not open a
public issue.

## License

Free PDF Editor is released under the MIT License, see `LICENSE`.

Third-party components:

- [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`), Apache-2.0: rendering and text layer.
- Bundled fonts (`@fontsource/*`), SIL Open Font License 1.1: Roboto, Open Sans,
  Merriweather, Roboto Mono, Dancing Script, Great Vibes, Caveat.
- Other runtime dependencies are MIT, Apache-2.0, ISC or BSD. The full policy is in
  [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md).
