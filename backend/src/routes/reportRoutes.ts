import { Router, Response } from 'express';
import PDFDocument from 'pdfkit';
import { authenticate, AuthRequest } from '../auth/auth.middleware.js';
import Bill from '../models/Bill.js';
import Branding from '../models/Branding.js';
import https from 'https';
import http from 'http';
import { formatColomboDate, formatColomboDateShort, formatColomboIsoDate } from '../utils/dateFormat.js';
import { CSV_BOM, CSV_EOL, asExcelText, toCsvRow } from '../utils/csv.js';
import { shortFinanceCompanyName } from '../utils/financeCompanyShortName.js';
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

/**
 * Column order for the spreadsheet export. The owner's accounts sheet is built
 * from these headers in exactly this sequence, so order and spelling matter
 * ("CHASIS", "CASH SALE & DISCOUNT") and must not be tidied up.
 */
const SALES_EXPORT_COLUMNS = [
  'DATE',
  'CUSTOMER NAME',
  'ADDRESS',
  'MODEL',
  'CHASIS NUMBER',
  'MOTOR NUMBER',
  'CASH SALE & DISCOUNT',
  'LEASING PARTNER',
  'COMPANY INCENTIVE',
  'LEASING INCENTIVE',
];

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

/**
 * GET /api/reports/sales-export
 *
 * Flat CSV of every bill for the owner's accounting spreadsheet: the whole
 * history, or a date window, in the column order SALES_EXPORT_COLUMNS defines.
 * Cancelled bills are excluded because they are not sales.
 *
 * Two deliberate choices:
 *  - No .lean(). encryption-plugin.ts decrypts customerAddress in a post('find')
 *    hook through doc.get()/doc.set(), and lean results are plain objects with
 *    neither method.
 *  - Rows are streamed rather than buffered, so a full-history export does not
 *    have to fit in memory before the first byte reaches the client.
 */
router.get('/sales-export', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';

    const { fromDate, toDate } = req.query as Record<string, string>;

    const query: any = {
      // Cancelled bills are not sales.
      status: { $ne: 'cancelled' },
      // An advance booking is not a sale either: closing a sale creates a
      // completed bill for the same vehicle (billRoutes.ts:650) and marks the
      // advance bill 'converted', so keeping both would count one bike twice.
      isAdvancePayment: { $ne: true },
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

    const bills = await Bill.find(query)
      .sort({ billDate: 1 })
      .select('billDate customerName customerAddress bikeModel chassisNumber motorNumber billType proforma.financeCompanyName');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sales-export-${formatColomboIsoDate(new Date())}.csv"`
    );

    res.write(CSV_BOM);
    res.write(toCsvRow(SALES_EXPORT_COLUMNS) + CSV_EOL);

    for (const bill of bills) {
      res.write(toCsvRow([
        // Day-first date: this is the order the accounts sheet uses, and Excel
        // 2010 on a day-first regional setting parses it as a real date.
        formatColomboDate(bill.billDate),
        bill.customerName || '',
        bill.customerAddress || '',
        bill.bikeModel || '',
        // Identifiers are forced to text. Excel otherwise reads a digits-only
        // chassis or motor number as a number and shows it as 1.40023E+14.
        asExcelText(bill.chassisNumber),
        asExcelText(bill.motorNumber),
        bill.billType === 'cash' ? 'CASH' : 'LEASE',
        shortFinanceCompanyName(bill.proforma?.financeCompanyName),
        '', // COMPANY INCENTIVE: not captured in the database, left for the spreadsheet
        '', // LEASING INCENTIVE: not captured in the database, left for the spreadsheet
      ]) + CSV_EOL);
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
});

export default router;
