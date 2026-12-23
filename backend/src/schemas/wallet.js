const { z } = require('zod');

const payForBookingSchema = z.object({
  body: z.object({
    bookingId: z.string().uuid(),
  }),
});

const createOrderSchema = z.object({
  body: z.object({
    amount: z.number().min(1).max(100000),
  }),
});

const verifyPaymentSchema = z.object({
  body: z.object({
    razorpay_order_id: z.string(),
    razorpay_payment_id: z.string(),
    razorpay_signature: z.string(),
  }),
});

module.exports = {
  payForBookingSchema,
  createOrderSchema,
  verifyPaymentSchema,
};
