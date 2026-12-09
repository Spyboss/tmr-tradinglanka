import request from 'supertest'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import app from '../server.js'
import Bill from '../models/Bill.js'
import User from '../models/User.js'

vi.mock('../auth/jwt.strategy.js', () => ({
  verifyToken: vi.fn(async () => ({ sub: 'test-user-id' }))
}))

const HEADER =
  'BILL #,CUSTOMER NAME,PHONE,MODEL,TYPE,AMOUNT,STATUS,INVENTORY,DATE'

const fakeBills = [
  {
    _id: '6566f1f2a1b2c3d4e5f6a7c1',
    billNumber: 'BILL-001',
    customerName: 'Nimal, Perera',
    customerPhone: '0771234567',
    bikeModel: 'TMR X1',
    billType: 'cash',
    totalAmount: 350000,
    status: 'completed',
    inventoryItemId: 'inv-1',
    billDate: new Date('2026-01-15T00:00:00Z'),
  },
  {
    _id: '6566f1f2a1b2c3d4e5f6a7c2',
    customerName: 'Kamala Silva',
    customerPhone: '0779876543',
    bikeModel: 'TMR E5',
    billType: 'leasing',
    totalAmount: 0,
    status: 'pending',
    isAdvancePayment: true,
    createdAt: new Date('2026-02-20T00:00:00Z'),
  },
]

const mockBillsFind = (bills: any[], captured: any[]) => {
  vi.spyOn(Bill, 'find').mockImplementation(((filter: any) => {
    captured.push(filter)
    return { sort: vi.fn().mockResolvedValue(bills) } as any
  }) as any)
}

const asAdmin = () => {
  vi.spyOn(User, 'findById').mockResolvedValue({ _id: '6566f1f2a1b2c3d4e5f6a7b8', role: 'admin' } as any)
}

const rowsOf = (text: string): string[] => text.split('\r\n').filter(row => row !== '')

describe('GET /api/bills/export', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('streams the list as CSV with the table columns and its values', async () => {
    asAdmin()
    const captured: any[] = []
    mockBillsFind(fakeBills, captured)

    const res = await request(app)
      .get('/api/bills/export')
      .set('Authorization', 'Bearer test-token')

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/text\/csv/)
    expect(res.headers['content-disposition']).toContain('attachment; filename="bills-')
    expect(res.headers['content-disposition']).toContain('.csv"')

    const text = res.text
    // BOM first, otherwise Excel on Windows reads the file as ANSI.
    expect(text.startsWith('\uFEFF')).toBe(true)

    const rows = rowsOf(text)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toBe(`\uFEFF${HEADER}`)

    // The address carries a comma, so this also pins down the quoting.
    // Amount stays a plain number a spreadsheet can sum.
    expect(rows[1]).toBe(
      'BILL-001,"Nimal, Perera",0771234567,TMR X1,Cash,350000,Completed,From Inventory,15/01/2026'
    )
    // An advance payment is labelled as one, falls back to createdAt for the
    // date, and is reported as Manual Entry when nothing is linked. Without a
    // bill number the id stands in for it, shortened like the table does.
    expect(rows[2]).toBe(
      '6566f1f2,Kamala Silva,0779876543,TMR E5,Advance Payment,0,Pending,Manual Entry,20/02/2026'
    )
  })

  it('takes the list filters, without pagination', async () => {
    asAdmin()
    const captured: any[] = []
    mockBillsFind([], captured)

    const res = await request(app)
      .get('/api/bills/export')
      .set('Authorization', 'Bearer test-token')
      .query({
        status: 'cancelled',
        billType: 'cash',
        startDate: new Date('2026-01-01').toISOString(),
        endDate: new Date('2026-03-31').toISOString(),
        minAmount: 500,
        maxAmount: 5000,
        search: 'Alice X01',
        page: 4,
        limit: 20,
      })

    expect(res.status).toBe(200)
    expect(captured[0].status).toBe('cancelled')
    expect(captured[0].billType).toBe('cash')
    expect(captured[0].billDate.$gte).toBeInstanceOf(Date)
    expect(captured[0].billDate.$lte).toBeInstanceOf(Date)
    expect(captured[0].totalAmount.$gte).toBe(500)
    expect(captured[0].totalAmount.$lte).toBe(5000)
    // The search is tokenised, one entry per searchable field, exactly as the
    // table does it.
    expect(captured[0].$or).toHaveLength(8)
    // page/limit must not reach the query: a file of page 4 is a trap.
    expect(captured[0]).not.toHaveProperty('skip')
    expect(captured[0]).not.toHaveProperty('limit')
  })

  it('scopes a non-admin export to their own bills', async () => {
    vi.spyOn(User, 'findById').mockResolvedValue({ _id: '6566f1f2a1b2c3d4e5f6a7b9', role: 'user' } as any)
    const captured: any[] = []
    mockBillsFind([], captured)

    const res = await request(app)
      .get('/api/bills/export')
      .set('Authorization', 'Bearer test-token')

    expect(res.status).toBe(200)
    expect(captured[0].owner).toBe('test-user-id')
  })
})
