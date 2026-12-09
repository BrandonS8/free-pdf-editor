// Generates the PDF fixtures used by the test suite into tests/fixtures/.
// Run with: npm run fixtures   (Node 26 strips TypeScript types natively)
//
// Output is deterministic: fixed creation/modification dates, fixed content.
// pdf-lib still writes a random trailer /ID and random encryption salts, which
// is expected and harmless.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
  PageSizes,
  StandardFonts,
  degrees,
  rgb,
} from '@cantoo/pdf-lib';
import type { PDFFont, PDFPage, PDFRef } from '@cantoo/pdf-lib';

const OUT_DIR = fileURLToPath(new URL('../tests/fixtures/', import.meta.url));
const FIXED_DATE = new Date(Date.UTC(2024, 0, 1, 0, 0, 0));
const LETTER = PageSizes.Letter; // [612, 792]

const LOREM =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor ' +
  'incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud ' +
  'exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure ' +
  'dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.';

async function newDoc(title: string): Promise<PDFDocument> {
  // updateMetadata: false stops pdf-lib stamping "now" into the dates.
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle(title);
  doc.setProducer('pdf-editor test fixtures');
  doc.setCreator('scripts/make-fixtures.ts');
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  return doc;
}

/** Greedy word wrap. Returns the y coordinate below the last line. */
function drawParagraph(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  yTop: number,
  size: number,
  maxWidth: number,
): number {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);

  let y = yTop;
  for (const l of lines) {
    page.drawText(l, { x, y: y - size, size, font });
    y -= size * 1.4;
  }
  return y;
}

// 1. simple.pdf -------------------------------------------------------------
async function makeSimple(): Promise<Uint8Array> {
  const doc = await newDoc('Simple fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 3; n++) {
    const page = doc.addPage(LETTER);
    page.drawText(`Page ${n}`, { x: 72, y: 700, size: 24, font });
    const body = n === 2 ? `${LOREM} The needle is hidden in this paragraph.` : LOREM;
    drawParagraph(page, font, body, 72, 660, 12, 468);
  }
  return doc.save();
}

// 2. form-fillable.pdf ------------------------------------------------------
async function makeFormFillable(): Promise<Uint8Array> {
  const doc = await newDoc('Fillable form fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage(LETTER);
  const form = doc.getForm();

  const label = (text: string, x: number, y: number) =>
    page.drawText(text, { x, y, size: 11, font });

  page.drawText('Fillable form', { x: 72, y: 730, size: 20, font });

  label('Name', 72, 684);
  form.createTextField('name').addToPage(page, { x: 180, y: 678, width: 300, height: 20 });

  label('Email', 72, 652);
  form.createTextField('email').addToPage(page, { x: 180, y: 646, width: 300, height: 20 });

  label('Date', 72, 620);
  form.createTextField('date').addToPage(page, { x: 180, y: 614, width: 150, height: 20 });

  label('Agree', 72, 580);
  form
    .createCheckBox('agree')
    .addToPage(page, { x: 180, y: 578, width: 14, height: 14 });
  label('I agree to the terms', 202, 580);

  label('Size', 72, 540);
  const size = form.createRadioGroup('size');
  size.addOptionToPage('S', page, { x: 180, y: 538, width: 14, height: 14 });
  label('S', 200, 540);
  size.addOptionToPage('M', page, { x: 250, y: 538, width: 14, height: 14 });
  label('M', 270, 540);
  size.addOptionToPage('L', page, { x: 320, y: 538, width: 14, height: 14 });
  label('L', 340, 540);

  label('Country', 72, 500);
  const country = form.createDropdown('country');
  country.addOptions(['United States', 'Canada', 'United Kingdom', 'Germany', 'Other']);
  country.select('Canada');
  country.addToPage(page, { x: 180, y: 494, width: 200, height: 20 });

  label('Comments', 72, 460);
  const comments = form.createTextField('comments');
  comments.enableMultiline();
  comments.addToPage(page, { x: 180, y: 360, width: 360, height: 90 });

  label('Signature', 72, 300);
  page.drawLine({
    start: { x: 180, y: 298 },
    end: { x: 480, y: 298 },
    thickness: 0.75,
    color: rgb(0, 0, 0),
  });

  form.updateFieldAppearances(font);
  return doc.save();
}

// 3. form-flat.pdf ----------------------------------------------------------
async function makeFormFlat(): Promise<Uint8Array> {
  const doc = await newDoc('Flat form fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage(LETTER);
  const black = rgb(0, 0, 0);

  const label = (text: string, x: number, y: number) =>
    page.drawText(text, { x, y, size: 11, font });
  const underline = (x1: number, x2: number, y: number) =>
    page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.75, color: black });
  const box = (x: number, y: number, w: number, h: number) =>
    page.drawRectangle({ x, y, width: w, height: h, borderColor: black, borderWidth: 0.75 });

  page.drawText('Flat form (not fillable)', { x: 72, y: 730, size: 20, font });

  label('Name:', 72, 684);
  underline(170, 520, 680);

  label('Address:', 72, 644);
  underline(170, 520, 640);
  underline(170, 520, 616);

  label('Date:', 72, 584);
  underline(170, 340, 580);

  // Comb boxes: six boxes in a row for the ZIP code.
  label('ZIP', 72, 530);
  for (let i = 0; i < 6; i++) box(170 + i * 24, 524, 20, 24);

  // 3x3 table of boxes.
  label('Table', 72, 470);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      box(170 + c * 80, 440 - r * 30, 80, 30);
    }
  }

  // Signature and date lines at the bottom.
  label('Signature', 72, 150);
  underline(170, 400, 146);
  label('Date', 420, 150);
  underline(460, 560, 146);

  return doc.save();
}

// 4. encrypted.pdf ----------------------------------------------------------
async function makeEncrypted(): Promise<Uint8Array> {
  const doc = await newDoc('Encrypted fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage(LETTER);
  page.drawText('Encrypted fixture', { x: 72, y: 700, size: 24, font });
  drawParagraph(
    page,
    font,
    'This page is protected with AES-256. The user password is test123. ' + LOREM,
    72,
    660,
    12,
    468,
  );
  doc.encrypt({
    userPassword: 'test123',
    ownerPassword: 'owner-fixture-456',
    algorithm: 'AES-256',
  });
  return doc.save();
}

// 5. rotated.pdf ------------------------------------------------------------
async function makeRotated(): Promise<Uint8Array> {
  const doc = await newDoc('Rotated fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const angle of [0, 90, 180, 270]) {
    const page = doc.addPage(LETTER);
    page.setRotation(degrees(angle));
    // Marker at the top of the unrotated page so orientation is obvious.
    page.drawText(`Rotated ${angle}`, { x: 72, y: 700, size: 36, font });
    page.drawText('TOP', { x: 72, y: 740, size: 14, font });
    page.drawRectangle({ x: 72, y: 600, width: 200, height: 60, borderColor: rgb(0, 0, 0), borderWidth: 2 });
    page.drawText('Arrow points up', { x: 80, y: 630, size: 12, font });
  }
  return doc.save();
}

// 6. large.pdf --------------------------------------------------------------
async function makeLarge(): Promise<Uint8Array> {
  const doc = await newDoc('Large fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const total = 300;
  for (let n = 1; n <= total; n++) {
    const page = doc.addPage(LETTER);
    page.drawText(`Page ${n} of ${total}`, { x: 72, y: 700, size: 18, font });
    for (let line = 1; line <= 4; line++) {
      page.drawText(`Line ${line} on page ${n}. Lorem ipsum dolor sit amet.`, {
        x: 72,
        y: 660 - line * 18,
        size: 11,
        font,
      });
    }
  }
  return doc.save();
}

// 7. mixed-sizes.pdf --------------------------------------------------------
async function makeMixedSizes(): Promise<Uint8Array> {
  const doc = await newDoc('Mixed sizes fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sizes: [string, [number, number]][] = [
    ['Letter', PageSizes.Letter],
    ['A4', PageSizes.A4],
    ['Legal landscape', [1008, 612]],
    ['Small 300x200', [300, 200]],
  ];
  sizes.forEach(([name, [w, h]], i) => {
    const page = doc.addPage([w, h]);
    page.drawText(`Page ${i + 1}: ${name}`, { x: 20, y: h - 40, size: 14, font });
    page.drawText(`${w} x ${h} pt`, { x: 20, y: 20, size: 10, font });
  });
  return doc.save();
}

// 8. outline.pdf ------------------------------------------------------------
interface OutlineEntry {
  title: string;
  pageIndex: number;
  children?: OutlineEntry[];
}

async function makeOutline(): Promise<Uint8Array> {
  const doc = await newDoc('Outline fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 5; n++) {
    const page = doc.addPage(LETTER);
    page.drawText(`Outline page ${n}`, { x: 72, y: 700, size: 24, font });
    drawParagraph(page, font, LOREM, 72, 660, 12, 468);
  }

  const pages = doc.getPages();
  const ctx = doc.context;
  const catalog = doc.catalog;

  const rootDict = PDFDict.withContext(ctx);
  const rootRef = ctx.register(rootDict);
  rootDict.set(PDFName.of('Type'), PDFName.of('Outlines'));

  // Builds one sibling level. Returns first/last refs and the number of visible
  // (open) entries at this level including their open descendants.
  const buildLevel = (
    entries: OutlineEntry[],
    parentRef: PDFRef,
  ): { first: PDFRef; last: PDFRef; count: number } => {
    const items = entries.map((entry) => {
      const dict = PDFDict.withContext(ctx);
      const ref = ctx.register(dict);
      const dest = PDFArray.withContext(ctx);
      dest.push(pages[entry.pageIndex].ref);
      dest.push(PDFName.of('Fit'));
      dict.set(PDFName.of('Title'), PDFString.of(entry.title));
      dict.set(PDFName.of('Parent'), parentRef);
      dict.set(PDFName.of('Dest'), dest);
      return { entry, dict, ref };
    });

    let visible = items.length;
    items.forEach((item, i) => {
      if (i > 0) item.dict.set(PDFName.of('Prev'), items[i - 1].ref);
      if (i < items.length - 1) item.dict.set(PDFName.of('Next'), items[i + 1].ref);
      if (item.entry.children?.length) {
        const sub = buildLevel(item.entry.children, item.ref);
        item.dict.set(PDFName.of('First'), sub.first);
        item.dict.set(PDFName.of('Last'), sub.last);
        item.dict.set(PDFName.of('Count'), PDFNumber.of(sub.count));
        visible += sub.count;
      }
    });

    return { first: items[0].ref, last: items[items.length - 1].ref, count: visible };
  };

  const top = buildLevel(
    [
      { title: 'Introduction', pageIndex: 0 },
      {
        title: 'Methods',
        pageIndex: 1,
        children: [{ title: 'Data collection', pageIndex: 2 }],
      },
      { title: 'Results', pageIndex: 3 },
      { title: 'Appendix', pageIndex: 4 },
    ],
    rootRef,
  );

  rootDict.set(PDFName.of('First'), top.first);
  rootDict.set(PDFName.of('Last'), top.last);
  rootDict.set(PDFName.of('Count'), PDFNumber.of(top.count));
  catalog.set(PDFName.of('Outlines'), rootRef);
  catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));

  return doc.save();
}

// 9. unicode.pdf ------------------------------------------------------------
async function makeUnicode(): Promise<Uint8Array> {
  // Helvetica with WinAnsi encoding covers these characters; no custom font.
  const doc = await newDoc('Unicode fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage(LETTER);
  page.drawText('Accented characters (WinAnsi)', { x: 72, y: 700, size: 20, font });
  const lines = [
    'café',
    'naïve',
    'Ünïcödé',
    'Crème brûlée, façade, señor, Zoë, résumé',
    'Ångström, Müller, Österreich, Çağlayan',
    '¿Qué pasa? ¡Hola! 100 € • “quotes” — dash',
  ];
  lines.forEach((text, i) => {
    page.drawText(text, { x: 72, y: 660 - i * 28, size: 16, font });
  });
  return doc.save();
}

const JOBS: [string, () => Promise<Uint8Array>][] = [
  ['simple.pdf', makeSimple],
  ['form-fillable.pdf', makeFormFillable],
  ['form-flat.pdf', makeFormFlat],
  ['encrypted.pdf', makeEncrypted],
  ['rotated.pdf', makeRotated],
  ['large.pdf', makeLarge],
  ['mixed-sizes.pdf', makeMixedSizes],
  ['outline.pdf', makeOutline],
  ['unicode.pdf', makeUnicode],
];

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, make] of JOBS) {
  const bytes = await make();
  writeFileSync(join(OUT_DIR, name), bytes);
  console.log(`wrote ${name} (${bytes.byteLength} bytes)`);
}
