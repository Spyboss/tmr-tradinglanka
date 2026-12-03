import { describe, it, expect } from 'vitest';
import { asExcelText, escapeCsvValue, toCsvRow } from '../utils/csv.js';

describe('CSV helpers', () => {
  it('quotes only the values that need it', () => {
    expect(escapeCsvValue('plain')).toBe('plain');
    expect(escapeCsvValue('a,b')).toBe('"a,b"');
    expect(escapeCsvValue('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvValue('line\r\nbreak')).toBe('"line\r\nbreak"');
    expect(escapeCsvValue(null)).toBe('');
    expect(escapeCsvValue(undefined)).toBe('');
    expect(escapeCsvValue(0)).toBe('0');
  });

  it('joins an escaped row', () => {
    expect(toCsvRow(['a', 'b,c', 1])).toBe('a,"b,c",1');
  });

  it('wraps identifiers as an Excel text formula', () => {
    expect(asExcelText('140023456789012')).toBe('="140023456789012"');
    expect(asExcelText('00123')).toBe('="00123"');
    expect(asExcelText('A"B')).toBe('="A""B"');
    expect(asExcelText('')).toBe('');
    expect(asExcelText(null)).toBe('');
    expect(asExcelText(undefined)).toBe('');
  });
});
