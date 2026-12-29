import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'
import app from '../server.js'
import Bill from '../models/Bill.js'
import BikeInventory from '../models/BikeInventory.js'
import UserActivity from '../models/UserActivity.js'
import User from '../models/User.js'

vi.mock('../auth/jwt.strategy.js', () => ({
  verifyToken: vi.fn(async () => ({ sub: '6566f1f2a1b2c3d4e5f6a7b8' }))
}))

vi.mock('../services/whatsappBotService.js', () => ({
  sendReviewRequest: vi.fn(async () => undefined)
}))

describe('Bill inventory sale dates', () => {
  const ownerId = '6566f1f2a1b2c3d4e5f6a7b8'
  const billId = '6566f1f2a1b2c3d4e5f6a7c8'
  const newInventoryId = '8566f1f2a1b2c3d4e5f6a7b8'
  let session: any

  beforeEach(() => {
    vi.restoreAllMocks()
    session = {
      startTransaction: vi.fn(),
      commitTransaction: vi.fn(),
      abortTransaction: vi.fn(),
      endSession: vi.fn()
    }
    vi.spyOn(mongoose, 'startSession').mockResolvedValue(session)
  })

  it('uses the bill date when creating a backfilled historical sale', async () => {
    const historicalDate = new Date('2025-01-16T18:30:00.000Z')
    const modelId = new mongoose.Types.ObjectId()
    const savedId = new mongoose.Types.ObjectId()

    vi.spyOn(BikeInventory, 'findOne').mockReturnValue({
      session: vi.fn().mockResolvedValue(null)
    } as any)
    vi.spyOn(BikeInventory, 'create').mockResolvedValue([
      { _id: newInventoryId, motorNumber: 'MTR-HIST', chassisNumber: 'CHS-HIST' }
    ] as any)
    const inventoryUpdate = vi.spyOn(BikeInventory, 'findByIdAndUpdate').mockResolvedValue({} as any)
    vi.spyOn(mongoose, 'model').mockReturnValue({
      findOne: vi.fn().mockReturnValue({
        session: vi.fn().mockResolvedValue({
          _id: modelId,
          name: 'TMR - X01',
          price: 219500,
          is_ebicycle: true,
          is_tricycle: false
        })
      })
    } as any)
    vi.spyOn(Bill.prototype, 'save').mockImplementation(async function(this: any) {
      this._id = savedId
      return this
    })

    const res = await request(app)
      .post('/api/bills')
      .set('Authorization', 'Bearer test-token')
      .send({
        customerName: 'Historical Buyer',
        customerNIC: '000000000V',
        customerAddress: 'Main Street',
        bikeModel: 'TMR - X01',
        motorNumber: 'MTR-HIST',
        chassisNumber: 'CHS-HIST',
        bikePrice: 219500,
        billType: 'cash',
        isEbicycle: true,
        isTricycle: false,
        rmvCharge: 0,
        totalAmount: 219500,
        billDate: historicalDate.toISOString()
      })

    expect(res.status).toBe(201)
    expect(BikeInventory.create).toHaveBeenCalledWith(
      [expect.objectContaining({ dateAdded: historicalDate })],
      { session }
    )
    expect(inventoryUpdate).toHaveBeenCalledWith(
      newInventoryId,
      expect.objectContaining({ status: 'sold', dateSold: historicalDate }),
      { session }
    )
  })

  it('keeps the bill date when an old completed bill is edited and linked to inventory', async () => {
    const historicalDate = new Date('2025-07-03T18:30:00.000Z')
    const bill: any = {
      _id: billId,
      owner: ownerId,
      status: 'completed',
      billNumber: 'BILL-250704-763',
      bikeModel: 'TMR - S18',
      motorNumber: 'MTR-OLD',
      chassisNumber: 'CHS-OLD',
      billDate: historicalDate,
      inventoryItemId: undefined,
      set(key: string, value: unknown) { this[key] = value },
      save: vi.fn(async function(this: any) { return this }),
      toObject: function(this: any) { return this }
    }

    vi.spyOn(User, 'findById').mockResolvedValue({ _id: ownerId, role: 'admin' } as any)
    vi.spyOn(Bill, 'findById').mockReturnValue({
      session: vi.fn().mockResolvedValue(bill)
    } as any)
    vi.spyOn(BikeInventory, 'findOne').mockReturnValue({
      session: vi.fn().mockResolvedValue(null)
    } as any)
    vi.spyOn(BikeInventory, 'create').mockResolvedValue([
      { _id: newInventoryId, motorNumber: 'MTR-OLD', chassisNumber: 'CHS-OLD' }
    ] as any)
    const inventoryUpdate = vi.spyOn(BikeInventory, 'findOneAndUpdate').mockImplementation((_query: any, update: any) => {
      if (update?.status === 'sold') {
        return Promise.resolve({ _id: newInventoryId, status: 'sold' }) as any
      }
      return Promise.resolve(null) as any
    })
    vi.spyOn(mongoose, 'model').mockReturnValue({
      findOne: vi.fn().mockReturnValue({
        session: vi.fn().mockResolvedValue({
          _id: new mongoose.Types.ObjectId(),
          name: 'TMR - S18',
          price: 449500,
          is_ebicycle: false,
          is_tricycle: false
        })
      })
    } as any)
    vi.spyOn(UserActivity, 'create').mockResolvedValue([] as any)

    const res = await request(app)
      .put(`/api/bills/${billId}`)
      .set('Authorization', 'Bearer test-token')
      .send({
        bikeModel: 'TMR - S18',
        motorNumber: 'MTR-OLD',
        chassisNumber: 'CHS-OLD',
        billDate: historicalDate.toISOString(),
        colour: 'GRAY'
      })

    expect(res.status).toBe(200)
    expect(BikeInventory.create).toHaveBeenCalledWith(
      [expect.objectContaining({ dateAdded: historicalDate })],
      { session }
    )
    expect(inventoryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: newInventoryId }),
      expect.objectContaining({ status: 'sold', dateSold: historicalDate }),
      { new: true, session }
    )
  })

  it('uses the bill date when a historical pending bill is marked completed', async () => {
    const historicalDate = new Date('2025-07-03T18:30:00.000Z')
    const bill: any = {
      _id: billId,
      owner: ownerId,
      status: 'pending',
      billDate: historicalDate,
      inventoryItemId: newInventoryId,
      customerName: 'Historical Buyer',
      customerPhone: '',
      save: vi.fn(async function(this: any) { return this })
    }

    vi.spyOn(User, 'findById').mockResolvedValue({ _id: ownerId, role: 'admin' } as any)
    vi.spyOn(Bill, 'findById').mockReturnValue({
      session: vi.fn().mockResolvedValue(bill)
    } as any)
    const inventoryUpdate = vi.spyOn(BikeInventory, 'findByIdAndUpdate').mockResolvedValue({} as any)

    const res = await request(app)
      .patch(`/api/bills/${billId}/status`)
      .set('Authorization', 'Bearer test-token')
      .send({ status: 'completed' })

    expect(res.status).toBe(200)
    expect(inventoryUpdate).toHaveBeenCalledWith(
      newInventoryId,
      expect.objectContaining({ status: 'sold', dateSold: historicalDate }),
      { session }
    )
  })
})
