import { z } from 'zod';
import { STAFF_TYPES, PAYMENT_METHODS, ATTENDANCE_STATUSES, ORDER_STATUSES } from '@bw/domain';

/**
 * Request contracts shared by web, api and worker. Money is integer paise everywhere.
 * Dates are YYYY-MM-DD strings; instants are ISO strings.
 */

const paise = z.coerce.number().int().min(0);
const optStr = z.string().trim().max(500).optional().nullable();
/** A real calendar date: 2026-02-30 is refused here rather than failing in the database. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, 'Not a real date');
const uuid = z.string().uuid();

/**
 * PATCH body for a create schema: every field optional and no defaults applied.
 * Zod 4 keeps `.default()` inside `.partial()`, so a PATCH sending one field would quietly reset the others
 * (status back to its first value, flags back on). Use this for every update instead of `.partial()`.
 */
export function patchOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>): z.ZodObject<{ [K in keyof T]: z.ZodOptional<T[K]> }> {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(schema.shape)) {
    let f = v as z.ZodType;
    while (f instanceof z.ZodDefault || f instanceof z.ZodPrefault) f = (f as z.ZodDefault<z.ZodType>).unwrap();
    shape[k] = f instanceof z.ZodOptional ? f : f.optional();
  }
  return z.object(shape) as unknown as z.ZodObject<{ [K in keyof T]: z.ZodOptional<T[K]> }>;
}
const phone = z
  .string()
  .trim()
  .min(6, 'Enter a valid phone number')
  .max(20)
  .regex(/^[+0-9 ()-]+$/, 'Enter a valid phone number');

export const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(10),
  search: z.string().trim().optional(),
  sort: z.string().optional(),
});
export type ListQuery = z.infer<typeof listQuery>;

// ---------------- Identity & onboarding ----------------
export const BUSINESS_TYPES = ['womens', 'mens', 'mixed'] as const;

export const onboardingOrganization = z.object({
  shopName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  phone,
  email: z.string().email(),
  address: optStr,
  gstin: z.string().trim().max(20).optional().nullable(),
  logoUrl: optStr,
});
export const onboardingBranch = z.object({
  name: z.string().trim().min(2).max(120),
  address: optStr,
  phone: phone.optional().nullable(),
});
export const onboardingSeed = z.object({ businessType: z.enum(BUSINESS_TYPES) });
export const onboardingStaff = z.object({
  staff: z
    .array(z.object({ name: z.string().trim().min(2), phone: z.string().trim().optional().nullable(), type: z.enum(STAFF_TYPES) }))
    .max(100),
});

export const crmRulesSchema = z.object({
  inactiveDays: z.coerce.number().int().min(1),
  vipDeliveredIn30d: z.coerce.number().int().min(1),
  vipSpendPaise: paise,
  highValueSpendPaise: paise,
  highValueOrders: z.coerce.number().int().min(1),
  newDays: z.coerce.number().int().min(1),
  loyaltyRupeesPerPoint: z.coerce.number().int().min(1),
  silverPoints: z.coerce.number().int().min(1),
  goldPoints: z.coerce.number().int().min(1),
});

export const orgSettingsUpdate = z
  .object({
    name: z.string().trim().min(2).max(120),
    ownerName: optStr,
    logoUrl: optStr,
    address: optStr,
    phone: optStr,
    email: z.string().email().optional().nullable().or(z.literal('')),
    gstin: optStr,
    invoiceFooter: z.string().max(2000).optional().nullable(),
    invoiceTaxPercent: z.coerce.number().min(0).max(100),
    invoicePrefix: z.string().trim().max(10).optional().nullable(),
    timezone: z.string().min(3),
    crmRules: crmRulesSchema.partial(),
    scanPinRequired: z.boolean(),
    scanPin: z.string().regex(/^\d{4}$/, 'PIN must be 4 digits').optional().nullable().or(z.literal('')),
    pricingMode: z.enum(['range', 'fixed']),
  })
  .partial();

export const branchInput = z.object({
  name: z.string().trim().min(2).max(120),
  address: optStr,
  phone: optStr,
  isDefault: z.boolean().optional(),
  maxOrdersPerDay: z.coerce.number().int().min(1).max(1000).optional().nullable(),
});

export const accountUpdate = z.object({
  name: z.string().trim().min(2).optional(),
  email: z.string().email().optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).optional(),
});

// ---------------- People ----------------
export const personInput = z.object({
  type: z.enum(STAFF_TYPES),
  name: z.string().trim().min(2).max(120),
  phone: optStr,
  email: z.string().email().optional().nullable().or(z.literal('')),
  address: optStr,
  specialization: optStr,
  experienceYears: z.coerce.number().min(0).max(80).optional().nullable(),
  joiningDate: isoDate.optional().nullable().or(z.literal('')),
  basicSalaryPaise: paise.optional().nullable(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  branchId: uuid.optional().nullable(),
  leaveCasual: z.coerce.number().int().min(0).optional(),
  leaveSick: z.coerce.number().int().min(0).optional(),
  leavePaid: z.coerce.number().int().min(0).optional(),
  notes: optStr,
});
export const personUpdate = patchOf(personInput);
export const personLeaveUpdate = z.object({
  leaveCasual: z.coerce.number().int().min(0),
  leaveSick: z.coerce.number().int().min(0),
  leavePaid: z.coerce.number().int().min(0),
});

// ---------------- Catalog ----------------
export const categoryInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: optStr,
  isActive: z.boolean().optional(),
  sort: z.coerce.number().int().optional(),
});
export const itemInput = z
  .object({
    categoryId: uuid,
    name: z.string().trim().min(1).max(120),
    description: optStr,
    priceMinPaise: paise,
    priceMaxPaise: paise,
    imageKey: optStr,
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.priceMaxPaise >= v.priceMinPaise, { message: 'Max price must be at least the min price', path: ['priceMaxPaise'] });
export const fabricInput = z.object({
  name: z.string().trim().min(1).max(120),
  color: optStr,
  pricePerMeterPaise: paise,
  imageKey: optStr,
  description: optStr,
  isActive: z.boolean().optional(),
});
export const inventoryItemInput = z.object({
  name: z.string().trim().min(1).max(120),
  unit: z.string().trim().min(1).max(20).default('pcs'),
  qty: z.coerce.number().optional(),
  reorderLevel: z.coerce.number().min(0).optional().nullable(),
  unitCostPaise: paise.optional().nullable(),
  notes: optStr,
  isActive: z.boolean().optional(),
});
export const inventoryMovementInput = z.object({
  qty: z.coerce.number().refine((v) => v !== 0, 'Quantity cannot be zero'),
  source: z.enum(['purchase', 'consumption', 'adjustment', 'return', 'order']),
  referenceId: z.string().optional().nullable(),
  notes: optStr,
});
export const sizeFieldInput = z.object({
  name: z.string().trim().min(1).max(60),
  displayName: z.string().trim().min(1).max(80),
  category: optStr,
  unit: z.string().max(10).optional().nullable(),
  sort: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});
export const sizeTemplateInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: optStr,
  garmentType: optStr,
  isActive: z.boolean().optional(),
  fields: z.array(z.object({ fieldId: uuid, required: z.boolean().default(false), sort: z.coerce.number().int().default(0) })),
});
export const stageDefInput = z.object({
  key: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80),
  shortLabel: z.string().trim().max(20).optional().nullable(),
  defaultPersonType: z.enum(STAFF_TYPES).optional().nullable(),
  sort: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});
export const workflowTemplateInput = z.object({
  name: z.string().trim().min(1).max(60),
  stages: z.array(z.string().min(1)).min(1),
});

// ---------------- Customers ----------------
export const customerInput = z.object({
  salutation: z.string().max(10).optional().nullable(),
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  lastName: z.string().trim().max(80).optional().nullable(),
  dob: isoDate.optional().nullable().or(z.literal('')),
  phone,
  whatsapp: optStr,
  email: z.string().email().optional().nullable().or(z.literal('')),
  addressLine1: optStr,
  addressLine2: optStr,
  city: optStr,
  state: optStr,
  pincode: z.string().max(10).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  branchId: uuid.optional().nullable(),
});
export const customerUpdate = patchOf(customerInput);
export const blacklistInput = z.object({ reason: z.string().trim().min(2).max(200), notes: optStr });
export const sizeProfileInput = z.object({
  templateId: uuid.optional().nullable(),
  garmentType: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  measurements: z.record(z.string(), z.union([z.string(), z.number()])),
  notes: optStr,
  reason: optStr,
});
export const sizeProfileUpdate = patchOf(sizeProfileInput);

// ---------------- Orders ----------------
export const garmentImageInput = z.object({ kind: z.enum(['reference', 'customer', 'cloth']), key: z.string().min(1) });

export const garmentInput = z.object({
  name: z.string().trim().min(1).max(160),
  categoryId: uuid.optional().nullable(),
  itemId: uuid.optional().nullable(),
  priority: z.enum(['normal', 'high']).default('normal'),
  estimatedDelivery: isoDate.optional().nullable(),
  measurementSource: z.enum(['profile', 'manual', 'none']).default('none'),
  sizeProfileId: uuid.optional().nullable(),
  templateId: uuid.optional().nullable(),
  measurements: z.record(z.string(), z.union([z.string(), z.number()])).optional().nullable(),
  fabricSource: z.enum(['customer', 'shop']).default('customer'),
  fabricId: uuid.optional().nullable(),
  fabricMeters: z.coerce.number().min(0).optional().nullable(),
  fabricPricePaise: paise.optional().nullable(),
  fabricSufficiency: z.enum(['sufficient', 'insufficient', 'unknown']).optional().nullable(),
  fabricNotes: optStr,
  additionalInfo: z.string().max(2000).optional().nullable(),
  priceMinPaise: paise.default(0),
  priceMaxPaise: paise.default(0),
  customMinPaise: paise.optional().nullable(),
  customMaxPaise: paise.optional().nullable(),
  additionalChargesPaise: paise.optional().nullable(),
  quantity: z.coerce.number().min(0.01).default(1),
  discountType: z.enum(['none', 'flat', 'percentage']).default('none'),
  discountValue: z.coerce.number().min(0).default(0),
  stages: z.array(z.string().min(1)).min(1, 'Add at least one workflow stage'),
  images: z.array(garmentImageInput).optional(),
});
export type GarmentInput = z.infer<typeof garmentInput>;

export const paymentInput = z.object({
  amountPaise: z.coerce.number().int().min(1, 'Enter an amount'),
  method: z.enum(PAYMENT_METHODS),
  paidAt: z.string().optional().nullable(),
  referenceNumber: optStr,
  notes: optStr,
});
export type PaymentInput = z.infer<typeof paymentInput>;

export const orderCreate = z.object({
  customerId: uuid,
  branchId: uuid.optional().nullable(),
  deliveryDate: isoDate,
  billNotes: z.string().max(2000).optional().nullable(),
  isRush: z.boolean().optional(),
  garments: z.array(garmentInput).min(1, 'Add at least one garment'),
  payments: z.array(paymentInput).optional(),
  draftId: uuid.optional().nullable(),
});
export type OrderCreate = z.infer<typeof orderCreate>;

export const orderUpdate = z.object({
  deliveryDate: isoDate.optional(),
  billNotes: z.string().max(2000).optional().nullable(),
  isRush: z.boolean().optional(),
});
export const orderCancel = z.object({ reason: z.string().trim().min(2).max(500) });
export const lockPriceInput = z.object({
  garments: z.array(z.object({ garmentId: uuid, finalPricePaise: paise })).min(1),
});
export const draftInput = z.object({
  customerId: uuid.optional().nullable(),
  data: z.record(z.string(), z.any()),
  progressPercent: z.coerce.number().int().min(0).max(100).optional(),
});
export const garmentUpdate = patchOf(garmentInput);

// ---------------- Production ----------------
export const assignmentsInput = z.object({
  assignments: z.array(z.object({ stageKey: z.string().min(1), personId: uuid.nullable() })).min(1),
});
export const completeStageInput = z.object({ expectedStage: z.string().optional().nullable() });
export const publicScanInput = z.object({ expectedStage: z.string().min(1), pin: z.string().optional().nullable() });

export const vendorInput = z.object({
  name: z.string().trim().min(2).max(120),
  mobile: optStr,
  specialization: optStr,
  address: optStr,
  notes: optStr,
  isActive: z.boolean().optional(),
});
// live Outsourcing.status: Given, In Progress, Received, Completed, Pending
export const OUTSOURCING_STATUSES = ['given', 'in_progress', 'received', 'completed', 'pending'] as const;
export const VENDOR_SPECIALIZATIONS = ['Stitching', 'Embroidery', 'Alteration', 'Finishing', 'Other'] as const;
export const outsourcingInput = z.object({
  orderId: uuid.optional().nullable(),
  garmentId: uuid.optional().nullable(),
  vendorId: uuid,
  description: optStr,
  givenDate: isoDate,
  expectedDate: isoDate.optional().nullable(),
  returnedDate: isoDate.optional().nullable(),
  status: z.enum(OUTSOURCING_STATUSES).default('given'),
  amountPaise: paise.optional().nullable(),
  imageKey: optStr,
  notes: optStr,
});
export const SOURCING_STATUSES = ['to_start', 'in_progress', 'ordered', 'delivered', 'delayed'] as const;
export const sourcingInput = z.object({
  orderId: uuid.optional().nullable(),
  clientLabel: optStr,
  productName: z.string().trim().min(1).max(160),
  type: z.enum(['fabrics', 'trims', 'accessories', 'embroidery']).default('fabrics'), // live Sourcing.type
  quantity: z.coerce.number().min(0).default(1),
  unit: z.string().max(20).optional().nullable(),
  amountPaise: paise.optional().nullable(),
  status: z.enum(SOURCING_STATUSES).default('to_start'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'), // live Sourcing.priority
  supplier: optStr,
  deliveryDate: isoDate.optional().nullable(),
  notes: optStr,
});

// ---------------- Billing & finance ----------------
export const invoiceCreate = z.object({
  orderId: uuid,
  discountType: z.enum(['none', 'flat', 'percentage']).default('none'),
  discountValue: z.coerce.number().min(0).default(0),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  dueDate: isoDate.optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  materialCostPaise: paise.optional(),
  labourCostPaise: paise.optional(),
  outsourcingCostPaise: paise.optional(),
  issue: z.boolean().default(true),
});
export const invoiceUpdate = z.object({
  notes: z.string().max(2000).optional().nullable(),
  dueDate: isoDate.optional().nullable(),
  status: z.enum(['issued']).optional(),
});
export const invoiceCancel = z.object({ reason: z.string().trim().min(2).max(500) });

export const TRANSACTION_CATEGORIES = {
  income: ['customer-advance', 'full-payment', 'part-payment', 'fabric-sale', 'project-payment', 'other-income'],
  expense: ['salary', 'electricity', 'travel', 'material-purchase', 'rent', 'maintenance', 'other-expense'],
} as const;
/** Labels as the live Banking screens show them. */
export const TRANSACTION_CATEGORY_LABELS: Record<string, string> = {
  'customer-advance': 'Advance Payment',
  'full-payment': 'Full Payment',
  'part-payment': 'Partial Payment',
  'fabric-sale': 'Fabric Sale (Extra)',
  'project-payment': 'Project Payment',
  'other-income': 'Other Income',
  salary: 'Employee Salary',
  electricity: 'Electricity Bill',
  travel: 'Travel',
  'material-purchase': 'Material Purchase',
  rent: 'Rent',
  maintenance: 'Maintenance',
  'other-expense': 'Other Expense',
};
const transactionFields = {
  category: z.string().trim().min(1).max(60),
  customCategory: optStr,
  amountPaise: z.coerce.number().int().min(1, 'Amount must be more than zero'),
  method: z.enum(PAYMENT_METHODS),
  occurredAt: z.string().trim().max(40).optional().nullable(),
  description: z.string().max(1000).optional().nullable(),
  referenceNumber: optStr,
};
function checkCategory(type: 'income' | 'expense', v: { category?: string; customCategory?: string | null }, c: z.RefinementCtx) {
  if (v.category === undefined) return;
  if (!(TRANSACTION_CATEGORIES[type] as readonly string[]).includes(v.category))
    c.addIssue({ code: 'custom', path: ['category'], message: `Invalid ${type} category` });
  else if (v.category.startsWith('other-') && !v.customCategory?.trim())
    c.addIssue({ code: 'custom', path: ['customCategory'], message: `Please specify the ${type} category` });
}
export const transactionInput = z
  .object({
    type: z.enum(['income', 'expense']),
    ...transactionFields,
    orderId: uuid.optional().nullable(),
    customerId: uuid.optional().nullable(),
    personId: uuid.optional().nullable(),
  })
  .superRefine((v, c) => checkCategory(v.type, v, c));
/** Type, order, customer and staff links are fixed after creation (live). */
export const transactionUpdate = patchOf(z.object(transactionFields));
export const transactionCategoryCheck = checkCategory;
export const transactionBulkDelete = z.object({ ids: z.array(uuid).min(1).max(500) });
export const TRANSACTION_PERIODS = ['today', 'week', 'month', 'year', 'all'] as const;
export const REPORT_TYPES = ['sales', 'production', 'staff-performance', 'financial', 'customer-analytics', 'inventory'] as const;

// ---------------- HR ----------------
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM').optional().nullable().or(z.literal(''));
export const attendanceInput = z.object({
  personId: uuid,
  date: isoDate,
  status: z.enum(ATTENDANCE_STATUSES),
  checkIn: hhmm,
  checkOut: hhmm,
  overtimeHours: z.coerce.number().min(0).max(24).optional().nullable(),
  remarks: optStr,
});
export const attendanceUpdate = patchOf(attendanceInput.omit({ personId: true }));
/** Mark many people for one day; an existing mark for that person and day is replaced (live "mark all"). */
export const attendanceBulk = z.object({ records: z.array(attendanceInput).min(1).max(500) });
export const ATTENDANCE_STATUS_LABELS: Record<string, string> = { present: 'Present', absent: 'Absent', leave: 'Leave', half_day: 'Half Day', late: 'Late' };
export const LEAVE_TYPES = ['sick', 'casual', 'paid', 'emergency', 'half_day'] as const;
export const LEAVE_TYPE_LABELS: Record<string, string> = { sick: 'Sick', casual: 'Casual', paid: 'Paid', emergency: 'Emergency', half_day: 'Half Day' };
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export const leaveInput = z
  .object({
    personId: uuid,
    type: z.enum(LEAVE_TYPES),
    startDate: isoDate,
    endDate: isoDate,
    reason: z.string({ error: 'Please give a reason' }).trim().min(2, 'Please give a reason').max(500),
  })
  .refine((v) => v.endDate >= v.startDate, { message: 'End date cannot be before start date', path: ['endDate'] });
export const leaveDecision = z.object({ note: optStr });
const holiday = z.union([isoDate.transform((date) => ({ date, name: '' })), z.object({ date: isoDate, name: z.string().trim().max(80).default('') })]);
/** month/year empty = the shop's default settings, used for any month without its own (live). */
export const payrollConfigInput = z.object({
  month: z.coerce.number().int().min(1).max(12).optional().nullable(),
  year: z.coerce.number().int().min(2000).max(2100).optional().nullable(),
  workingDays: z.coerce.number().int().min(1).max(31).default(26),
  weeklyOffs: z.array(z.coerce.number().int().min(0).max(6)).default([0]),
  holidays: z.array(holiday).default([]),
  overtimeRatePaise: paise.default(100_00),
  latePenaltyPaise: paise.default(50_00),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  minOvertimeThreshold: z.coerce.number().min(0).max(24).default(0.5),
  maxOvertimePerDay: z.coerce.number().min(0).max(24).default(4),
});
export const payrollPeriod = z.object({
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2000).max(2100),
  personIds: z.array(uuid).optional(),
});
export const SALARY_PAYMENT_TYPES = ['payroll_salary', 'advance_salary', 'bonus', 'overtime', 'incentive', 'deduction_adjustment'] as const;
export const SALARY_PAYMENT_TYPE_LABELS: Record<string, string> = {
  payroll_salary: 'Payroll Salary',
  advance_salary: 'Advance Salary',
  bonus: 'Bonus',
  overtime: 'Overtime',
  incentive: 'Incentive',
  deduction_adjustment: 'Deduction Adjustment',
};
export const salaryPayInput = z.object({
  salaryId: uuid,
  type: z.enum(SALARY_PAYMENT_TYPES).default('payroll_salary'),
  amountPaise: z.coerce.number().int().min(100, 'Amount must be at least ₹1'),
  method: z.enum(PAYMENT_METHODS),
  notes: optStr,
});
export const payrollUnlock = z.object({ reason: z.string({ error: 'Unlock reason is required' }).trim().min(2, 'Unlock reason is required').max(500) });

// ---------------- Platform ----------------
export const uploadUrlInput = z.object({
  fileName: z.string().min(1).max(200),
  mime: z.string().regex(/^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/, 'Only images and PDFs are allowed'),
  size: z.coerce.number().int().min(1).max(10 * 1024 * 1024, 'Max file size is 10 MB'),
  entityType: z.string().max(40).optional().nullable(),
  entityId: z.string().max(64).optional().nullable(),
});
export const whatsappTemplateUpdate = patchOf(z.object({ body: z.string().min(1).max(1600), isActive: z.boolean() }));
export const subscriptionCreate = z.object({ plan: z.enum(['starter', 'growth', 'pro']) });
export const adminOrgUpdate = patchOf(
  z.object({
    plan: z.enum(['trial', 'starter', 'growth', 'pro']),
    status: z.enum(['active', 'suspended', 'past_due']),
    trialEndsAt: z.string().nullable(),
  }),
);
export const adminOrgProfileUpdate = patchOf(
  z.object({
    shopName: z.string().trim().min(2).max(120),
    businessType: optStr,
    ownerName: optStr,
    ownerAccountName: z.string().trim().min(2).max(120),
    ownerEmail: z.string().trim().email('Enter a valid email').max(160),
    phone: optStr,
    email: z.string().trim().email('Enter a valid email').max(160).nullable().or(z.literal('')),
    address: optStr,
    gstin: optStr,
    timezone: z.string().trim().min(3).max(60),
    currency: z.string().trim().min(3).max(8),
    pricingMode: z.enum(['range', 'fixed']),
    invoicePrefix: z.string().trim().min(1).max(10),
    invoiceTaxPercent: z.coerce.number().min(0).max(100),
  }),
);
export const adminOrderStatusUpdate = z.object({
  status: z.enum(ORDER_STATUSES),
  reason: z.string().trim().max(500).optional().nullable(),
});
export const adminOrgsQuery = z.object({
  search: z.string().trim().max(100).optional(),
  plan: z.enum(['all', 'trial', 'starter', 'growth', 'pro']).optional(),
  status: z.enum(['all', 'active', 'suspended', 'past_due']).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
export const adminOrgOrdersQuery = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['all', ...ORDER_STATUSES]).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export { z };
