import { describe, expect, it } from 'vitest';
import { FORMATS, STYLES } from './config';
import { sampleDocument } from './sample';

describe('shared writing configuration', () => {
  it('uses one consistent registry for all document formats', () => {
    expect(FORMATS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(FORMATS.map((format) => format.id)).size).toBe(FORMATS.length);
    expect(FORMATS.every((format) => format.guidance.length > 20)).toBe(true);
  });

  it('provides reusable visual styles', () => {
    expect(STYLES.length).toBeGreaterThanOrEqual(5);
    expect(STYLES.every((style) => style.prompt && style.swatch)).toBe(true);
  });

  it('ships an editable HTML/CSS welcome document', () => {
    expect(sampleDocument.html).toContain('<h1>');
    expect(sampleDocument.css).toContain('.document');
  });
});
