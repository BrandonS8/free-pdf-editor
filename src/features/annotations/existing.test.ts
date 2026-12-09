import { describe, expect, it } from 'vitest';
import { colorToHex, mapPdfjsAnnotations, parsePdfDate } from './existing';

describe('existing annotations', () => {
  it('parses PDF dates and colours', () => {
    expect(parsePdfDate("D:20240131093000+01'00'")).toBe('2024-01-31 09:30');
    expect(parsePdfDate('D:2024')).toBe('2024-01-01 00:00');
    expect(parsePdfDate('nonsense')).toBeNull();
    expect(colorToHex([255, 0, 128])).toBe('#ff0080');
    expect(colorToHex(null)).toBeNull();
  });

  it('keeps comment-like annotations, skips links/widgets, and folds replies into parents', () => {
    const list = mapPdfjsAnnotations(
      [
        { id: '1R', subtype: 'Text', contentsObj: { str: 'check this' }, titleObj: { str: 'Ann' }, color: [255, 217, 51] },
        { id: '2R', subtype: 'Text', contentsObj: { str: 'done' }, titleObj: { str: 'Bob' }, inReplyTo: '1R' },
        { id: '3R', subtype: 'Highlight', contentsObj: { str: '' } },
        { id: '4R', subtype: 'Highlight', contentsObj: { str: 'important' }, modificationDate: 'D:20240101' },
        { id: '5R', subtype: 'Link' },
        { id: '6R', subtype: 'Widget', contentsObj: { str: 'field' } },
        { id: '7R', subtype: 'FreeText', contentsObj: { str: '' } },
        { id: '8R', subtype: 'Text', contentsObj: { str: 'orphan' }, inReplyTo: 'missing' },
      ],
      { id: 'pg' },
      2,
    );
    expect(list.map((a) => a.subtype)).toEqual(['Text', 'Highlight', 'FreeText']);
    expect(list[0]).toMatchObject({ pageId: 'pg', pageIndex: 2, author: 'Ann', text: 'check this', color: '#ffd933' });
    expect(list[0]!.replies).toEqual([{ author: 'Bob', text: 'done', date: null }]);
    expect(list[1]!.date).toBe('2024-01-01 00:00');
  });
});
