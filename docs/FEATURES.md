# Features

Free PDF Editor is a browser-only PDF editor. Everything below runs locally; no file is uploaded.

## View

- Open PDFs by drag and drop or file picker. Password-protected files prompt for the password.
- Zoom, page thumbnails, outline (bookmarks), and text search.
- Select and hand tools for moving objects and panning.
- Objects can be selected, moved, resized and rotated, with a properties panel.

## Annotate

- Text markup: highlight, underline, strikethrough, squiggly.
- Notes and comments, with a comments panel.
- Stamps and images.
- Links on pages.

## Draw & shapes

- Pen (pressure-sensitive), highlighter, eraser.
- Shapes: rectangle, ellipse, line, arrow, polygon, cloud, callout.

## Text & fonts

- Text boxes with a format bar.
- Bundled fonts: Roboto, Open Sans, Merriweather, Roboto Mono, Dancing Script, Great Vibes, Caveat.
- Text can be aligned to form fields.

## Edit existing text

- Edit text that is already in the PDF (the editor rewrites the page's content stream).
- Find and replace.
- White-out to cover content.

## Forms & align-to-fields

- Fill AcroForm fields.
- Detects flat (non-fillable) forms.
- Snapping to field boxes while placing or moving objects.
- Autofill.

## Signatures & auto-sign

- Draw, type or upload a signature.
- Signatures are saved in your browser (IndexedDB) and never uploaded.
- Auto-sign places a saved signature for you.

## Redaction

- True redaction: removes the underlying text operators and masks image pixels in the selected
  regions, so the hidden content is not only covered.
- See the limitations below for what is not covered.

## Pages

- Organize: reorder, rotate, delete, insert blank pages.
- Merge and split PDFs.
- Crop and resize pages.
- Page numbers, Bates numbering, headers and footers, watermarks.

## Security

- Password protection (AES-256 on save) and password removal.
- View and edit document metadata (title, author, subject, keywords).

## Convert

- Images to PDF.
- Scan: capture images with the camera, with perspective correction and filters.
- PDF to text.

## Save & autosave

- Save as a new PDF. Choose flattened output, or real PDF annotations that other PDF readers can edit.
- Optionally embed the editor state, so reopening the saved file in this app restores editable objects.
- Autosave to your browser (IndexedDB). A banner offers to restore unsaved work after a reload.
- Download, share (where the device supports it) and print.

## Keyboard shortcuts

Single keys. Letters are case-insensitive.

| Key | Tool |
|---|---|
| `v` | Select |
| `h` | Hand (pan) |
| `p` | Pen |
| `i` | Highlighter (ink) |
| `e` | Eraser |
| `r` | Rectangle |
| `o` | Ellipse |
| `l` | Line |
| `a` | Arrow |
| `t` | Text box |
| `y` | Highlight (text markup) |
| `u` | Underline (text markup) |
| `k` | Strikethrough (text markup) |
| `q` | Squiggly (text markup) |
| `n` | Note |
| `m` | Stamp |
| `g` | Image |
| `b` | Link |
| `x` | Edit text |
| `w` | White-out |
| `d` | Redact |
| `s` | Sign |

Polygon, cloud and callout have no shortcut. Save has its own shortcut handled by the save
module (`useSaveShortcut`).

## Known limitations

These come from comments in the code.

- **Reordering, deleting, merging, or inserting pages** rebuilds the document from the kept
  pages. In that mode, outlines (bookmarks), named destinations, document-level JavaScript and
  XFA forms are dropped.
- **Form fields from different PDFs** with the same name are not merged. Duplicated pages
  duplicate their field names.
- **Redaction** covers page content only. Text in tagged-structure elements, XMP metadata and
  bookmarks is not removed. Text drawn in Type 3 fonts is not supported for redaction.
- **Fonts**: characters that the chosen font does not contain are replaced with `?`.
