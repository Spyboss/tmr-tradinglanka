import request from 'supertest';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import app from '../server.js';
import Bill from '../models/Bill.js';
import User from '../models/User.js';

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
  },
  {
    billDate: new Date('2026-02-20T00:00:00Z'),
    customerName: 'Kamala "K" Silva',
    customerAddress: 'Kandy Road',
    bikeModel: 'TMR E5',
    chassisNumber: 'CH789',
    motorNumber: 'MO012',
    billType: 'leasing',
    proforma: { financeCompanyName: 'LOLC Finance' },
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

describe('GET /api/reports/sales-export', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('streams the accounting CSV with the agreed columns and values', async () => {
    vi.spyOn(User, 'findById').mockResolvedValue({ _id: '6566f1f2a1b2c3d4e5f6a7b8', role: 'admin' } as any);

    const captured: any[] = [];
    mockBillFind(fakeBills, captured);

    const res = await request(app)
      .get('/api/reports/sales-export')
      .set('Authorization', 'Bearer test-token');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('attachment; filename="sales-export-');
    expect(res.headers['content-disposition']).toContain('.csv"');

    const text = res.text;
    // BOM first, otherwise Excel on Windows reads the file as ANSI.
    expect(text.startsWith('\uFEFF')).toBe(true);

    const rows = splitRows(text);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toBe(`\uFEFF${HEADER}`);

    // Cash sale: no leasing partner, and the two incentive columns stay empty.
    expect(rows[1]).toBe('2026-01-15,Nimal Perera,"No 12, Main Street, Negombo",TMR X1,CH123,MO456,CASH,,,');

    // Leasing: partner name present, embedded quotes doubled.
    expect(rows[2]).toBe('2026-02-20,"Kamala ""K"" Silva",Kandy Road,TMR E5,CH789,MO012,LEASE,LOLC Finance,,');

    // Cancelled bills are not sales.
    expect(captured[0].status).toEqual({ $ne: 'cancelled' });
    // An advance booking has a completed twin after close-sale, so it must not
    // appear as a second sale of the same bike.
    expect(captured[0].isAdvancePayment).toEqual({ $ne: true });
    // Admin sees every owner's bills.
    expect(captured[0].owner).toBeUndefined();
  });

  it('applies the date window to the query', async () => {
    vi.spyOn(User, 'findById').mockResolvedValue({ _id: '6566f1f2a1b2c3d4e5f6a7b8', role: 'admin' } as any);

    const captured: any[] = [];
    mockBillFind([], captured);

    const fromDate = new Date('2026-01-01').toISOString();
    const toDate = new Date('2026-03-31').toISOString();

    const res = await request(app)
      .get('/api/reports/sales-export')
      .set('Authorization', 'Bearer test-token')
      .query({ fromDate, toDate });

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
      .get('/api/reports/sales-export')
      .set('Authorization', 'Bearer test-token');

    expect(res.status).toBe(200);
    expect(captured[0].owner).toBe('test-user-id');
  });
});
