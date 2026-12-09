import { describe, expect, it } from 'vitest';
import {
  MAX_OBJECTS,
  isSafeImageSrc,
  sanitizeEditorObject,
  sanitizeFormValues,
  sanitizeObjectMap,
  sanitizeObjects,
} from './sanitize';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const box = { id: 'a', pageId: 'p', x: 1, y: 2, w: 3, h: 4, rotation: 0, opacity: 1, createdAt: 5 };

describe('sanitizeEditorObject', () => {
  it('passes a valid object through unchanged', () => {
    const o = { ...box, type: 'whiteout', color: '#fff' };
    expect(sanitizeEditorObject(o)).toEqual(o);
  });

  it('drops non-objects and unknown types', () => {
    for (const bad of [null, 1, 'x', [], { ...box, type: 'script' }, { ...box }, { ...box, type: '__proto__' }]) {
      expect(sanitizeEditorObject(bad)).toBeNull();
    }
  });

  it('requires finite geometry and clamps huge values', () => {
    expect(sanitizeEditorObject({ ...box, type: 'whiteout', x: NaN })).toBeNull();
    expect(sanitizeEditorObject({ ...box, type: 'whiteout', w: Infinity })).toBeNull();
    expect(sanitizeEditorObject({ ...box, type: 'whiteout', y: '5' })).toBeNull();
    const o = sanitizeEditorObject({ ...box, type: 'whiteout', x: 1e12, h: -1e12 })!;
    expect(o.x).toBe(1e5);
    expect(o.h).toBe(-1e5);
  });

  it('repairs rotation and opacity', () => {
    const o = sanitizeEditorObject({ ...box, type: 'whiteout', rotation: NaN, opacity: 50 })!;
    expect(o.rotation).toBe(0);
    expect(o.opacity).toBe(1);
    expect(sanitizeEditorObject({ ...box, type: 'whiteout', opacity: -3, rotation: 1e9 })).toMatchObject({
      opacity: 0,
      rotation: 3600,
    });
    expect(sanitizeEditorObject({ ...box, type: 'whiteout', opacity: 'x' })!.opacity).toBe(1);
  });

  it('caps strokes and points per stroke', () => {
    const stroke = Array.from({ length: 25000 }, (_, i) => ({ x: i, y: i, p: 0.5 }));
    const o = sanitizeEditorObject({
      ...box,
      type: 'ink',
      color: '#000',
      width: 2,
      mode: 'pen',
      points: Array.from({ length: 2500 }, () => stroke.slice(0, 20)),
    })!;
    if (o.type !== 'ink') throw new Error('type');
    expect(o.points).toHaveLength(2000);
    const big = sanitizeEditorObject({ ...box, type: 'ink', points: [stroke] })!;
    if (big.type !== 'ink') throw new Error('type');
    expect(big.points[0]).toHaveLength(20000);
  });

  it('drops bad points and non-finite pressure', () => {
    const o = sanitizeEditorObject({
      ...box,
      type: 'ink',
      points: [[{ x: NaN, y: 1, p: 1 }, { x: 1, y: 2, p: 99 }, 'x', null]],
    })!;
    if (o.type !== 'ink') throw new Error('type');
    expect(o.points[0]).toEqual([{ x: 1, y: 2, p: 1 }]);
  });

  it('only accepts raster data URLs or blob URLs for images', () => {
    const img = { ...box, type: 'image', mime: 'image/png', naturalW: 1, naturalH: 1 };
    expect(sanitizeEditorObject({ ...img, dataUrl: PNG })).not.toBeNull();
    expect(sanitizeEditorObject({ ...img, dataUrl: 'blob:https://x/abc' })).not.toBeNull();
    expect(sanitizeEditorObject({ ...img, dataUrl: 'https://evil.example/x.png' })).toBeNull();
    expect(sanitizeEditorObject({ ...img, dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })).toBeNull();
    expect(sanitizeEditorObject({ ...img, dataUrl: 'javascript:alert(1)' })).toBeNull();
    expect(sanitizeEditorObject({ ...img, dataUrl: 42 })).toBeNull();
    expect(sanitizeEditorObject({ ...img })).toBeNull();
    const sig = { ...box, type: 'signature', kind: 'signature', color: '#000' };
    expect(sanitizeEditorObject({ ...sig, dataUrl: 'https://evil.example/s.png' })).toBeNull();
    expect(sanitizeEditorObject({ ...sig, dataUrl: PNG })).not.toBeNull();
    expect(sanitizeEditorObject({ ...box, type: 'stamp', label: 'x', color: '#000', dataUrl: 'http://x/y' })).toBeNull();
  });

  it('drops links with an unsafe url and normalises safe ones', () => {
    expect(sanitizeEditorObject({ ...box, type: 'link', url: 'javascript:alert(1)' })).toBeNull();
    expect(sanitizeEditorObject({ ...box, type: 'link', url: 'data:text/html,hi' })).toBeNull();
    expect(sanitizeEditorObject({ ...box, type: 'link', url: 7 })).toBeNull();
    expect(sanitizeEditorObject({ ...box, type: 'link', url: 'https://example.com' })).toMatchObject({
      url: 'https://example.com/',
    });
    expect(sanitizeEditorObject({ ...box, type: 'link', page: 3 })).toMatchObject({ page: 3 });
  });

  it('coerces strings and caps their length', () => {
    const o = sanitizeEditorObject({ ...box, type: 'note', text: 'a'.repeat(200_000), color: 5, author: {}, replies: [{ text: 1 }] })!;
    if (o.type !== 'note') throw new Error('type');
    expect(o.text).toHaveLength(100_000);
    expect(o.color).toBe('#ffd633');
    expect(o.author).toBe('');
    expect(o.replies[0]!.text).toBe('');
  });

  it('strips unknown and prototype-polluting properties', () => {
    const raw = JSON.parse(
      '{"type":"whiteout","id":"a","pageId":"p","x":1,"y":1,"w":1,"h":1,"color":"#fff","__proto__":{"polluted":true},"evil":"x"}',
    ) as unknown;
    const o = sanitizeEditorObject(raw)!;
    expect(Object.keys(o).sort()).toEqual(['color', 'createdAt', 'h', 'id', 'opacity', 'pageId', 'rotation', 'type', 'w', 'x', 'y']);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('gives a fresh id to missing, duplicate and dangerous ids', () => {
    const used = new Set<string>();
    const a = sanitizeEditorObject({ ...box, type: 'whiteout', color: '#fff' }, used)!;
    const b = sanitizeEditorObject({ ...box, type: 'whiteout', color: '#fff' }, used)!;
    const c = sanitizeEditorObject({ ...box, id: undefined, type: 'whiteout', color: '#fff' }, used)!;
    const d = sanitizeEditorObject({ ...box, id: '__proto__', type: 'whiteout', color: '#fff' }, used)!;
    expect(a.id).toBe('a');
    expect(new Set([a.id, b.id, c.id, d.id]).size).toBe(4);
    expect(d.id).not.toBe('__proto__');
  });

  it('validates the textEdit run reference', () => {
    expect(sanitizeEditorObject({ ...box, type: 'textEdit' })).toBeNull();
    const o = sanitizeEditorObject({
      ...box,
      type: 'textEdit',
      runRef: { source: 's', sourceIndex: 0, contentIndex: 0, opStart: 1, opEnd: 2 },
      original: 'a',
      replacement: 'b',
      fontFamily: 'Helvetica',
      fontSize: 12,
      color: '#000',
      bold: false,
      italic: false,
    });
    expect(o).toMatchObject({ type: 'textEdit', replacement: 'b' });
  });
});

describe('sanitizeObjects / sanitizeObjectMap', () => {
  it('caps the total at 20000 and drops invalid entries', () => {
    const list = Array.from({ length: MAX_OBJECTS + 50 }, (_, i) => ({ ...box, id: `o${i}`, type: 'whiteout', color: '#fff' }));
    expect(sanitizeObjects([{ nope: 1 }, ...list])).toHaveLength(MAX_OBJECTS);
  });

  it('rekeys a stored map by the sanitized ids and ignores non-collections', () => {
    const map = sanitizeObjectMap({ wrong: { ...box, id: 'real', type: 'whiteout', color: '#fff' }, bad: { type: 'x' } });
    expect(Object.keys(map)).toEqual(['real']);
    expect(sanitizeObjectMap('x')).toEqual({});
    expect(sanitizeObjects(null)).toEqual([]);
  });
});

describe('sanitizeFormValues', () => {
  it('keeps strings, booleans and string arrays only', () => {
    const raw = JSON.parse(
      '{"a":"x","b":true,"c":["1","2"],"d":5,"e":{"k":1},"f":["1",2],"g":null,"__proto__":"x","constructor":"y"}',
    ) as unknown;
    const out = sanitizeFormValues(raw);
    expect(out).toEqual({ a: 'x', b: true, c: ['1', '2'] });
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(sanitizeFormValues([1])).toEqual({});
    expect(sanitizeFormValues(null)).toEqual({});
  });
});

describe('isSafeImageSrc', () => {
  it('matches the allowed schemes only', () => {
    expect(isSafeImageSrc(PNG)).toBe(true);
    expect(isSafeImageSrc('data:image/jpeg;base64,AAAA')).toBe(true);
    expect(isSafeImageSrc('blob:http://localhost/x')).toBe(true);
    expect(isSafeImageSrc('https://x/y.png')).toBe(false);
    expect(isSafeImageSrc('data:text/html;base64,AAAA')).toBe(false);
    expect(isSafeImageSrc(undefined)).toBe(false);
  });
});
