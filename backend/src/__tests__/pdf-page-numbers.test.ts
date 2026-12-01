import { describe, it, expect } from 'vitest';
import PDFDocument from 'pdfkit';
import { stampPageNumbers } from '../services/pdfAttribution.js';
import { extractRuns, textByPage } from '../test-utils/pdfProbe.js';

/** A document built the way the PDF services build theirs, with N body pages. */
const buildDoc = (
  pages: number,
  options: { bufferPages?: boolean } = {}
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      bufferPages: options.bufferPages ?? true
    });
    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    for (let i = 0; i < pages; i += 1) {
      if (i > 0) doc.addPage();
      doc.font('Helvetica').fontSize(12).text(`Body page ${i + 1}`, 50, 80);
    }

    stampPageNumbers(doc);
    doc.end();
  });

describe('shared page-number stamper', () => {
  it('numbers every page of a multi-page document', async () => {
    const pdf = await buildDoc(3);
    const pages = textByPage(pdf);
    expect(pages.length).toBe(3);

    pages.forEach((runs, i) => {
      const label = runs.find(run => run.text.startsWith('Page '));
      expect(label, `page ${i + 1} is missing its page number`).toBeDefined();
      expect(label!.text).toBe(`Page ${i + 1} of 3`);
      // Same footer band as the attribution: 28pt above the sheet's bottom edge.
      expect(label!.y, 'page number not in the footer band').toBeGreaterThanOrEqual(805);
      expect(label!.y, 'page number ran off the sheet').toBeLessThan(830);
    });
  });

  it('leaves a single-page document unnumbered', async () => {
    const pdf = await buildDoc(1);
    expect(extractRuns(pdf).some(run => run.text.startsWith('Page '))).toBe(false);
  });

  it('is a no-op, not a crash, without page buffering', async () => {
    const pdf = await buildDoc(2, { bufferPages: false });
    const runs = extractRuns(pdf);
    expect(runs.some(run => run.text.includes('Body page 2'))).toBe(true);
    expect(runs.some(run => run.text.startsWith('Page '))).toBe(false);
  });
});
