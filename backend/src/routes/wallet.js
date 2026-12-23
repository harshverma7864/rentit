const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { payForBookingSchema, createOrderSchema, verifyPaymentSchema } = require('../schemas/wallet');
const {
  getWallet, payForBooking, createOrder, verifyPayment, razorpayWebhook,
} = require('../controllers/walletController');

router.get('/', auth, getWallet);
router.post('/pay', auth, validate(payForBookingSchema), payForBooking);
router.post('/create-order', auth, validate(createOrderSchema), createOrder);
router.post('/verify-payment', auth, validate(verifyPaymentSchema), verifyPayment);
router.post('/razorpay-webhook', razorpayWebhook);

module.exports = router;
