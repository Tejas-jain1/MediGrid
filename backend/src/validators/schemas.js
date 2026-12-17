import { z } from 'zod';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be a valid YYYY-MM-DD date');

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(120),
    email: z.string().trim().email('Valid email address is required').max(160),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    confirmPassword: z.string().optional(),
    phcId: z.string().trim().min(2, 'PHC selection is required').max(40),
    phcName: z.string().trim().max(150).optional(),
    district: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    requestedRole: z.string().trim().optional(),
    role: z.string().trim().optional(),
    contactNumber: z.string().trim().max(30).optional(),
    mobile: z.string().trim().max(30).optional(),
    designation: z.string().trim().max(120).optional(),
    staffId: z.string().trim().max(60).optional(),
  })
  .refine(
    (d) => d.confirmPassword === undefined || d.password === d.confirmPassword,
    { message: 'Password and Confirm Password do not match', path: ['confirmPassword'] }
  );

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(10, 'Reset token is required'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().optional(),
  })
  .refine(
    (d) => d.confirmPassword === undefined || d.newPassword === d.confirmPassword,
    { message: 'Passwords do not match', path: ['confirmPassword'] }
  );

export const createPhcSchema = z.object({
  id: z.string().trim().min(3).max(40).optional(),
  name: z.string().trim().min(2).max(160),
  district: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100).default('Rajasthan'),
  address: z.string().trim().min(4).max(300),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  contactPerson: z.string().trim().min(2).max(120),
  contactPhone: z.string().trim().min(5).max(30),
  contactEmail: z.string().trim().email(),
  populationServed: z.coerce.number().int().min(0).default(25000),
});

export const updatePhcSchema = createPhcSchema.partial().omit({ id: true });

export const createMedicineSchema = z.object({
  id: z.string().trim().min(3).max(40).optional(),
  name: z.string().trim().min(2).max(160),
  genericName: z.string().trim().max(160).optional(),
  strength: z.string().trim().min(1).max(60).default('500 mg'),
  dosageForm: z.string().trim().min(1).max(60).default('Tablet'),
  equivalentGroup: z.string().trim().max(80).nullable().optional(),
  category: z.string().trim().min(2).max(100),
  unit: z.string().trim().min(1).max(40).default('tablets'),
  minStockThreshold: z.coerce.number().int().min(0).default(100),
  supplier: z.string().trim().min(2).max(160),
  seasonalTag: z.string().trim().max(80).default('General'),
});

export const updateMedicineSchema = createMedicineSchema.partial().omit({ id: true });

export const createBatchSchema = z
  .object({
    batchNumber: z.string().trim().min(2, 'Batch number is required').max(60),
    phcId: z.string().trim().min(2).max(40).optional(),
    medicineId: z.string().trim().min(2, 'Medicine ID is required').max(40),
    quantity: z.coerce.number().int().min(0, 'Quantity cannot be negative'),
    manufacturingDate: isoDate,
    expiryDate: isoDate,
  })
  .refine((d) => d.expiryDate >= d.manufacturingDate, {
    message: 'Expiry date must be on or after manufacturing date',
    path: ['expiryDate'],
  });

export const updateBatchSchema = z.object({
  quantity: z.coerce.number().int().min(0, 'Quantity cannot be negative').optional(),
  delta: z.coerce.number().int().optional(),
  manufacturingDate: isoDate.optional(),
  expiryDate: isoDate.optional(),
});

export const createConsumptionSchema = z.object({
  phcId: z.string().trim().min(2).max(40).optional(),
  medicineId: z.string().trim().min(2).max(40),
  logDate: isoDate.optional(),
  unitsConsumed: z.coerce.number().int().min(0, 'Consumed units cannot be negative'),
});

export const recommendRedistributionSchema = z.object({
  scenario: z.enum(['baseline', 'dengue', 'malaria', 'monsoon']).optional(),
});

export const rejectReasonSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const executeTransferBodySchema = z.object({
  recommendationKey: z.string().trim().min(1).optional(),
  fromPhcId: z.string().trim().min(2),
  toPhcId: z.string().trim().min(2),
  medicineId: z.string().trim().min(2),
  batchId: z.string().trim().optional(),
  batchNumber: z.string().trim().min(1),
  quantity: z.coerce.number().int().positive('Transfer quantity must be positive'),
  reason: z.string().trim().max(400).optional(),
});

export const aiExplainSchema = z.object({
  contextType: z.enum(['alert', 'expiry', 'forecast', 'redistribution']),
  id: z.string().trim().max(160).optional(),
  scenario: z.enum(['baseline', 'dengue', 'malaria', 'monsoon']).optional(),
  payload: z.record(z.string(), z.any()).optional().default({}),
});

export const approveRecommendationSchema = z.object({
  note: z.string().trim().max(300).optional(),
});
