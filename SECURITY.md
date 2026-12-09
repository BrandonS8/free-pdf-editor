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

## Supported versions

Only the latest code on the default branch is supported. Fixes are not back-ported.
