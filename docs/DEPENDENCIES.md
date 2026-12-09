# Dependency policy

Vetted 2026-12-09 (license, maintenance, GitHub Advisory DB, install scripts).

- Only MIT / Apache-2.0 / ISC / BSD (dual-licensed packages: we use the permissive option). No GPL/AGPL/SSPL.
- Install with `npm ci --ignore-scripts`. Exact versions, lockfile committed. Run `npm audit` before each release.

| Package | Version | License | Why | Notes |
|---|---|---|---|---|
| pdfjs-dist | 6.5.438 | Apache-2.0 | Rendering, text layer | Must stay >= 6.2.108 (CVE-2026-16633) . Load with `enableScripting:false`, `isEvalSupported:false`; worker self-hosted. |
| @cantoo/pdf-lib | 2.11.1 | MIT | Writing PDFs, encryption | Maintained fork of pdf-lib (unmaintained since 2021). |
| @cantoo/fontkit | 2.0.12 | MIT | Custom font embedding | |
| idb-keyval | 6.3.0 | Apache-2.0 | IndexedDB storage | zero deps |
| perfect-freehand | 1.2.3 | MIT | Pressure-sensitive ink | zero deps |
| fflate | 0.8.4 | MIT | ZIP export | >= 0.8.3 (CVE-2026-45820) |
| lucide-react | 1.89.0 | ISC | Icons | |
| react / zustand / nanoid | see package.json | MIT | UI / state / ids | nanoid >= 5.1.16 |

Planned, lazy-loaded, final phase: tesseract.js (Apache-2.0; self-host core + traineddata, no CDN), node-forge only if PKCS#7 signing needs it (BSD-3 option).

Rejected: pdf-lib (unmaintained), @pdf-lib/fontkit (stale), jszip (use fflate), MuPDF.js (AGPL).

## Fonts
@fontsource/{roboto, open-sans, merriweather, roboto-mono, dancing-script, great-vibes, caveat} 5.3.0 — OFL-1.1 fonts (MIT packaging), static files only, no scripts. Pinned one release behind latest for a supply-chain cool-off. WOFF2 is embedded into PDFs via @cantoo/fontkit (brotli). Bundled locally — no Google Fonts CDN calls.

## OCR (lazy-loaded)
tesseract.js 7.0.0 + tesseract.js-core 7.0.0 (Apache-2.0), @tesseract.js-data/eng 1.0.0 (MIT; Tesseract LSTM model, Apache-2.0). Installed with `--ignore-scripts` (tesseract.js has a benign opencollective postinstall). Worker, wasm core and language data are self-hosted from our own origin — no CDN fetches. Only loaded when the user runs OCR.
- lightningcss (MPL-2.0, via Tailwind/Vite) is a build-time tool only; nothing from it ships in `dist/`.
