import { describe, expect, it, vi } from 'vitest';
import { handleLaunchParams, installLaunchQueue } from './launchQueue';

const handle = (f: File) => ({ getFile: () => Promise.resolve(f) });
const pdf = new File(['%PDF'], 'a.pdf', { type: 'application/pdf' });
const pdfNoType = new File(['%PDF'], 'B.PDF');
const txt = new File(['x'], 'a.txt', { type: 'text/plain' });

describe('handleLaunchParams', () => {
  it('opens only the PDF files', async () => {
    const open = vi.fn();
    await handleLaunchParams({ files: [handle(pdf), handle(txt), handle(pdfNoType)] }, open);
    expect(open).toHaveBeenCalledWith([pdf, pdfNoType]);
  });
  it('does nothing without files or PDFs', async () => {
    const open = vi.fn();
    await handleLaunchParams({}, open);
    await handleLaunchParams({ files: [handle(txt)] }, open);
    expect(open).not.toHaveBeenCalled();
  });
  it('skips handles that fail to resolve', async () => {
    const open = vi.fn();
    await handleLaunchParams({ files: [{ getFile: () => Promise.reject(new Error('gone')) }, handle(pdf)] }, open);
    expect(open).toHaveBeenCalledWith([pdf]);
  });
});

describe('installLaunchQueue', () => {
  it('is a no-op without launchQueue', () => {
    expect(installLaunchQueue({}, vi.fn())).toBe(false);
  });
  it('registers a consumer that opens launched files', async () => {
    let consumer: ((p: { files: ReturnType<typeof handle>[] }) => unknown) | undefined;
    const open = vi.fn();
    expect(installLaunchQueue({ launchQueue: { setConsumer: (cb) => (consumer = cb) } }, open)).toBe(true);
    await consumer?.({ files: [handle(pdf)] });
    expect(open).toHaveBeenCalledWith([pdf]);
  });
});
