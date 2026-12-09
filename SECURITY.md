# Security Policy

## Reporting a vulnerability

Please report security problems privately through GitHub Security Advisories: open the
repository's **Security** tab and choose **Report a vulnerability**. Do not open a public
issue or pull request for a security problem.

Include:

- What you found and where (file, page, or steps to reproduce).
- The browser and version, and the PDF used to reproduce it if one is needed. Please do not
  attach private documents.
- The impact you think it has.

We will confirm receipt, keep you updated, and credit you in the fix if you wish.

## Scope

In scope:

- The application code in this repository.
- The shipped `public/.htaccess` security headers (CSP, nosniff, Referrer-Policy, Permissions-Policy).
- How the app parses and renders PDFs, including the pdf.js and pdf-lib use.
- Anything that could send a user's file or data off the device, or that runs code from a PDF.

Out of scope:

- Issues in a hosting provider or in a deployment someone else runs.
- Problems that need a malicious browser extension or a compromised device.
- Reports that only describe a missing feature.

## How PDFs are handled

- PDF rendering uses pdf.js with JavaScript in PDFs disabled (`enableScripting: false`) and
  `isEvalSupported: false`. PDF content is never inserted with `dangerouslySetInnerHTML`.
- Dependencies are pinned and vetted. See [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) for the
  minimum safe versions of pdf.js, fflate and nanoid.
- The app makes no network requests other than its own static files. A strict Content-Security-Policy
  enforces this in deployments that use the provided `.htaccess` (see [docs/DEPLOY.md](docs/DEPLOY.md)).

## Local storage

Autosave keeps a copy of the opened PDF and any typed form values in the browser's IndexedDB
on this device. The copy stays until the user restores or discards the session. Passwords are
never stored: a document that needed one is restored only after the user enters it again.

Saved signatures, stamps and the autofill profile are also stored in IndexedDB on this device.

On shared or public computers, discard the session or clear the site data when you are done.

## Redaction

- Redaction removes the text, image and vector content under the box from the page content.
  Any glyph that touches the box is removed. Annotations under the box are removed, together
  with their pop-ups and replies. Form field values are cleared, including values stored on a
  parent field. The black box is drawn last, on top of everything.
- Other objects (text boxes, images, signatures, edited text) that overlap a redaction box are
  not saved, and the save dialog warns about it.
- When a document contains redactions, saving also removes bookmarks, document metadata (Info
  and XMP), tags (the structure tree) and the editable-state data. The save dialog says so.
- If the content engine cannot process a page, the save dialog asks you to confirm before it
  saves, because the hidden content may still be extractable.
- Check the saved output in another viewer before you share it. Confirm that the redacted text
  cannot be selected or copied.

## Content-Security-Policy notes

- `style-src 'unsafe-inline'` is required. React sets inline styles on elements, and the CSP
  must allow them. It does not allow inline scripts: `script-src` is `'self'` plus
  `'wasm-unsafe-eval'`, with no `'unsafe-inline'` or `'unsafe-eval'`.
- The app does not insert PDF content or other user data as HTML (`dangerouslySetInnerHTML`
  is not used for PDF content), and pdf.js runs with JavaScript in PDFs disabled. The CSP
  blocks any inline script that might still be injected. No script-injection path is known,
  and reports of one are welcome under the process above.

## Supported versions

Only the latest code on the default branch is supported. Fixes are not back-ported.
