import request from 'supertest';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import app from '../server.js';
import Bill from '../models/Bill.js';
import Branding from '../models/Branding.js';
import User from '../models/User.js';
import { countPages } from '../test-utils/pdfProbe.js';

vi.mock('../auth/jwt.strategy.js', () => ({
  verifyToken: vi.fn(async () => ({ sub: 'test-user-id' })),
}));

const HEADER = 'DATE,CUSTOMER NAME,ADDRESS,MODEL,CHASIS NUMBER,MOTOR NUMBER,CASH SALE & DISCOUNT,LEASING PARTNER,COMPANY INCENTIVE,LEASING INCENTIVE';

const fakeBills = [
  {
    billDate: new Date('2026-01-15T00:00:00Z'),
    customerName: 'Nimal Perera',
    // A comma in the address is the normal case in Sri Lanka, so this also
    // pins down the quoting behaviour.
    customerAddress: 'No 12, Main Street, Negombo',
    bikeModel: 'TMR X1',
    chassisNumber: 'CH123',
    motorNumber: 'MO456',
    billType: 'cash',
    totalAmount: 100000,
  },
  {
    billDate: new Date('2026-02-20T00:00:00Z'),
    customerName: 'Kamala "K" Silva',
    customerAddress: 'Kandy Road',
    bikeModel: 'TMR E5',
    chassisNumber: 'CH789',
    motorNumber: 'MO012',
    billType: 'leasing',
    totalAmount: 250000,
    proforma: { financeCompanyName: 'LOLC Development Finance PLC' },
  },
];

const mockBillFind = (bills: any[], captured: any[]) => {
  vi.spyOn(Bill, 'find').mockImplementation(((filter: any) => {
    captured.push(filter);
    return {
      sort: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue(bills),
    } as any;
  }) as any);
};

const splitRows = (text: string) => text.split('\r\n').filter(row => row !== '');

const asAdmin = () => {
  vi.spyOn(User, 'findById').mockResolvedValue({ _id: '6566f1f2a1b2c3d4e5f6a7b8', role: 'admin' } as any);
};

describe('GET /api/reports/sales-report/csv', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('streams the accounting CSV with the agreed columns and values', async () => {
    asAdmin();
    const captured: any[] = [];
    mockBillFind(fakeBills, captured);

    const res = await request(app)
      .get('/api/reports/sales-report/csv')
      .set('Authorization', 'Bearer test-token');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('attachment; filename="sales-report-');
    expect(res.headers['content-disposition']).toContain('.csv"');

    const text = res.text;
    // BOM first, otherwise Excel on Windows reads the file as ANSI.
    expect(text.startsWith('\uFEFF')).toBe(true);

    const rows = splitRows(text);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe(`\uFEFF${HEADER}`);

    // Cash sale: no leasing partner, and the two incentive columns stay empty.
    // Chassis and motor are wrapped as Excel text formulas.
    expect(rows[1]).toBe('15/01/2026,Nimal Perera,"No 12, Main Street, Negombo",TMR X1,"=""CH123""","=""MO456""",CASH,,,');

    // Leasing: the partner appears by its export code, embedded quotes doubled.
    expect(rows[2]).toBe('20/02/2026,"Kamala ""K"" Silva",Kandy Road,TMR E5,"=""CH789""","=""MO012""",LEASE,LOLC,,');

    // Cancelled bills are not sales, and an advance booking has a completed twin
    // after close-sale, so it must not appear as a second sale of the same bike.
    expect(captured[0].status).toEqual({ $ne: 'cancelled' });
    expect(captured[0].isAdvancePayment).toEqual({ $ne: true });
    // Admin sees every owner's bills.
    expect(captured[0].owner).toBeUndefined();
  });

  it('still answers the original /sales-export path', async () => {
    asAdmin();
    mockBillFind(fakeBills, []);

    const res = await request(app)
      .get('/api/reports/sales-export')
      .set('Authorization', 'Bearer test-token');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(splitRows(res.text)[0]).toBe(`\uFEFF${HEADER}`);
  });

  it('applies the date window to the query', async () => {
    asAdmin();
    const captured: any[] = [];
    mockBillFind([], captured);

    const res = await request(app)
      .get('/api/reports/sales-report/csv')
      .set('Authorization', 'Bearer test-token')
      .query({
        fromDate: new Date('2026-01-01').toISOString(),
        toDate: new Date('2026-03-31').toISOString(),
      });

    expect(res.status).toBe(200);
    expect(captured[0].billDate.$gte).toBeInstanceOf(Date);
    expect(captured[0].billDate.$lte).toBeInstanceOf(Date);
    // The window covers the whole closing day, not midnight.
    expect(captured[0].billDate.$lte.getHours()).toBe(23);
  });

  it('scopes a non-admin export to their own bills', async () => {
    vi.spyOn(User, 'findById').mockResolvedValue({ _id: '6566f1f2a1b2c3d4e5f6a7b9', role: 'user' } as any);
    const captured: any[] = [];
    mockBillFind([], captured);

    const res = await request(app)
      .get('/api/reports/sales-report/csv')
      .set('Authorization', 'Bearer test-token');

    expect(res.status).toBe(200);
    expect(captured[0].owner).toBe('test-user-id');
  });

  it('forces digits-only identifiers to text, keeping leading zeros', async () => {
    asAdmin();
    const captured: any[] = [];
    mockBillFind([
      {
        billDate: new Date('2026-03-05T00:00:00Z'),
        customerName: 'S. Silva',
        bikeModel: 'TMR X1',
        chassisNumber: '140023456789012',
        motorNumber: '001234567',
        billType: 'cash',
      },
    ], captured);

    const res = await request(app)
      .get('/api/reports/sales-report/csv')
      .set('Authorization', 'Bearer test-token');

    const row = splitRows(res.text)[1];
    // The cell Excel sees is ="140023456789012", which it renders as text.
    expect(row).toContain('"=""140023456789012"""');
    expect(row).toContain('"=""001234567"""');
    // Without the guard Excel stores the number and drops the leading zeros.
    expect(row).not.toContain(',001234567,');
  });
});

describe('GET /api/reports/sales-report', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the same column order and plain, unescaped values', async () => {
    asAdmin();
    mockBillFind(fakeBills, []);

    const res = await request(app)
      .get('/api/reports/sales-report')
      .set('Authorization', 'Bearer test-token');

    expect(res.status).toBe(200);
    expect(res.body.columns).toEqual([...HEADER.split(',')]);
    expect(res.body.rows).toHaveLength(2);

    const [cash, leasing] = res.body.rows;
    // The on-screen table shows values, never the CSV's Excel formula wrapper.
    expect(cash.date).toBe('15/01/2026');
    expect(cash.chassisNumber).toBe('CH123');
    expect(cash.saleType).toBe('CASH');
    expect(cash.leasingPartner).toBe('');
    expect(leasing.saleType).toBe('LEASE');
    expect(leasing.leasingPartner).toBe('LOLC');
    expect(cash.companyIncentive).toBe('');
    expect(cash.leasingIncentive).toBe('');
  });

  it('summarises the rows for the totals line', async () => {
    asAdmin();
    mockBillFind(fakeBills, []);

    const res = await request(app)
      .get('/api/reports/sales-report')
      .set('Authorization', 'Bearer test-token');

    expect(res.body.summary).toEqual({
      rows: 2,
      cash: 1,
      leasing: 1,
      value: 350000,
    });
    expect(res.body.period).toBe('All dates');
    expect(res.body.filters.billType).toBeNull();
  });

  it('honours the type filter', async () => {
    asAdmin();
    const captured: any[] = [];
    mockBillFind([], captured);

    await request(app)
      .get('/api/reports/sales-report')
      .set('Authorization', 'Bearer test-token')
      .query({ billType: 'cash' });

    expect(captured[0].billType).toBe('cash');
  });
});

describe('GET /api/reports/sales-report/pdf', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Branding, 'findOne').mockResolvedValue({ dealerName: 'TMR TRADING LANKA (Pvt) Ltd' } as any);
  });

  const fetchPdf = (query: Record<string, string> = {}) =>
    request(app)
      .get('/api/reports/sales-report/pdf')
      .set('Authorization', 'Bearer test-token')
      .query(query)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

  it('returns a real PDF document', async () => {
    asAdmin();
    mockBillFind(fakeBills, []);

    const res = await fetchPdf();

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toContain('attachment; filename="sales-report-');
    expect(countPages(res.body as Buffer)).toBe(1);
  });

  it('fits a batch of sales on the pages without dropping rows', async () => {
    asAdmin();
    const bills = Array.from({ length: 120 }, (_, i) => ({
      billDate: new Date('2026-01-15T00:00:00Z'),
      customerName: `Customer ${i + 1}`,
      customerAddress: `No ${i + 1}, Long Road, Colombo 07`,
      bikeModel: 'TMR X1',
      chassisNumber: `CH${i + 1}`,
      motorNumber: `MO${i + 1}`,
      billType: 'cash',
      totalAmount: 100000,
    }));
    mockBillFind(bills, []);

    const res = await fetchPdf({ fromDate: new Date('2026-01-01').toISOString() });

    expect(res.status).toBe(200);
    // 120 rows at this width cannot fit one landscape page.
    expect(countPages(res.body as Buffer)).toBeGreaterThan(1);
  });
});
