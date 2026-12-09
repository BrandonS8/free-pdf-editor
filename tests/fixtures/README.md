# Test fixtures

Generated PDFs used by the test suite. Regenerate with `npm run fixtures`
(source: `scripts/make-fixtures.ts`). Content is deterministic; pdf-lib still
writes a random trailer `/ID`, so bytes can differ between runs.

| File | Purpose |
| --- | --- |
| `simple.pdf` | 3 Letter pages, each with a "Page N" heading and a lorem paragraph. Page 2 contains the word "needle" for search tests. |
| `form-fillable.pdf` | AcroForm with text fields (`name`, `email`, `date`), a checkbox (`agree`), a radio group (`size`: S/M/L), a dropdown (`country`), a multiline text field (`comments`), and a drawn "Signature" line. |
| `form-flat.pdf` | Non-fillable form: "Name:", "Address:", "Date:" labels with underlines, a row of 6 ZIP comb boxes, a 3x3 box table, and "Signature" and "Date" lines at the bottom. |
| `encrypted.pdf` | 1 page encrypted with AES-256. User password `test123`, owner password `owner-fixture-456`. Opening without a password must fail. |
| `rotated.pdf` | 4 pages with `/Rotate` 0, 90, 180 and 270. Each shows "Rotated N" and a "TOP" marker so orientation is visible. |
| `large.pdf` | 300 pages, each with a page number and a few lines of text. Used for large-document and performance cases. |
| `mixed-sizes.pdf` | 4 pages: Letter, A4, Legal landscape (1008x612), and a small 300x200 page. |
| `outline.pdf` | 5 pages with a document outline (bookmarks): Introduction, Methods (with nested child "Data collection"), Results, Appendix. |
| `unicode.pdf` | Accented WinAnsi text via Helvetica (no embedded font): café, naïve, Ünïcödé, and similar. |
