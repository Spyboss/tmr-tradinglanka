import express, { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import Bill from '../models/Bill.js';
import BikeInventory, { BikeStatus } from '../models/BikeInventory.js';
import UserActivity, { ActivityType } from '../models/UserActivity.js';
import { connectToDatabase } from '../config/database.js';
import { generatePDF } from '../services/pdfService.js';
import { generateProformaPDF } from '../services/proformaPdfService.js';
import { authenticate, requireAdmin, requireOwnership, AuthRequest } from '../auth/auth.middleware.js';
import { createBill, updateBillStatus } from '../controllers/billController.js';
import logger from '../utils/logger.js';
import { CSV_BOM, CSV_EOL, toCsvRow } from '../utils/csv.js';
import { formatColomboDate, formatColomboIsoDate, resolveBillSaleDate } from '../utils/dateFormat.js';

const router = express.Router();
const SRI_LANKA_MOBILE_REGEX = /^07\d{8}$/;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PROFORMA_TYPES = new Set(['leasing', 'finance', 'insurance']);

const toTrimmedString = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const toNumberOrUndefined = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'string' ? Number(value) : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const parseIssueDate = (value: unknown): Date | null => {
  if (!value) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);

    if (dateOnlyMatch) {
      const [, year, month, day] = dateOnlyMatch;
      return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const ensureBillAccess = async (req: AuthRequest, res: Response, id: string) => {
  const bill = await Bill.findById(id);
  if (!bill) {
    res.status(404).json({ error: 'Bill not found' });
    return null;
  }

  const user = await req.app.locals.models?.User.findById(req.user?.id);
  const isAdmin = user?.role === 'admin';
  const isOwner = bill.owner && bill.owner.toString() === req.user?.id;

  if (!isAdmin && !isOwner) {
    res.status(403).json({ error: 'You do not have permission to view this bill' });
    return null;
  }

  return bill;
};

const buildDefaultProforma = (bill: any) => {
  const unitPrice = Number(bill.bikePrice || 0);
  const downPayment = Number(bill.downPayment || 0);
  const amountToBeLeased = Math.max(unitPrice - downPayment, 0);
  
  const today = new Date();
  const day = today.getUTCDate().toString().padStart(2, '0');
  const month = (today.getUTCMonth() + 1).toString().padStart(2, '0');
  const year = today.getUTCFullYear().toString().slice(-2);
  const dateStr = `${day}${month}${year}`;
  
  const billIdPart = (bill.billNumber || bill.bill_number || String(bill._id)).replace(/^(PF-|BILL-)/i, '');
  const docNum = `PF-${dateStr}-${billIdPart}`;
  
  return {
    type: 'leasing',
    documentNumber: docNum,
    issueDate: bill.billDate || today.toISOString(),
    financeCompanyName: '',
    financeCompanyAddress: '',
    financeCompanyContact: '',
    customerContact: bill.customerPhone || '',
    manufactureYear: '',
    color: '',
    motorPower: '',
    unitPrice,
    downPayment,
    amountToBeLeased
  };
};

const normalizeProformaPayload = (input: any, fallback: any) => {
  const type = toTrimmedString(input?.type)?.toLowerCase();
  const normalizedType = type && PROFORMA_TYPES.has(type) ? type : (fallback?.type || 'leasing');

  const unitPrice = toNumberOrUndefined(input?.unitPrice) ?? toNumberOrUndefined(fallback?.unitPrice) ?? 0;
  const downPayment = toNumberOrUndefined(input?.downPayment) ?? toNumberOrUndefined(fallback?.downPayment) ?? 0;

  const providedAmount = toNumberOrUndefined(input?.amountToBeLeased);
  const amountToBeLeased = providedAmount ?? Math.max(unitPrice - downPayment, 0);

  const issueDateRaw = input?.issueDate || fallback?.issueDate;
  const issueDate = parseIssueDate(issueDateRaw) ?? new Date();

  if (Number.isNaN(issueDate.getTime())) {
    throw new Error('Invalid issue date');
  }

  return {
    type: normalizedType,
    documentNumber: toTrimmedString(input?.documentNumber) || toTrimmedString(fallback?.documentNumber),
    issueDate,
    financeCompanyName: toTrimmedString(input?.financeCompanyName) || '',
    financeCompanyAddress: toTrimmedString(input?.financeCompanyAddress) || '',
    financeCompanyContact: toTrimmedString(input?.financeCompanyContact) || '',
    customerContact: toTrimmedString(input?.customerContact) || '',
    manufactureYear: toTrimmedString(input?.manufactureYear) || '',
    color: toTrimmedString(input?.color) || '',
    motorPower: toTrimmedString(input?.motorPower) || '',
    unitPrice,
    downPayment,
    amountToBeLeased,
    updatedAt: new Date()
  };
};

const calculateCompletedSaleAmounts = (bill: any) => {
  const bikePrice = Number(bill.bikePrice || 0);
  const rmvCharge = Number(bill.rmvCharge || 0);

  if (bill.billType === 'leasing') {
    return {
      totalAmount: Number(bill.downPayment || 0),
      rmvCharge: rmvCharge || 13500
    };
  }

  if (bill.isEbicycle || bill.isTricycle) {
    return {
      totalAmount: bikePrice,
      rmvCharge: 0
    };
  }

  return {
    totalAmount: bikePrice + (rmvCharge || 13000),
    rmvCharge: rmvCharge || 13000
  };
};

/**
 * The bills list query, in one place.
 *
 * GET / and GET /export both go through this, so the file a user downloads can
 * never select a different set of bills from the table they downloaded it from.
 * The filters, the owner scoping and the search behaviour are all part of that
 * promise and belong here rather than in either handler.
 *
 * Not a candidate for .lean(): encryption-plugin.ts decrypts the customer
 * fields in a post('find') hook through doc.get()/doc.set(), which plain lean
 * objects do not have.
 */
const buildBillsFilter = async (
  req: AuthRequest,
  query: Record<string, unknown>
): Promise<Record<string, any>> => {
  const { status, search, startDate, endDate, minAmount, maxAmount, billType } = query as Record<string, any>;

  const filter: any = {};

  // Filter by owner if not admin
  const user = await req.app.locals.models?.User.findById(req.user?.id);
  const isAdmin = user?.role === 'admin';

  if (!isAdmin && req.user?.id) {
    // Regular users can only see their own bills
    filter.owner = req.user.id;
  }

  if (status) filter.status = status;
  if (billType === 'advance') {
    filter.isAdvancePayment = true;
  } else if (billType) {
    filter.billType = billType;
    filter.isAdvancePayment = { $ne: true };
  }

  if (startDate || endDate) {
    const range: any = {};
    if (startDate) range.$gte = new Date(String(startDate));
    if (endDate) range.$lte = new Date(String(endDate));
    filter.billDate = range;
  }

  if (minAmount || maxAmount) {
    const amountRange: any = {};
    if (minAmount) amountRange.$gte = Number(minAmount);
    if (maxAmount) amountRange.$lte = Number(maxAmount);
    filter.totalAmount = amountRange;
  }

  // Add search query if provided
  if (search) {
    const tokens = String(search).split(/\s+/).filter(Boolean);
    const regexes = tokens.map(t => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    filter.$or = [
      { customerName: { $in: regexes } },
      { customerNIC: { $in: regexes } },
      { billNumber: { $in: regexes } },
      { bikeModel: { $in: regexes } },
      { customerPhone: { $in: regexes } },
      { customerAddress: { $in: regexes } },
      { chassisNumber: { $in: regexes } },
      { motorNumber: { $in: regexes } }
    ];
  }

  return filter;
};

// Get all bills with pagination and filtering - Protected route
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { page = 1, limit = 20 } = req.query as any;
    const pageNum = parseInt(page as string) || 1;
    const limitNum = parseInt(limit as string) || 20;
    const skip = (pageNum - 1) * limitNum;

    const filter = await buildBillsFilter(req, req.query as Record<string, unknown>);

    // Execute query with pagination
    const bills = await Bill.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    // Get total count for pagination
    const total = await Bill.countDocuments(filter);

    res.status(200).json({
      bills,
      totalPages: Math.ceil(total / limitNum),
      currentPage: pageNum,
      total
    });
  } catch (error) {
    console.error('Error fetching bills:', error);
    res.status(500).json({ error: (error as Error).message });
  }
});

/**
 * Columns of the bills export, in the order the table shows them.
 *
 * The Actions column is left out: it holds buttons, not data. Amounts are
 * written as plain numbers rather than the table's "Rs. 1,234" text, because a
 * spreadsheet cell that cannot be summed is of no use to the accountant.
 */
const BILLS_EXPORT_COLUMNS = [
  'BILL #',
  'CUSTOMER NAME',
  'PHONE',
  'MODEL',
  'TYPE',
  'AMOUNT',
  'STATUS',
  'INVENTORY',
  'DATE',
];

const billTypeLabel = (bill: any): string => {
  if (bill.isAdvancePayment) return 'Advance Payment';
  const type = String(bill.billType || '').toLowerCase();
  if (type === 'cash') return 'Cash';
  if (type === 'leasing') return 'Leasing';
  return bill.billType ? String(bill.billType) : '';
};

const billStatusLabel = (status: unknown): string => {
  const value = String(status || 'pending');
  return value.charAt(0).toUpperCase() + value.slice(1);
};

const toBillsExportRow = (bill: any): string[] => [
  bill.billNumber || String(bill._id || '').substring(0, 8),
  bill.customerName || '',
  bill.customerPhone || '',
  bill.bikeModel || '',
  billTypeLabel(bill),
  String(bill.totalAmount ?? 0),
  billStatusLabel(bill.status),
  bill.inventoryItemId ? 'From Inventory' : 'Manual Entry',
  formatColomboDate(bill.billDate || bill.createdAt),
];

/**
 * GET /api/bills/export - the list behind the Export button, as CSV.
 *
 * It carries the list's own filters (search, status, type, dates, amounts) and
 * deliberately no pagination: a file of one page out of twenty is a trap. The
 * BOM and CRLF are what Excel on Windows needs to read the file as typed values
 * rather than as ANSI text.
 */
router.get('/export', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const filter = await buildBillsFilter(req, req.query as Record<string, unknown>);
    const bills = await Bill.find(filter).sort({ createdAt: -1 });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bills-${formatColomboIsoDate(new Date())}.csv"`
    );

    res.write(CSV_BOM);
    res.write(toCsvRow(BILLS_EXPORT_COLUMNS) + CSV_EOL);

    for (const bill of bills) {
      res.write(toCsvRow(toBillsExportRow(bill)) + CSV_EOL);
    }

    res.end();
  } catch (error) {
    // Headers may already be on the wire once streaming has started, so the
    // only safe thing left is to close the response.
    if (!res.headersSent) {
      res.status(500).json({ error: (error as Error).message });
    } else {
      res.end();
    }
  }
});

router.get('/suggestions', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { q = '' } = req.query as any;
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';
    const ownerFilter: any = {};
    if (!isAdmin && req.user?.id) ownerFilter.owner = req.user.id;
    const regex = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

    const customers = await Bill.aggregate([
      { $match: { ...ownerFilter, customerName: { $regex: regex } } },
      { $group: { _id: '$customerName' } },
      { $limit: 5 }
    ]);
    const billNumbers = await Bill.aggregate([
      { $match: { ...ownerFilter, billNumber: { $regex: regex } } },
      { $group: { _id: '$billNumber' } },
      { $limit: 5 }
    ]);
    const models = await Bill.aggregate([
      { $match: { ...ownerFilter, bikeModel: { $regex: regex } } },
      { $group: { _id: '$bikeModel' } },
      { $limit: 5 }
    ]);

    res.status(200).json({
      customers: customers.map(c => c._id).filter(Boolean),
      billNumbers: billNumbers.map(b => b._id).filter(Boolean),
      models: models.map(m => m._id).filter(Boolean)
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Get bill by ID - Protected route with ownership check
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    // Check ownership or admin status first
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';

    // Only populate owner details for admin users
    const bill = isAdmin
      ? await Bill.findById(req.params.id).populate('owner', 'name email')
      : await Bill.findById(req.params.id);

    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    const isOwner = bill.owner && bill.owner.toString() === req.user?.id;

    if (!isAdmin && !isOwner) {
      return res.status(403).json({ error: 'You do not have permission to view this bill' });
    }

    // Look up colour from the linked inventory item's notes
    let colour: string | null = null;
    if (bill.inventoryItemId) {
      try {
        const invItem = await BikeInventory.findById(bill.inventoryItemId).select('notes');
        if (invItem?.notes && invItem.notes !== 'Auto-added from bill creation') {
          colour = invItem.notes;
        }
      } catch {
        // Silently fail - colour is non-critical
      }
    }

    const billObj = bill.toObject() as unknown as Record<string, unknown>;
    if (colour) {
      billObj.colour = colour;
    }

    res.status(200).json(billObj);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Create new bill - Protected route
router.post('/', authenticate, createBill);

// Update bill - Protected route with ownership check
router.put('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // First check ownership
    const bill = await Bill.findById(req.params.id).session(session);

    if (!bill) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Check ownership or admin status
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';
    const isOwner = bill.owner && bill.owner.toString() === req.user?.id;

    if (!isAdmin && !isOwner) {
      await session.abortTransaction();
      session.endSession();
      return res.status(403).json({ error: 'You do not have permission to update this bill' });
    }

    // Don't allow changing the owner
    if (req.body.owner && !isAdmin) {
      delete req.body.owner;
    }

    const willBeAdvance = req.body.isAdvancePayment === true || (req.body.isAdvancePayment === undefined && bill.isAdvancePayment === true);
    const hasIncomingPhone = typeof req.body.customerPhone === 'string';
    const normalizedIncomingPhone = hasIncomingPhone
      ? req.body.customerPhone.trim()
      : undefined;
    const nextPhone = hasIncomingPhone
      ? (normalizedIncomingPhone || undefined)
      : bill.customerPhone;

    if (willBeAdvance && !nextPhone) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({
        error: 'Customer contact number is required for advance payments (format: 07XXXXXXXX)'
      });
    }

    if (nextPhone && !SRI_LANKA_MOBILE_REGEX.test(nextPhone)) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({
        error: 'Customer contact number must be in 07XXXXXXXX format'
      });
    }

    if (hasIncomingPhone) {
      req.body.customerPhone = nextPhone;
    }

    // Completed sales inherit the bill's sale date so historical bills and
    // backfilled sales do not count as sold in the month they were entered.
    const isCompleted = String(req.body.status || bill.status || '').toLowerCase() === 'completed';
    const saleDate = resolveBillSaleDate(req.body.billDate !== undefined ? req.body.billDate : bill.billDate);

    const oldInventoryItemId = bill.inventoryItemId ? String(bill.inventoryItemId) : null;
    // Only change inventoryItemId if explicitly provided in the request body.
    // If not provided, preserve the existing link instead of treating it as "remove".
    let hasExplicitInventoryItemId = 'inventoryItemId' in req.body;
    let newInventoryItemId = hasExplicitInventoryItemId
      ? (req.body.inventoryItemId && mongoose.Types.ObjectId.isValid(req.body.inventoryItemId)
          ? req.body.inventoryItemId
          : null)
      : oldInventoryItemId;

    // Auto-link/auto-create: if inventoryItemId wasn't explicitly provided but motor/chassis were,
    // try to match against existing inventory or auto-create a new inventory item
    if (!hasExplicitInventoryItemId) {
      const incomingMotor = req.body.motorNumber;
      const incomingChassis = req.body.chassisNumber;

      if (incomingMotor && incomingChassis) {
        const motor = String(incomingMotor).trim();
        const chassis = String(incomingChassis).trim();

        const motorChanged = motor.toUpperCase() !== (bill.motorNumber || '').trim().toUpperCase();
        const chassisChanged = chassis.toUpperCase() !== (bill.chassisNumber || '').trim().toUpperCase();

        if ((motorChanged || chassisChanged || !oldInventoryItemId) && motor && chassis) {
          const motorRegex = new RegExp(`^${escapeRegExp(motor)}$`, 'i');
          const chassisRegex = new RegExp(`^${escapeRegExp(chassis)}$`, 'i');

          const matchedItem = await BikeInventory.findOne({
            motorNumber: motorRegex,
            chassisNumber: chassisRegex,
            status: BikeStatus.AVAILABLE
          }).session(session);

          if (matchedItem) {
            const bikeModel = await mongoose.model('BikeModel').findById(matchedItem.bikeModelId).session(session);
            if (bikeModel) {
              req.body.inventoryItemId = matchedItem._id;
              req.body.bikeModel = bikeModel.name;
              req.body.motorNumber = matchedItem.motorNumber;
              req.body.chassisNumber = matchedItem.chassisNumber;
              req.body.bikePrice = bikeModel.price;
              req.body.isEbicycle = bikeModel.is_ebicycle;
              req.body.isTricycle = bikeModel.is_tricycle;
              hasExplicitInventoryItemId = true;
              newInventoryItemId = String(matchedItem._id);
            }
          } else {
            const nonAvailableItem = await BikeInventory.findOne({
              motorNumber: motorRegex,
              chassisNumber: chassisRegex
            }).session(session);

            if (nonAvailableItem) {
              await session.abortTransaction();
              session.endSession();
              return res.status(400).json({
                error: `This bike's motor/chassis numbers belong to an inventory item that is already ${nonAvailableItem.status}. Please select a different bike.`
              });
            }

            if (motor !== 'N/A' && chassis !== 'N/A') {
              const bikeModel = await mongoose.model('BikeModel').findOne({
                name: req.body.bikeModel || bill.bikeModel
              }).session(session);

              if (bikeModel) {
                const [newInventory] = await BikeInventory.create([{
                  bikeModelId: bikeModel._id,
                  motorNumber: motor,
                  chassisNumber: chassis,
                  status: BikeStatus.AVAILABLE,
                  dateAdded: isCompleted ? saleDate : new Date(),
                  notes: req.body.colour || '',
                  addedBy: req.user?.id
                }], { session });

                req.body.inventoryItemId = newInventory._id;
                req.body.bikeModel = bikeModel.name;
                req.body.motorNumber = newInventory.motorNumber;
                req.body.chassisNumber = newInventory.chassisNumber;
                req.body.bikePrice = bikeModel.price;
                req.body.isEbicycle = bikeModel.is_ebicycle;
                req.body.isTricycle = bikeModel.is_tricycle;
                hasExplicitInventoryItemId = true;
                newInventoryItemId = String(newInventory._id);
              }
            }
          }
        }
      }
    }

    let releasedOldInventory: any = null;
    let claimedNewInventory: any = null;

    if (oldInventoryItemId && (!newInventoryItemId || newInventoryItemId !== oldInventoryItemId)) {
      releasedOldInventory = await BikeInventory.findOneAndUpdate(
        {
          _id: oldInventoryItemId,
          billId: bill._id,
          isDeleted: { $ne: true }
        },
        {
          status: BikeStatus.AVAILABLE,
          dateSold: null,
          billId: null
        },
        { new: true, session }
      );
    }

    if (newInventoryItemId && newInventoryItemId !== oldInventoryItemId) {
      claimedNewInventory = await BikeInventory.findOneAndUpdate(
        {
          _id: newInventoryItemId,
          status: BikeStatus.AVAILABLE,
          isDeleted: { $ne: true }
        },
        {
          status: isCompleted ? BikeStatus.SOLD : BikeStatus.RESERVED,
          dateSold: isCompleted ? saleDate : null,
          billId: bill._id
        },
        { new: true, session }
      );

      if (!claimedNewInventory) {
        await session.abortTransaction();
        session.endSession();
        return res.status(400).json({ error: 'Selected inventory item is not available' });
      }
    }

    // Sync colour onto the bill's linked inventory item (stored as notes)
    const linkedInventoryId = newInventoryItemId || oldInventoryItemId;
    if (linkedInventoryId && typeof req.body.colour === 'string' && req.body.colour.trim()) {
      await BikeInventory.findOneAndUpdate(
        { _id: linkedInventoryId, isDeleted: { $ne: true } },
        { notes: req.body.colour.trim().toUpperCase() },
        { session }
      );
    }

    if (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) {
      await UserActivity.create([{
        userId: new mongoose.Types.ObjectId(req.user.id),
        type: ActivityType.BILL_UPDATE,
        description: releasedOldInventory && claimedNewInventory
          ? `Updated bill ${bill.billNumber} and swapped inventory items`
          : releasedOldInventory
            ? `Updated bill ${bill.billNumber} and released inventory`
            : claimedNewInventory
              ? `Updated bill ${bill.billNumber} and claimed inventory`
              : `Updated bill ${bill.billNumber}`,
        metadata: {
          resourceId: String(bill._id),
          resourceType: 'bill',
          oldValues: {
            billNumber: bill.billNumber,
            status: bill.status,
            bikeModel: bill.bikeModel,
            motorNumber: bill.motorNumber,
            chassisNumber: bill.chassisNumber,
            inventoryItemId: oldInventoryItemId
          },
          newValues: {
            ...Object.fromEntries(
              Object.entries(req.body).filter(([k]) => !['owner'].includes(k))
            ),
            inventoryItemId: newInventoryItemId || oldInventoryItemId,
            inventoryReleased: Boolean(releasedOldInventory),
            claimedInventoryId: claimedNewInventory?._id ? String(claimedNewInventory._id) : null
          },
          ipAddress: req.ip,
          userAgent: req.get('User-Agent')
        }
      }], { session });
    }

    Object.entries(req.body).forEach(([key, value]) => {
      if (key === 'colour') return;
      (bill as any).set(key, value);
    });

    const updatedBill = await bill.save({ session });

    await session.commitTransaction();
    session.endSession();

    res.locals.activityLogged = true;
    res.status(200).json({
      ...updatedBill.toObject ? updatedBill.toObject() : updatedBill,
      previousInventoryReleased: Boolean(releasedOldInventory),
      previousInventoryItemId: releasedOldInventory?._id || null,
      newInventoryClaimed: Boolean(claimedNewInventory),
      newInventoryItemId: claimedNewInventory?._id || null
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    res.status(400).json({ error: (error as Error).message });
  }
});

router.post('/:id/close-sale', authenticate, async (req: AuthRequest, res: Response) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const bill = await Bill.findById(req.params.id).session(session);

    if (!bill) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ error: 'Bill not found' });
    }

    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';
    const isOwner = bill.owner && bill.owner.toString() === req.user?.id;

    if (!isAdmin && !isOwner) {
      await session.abortTransaction();
      session.endSession();
      return res.status(403).json({ error: 'You do not have permission to close this sale' });
    }

    if (!bill.isAdvancePayment) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ error: 'Only advance bills can be closed as a final sale' });
    }

    if ((bill.status || '').toLowerCase() === 'converted') {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ error: 'This advance bill has already been converted to a final sale' });
    }

    const motorNum = (bill.motorNumber || '').trim();
    const chassisNum = (bill.chassisNumber || '').trim();
    const hasValidMotorChassis = motorNum && chassisNum &&
      motorNum.toUpperCase() !== 'N/A' && chassisNum.toUpperCase() !== 'N/A';

    if (!hasValidMotorChassis) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({
        error: 'This advance bill has no valid motor/chassis numbers assigned. Please edit the bill and assign a bike from inventory before closing the sale.'
      });
    }

    if (!bill.inventoryItemId) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({
        error: 'This advance bill is not linked to any inventory item. Please edit the bill and select a bike from inventory before closing the sale.'
      });
    }

    const { totalAmount, rmvCharge } = calculateCompletedSaleAmounts(bill);
    const finalBill = new Bill({
      owner: bill.owner,
      customerName: bill.customerName,
      customerNIC: bill.customerNIC,
      customerAddress: bill.customerAddress,
      customerPhone: bill.customerPhone,
      bikeModel: bill.bikeModel,
      motorNumber: bill.motorNumber,
      chassisNumber: bill.chassisNumber,
      bikePrice: bill.bikePrice,
      vehicleType: bill.vehicleType,
      inventoryItemId: bill.inventoryItemId,
      billType: bill.billType,
      isEbicycle: bill.isEbicycle,
      isTricycle: bill.isTricycle,
      rmvCharge,
      downPayment: bill.downPayment,
      isAdvancePayment: false,
      advanceAmount: undefined,
      balanceAmount: 0,
      estimatedDeliveryDate: bill.estimatedDeliveryDate,
      isFirstTricycleSale: bill.isFirstTricycleSale,
      totalAmount,
      billDate: new Date(),
      status: 'completed',
      originalAdvanceBillId: bill._id
    });

    await finalBill.save({ session });

    bill.status = 'converted';
    bill.finalBillId = finalBill._id as mongoose.Types.ObjectId;
    await bill.save({ session });

    if (bill.inventoryItemId) {
      await BikeInventory.findByIdAndUpdate(
        bill.inventoryItemId,
        {
          status: BikeStatus.SOLD,
          dateSold: new Date(),
          billId: finalBill._id
        },
        { session }
      );
    }

    await session.commitTransaction();
    session.endSession();

    res.status(201).json({
      message: 'Final sale bill created successfully',
      advanceBillId: bill._id,
      finalBill
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    res.status(500).json({ error: (error as Error).message });
  }
});

// Delete bill - Protected route with ownership check
router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  let session: mongoose.ClientSession | null = null;

  try {
    session = await mongoose.startSession();
    session.startTransaction();

    // First check ownership
    const bill = await Bill.findById(req.params.id).session(session);

    if (!bill) {
      await session.abortTransaction();
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Check ownership or admin status
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';
    const isOwner = bill.owner && bill.owner.toString() === req.user?.id;

    if (!isAdmin && !isOwner) {
      await session.abortTransaction();
      return res.status(403).json({ error: 'You do not have permission to delete this bill' });
    }

    if (!isAdmin && (bill.status || '').toLowerCase() !== 'cancelled') {
      await session.abortTransaction();
      return res.status(400).json({ error: 'Cancel this bill before deleting it' });
    }

    let releasedInventoryItem: any = null;

    if (bill.inventoryItemId) {
      releasedInventoryItem = await BikeInventory.findOneAndUpdate(
        {
          _id: bill.inventoryItemId,
          billId: bill._id,
          isDeleted: { $ne: true }
        },
        {
          status: BikeStatus.AVAILABLE,
          dateSold: null,
          billId: null
        },
        { new: true, session }
      );
    }

    if (req.user?.id && mongoose.Types.ObjectId.isValid(req.user.id)) {
      await UserActivity.create([{
        userId: new mongoose.Types.ObjectId(req.user.id),
        type: ActivityType.BILL_DELETE,
        description: releasedInventoryItem
          ? `Deleted bill ${bill.billNumber || bill._id} and released linked inventory item`
          : `Deleted bill ${bill.billNumber || bill._id}`,
        metadata: {
          resourceId: String(bill._id),
          resourceType: 'bill',
          oldValues: {
            billNumber: bill.billNumber,
            status: bill.status,
            customerName: bill.customerName,
            bikeModel: bill.bikeModel,
            motorNumber: bill.motorNumber,
            chassisNumber: bill.chassisNumber,
            inventoryItemId: bill.inventoryItemId ? String(bill.inventoryItemId) : null
          },
          newValues: {
            billDeleted: true,
            inventoryReleased: Boolean(releasedInventoryItem),
            releasedInventoryItemId: releasedInventoryItem?._id ? String(releasedInventoryItem._id) : null,
            releasedInventoryStatus: releasedInventoryItem?.status || null
          },
          ipAddress: req.ip,
          userAgent: req.get('User-Agent')
        }
      }], { session });
    }

    await Bill.findByIdAndDelete(req.params.id, { session });

    await session.commitTransaction();

    res.locals.activityLogged = true;
    res.status(200).json({
      message: 'Bill deleted successfully',
      inventoryReleased: Boolean(releasedInventoryItem),
      releasedInventoryItemId: releasedInventoryItem?._id || null
    });
  } catch (error) {
    logger.error(`Bill delete failed for ${req.params.id}: ${(error as Error).message}`);

    // abortTransaction() itself throws on some deployments, so it must never
    // be allowed to prevent the client from getting a response.
    if (session) {
      try {
        await session.abortTransaction();
      } catch (abortError) {
        logger.error(`Bill delete abort failed for ${req.params.id}: ${(abortError as Error).message}`);
      }
    }

    res.status(500).json({ error: (error as Error).message });
  } finally {
    if (session) {
      session.endSession();
    }
  }
});

// Get proforma payload for a completed bill
router.get('/:id/proforma', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const bill = await ensureBillAccess(req, res, req.params.id);
    if (!bill) return;

    const fallback = buildDefaultProforma(bill);
    const proforma = { ...fallback, ...(bill.proforma || {}) };

    res.status(200).json({
      billId: bill._id,
      status: bill.status,
      proforma
    });
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Save/Update proforma payload for a completed bill
router.put('/:id/proforma', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const bill = await ensureBillAccess(req, res, req.params.id);
    if (!bill) return;

    if ((bill.status || '').toLowerCase() !== 'completed') {
      return res.status(400).json({ error: 'Proforma invoice is only available for completed bills' });
    }

    const fallback = { ...buildDefaultProforma(bill), ...(bill.proforma || {}) };
    const normalized = normalizeProformaPayload(req.body, fallback);

    if (!normalized.financeCompanyName || !normalized.financeCompanyAddress || !normalized.financeCompanyContact) {
      return res.status(400).json({
        error: 'Leasing/Finance company name, address, and contact number are required'
      });
    }

    bill.proforma = normalized;
    await bill.save();

    res.status(200).json({
      message: 'Proforma details saved successfully',
      proforma: bill.proforma
    });
  } catch (error) {
    res.status(400).json({ error: (error as Error).message });
  }
});

// Generate proforma PDF for a completed bill
router.get('/:id/proforma/pdf', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const bill = await ensureBillAccess(req, res, req.params.id);
    if (!bill) return;

    if ((bill.status || '').toLowerCase() !== 'completed') {
      return res.status(400).json({ error: 'Proforma invoice is only available for completed bills' });
    }

    const fallback = buildDefaultProforma(bill);
    const proforma = { ...fallback, ...(bill.proforma || {}) };

    if (!proforma.financeCompanyName || !proforma.financeCompanyAddress || !proforma.financeCompanyContact) {
      return res.status(400).json({
        error: 'Complete proforma details before generating PDF (finance company name, address, and contact are required)'
      });
    }

    const pdfBuffer = await generateProformaPDF({
      ...(bill.toObject ? bill.toObject() : bill),
      proforma
    });

    const fileId = proforma.documentNumber || bill.billNumber || bill.bill_number || bill._id;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=TMR_Proforma_${fileId}.pdf`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Generate PDF for a bill - Protected route with ownership check
router.get('/:id/pdf', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const bill = await Bill.findById(req.params.id);

    if (!bill) {
      return res.status(404).json({ error: 'Bill not found' });
    }

    // Check ownership or admin status
    const user = await req.app.locals.models?.User.findById(req.user?.id);
    const isAdmin = user?.role === 'admin';
    const isOwner = bill.owner && bill.owner.toString() === req.user?.id;

    if (!isAdmin && !isOwner) {
      return res.status(403).json({ error: 'You do not have permission to view this bill' });
    }

    const pdfBuffer = await generatePDF(bill);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=TMR_Bill_${bill.billNumber || bill.bill_number || bill._id}.pdf`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Preview PDF with sample data - Protected route
router.get('/preview', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const sampleBill: any = {
      billNumber: 'PREVIEW-0001',
      billDate: new Date().toISOString().slice(0, 10),
      customerName: 'Sample Customer',
      customerNIC: '000000000V',
      customerAddress: '123, Sample Street, City',
      bikeModel: 'E-MOTORCYCLE X1',
      vehicleType: 'E-MOTORCYCLE',
      motorNumber: 'MTR123456',
      chassisNumber: 'CHS123456',
      rmvCharge: 0,
      downPayment: 100000,
      totalAmount: 450000,
      isAdvancePayment: true,
      advanceAmount: 100000,
      balanceAmount: 350000,
      billType: 'cash'
    };

    const pdfBuffer = await generatePDF(sampleBill);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename=GM_Bill_Preview.pdf');
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Preview PDF from query param formData (JSON string) - Protected route
router.get('/preview/pdf', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { formData } = req.query as { formData?: string };
    let billData: any = {};

    if (formData) {
      try {
        billData = JSON.parse(formData);
      } catch (e) {
        return res.status(400).json({ error: 'Invalid formData JSON' });
      }
    }

    const pdfBuffer = await generatePDF(billData);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename=GM_Bill_Preview.pdf');
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Preview PDF from POST body - Protected route
router.post('/preview', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const billData = req.body;
    const pdfBuffer = await generatePDF(billData);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename=GM_Bill_Preview.pdf');
    res.send(pdfBuffer);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Update bill status - Protected route with ownership check
router.patch('/:id/status', authenticate, updateBillStatus);

export default router;
