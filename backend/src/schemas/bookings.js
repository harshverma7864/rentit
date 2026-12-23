const { z } = require('zod');

const dateString = z.string().refine(v => !Number.isNaN(Date.parse(v)), 'Must be a valid date');

const createBookingSchema = z.object({
  body: z.object({
    itemId: z.string().uuid(),
    startDate: dateString,
    endDate: dateString,
    deliveryOption: z.enum(['pickup', 'delivery', 'in_app_delivery']).optional(),
    renterNote: z.string().max(2000).optional(),
    quantity: z.number().int().positive().optional(),
    scheduledPickupTime: dateString.optional(),
    eventDate: dateString.optional(),
    renterSize: z.string().optional(),
    sizeDetails: z.record(z.string(), z.any()).optional(),
    alterationRequests: z.string().optional(),
  }),
});

const respondBookingSchema = z.object({
  body: z.object({
    status: z.enum(['accepted', 'rejected']),
    ownerNote: z.string().optional(),
    estimatedDeliveryTime: z.string().optional(),
  }),
});

const negotiateSchema = z.object({
  body: z.object({
    proposedPrice: z.number().positive().max(10000000),
    message: z.string().optional(),
  }),
});

const deliveryStatusSchema = z.object({
  body: z.object({
    deliveryStatus: z.enum(['pending', 'out_for_delivery', 'delivered']),
  }),
});

const returnStatusSchema = z.object({
  body: z.object({
    returnStatus: z.enum(['pending', 'returned', 'damaged']),
    returnNote: z.string().optional(),
    depositAction: z.string().optional(),
    deductionAmount: z.number().nonnegative().optional(),
  }),
});

const confirmReceiptSchema = z.object({
  body: z.object({}).passthrough(),
});

const requestReturnSchema = z.object({
  body: z.object({}).passthrough(),
});

module.exports = {
  createBookingSchema,
  respondBookingSchema,
  negotiateSchema,
  deliveryStatusSchema,
  returnStatusSchema,
  confirmReceiptSchema,
  requestReturnSchema,
};
