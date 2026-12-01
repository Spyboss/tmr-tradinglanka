import { describe, it, expect, vi } from 'vitest';
import { applyDocumentMetadata, PDF_VERSION } from '../services/pdfMetadata.js';
import { generateQuotationPDF } from '../services/quotationPdfService.js';

vi.mock('../models/Branding.js', () => ({
  default: { findOne: vi.fn().mockReturnValue({ lean: () => Promise.resolve(null) }) }
}));

const invoice = (): any => ({
  type: 'invoice',
  quotationNumber: 'GM-INV-20260928-147',
  quotationDate: new Date('2026-10-01T00:00:00Z'),
  customerName: 'W. A. KARUNASENA',
  customerAddress: 'DHANARAN SUBODA PATUMAGA, SITINAMALUWA, TANGALLE',
  customerPhone: '0771234567',
  customerNIC: '901234567V',
  bikeRegNo: 'SP BJM - 4847',
  items: [{ description: 'Headlight Assy', quantity: 1, rate: 11500, amount: 11500 }],
  discountAmount: 0,
  totalAmount: 11500,
  owner: 'user-1'
});

const quotation = (): any => ({ ...invoice(), type: 'quotation', quotationNumber: 'GM-QT-20260928-021' });

/**
 * Read one entry out of the Info dictionary. PDFKit writes each value as its
 * own indirect object (`12 0 obj (Quotation …) endobj`) and points at it from
 * the dictionary, so the value is found by following the reference.
 */
const readEntry = (raw: string, key: string): string | undefined => {
  const reference = raw.match(new RegExp(`/${key} (\\d+) 0 R`));
  if (!reference) return undefined;
  const object = raw.match(new RegExp(`\\n${reference[1]} 0 obj\\s*([\\s\\S]*?)\\s*endobj`));
  return object?.[1].replace(/^\(/, '').replace(/\)$/, '');
};

const xmpPacket = (raw: string): string => {
  const start = raw.indexOf('<?xpacket');
  const end = raw.indexOf('</x:xmpmeta>');
  return start === -1 || end === -1 ? '' : raw.slice(start, end);
};

describe('PDF metadata', () => {
  it('writes the title, author, subject and producer onto an invoice', async () => {
    const raw = (await generateQuotationPDF(invoice())).toString('latin1');

    expect(raw.startsWith(`%PDF-${PDF_VERSION}`), 'document is not declared as PDF 1.4').toBe(true);
    expect(readEntry(raw, 'Title')).toBe('Invoice GM-INV-20260928-147');
    expect(readEntry(raw, 'Subject')).toBe('Sales invoice');
    expect(readEntry(raw, 'Author')).toBe('TMR Trading Lanka');
    expect(readEntry(raw, 'Creator')).toBe('UHADEV DMS');
    expect(readEntry(raw, 'Producer')).toBe('UHADEV DMS');
    expect(readEntry(raw, 'Keywords')).toBe('Invoice, GM-INV-20260928-147, TMR Trading Lanka');
    expect(readEntry(raw, 'CreationDate')).toMatch(/^D:\d{14}Z$/);
    expect(readEntry(raw, 'ModDate')).toMatch(/^D:\d{14}Z$/);
  });

  it('labels a quotation as a quotation', async () => {
    const raw = (await generateQuotationPDF(quotation())).toString('latin1');

    expect(readEntry(raw, 'Title')).toBe('Quotation GM-QT-20260928-021');
    expect(readEntry(raw, 'Subject')).toBe('Price quotation');
  });

  it('embeds an XMP packet that agrees with the Info dictionary', async () => {
    const raw = (await generateQuotationPDF(invoice())).toString('latin1');
    const xmp = xmpPacket(raw);

    expect(raw).toContain('/Metadata');
    expect(xmp).toContain('<dc:title>');
    expect(xmp).toContain('Invoice GM-INV-20260928-147');
    expect(xmp).toContain('<dc:creator>');
    expect(xmp).toContain('TMR Trading Lanka');
    expect(xmp).toContain('<dc:description>');
    expect(xmp).toContain('Sales invoice');
    expect(xmp).toContain('<pdf:Producer>UHADEV DMS</pdf:Producer>');
    expect(xmp).toContain('<pdf:Keywords>Invoice, GM-INV-20260928-147, TMR Trading Lanka</pdf:Keywords>');
  });

  it('keeps customer details out of the metadata', async () => {
    const raw = (await generateQuotationPDF(invoice())).toString('latin1');
    const infoValues = ['Title', 'Subject', 'Author', 'Keywords', 'Creator', 'Producer']
      .map(key => readEntry(raw, key) ?? '')
      .join(' ');
    const searchable = `${infoValues} ${xmpPacket(raw)}`;

    for (const value of ['W. A. KARUNASENA', 'DHANARAN', '0771234567', '901234567V']) {
      expect(searchable, `${value} leaked into the document metadata`).not.toContain(value);
    }
  });

  it('leaves nothing out and nothing broken when a document has no number', () => {
    const doc = { info: {} } as unknown as PDFKit.PDFDocument;
    applyDocumentMetadata(doc, { kind: 'Inventory Report', subject: 'Stock inventory report' });

    expect(doc.info.Title).toBe('Inventory Report');
    expect(doc.info.Author).toBeUndefined();
    expect(doc.info.Keywords).toBe('Inventory Report');
    expect(doc.info.Creator).toBe('UHADEV DMS');
    expect(doc.info.Producer).toBe('UHADEV DMS');
  });

  it('keeps ampersands and angle brackets out of the XMP packet', () => {
    // PDFKit copies info values into the XMP packet without escaping them, so an
    // unescaped "&" or "<" would produce XML that archiving tools reject.
    const doc = { info: {} } as unknown as PDFKit.PDFDocument;
    applyDocumentMetadata(doc, {
      kind: 'Invoice',
      number: 'A-1',
      subject: 'Sales <invoice>',
      issuer: 'Perera & Sons Motors',
      keywords: ['Parts & Service', null, '  ', 42]
    });

    expect(doc.info.Author).toBe('Perera and Sons Motors');
    expect(doc.info.Subject).toBe('Sales invoice');
    expect(doc.info.Keywords).toBe('Invoice, A-1, Parts and Service, 42');
    for (const value of Object.values(doc.info)) {
      expect(String(value)).not.toMatch(/[<>&]/);
    }
  });
});
