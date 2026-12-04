import { Router, Response } from 'express';
import PDFDocument from 'pdfkit';
import { authenticate, AuthRequest } from '../auth/auth.middleware.js';
import Bill from '../models/Bill.js';
import Branding from '../models/Branding.js';
import https from 'https';
import http from 'http';
import { formatColomboDateShort, formatColomboIsoDate } from '../utils/dateFormat.js';
import { CSV_BOM, CSV_EOL, asExcelText, toCsvRow } from '../utils/csv.js';
import { renderDocumentAttribution, stampPageNumbers } from '../services/pdfAttribution.js';
import {
  SALES_REPORT_COLUMNS,
  SALES_REPORT_SELECT,
  buildSalesReportQuery,
  buildSalesReportRows,
  describeSalesReportPeriod,
  summariseSalesReport,
  toSalesReportValues,
} from '../services/salesReportService.js';
import type { SalesReportParams, SalesReportRow, SalesReportSummary } from '../services/salesReportService.js';
import { applyDocumentMetadata, PDF_VERSION } from '../services/pdfMetadata.js';

const router = Router();

const loadLogoBuffer = (url?: string): Promise<Buffer | undefined> => {
  if (!url) return Promise.resolve(undefined);
  const protocol = url.startsWith('https') ? https : http;
  return new Promise((resolve) => {
    protocol.get(url, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', () => resolve(undefined));
  });
};

const formatCurrency = (amount: number = 0) =>
  `Rs. ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatDate = (d: any) => formatColomboDateShort(d);

router.get('/finance-company-sales', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';

    const { financeCompany, fromDate, toDate, search, page = '1', limit = '50' } = req.query as Record<string, string>;

    const query: any = {};

    if (financeCompany) {
      query['proforma.financeCompanyName'] = { $regex: financeCompany.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    }

    if (fromDate || toDate) {
      query.billDate = {};
      if (fromDate) query.billDate.$gte = new Date(fromDate);
      if (toDate) {
        const end = new Date(toDate);
        end.setHours(23, 59, 59, 999);
        query.billDate.$lte = end;
      }
    }

    if (!isAdmin && req.user?.id) {
      query.owner = req.user.id;
    }

    if (search) {
      const searchRegex = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      query.$or = [
        { billNumber: searchRegex },
        { customerName: searchRegex },
        { chassisNumber: searchRegex },
        { motorNumber: searchRegex },
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const [bills, total] = await Promise.all([
      Bill.find(query)
        .sort({ billDate: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('owner', 'name email'),
      Bill.countDocuments(query),
    ]);

    res.status(200).json({
      bills,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

router.get('/finance-company-sales/pdf', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';

    const { financeCompany, fromDate, toDate } = req.query as Record<string, string>;
    if (!financeCompany) {
      res.status(400).json({ error: 'financeCompany query parameter is required' });
      return;
    }

    const query: any = {
      'proforma.financeCompanyName': { $regex: financeCompany.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
    };

    if (fromDate || toDate) {
      query.billDate = {};
      if (fromDate) query.billDate.$gte = new Date(fromDate);
      if (toDate) {
        const end = new Date(toDate);
        end.setHours(23, 59, 59, 999);
        query.billDate.$lte = end;
      }
    }

    if (!isAdmin && req.user?.id) {
      query.owner = req.user.id;
    }

    const bills = await Bill.find(query).sort({ billDate: 1 });

    let branding = await Branding.findOne({ userId: req.user?.id || null });
    if (!branding) branding = await Branding.findOne({ userId: null });
    const dealerName = branding?.dealerName || 'TMR TRADING LANKA (Pvt) Ltd';
    const logoBuffer = await loadLogoBuffer(branding?.logoUrl);

    const doc = new PDFDocument({ margin: 50, size: 'A4', layout: 'landscape', pdfVersion: PDF_VERSION });

    applyDocumentMetadata(doc, {
      kind: `Finance Company Sales Report (${financeCompany})`,
      subject: 'Finance company sales report',
      issuer: dealerName,
      keywords: [dealerName, financeCompany]
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="finance-company-sales-${financeCompany.replace(/\s+/g, '-')}.pdf"`);
    doc.pipe(res);

    const leftMargin = 50;
    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const usableWidth = pageWidth - leftMargin * 2;

    // Header
    let y = 40;
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, leftMargin, y, { width: 75 });
        doc.fontSize(20).fillColor('#444444').font('Helvetica-Bold')
          .text(dealerName, leftMargin + 85, y, { width: usableWidth - 85 });
        doc.fontSize(11).fillColor('#666666').font('Helvetica')
          .text(`Finance Company Sales Report: ${financeCompany}`, leftMargin + 85, y + 22, { width: usableWidth - 85 });
        doc.fontSize(9).fillColor('#999999')
          .text(`Period: ${fromDate ? formatDate(fromDate) : 'All time'} to ${toDate ? formatDate(toDate) : 'All time'}`, leftMargin + 85, y + 38, { width: usableWidth - 85 });
        y += 60;
      } catch {
        y = 40;
        doc.fontSize(20).fillColor('#444444').font('Helvetica-Bold')
          .text(dealerName, leftMargin, y, { align: 'center', width: usableWidth });
        doc.fontSize(11).fillColor('#666666').font('Helvetica')
          .text(`Finance Company Sales Report: ${financeCompany}`, leftMargin, y + 24, { align: 'center', width: usableWidth });
        doc.fontSize(9).fillColor('#999999')
          .text(`Period: ${fromDate ? formatDate(fromDate) : 'All time'} to ${toDate ? formatDate(toDate) : 'All time'}`, leftMargin, y + 40, { align: 'center', width: usableWidth });
        y += 62;
      }
    } else {
      doc.fontSize(20).fillColor('#444444').font('Helvetica-Bold')
        .text(dealerName, leftMargin, y, { align: 'center', width: usableWidth });
      doc.fontSize(11).fillColor('#666666').font('Helvetica')
        .text(`Finance Company Sales Report: ${financeCompany}`, leftMargin, y + 24, { align: 'center', width: usableWidth });
      doc.fontSize(9).fillColor('#999999')
        .text(`Period: ${fromDate ? formatDate(fromDate) : 'All time'} to ${toDate ? formatDate(toDate) : 'All time'}`, leftMargin, y + 40, { align: 'center', width: usableWidth });
      y += 62;
    }

    doc.y = y;

    // Summary bar
    const totalAmount = bills.reduce((sum, b) => sum + (b.proforma?.unitPrice || b.proforma?.amountToBeLeased || b.totalAmount || 0), 0);
    const withProforma = bills.filter(b => b.proforma?.financeCompanyName).length;

    doc.moveTo(leftMargin, doc.y).lineTo(leftMargin + usableWidth, doc.y).strokeColor('#cccccc').stroke();
    doc.moveDown();

    const summaryY = doc.y;
    doc.fontSize(10).fillColor('#333333').font('Helvetica-Bold');
    doc.text(`Total Sales: ${bills.length}`, leftMargin, summaryY, { width: usableWidth * 0.3 });
    doc.text(`Total Amount: ${formatCurrency(totalAmount)}`, leftMargin + usableWidth * 0.33, summaryY, { width: usableWidth * 0.34 });
    doc.text(`With Proforma: ${withProforma} of ${bills.length}`, leftMargin + usableWidth * 0.7, summaryY, { width: usableWidth * 0.3 });
    doc.moveDown();
    doc.moveTo(leftMargin, doc.y).lineTo(leftMargin + usableWidth, doc.y).strokeColor('#cccccc').stroke();
    doc.moveDown();

    // Table dimensions — landscape columns for readability
    const colWidths = [
      22,      // #
      70,      // Date
      158,     // Customer
      110,     // NIC
      122,     // Chassis No
      116,     // Motor No
      60,      // Model
      65,      // Amount
    ];
    const totalColWidth = colWidths.reduce((a, b) => a + b);
    const tableStartX = leftMargin + Math.floor((usableWidth - totalColWidth) / 2);
    const rowHeight = 20;
    const headerHeight = 22;
    const headerFontSize = 9;
    const bodyFontSize = 9;
    const amountFontSize = 10;

    const headers = ['#', 'Date', 'Customer', 'NIC', 'Chassis No', 'Motor No', 'Model', 'Unit Price'];

    // Table header
    const tableTop = doc.y;
    y = tableTop;

    doc.font('Helvetica-Bold').fontSize(headerFontSize);
    headers.forEach((h, i) => {
      const x = tableStartX + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
      doc.fillColor('#444444').rect(x, y, colWidths[i], headerHeight).fill();
      doc.fillColor('#ffffff').text(h, x + 5, y + 6, {
        width: colWidths[i] - 10,
        align: i === colWidths.length - 1 ? 'right' : 'left',
      });
    });

    // Table rows — dynamic row height to fit wrapped text
    y = tableTop + headerHeight;
    doc.fillColor('#333333');

    for (let i = 0; i < bills.length; i++) {
      const bill = bills[i];
      const row = [
        String(i + 1),
        formatDate(bill.billDate),
        bill.customerName || '',
        bill.customerNIC || '',
        bill.chassisNumber || '',
        bill.motorNumber || '',
        bill.bikeModel || '',
        formatCurrency(bill.proforma?.unitPrice || bill.proforma?.amountToBeLeased || bill.totalAmount),
      ];

      // Measure every cell height for this row
      let rowH = rowHeight;
      row.forEach((val, j) => {
        const fs = j === colWidths.length - 1 ? amountFontSize : bodyFontSize;
        const fn = j === colWidths.length - 1 ? 'Helvetica-Bold' : 'Helvetica';
        const h = doc.font(fn).fontSize(fs).heightOfString(val, {
          width: colWidths[j] - 10,
        });
        const cellH = h + 10;
        if (cellH > rowH) rowH = cellH;
      });

      // Check page break before drawing
      if (y + rowH > pageHeight - 100) {
        doc.addPage();
        y = 50;
      }

      // Background
      if (i % 2 === 0) {
        doc.fillColor('#f9fafb').rect(tableStartX, y, totalColWidth, rowH).fill();
        doc.fillColor('#333333');
      }

      // Cells
      row.forEach((val, j) => {
        const x = tableStartX + colWidths.slice(0, j).reduce((a, b) => a + b, 0);
        const fs = j === colWidths.length - 1 ? amountFontSize : bodyFontSize;
        const fn = j === colWidths.length - 1 ? 'Helvetica-Bold' : 'Helvetica';
        doc.font(fn).fontSize(fs).fillColor('#333333')
          .text(val, x + 5, y + 5, {
            width: colWidths[j] - 10,
            align: j === colWidths.length - 1 ? 'right' : 'left',
          });
      });

      y += rowH;
    }

    // Total row
    doc.fillColor('#e5e7eb').rect(tableStartX, y, totalColWidth, headerHeight).fill();
    doc.fillColor('#333333').font('Helvetica-Bold').fontSize(bodyFontSize)
      .text(`Total (${bills.length} bills)`, tableStartX + 5, y + 6, { width: totalColWidth - 82 })
      .text(formatCurrency(totalAmount), tableStartX + totalColWidth - 73, y + 6, { width: 68, align: 'right' });

    // Footer
    doc.fontSize(7).fillColor('#999999').font('Helvetica')
      .text(
        `Software solution by UHADEV. Generated ${formatColomboDateShort(new Date())} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' }).format(new Date())}`,
        leftMargin, pageHeight - doc.page.margins.bottom - 20, { align: 'center', width: usableWidth }
      );

    doc.end();
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});


/** Read the report's filters, whichever renderer asked for them. */
const parseSalesReportParams = (query: Record<string, unknown>): SalesReportParams => {
  const params: SalesReportParams = {};
  if (typeof query.fromDate === 'string' && query.fromDate) params.fromDate = query.fromDate;
  if (typeof query.toDate === 'string' && query.toDate) params.toDate = query.toDate;
  if (query.billType === 'cash' || query.billType === 'leasing') params.billType = query.billType;
  return params;
};

/**
 * One query behind every rendering of this report, so the preview, the CSV and
 * the PDF cannot disagree about which bills belong to it.
 *
 * .lean() must not be used: encryption-plugin.ts decrypts customerAddress in a
 * post('find') hook through doc.get()/doc.set(), and lean results are plain
 * objects with neither method.
 */
const loadSalesReportBills = async (req: AuthRequest, params: SalesReportParams) => {
  const user = await req.app.locals.models?.User.findById(req.user?.id);
  const query = buildSalesReportQuery(params, {
    isAdmin: user?.role === 'admin',
    userId: req.user?.id,
  });
  return Bill.find(query).sort({ billDate: 1 }).select(SALES_REPORT_SELECT);
};

const buildSalesReportContext = async (req: AuthRequest) => {
  const params = parseSalesReportParams(req.query as Record<string, unknown>);
  const bills = await loadSalesReportBills(req, params);
  const rows = buildSalesReportRows(bills);
  return { params, rows, summary: summariseSalesReport(rows) };
};

/**
 * GET /api/reports/sales-report
 *
 * The report itself: rows in the sheet's column order plus the totals shown
 * above the table. The browser renders exactly this, so the preview and the
 * downloads describe the same data without the client recomputing anything.
 */
router.get('/sales-report', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { params, rows, summary } = await buildSalesReportContext(req);
    res.status(200).json({
      columns: [...SALES_REPORT_COLUMNS],
      rows,
      summary,
      period: describeSalesReportPeriod(params),
      filters: {
        fromDate: params.fromDate || null,
        toDate: params.toDate || null,
        billType: params.billType || null,
      },
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

/** The CSV cell value for one row. Identifiers are forced to Excel text (see csv.ts). */
const toSalesReportCsvRow = (row: SalesReportRow): string[] => [
  row.date,
  row.customerName,
  row.address,
  row.model,
  asExcelText(row.chassisNumber),
  asExcelText(row.motorNumber),
  row.saleType,
  row.leasingPartner,
  row.companyIncentive,
  row.leasingIncentive,
];

/**
 * GET /api/reports/sales-report/csv  (GET /api/reports/sales-export is the
 * original path, kept so an already-open browser tab keeps working).
 *
 * The accountant's copy: data only, no title block and no totals row, because
 * rows a spreadsheet will sort should not carry numbers bolted onto the bottom.
 * The rows themselves are already prepared by buildSalesReportContext, so the
 * response is written straight to the socket instead of being assembled into
 * one big string first. The BOM and CRLF are what Excel needs to read the file
 * as typed values rather than as ANSI text.
 */
const sendSalesReportCsv = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { rows } = await buildSalesReportContext(req);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sales-report-${formatColomboIsoDate(new Date())}.csv"`
    );

    res.write(CSV_BOM);
    res.write(toCsvRow([...SALES_REPORT_COLUMNS]) + CSV_EOL);

    for (const row of rows) {
      res.write(toCsvRow(toSalesReportCsvRow(row)) + CSV_EOL);
    }

    res.end();
  } catch (error) {
    // Headers may already be on the wire once streaming has started, so the only
    // safe thing left is to close the response.
    if (!res.headersSent) {
      res.status(500).json({ error: (error as Error).message });
    } else {
      res.end();
    }
  }
};

router.get('/sales-report/csv', authenticate, sendSalesReportCsv);
router.get('/sales-export', authenticate, sendSalesReportCsv);

/** Column widths of the printed table; they sum to the usable landscape width. */
const SALES_REPORT_COL_WIDTHS = [54, 108, 110, 60, 86, 86, 66, 66, 62, 63];
const SALES_REPORT_TABLE_LEFT = 40;
const SALES_REPORT_TABLE_WIDTH = SALES_REPORT_COL_WIDTHS.reduce((a, b) => a + b, 0);
const SALES_REPORT_HEADER_ROW = 26;
const LOGO_WIDTH = 58;

/** Bottom of the printable body, clear of the attribution band the footer uses. */
const salesReportContentBottom = (doc: PDFKit.PDFDocument): number => doc.page.height - 58;

const drawSalesReportTitle = (
  doc: PDFKit.PDFDocument,
  dealerName: string,
  params: SalesReportParams,
  summary: SalesReportSummary,
  compact: boolean,
  titleLeft: number
): number => {
  let y = 40;

  doc.fillColor('#444444').font('Helvetica-Bold').fontSize(compact ? 11 : 16)
    .text('Sales Report', titleLeft, y, { lineBreak: false });
  y += compact ? 13 : 20;

  doc.fillColor('#666666').font('Helvetica').fontSize(compact ? 7 : 9)
    .text(dealerName, titleLeft, y, { lineBreak: false });
  y += compact ? 11 : 13;

  // The header carries the filters the report was run with: the convention in
  // every packaged reporting tool, and the only way a printout opened weeks
  // later still says what it covers.
  const filters = [
    `Period: ${describeSalesReportPeriod(params)}`,
    params.billType ? `Type: ${params.billType.toUpperCase()}` : '',
  ].filter(Boolean).join('   |   ');

  if (compact) {
    doc.fillColor('#888888').fontSize(7).text(filters, titleLeft, y, { lineBreak: false });
    y += 11;
  } else {
    doc.fillColor('#666666').fontSize(9).text(filters, titleLeft, y, { lineBreak: false });
    y += 13;
    doc.fillColor('#888888').fontSize(8)
      .text(
        `${summary.rows} bills   |   Cash ${summary.cash}   |   Leasing ${summary.leasing}   |   ${formatCurrency(summary.value)}`,
        titleLeft, y, { lineBreak: false }
      );
    y += 15;
  }

  doc.strokeColor('#cccccc').lineWidth(1)
    .moveTo(SALES_REPORT_TABLE_LEFT, y).lineTo(SALES_REPORT_TABLE_LEFT + SALES_REPORT_TABLE_WIDTH, y).stroke();

  return y + 8;
};

const drawSalesReportColumnHeader = (doc: PDFKit.PDFDocument, y: number): number => {
  doc.fillColor('#444444')
    .rect(SALES_REPORT_TABLE_LEFT, y, SALES_REPORT_TABLE_WIDTH, SALES_REPORT_HEADER_ROW)
    .fill();

  let x = SALES_REPORT_TABLE_LEFT;
  SALES_REPORT_COLUMNS.forEach((label, i) => {
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5)
      .text(label, x + 4, y + 5, {
        width: SALES_REPORT_COL_WIDTHS[i] - 8,
        height: SALES_REPORT_HEADER_ROW - 8,
      });
    x += SALES_REPORT_COL_WIDTHS[i];
  });

  return y + SALES_REPORT_HEADER_ROW;
};

/** GET /api/reports/sales-report/pdf - the same rows, laid out for paper. */
router.get('/sales-report/pdf', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { params, rows, summary } = await buildSalesReportContext(req);

    let branding = await Branding.findOne({ userId: req.user?.id || null });
    if (!branding) branding = await Branding.findOne({ userId: null });
    const dealerName = branding?.dealerName || 'TMR TRADING LANKA (Pvt) Ltd';
    const logoBuffer = await loadLogoBuffer(branding?.logoUrl);

    const doc = new PDFDocument({
      margin: 40,
      size: 'A4',
      layout: 'landscape',
      // Buffered so the footer pass can stamp every page once the body is done.
      bufferPages: true,
      pdfVersion: PDF_VERSION,
    });

    applyDocumentMetadata(doc, {
      kind: 'Sales Report',
      subject: `Sales report, ${describeSalesReportPeriod(params)}`,
      issuer: dealerName,
      keywords: [dealerName, 'sales report'],
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sales-report-${formatColomboIsoDate(new Date())}.pdf"`
    );
    doc.pipe(res);

    const contentBottom = salesReportContentBottom(doc);

    const drawPageHead = (compact: boolean): number => {
      let titleLeft = SALES_REPORT_TABLE_LEFT;
      if (logoBuffer && !compact) {
        try {
          doc.image(logoBuffer, SALES_REPORT_TABLE_LEFT, 36, { width: LOGO_WIDTH });
          titleLeft = SALES_REPORT_TABLE_LEFT + LOGO_WIDTH + 12;
        } catch {
          // A logo that will not decode must not cost him the report.
          titleLeft = SALES_REPORT_TABLE_LEFT;
        }
      }
      const y = drawSalesReportTitle(doc, dealerName, params, summary, compact, titleLeft);
      return drawSalesReportColumnHeader(doc, y);
    };

    let y = drawPageHead(false);

    rows.forEach((row, index) => {
      const cells = toSalesReportValues(row);
      let rowHeight = 20;
      cells.forEach((value, i) => {
        const height = doc.font('Helvetica').fontSize(8)
          .heightOfString(value, { width: SALES_REPORT_COL_WIDTHS[i] - 8 });
        rowHeight = Math.max(rowHeight, height + 8);
      });

      // A long address wraps and can outgrow the page, so decide before drawing.
      if (y + rowHeight > contentBottom) {
        doc.addPage();
        y = drawPageHead(true);
      }

      if (index % 2 === 0) {
        doc.fillColor('#f9fafb')
          .rect(SALES_REPORT_TABLE_LEFT, y, SALES_REPORT_TABLE_WIDTH, rowHeight)
          .fill();
      }

      let x = SALES_REPORT_TABLE_LEFT;
      cells.forEach((value, i) => {
        doc.font('Helvetica').fontSize(8).fillColor('#333333')
          .text(value, x + 4, y + 4, { width: SALES_REPORT_COL_WIDTHS[i] - 8 });
        x += SALES_REPORT_COL_WIDTHS[i];
      });

      y += rowHeight;
    });

    // Totals line. The sheet has no amount column, so this is the only place the
    // money total appears - it belongs on the printed report, not in the data.
    if (y + 24 > contentBottom) {
      doc.addPage();
      y = drawPageHead(true);
    }
    doc.fillColor('#e5e7eb')
      .rect(SALES_REPORT_TABLE_LEFT, y, SALES_REPORT_TABLE_WIDTH, 24)
      .fill();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#333333')
      .text(`Total (${summary.rows} bills)`, SALES_REPORT_TABLE_LEFT + 4, y + 7, { lineBreak: false });
    const total = formatCurrency(summary.value);
    doc.font('Helvetica-Bold').fontSize(9)
      .text(
        total,
        SALES_REPORT_TABLE_LEFT + SALES_REPORT_TABLE_WIDTH - doc.widthOfString(total) - 6,
        y + 6,
        { lineBreak: false }
      );

    // Footer on every page: attribution first, then the page numbers on top of it.
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      renderDocumentAttribution(doc, { left: SALES_REPORT_TABLE_LEFT, width: SALES_REPORT_TABLE_WIDTH });
    }
    stampPageNumbers(doc, { left: SALES_REPORT_TABLE_LEFT, width: SALES_REPORT_TABLE_WIDTH });

    doc.end();
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({ error: (error as Error).message });
    } else {
      res.end();
    }
  }
});

export default router;
