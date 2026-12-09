# Deploying Free PDF Editor

The app is a static site. There is no server to run and no database. You build it once and
upload the result to any web host.

## 1. Build

```sh
npm ci --ignore-scripts
npm run build
```

The output goes to `dist/`. Everything the app needs is in that folder: `index.html`, hashed
files in `assets/`, `pdfjs/` (CJK character maps, standard fonts, wasm, ICC profiles) and the
hidden `.htaccess` copied from `public/`.

## 2. Upload (DreamHost / Apache)

1. In your SFTP client (FileZilla, WinSCP, Cyberduck), turn on "show hidden files". The
   `.htaccess` file is hidden by default and must be uploaded.
2. Upload the **contents** of `dist/` (not the `dist` folder itself) to the target folder,
   for example `~/yourdomain.com/pdf/`.
3. Open `https://yourdomain.com/pdf/` in a browser.

Any folder works. The build uses relative paths and hash routing, so the app also works from
a subfolder without rebuilding.

Use HTTPS. Browsers only allow camera access (used by the scan tool) on secure origins.
DreamHost offers free Let's Encrypt certificates in the panel.

## 3. What `.htaccess` does

The file in `public/.htaccess` is for Apache with `mod_mime` and `mod_headers`:

- **MIME types**: serves `.js` and `.mjs` as `text/javascript`, `.wasm` as `application/wasm`,
  and `.webmanifest` as `application/manifest+json`. Browsers refuse to run modules with the
  wrong type, which causes a blank page.
- **Content-Security-Policy**: only the app's own origin may load scripts, styles, fonts and
  connections. `blob:` and `data:` are allowed where pdf.js and the editor need them. This is
  the main guarantee that no file data is sent to another server. `object-src 'none'` and
  `frame-ancestors 'none'` block embedding and plugins.
- **Other headers**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy: camera=(self)`.
- **Caching**: `index.html` is served with `no-cache`, so a new deploy is picked up on the next
  visit. Files under `/assets/` are hashed by name and cached for a year.

## 4. Other hosts

Equivalent settings for other servers. Use the same CSP string as in `public/.htaccess`.

**Nginx** (inside the `server` block):

```nginx
types { text/javascript js mjs; application/wasm wasm; application/manifest+json webmanifest; }

add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "no-referrer" always;
add_header Permissions-Policy "camera=(self)" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'" always;

location = /index.html { add_header Cache-Control "no-cache"; }
location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }
```

**Netlify and Cloudflare Pages**: put this in a `_headers` file at the root of `dist/`:

```
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self)
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'

/index.html
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

Check that the host serves `.mjs` as a JavaScript type and `.wasm` as `application/wasm`.
Netlify and Cloudflare do this by default.

## 5. Updating

Build again and upload the new contents of `dist/`. Replacing the whole folder is fine.
Because `index.html` is not cached and the asset files get new names on each build, visitors
load the new version on their next visit or reload. Old files in `assets/` can be deleted.

There is no service worker and no in-app update prompt yet, so an already-open tab keeps
running the old version until it is reloaded.

## 6. Troubleshooting

- **Blank page, and the console says a script was blocked for its MIME type.** The server is
  not sending `.mjs`/`.js` as a JavaScript type. On Apache, check that `.htaccess` was
  uploaded and that the host allows `mod_mime` directives. On Nginx, add the `types` line above.
- **Blank page, and the console shows "Refused to ... Content Security Policy".** A change in
  the page or host added a resource from another origin, which the CSP blocks. Remove it, or
  add the origin to the CSP and accept the privacy impact.
- **Fonts or CMaps fail with 404 (CJK text, or standard fonts missing).** The `pdfjs/` folder
  is missing from the upload. Check that `dist/pdfjs/cmaps/` and `dist/pdfjs/standard_fonts/`
  exist on the server. Upload the whole `dist/` folder, not only `index.html` and `assets/`.
- **Security headers are missing.** The `.htaccess` file was not uploaded (it is hidden by
  default), or the host ignores `mod_headers`. Check the response headers in the browser's
  developer tools (Network tab).
- **Scan tool cannot open the camera.** The page is not served over HTTPS.
