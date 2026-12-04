import { formatColomboDate } from '../utils/dateFormat.js';
import { shortFinanceCompanyName } from '../utils/financeCompanyShortName.js';

/**
 * One definition of the sales report, three renderings.
 *
 * The report page's preview table, the CSV the accountant opens in Excel and the
 * PDF someone prints all come from buildSalesReportRows(). That is deliberate:
 * as soon as two of them assemble their own columns they drift, and the preview
 * starts promising something the file does not contain.
 *
 * Rows hold plain values. Wrapping identifiers as Excel text (`="..."`) is a
 * property of the CSV representation, so it happens in the CSV renderer only -
 * a PDF or an on-screen table must never show the formula to a human.
 */

export const SALES_REPORT_COLUMNS = [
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
] as const;

export type SaleType = 'CASH' | 'LEASE';

export interface SalesReportRow {
  date: string;
  customerName: string;
  address: string;
  model: string;
  chassisNumber: string;
  motorNumber: string;
  saleType: SaleType;
  leasingPartner: string;
  /** Not in the sheet's columns: no incentive data is captured anywhere yet. */
  companyIncentive: string;
  leasingIncentive: string;
  /** Drives the totals. The sheet has no amount column, so this is never printed. */
  amount: number;
}

export interface SalesReportParams {
  fromDate?: string;
  toDate?: string;
  billType?: 'cash' | 'leasing';
}

/** The bill projection the report needs, plain so tests can construct it. */
export type SalesReportBill = {
  billDate?: Date | string | null;
  customerName?: string;
  customerAddress?: string;
  bikeModel?: string;
  chassisNumber?: string;
  motorNumber?: string;
  billType?: string;
  totalAmount?: number;
  proforma?: { financeCompanyName?: string | null };
};

export interface SalesReportSummary {
  rows: number;
  cash: number;
  leasing: number;
  value: number;
}

/**
 * Every rule about which bills belong in the sales report lives here, so the
 * preview, the CSV and the PDF cannot disagree about it.
 *
 * - Cancelled bills are not sales.
 * - An advance booking is not a sale either: closing a sale creates a completed
 *   bill for the same vehicle (billRoutes.ts:650) and marks the advance bill
 *   'converted', so keeping both would count one bike twice.
 */
export const buildSalesReportQuery = (
  params: SalesReportParams,
  options: { isAdmin: boolean; userId?: string }
): Record<string, unknown> => {
  const query: Record<string, unknown> = {
    status: { $ne: 'cancelled' },
    isAdvancePayment: { $ne: true },
  };

  if (params.billType === 'cash' || params.billType === 'leasing') {
    query.billType = params.billType;
  }

  if (params.fromDate || params.toDate) {
    const range: Record<string, Date> = {};
    if (params.fromDate) range.$gte = new Date(params.fromDate);
    if (params.toDate) {
      const end = new Date(params.toDate);
      end.setHours(23, 59, 59, 999);
      range.$lte = end;
    }
    query.billDate = range;
  }

  if (!options.isAdmin && options.userId) {
    query.owner = options.userId;
  }

  return query;
};

/** Fields to project. customerAddress is encrypted at rest. */
export const SALES_REPORT_SELECT =
  'billDate customerName customerAddress bikeModel chassisNumber motorNumber billType totalAmount proforma.financeCompanyName';

export const buildSalesReportRows = (bills: SalesReportBill[]): SalesReportRow[] =>
  bills.map((bill) => ({
    date: formatColomboDate(bill.billDate),
    customerName: bill.customerName || '',
    address: bill.customerAddress || '',
    model: bill.bikeModel || '',
    chassisNumber: bill.chassisNumber || '',
    motorNumber: bill.motorNumber || '',
    saleType: bill.billType === 'cash' ? 'CASH' : 'LEASE',
    leasingPartner: shortFinanceCompanyName(bill.proforma?.financeCompanyName),
    companyIncentive: '',
    leasingIncentive: '',
    amount: bill.totalAmount || 0,
  }));

export const summariseSalesReport = (rows: SalesReportRow[]): SalesReportSummary => ({
  rows: rows.length,
  cash: rows.filter((row) => row.saleType === 'CASH').length,
  leasing: rows.filter((row) => row.saleType === 'LEASE').length,
  value: rows.reduce((sum, row) => sum + (row.amount || 0), 0),
});

/** The row as it appears in the CSV and on the PDF, in the sheet's column order. */
export const toSalesReportValues = (row: SalesReportRow): string[] => [
  row.date,
  row.customerName,
  row.address,
  row.model,
  row.chassisNumber,
  row.motorNumber,
  row.saleType,
  row.leasingPartner,
  row.companyIncentive,
  row.leasingIncentive,
];

/** "01/11/2026 to 30/11/2026", or "All dates". This is what the PDF header prints. */
export const describeSalesReportPeriod = (params: SalesReportParams): string => {
  const from = params.fromDate ? formatColomboDate(params.fromDate) : '';
  const to = params.toDate ? formatColomboDate(params.toDate) : '';
  if (!from && !to) return 'All dates';
  return `${from || 'start'} to ${to || 'today'}`;
};
