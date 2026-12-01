/**
 * Document metadata for every PDF this system generates.
 *
 * A PDF carries its metadata twice: once in the Info dictionary (what most
 * viewers show under Properties) and once in an XMP packet (what archiving and
 * document-management tools index). PDFKit derives the XMP packet from
 * `doc.info` at the end of the document, so setting the values here keeps both
 * copies in agreement.
 *
 * PDFKit only embeds the XMP packet from PDF 1.4 upwards and defaults to 1.3,
 * which is why every document is created with `pdfVersion: PDF_VERSION`. On
 * 1.3 the output shows `Producer: PDFKit` and nothing else.
 *
 * Nothing customer-specific belongs in these fields. Metadata travels with the
 * file and is readable without opening a page, so the document number and the
 * issuing dealer are the most that should ever go in. The customer's name,
 * NIC, address and phone stay on the page where they were meant to be read.
 */

/** PDF 1.4 is the first version that carries XMP metadata. Every viewer and printer made since 2001 reads it. */
export const PDF_VERSION = '1.4' as const;

/** The application that produces these documents. Also what the file reports as its creator. */
const APP_NAME = 'UHADEV DMS';

export type PdfDocumentDetails = {
  /** What the document is called on the page, e.g. "Invoice" or "Quotation". */
  kind: string;
  /** The document's own number, when it has one, e.g. "GM-INV-2026-0147". */
  number?: string | number | null;
  /** One line describing the record for archives and search, e.g. "Sales invoice". */
  subject: string;
  /** The business that issued the document: the dealer name from branding. */
  issuer?: string | null;
  /** Extra search terms. The document kind and number are added automatically. */
  keywords?: Array<string | number | null | undefined>;
};

/**
 * PDFKit copies `doc.info` values into the XMP packet without escaping them, so
 * an ampersand or angle bracket in a dealer name would produce a malformed
 * packet that archiving tools reject. Rewrite the offending characters rather
 * than risk invalid XML; the same value is used for the Info dictionary, so
 * entities would show up literally in a viewer's Properties dialog.
 */
const toXmlSafeText = (value: string): string =>
  value
    .replace(/\s*&\s*/g, ' and ')
    .replace(/[<>]/g, '')
    // eslint-disable-next-line no-control-regex -- removing control characters is the point of this line
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Set Title, Author, Subject, Keywords, Creator, Producer and the timestamps on
 * a document that is still being rendered. Call it once, right after the
 * document is created, so the creation date matches the file itself.
 */
export const applyDocumentMetadata = (
  doc: PDFKit.PDFDocument,
  details: PdfDocumentDetails
): void => {
  const number = details.number === null || details.number === undefined
    ? ''
    : String(details.number).trim();
  const title = toXmlSafeText(number ? `${details.kind} ${number}` : details.kind);
  const subject = toXmlSafeText(details.subject);
  const issuer = details.issuer ? toXmlSafeText(details.issuer) : '';
  const keywords = [details.kind, number, ...(details.keywords ?? [])]
    .filter((keyword) => keyword !== null && keyword !== undefined && String(keyword).trim() !== '')
    .map((keyword) => toXmlSafeText(String(keyword)))
    .join(', ');

  const now = new Date();

  doc.info.Title = title;
  doc.info.Subject = subject;
  if (issuer) doc.info.Author = issuer;
  if (keywords) doc.info.Keywords = keywords;

  // Creator is the application the work was made in; Producer is the software
  // that wrote the file. Both are this system. PDFKit mirrors Creator into the
  // XMP pdf:Producer field, so giving them one value keeps the two copies of
  // the metadata consistent.
  doc.info.Creator = APP_NAME;
  doc.info.Producer = APP_NAME;

  doc.info.CreationDate = now;
  doc.info.ModDate = now;
};
