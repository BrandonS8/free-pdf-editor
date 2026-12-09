// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EncryptedPDFError, PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import type { PDFNumber } from '@cantoo/pdf-lib';
import { exportPdf } from '../../core/export';
import type { ExportPermissions } from '../../core/export';
import type { DocState, PageRef } from '../../model/types';
import { emptyDoc } from '../../model/types';
import { DEFAULT_PERMISSIONS, getPendingEncryption, getPendingExportOptions, useSecurityStore } from './securityStore';

async function makeSource(title?: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]).drawText('Hello secret', { x: 20, y: 300, size: 18 });
  if (title) pdf.setTitle(title);
  pdf.setAuthor('Jane Author');
  return pdf.save();
}

function docFor(bytes: Uint8Array): DocState {
  const page: PageRef = {
    id: 'p1',
    source: 's1',
    sourceIndex: 0,
    width: 300,
    height: 400,
    rotation: 0,
  };
  return {
    ...emptyDoc(),
    sources: { s1: { id: 's1', name: 'in.pdf', bytes } },
    pages: [page],
  };
}

const ALL_OFF: ExportPermissions = {
  printing: 'none',
  modifying: false,
  copying: false,
  annotating: false,
  fillingForms: false,
  contentAccessibility: false,
  documentAssembly: false,
};

/** Permission bits from the Encrypt dictionary's /P entry (ISO 32000 table 22). */
function permissionBits(p: number): Record<string, boolean> {
  return {
    printing: (p & (1 << 2)) !== 0,
    modifying: (p & (1 << 3)) !== 0,
    copying: (p & (1 << 4)) !== 0,
    annotating: (p & (1 << 5)) !== 0,
    fillingForms: (p & (1 << 8)) !== 0,
    contentAccessibility: (p & (1 << 9)) !== 0,
    documentAssembly: (p & (1 << 10)) !== 0,
    highQualityPrint: (p & (1 << 11)) !== 0,
  };
}

describe('exportPdf encryption', () => {
  it('needs the user password to open an encrypted export', async () => {
    const out = await exportPdf(docFor(await makeSource()), {
      flatten: false,
      embedState: false,
      encryption: { userPassword: 'open-me', ownerPassword: 'owner-1', permissions: DEFAULT_PERMISSIONS },
    });

    await expect(PDFDocument.load(out.bytes)).rejects.toBeInstanceOf(EncryptedPDFError);
    await expect(PDFDocument.load(out.bytes, { password: 'wrong' })).rejects.toThrow();

    const opened = await PDFDocument.load(out.bytes, { password: 'open-me', ignoreEncryption: false });
    expect(opened.getPageCount()).toBe(1);
  });

  it('writes AES-256 (V=5, R=6) and maps permissions to the /P flags', async () => {
    const out = await exportPdf(docFor(await makeSource()), {
      flatten: false,
      embedState: false,
      encryption: {
        userPassword: 'open-me',
        ownerPassword: 'owner-1',
        permissions: { ...ALL_OFF, copying: true, printing: 'lowResolution' },
      },
    });
    const pdf = await PDFDocument.load(out.bytes, { ignoreEncryption: true, updateMetadata: false });
    const enc = pdf.context.lookup(pdf.context.trailerInfo.Encrypt, PDFDict);
    expect(enc).toBeInstanceOf(PDFDict);
    expect((enc!.get(PDFName.of('V')) as PDFNumber).asNumber()).toBe(5);
    expect((enc!.get(PDFName.of('R')) as PDFNumber).asNumber()).toBe(6);
    const bits = permissionBits((enc!.get(PDFName.of('P')) as PDFNumber).asNumber());
    expect(bits.copying).toBe(true);
    expect(bits.printing).toBe(true);
    expect(bits.highQualityPrint).toBe(false);
    expect(bits.modifying).toBe(false);
    expect(bits.annotating).toBe(false);
    expect(bits.fillingForms).toBe(false);
    expect(bits.contentAccessibility).toBe(false);
    expect(bits.documentAssembly).toBe(false);
  });

  it('writes an unencrypted file when no encryption is requested', async () => {
    const out = await exportPdf(docFor(await makeSource()), { flatten: false, embedState: false });
    const pdf = await PDFDocument.load(out.bytes);
    expect(pdf.isEncrypted).toBe(false);
  });
});

describe('exportPdf stripMetadata', () => {
  it('removes /Info entries (except Producer) and the XMP stream', async () => {
    const bytes = await makeSource('Secret Title');
    const kept = await exportPdf(docFor(bytes), { flatten: false, embedState: false });
    expect((await PDFDocument.load(kept.bytes, { updateMetadata: false })).getTitle()).toBe('Secret Title');

    const stripped = await exportPdf(docFor(bytes), { flatten: false, embedState: false, stripMetadata: true });
    const pdf = await PDFDocument.load(stripped.bytes, { updateMetadata: false });
    expect(pdf.getTitle()).toBeUndefined();
    expect(pdf.getAuthor()).toBeUndefined();
    expect(pdf.getProducer()).toBe('Free PDF Editor');
    expect(pdf.catalog.get(PDFName.of('Metadata'))).toBeUndefined();
  });

  it('keeps fields the user typed in the document properties', async () => {
    const doc: DocState = { ...docFor(await makeSource('Old Title')), metadata: { title: 'New Title' } };
    const out = await exportPdf(doc, { flatten: false, embedState: false, stripMetadata: true });
    const pdf = await PDFDocument.load(out.bytes);
    expect(pdf.getTitle()).toBe('New Title');
    expect(pdf.getAuthor()).toBeUndefined();
  });
});

describe('securityStore pending options', () => {
  it('returns no encryption until protection is switched on', () => {
    useSecurityStore.getState().reset();
    expect(getPendingEncryption()).toBeUndefined();
    expect(getPendingExportOptions()).toEqual({ encryption: undefined, stripMetadata: false });
  });

  it('uses the open password for permissions when no owner password is given', () => {
    useSecurityStore.getState().update({ protect: true, userPassword: 'abc', ownerPassword: '' });
    const enc = getPendingEncryption();
    expect(enc?.userPassword).toBe('abc');
    expect(enc?.ownerPassword).toBe('abc');
    expect(enc?.permissions).toEqual(DEFAULT_PERMISSIONS);
    useSecurityStore.getState().reset();
  });

  it('generates an owner password for owner-only protection', () => {
    useSecurityStore.getState().update({ protect: true, userPassword: '', ownerPassword: '' });
    const enc = getPendingEncryption();
    expect(enc?.userPassword).toBeUndefined();
    expect(enc?.ownerPassword.length).toBeGreaterThan(10);
    useSecurityStore.getState().reset();
  });
});
