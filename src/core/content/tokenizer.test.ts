// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bytesToLatin1, latin1ToBytes, serialize, tokenize } from './tokenizer';

const tok = (s: string) => tokenize(latin1ToBytes(s));
const roundtrip = (s: string) => tokenize(serialize(tok(s)));

describe('tokenizer', () => {
  it('parses numbers, names, operators and offsets', () => {
    const ops = tok('q 1 0 0 1 10.5 -20 cm /F1 12 Tf BT (Hi) Tj ET Q');
    expect(ops.map((o) => o.op)).toEqual(['q', 'cm', 'Tf', 'BT', 'Tj', 'ET', 'Q']);
    expect(ops[1]!.operands.map((o) => (o.t === 'num' ? o.v : NaN))).toEqual([
      1, 0, 0, 1, 10.5, -20,
    ]);
    expect(ops[2]!.operands[0]).toEqual({ t: 'name', v: 'F1' });
    expect(ops[1]!.start).toBe(2);
    expect(ops[1]!.end).toBe(2 + '1 0 0 1 10.5 -20 cm'.length);
  });

  it('handles literal string escapes and nested parentheses', () => {
    const [op] = tok('(a(b(c))\\)\\n\\101\\\n d\\\\) Tj');
    const s = op!.operands[0]!;
    expect(s.t === 'str' && bytesToLatin1(s.v)).toBe('a(b(c)))\nA d\\');
  });

  it('handles hex strings including odd length and whitespace', () => {
    const [op] = tok('<48 65 6C6c 6F7> Tj');
    const s = op!.operands[0]!;
    expect(s.t === 'str' && s.hex).toBe(true);
    expect(s.t === 'str' && Array.from(s.v)).toEqual([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x70]);
  });

  it('decodes #xx in names and re-encodes them', () => {
    const [op] = tok('/Name#20With#23Hash gs');
    expect(op!.operands[0]).toEqual({ t: 'name', v: 'Name With#Hash' });
    expect(bytesToLatin1(serialize([op!]))).toContain('/Name#20With#23Hash');
  });

  it('parses arrays, dicts and comments', () => {
    const ops = tok('% comment\n[(A) -120 (B)] TJ /OC << /MCID 3 /K [1 2] >> BDC');
    expect(ops[0]!.op).toBe('TJ');
    expect(ops[0]!.operands[0]!.t).toBe('arr');
    expect(ops[1]!.op).toBe('BDC');
    expect(ops[1]!.operands[1]!.t).toBe('dict');
  });

  it('keeps inline image data binary-safe even when it contains EI', () => {
    const data = latin1ToBytes('\x00\x01 EI \xff\xfe EI\nEI x\x80');
    const tail = latin1ToBytes('\nEI Q 1 0 0 RG');
    // a filter makes the length unknowable, so the EI heuristic is exercised
    const filtered = latin1ToBytes('q BI /W 4 /H 1 /BPC 8 /CS /G /F /DCT ID ');
    const all = new Uint8Array(filtered.length + data.length + tail.length);
    all.set(filtered);
    all.set(data, filtered.length);
    all.set(tail, filtered.length + data.length);
    const ops = tokenize(all);
    expect(ops.map((o) => o.op)).toEqual(['q', 'BI', 'Q', 'RG']);
    // The heuristic may stop at an "EI" inside the data only if what follows looks like content;
    // here the first inner "EI" is followed by binary bytes, so the real terminator wins.
    expect(Array.from(ops[1]!.inline!.data)).toEqual(Array.from(data));
  });

  it('uses the computed length for unfiltered inline images', () => {
    const data = latin1ToBytes('EI \x00 EI Q'); // 8 bytes: looks like operators
    const src = new Uint8Array([
      ...latin1ToBytes('BI /W 9 /H 1 /BPC 8 /CS /G ID '),
      ...data,
      ...latin1ToBytes('\nEI\n0 g'),
    ]);
    const ops = tokenize(src);
    expect(ops.map((o) => o.op)).toEqual(['BI', 'g']);
    expect(Array.from(ops[0]!.inline!.data)).toEqual(Array.from(data));
  });

  it('round-trips semantically', () => {
    const src =
      "q 0.5 0 0 -3 1e0 2 cm BT /F1 9.5 Tf [(a\\(b) 10 <4142>] TJ T* (x) ' ET /P <</A (s) /B [1 /N]>> BDC EMC Q";
    const a = tok(src);
    const b = roundtrip(src);
    expect(b.map((o) => o.op)).toEqual(a.map((o) => o.op));
    expect(JSON.stringify(b.map((o) => o.operands))).toBe(JSON.stringify(a.map((o) => o.operands)));
  });

  it('round-trips inline images byte-for-byte', () => {
    const data = new Uint8Array(40).map((_, i) => (i * 37) & 0xff);
    const src = new Uint8Array([
      ...latin1ToBytes('BI /W 40 /H 1 /BPC 8 /CS /G ID '),
      ...data,
      ...latin1ToBytes('\nEI\nQ'),
    ]);
    const again = tokenize(serialize(tokenize(src)));
    expect(again.map((o) => o.op)).toEqual(['BI', 'Q']);
    expect(Array.from(again[0]!.inline!.data)).toEqual(Array.from(data));
  });

  it('survives garbage without throwing', () => {
    const junk = ')))>>]] (unterminated string \x00\x01\xff <<<< [ [ [ 12 foo bar }{ /';
    expect(() => tok(junk)).not.toThrow();
    expect(() => tok('BI /W')).not.toThrow();
    expect(() => tok('((((((')).not.toThrow();
    const ops = tok('1 2 m ))) 3 4 l S');
    expect(ops.map((o) => o.op)).toEqual(['m', 'l', 'S']);
  });
});
