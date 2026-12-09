# Deploying Free PDF Editor

The app is a static site. There is no server to run and no database. You build it once and
upload the result to any web host.

The build also produces a service worker (`dist/sw.js`) and a web app manifest, so the app
works offline and can be installed as a PWA.

## 1. Build

```sh
npm ci --ignore-scripts
npm run build
```

The output goes to `dist/`. Everything the app needs is in that folder:

- `index.html` and hashed files in `assets/`.
- `sw.js`, the service worker. It precaches the app shell for offline use.
- `manifest.webmanifest` and `icons/`, for installing the app.
- `pdfjs/`: CJK character maps, standard fonts, wasm and ICC profiles.
- `ocr/`: OCR data, about 15 MB. The service worker never precaches it. It is fetched the
  first time someone runs OCR.
- The hidden `.htaccess`, copied from `public/`.

## 2. Upload (DreamHost / Apache)

1. In your SFTP client (FileZilla, WinSCP, Cyberduck), turn on "show hidden files". The
   `.htaccess` file is hidden by default and must be uploaded.
2. Upload the **contents** of `dist/` (not the `dist` folder itself) to the target folder,
   for example `~/yourdomain.com/pdf/`. Upload all of it, including `pdfjs/` and `ocr/`.
3. Open `https://yourdomain.com/pdf/` in a browser.

Any folder works. The build uses relative paths and hash routing, so the app also works from
a subfolder without rebuilding. The service worker is registered as `./sw.js` with scope
`./`, so it follows the folder it is in.

Use HTTPS. Service workers and camera access (used by the scan tool) only work on secure
origins: HTTPS or `localhost`. DreamHost offers free Let's Encrypt certificates in the panel.

## 3. What `.htaccess` does

The file in `public/.htaccess` is for Apache with `mod_mime` and `mod_headers`:

- **MIME types**: serves `.js` and `.mjs` as `text/javascript`, `.wasm` as `application/wasm`,
  and `.webmanifest` as `application/manifest+json`. Browsers refuse to run modules with the
  wrong type, which causes a blank page.
- **Content-Security-Policy**: only the app's own origin may load scripts, styles, fonts,
  manifests and connections. `blob:` and `data:` are allowed where pdf.js and the editor need
  them. This is the main guarantee that no file data is sent to another server. `object-src
  'none'` and `frame-ancestors 'none'` block embedding and plugins.
- **Other headers**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=(),
  interest-cohort=()`.
- **Caching**:
  - `index.html` is served with `no-cache`, so a new deploy is picked up on the next visit.
  - `sw.js` and `manifest.webmanifest` are served with `no-cache, max-age=0`. The browser must
    check them on every visit, or updates would never reach users.
  - Files under `/assets/` are hashed by name and cached for a year.

## 4. Updates for users

When you deploy a new version, the service worker installs in the background. The next time
a user opens the app, it shows an "update available" toast. The new version starts when the
user accepts the toast and the page reloads. Until then, the open tab keeps the current
version. If the user never accepts the toast, the new version starts once every tab of the app
is closed.

## 5. Other hosts

If the host ignores `.htaccess` (Nginx, Netlify, GitHub Pages), add equivalent headers. Use
the same CSP string as in `public/.htaccess`. Each host needs:

- The MIME types for `.mjs` (JavaScript), `.wasm` (`application/wasm`) and `.webmanifest`
  (`application/manifest+json`).
- `Cache-Control: no-cache` for `/sw.js` and `/manifest.webmanifest`, and for `/index.html`.
- Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and the
  CSP.
- `Cache-Control: public, max-age=31536000, immutable` for `/assets/`.

**GitHub Pages** does not let you set headers at all. It cannot meet this setup fully. Use a
host that supports custom headers.

**Nginx** (inside the `server` block):

```nginx
types { text/javascript js mjs; application/wasm wasm; application/manifest+json webmanifest; }

add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "no-referrer" always;
add_header Permissions-Policy "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' blob: data:; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'" always;

location = /index.html { add_header Cache-Control "no-cache"; }
location = /sw.js { add_header Cache-Control "no-cache, max-age=0"; }
location = /manifest.webmanifest { add_header Cache-Control "no-cache, max-age=0"; }
location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
```

**Netlify and Cloudflare Pages**: put this in a `_headers` file at the root of `dist/`:

```
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' blob: data:; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'

/index.html
  Cache-Control: no-cache

/sw.js
  Cache-Control: no-cache, max-age=0

/manifest.webmanifest
  Cache-Control: no-cache, max-age=0

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

Check that the host serves `.mjs` as a JavaScript type and `.wasm` as `application/wasm`.
Netlify and Cloudflare do this by default.

## 6. Updating

Build again and upload the new contents of `dist/`. Replacing the whole folder is fine, but
keep the hidden `.htaccess`. Because the asset files get new names on each build, and
`sw.js` changes with each build, visitors receive the update as described in section 4.
Old files in `assets/` can be deleted.

## 7. Troubleshooting

- **Blank page, and the console says a script was blocked for its MIME type.** The server is
  not sending `.mjs`/`.js` as a JavaScript type. On Apache, check that `.htaccess` was
  uploaded and that the host allows `mod_mime` directives. On Nginx, add the `types` line above.
- **Blank page, and the console shows "Refused to ... Content Security Policy".** A change in
  the page or host added a resource from another origin, which the CSP blocks. Remove it, or
  add the origin to the CSP and accept the privacy impact.
- **Fonts or CMaps fail with 404 (CJK text, or standard fonts missing).** The `pdfjs/` folder
  is missing from the upload. Check that `dist/pdfjs/cmaps/` and `dist/pdfjs/standard_fonts/`
  exist on the server. Upload the whole `dist/` folder, not only `index.html` and `assets/`.
- **Offline mode does not work, or the app is not installable.** The page is not served over
  HTTPS (or `localhost`), so the service worker is not registered. Check the browser's
  developer tools, Application tab, for the service worker status.
- **Users keep seeing an old version.** Check that `sw.js` and `manifest.webmanifest` return
  `Cache-Control: no-cache`. Check that `.htaccess` (or the host equivalent) was uploaded.
- **OCR fails.** The `ocr/` folder is missing from the upload, or the host blocks it. It is
  fetched on first use, so the failure appears only when someone runs OCR.
- **Security headers are missing.** The `.htaccess` file was not uploaded (it is hidden by
  default), or the host ignores `mod_headers`. Check the response headers in the browser's
  developer tools (Network tab).
- **Scan tool cannot open the camera.** The page is not served over HTTPS.
