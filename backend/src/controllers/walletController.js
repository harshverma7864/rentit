const { Op } = require('sequelize');
const { Booking, WalletTransaction } = require('../models');
const sequelize = require('../config/database');
const razorpay = require('../services/razorpay');
const { lockWallet, applyToWallet, getWalletWithTransactions } = require('../services/wallet');
const { rentalAmount } = require('../services/bookingRules');
const { HttpError, sendError } = require('../utils/httpError');

exports.getWallet = async (req, res) => {
  try {
    res.json({ wallet: await getWalletWithTransactions(req.user.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// The platform holds rental + deposit until the booking is completed or cancelled.
exports.payForBooking = async (req, res) => {
  try {
    const { bookingId } = req.body;
    const booking = await sequelize.transaction(async (t) => {
      const b = await Booking.findOne({
        where: { id: bookingId, renterId: req.user.id }, transaction: t, lock: t.LOCK.UPDATE,
      });
      if (!b) throw new HttpError(404, 'Booking not found');
      if (b.paymentStatus === 'paid') throw new HttpError(400, 'Already paid');
      if (b.status !== 'accepted') throw new HttpError(400, 'Booking must be accepted first');

      const rental = rentalAmount(b);
      await applyToWallet({
        userId: req.user.id,
        amount: -(rental + b.securityDeposit),
        type: 'payment',
        bookingId,
        description: `Payment for booking (Rental: ₹${rental}, Deposit: ₹${b.securityDeposit})`,
      }, t);
      await b.update({
        paymentStatus: 'paid',
        paymentDate: new Date(),
        securityDepositStatus: 'paid',
        status: 'active',
        deliveryStatus: b.deliveryOption === 'pickup' ? 'none' : 'pending',
      }, { transaction: t });
      return b;
    });
    res.json({ wallet: await getWalletWithTransactions(req.user.id), booking });
  } catch (error) {
    sendError(res, error);
  }
};

exports.createOrder = async (req, res) => {
  try {
    const order = await razorpay.createWalletOrder(req.user.id, Math.round(req.body.amount * 100));
    res.json({
      orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error('[Razorpay] create order failed:', error.error?.description || error.message);
    res.status(502).json({ error: 'Could not start the payment. Please try again.' });
  }
};

// Credits a captured payment exactly once. The wallet row lock makes the
// callback and the webhook take turns, so the duplicate check is reliable.
const creditPayment = async ({ paymentId, orderId, expectedUserId }) => {
  const order = await razorpay.fetchOrder(orderId);
  const userId = order.notes?.userId;
  if (!userId || order.notes?.purpose !== 'wallet_topup') throw new HttpError(400, 'Unknown payment order');
  if (expectedUserId && expectedUserId !== userId) throw new HttpError(403, 'This payment belongs to another account');

  let payment = await razorpay.fetchPayment(paymentId);
  if (payment.order_id !== orderId) throw new HttpError(400, 'Payment does not match the order');
  if (payment.status === 'authorized') {
    payment = await razorpay.capturePayment(paymentId, payment.amount, payment.currency);
  }
  if (payment.status !== 'captured') throw new HttpError(400, 'Payment is not complete yet');

  return sequelize.transaction(async (t) => {
    const wallet = await lockWallet(userId, t);
    const done = await WalletTransaction.findOne({
      where: { walletId: wallet.id, description: { [Op.like]: `%${paymentId}` } }, transaction: t,
    });
    if (done) return false;
    await applyToWallet({
      userId, amount: payment.amount / 100, type: 'credit', description: `Razorpay payment ${paymentId}`,
    }, t);
    return true;
  });
};

exports.verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
    if (!razorpay.verifySignature(orderId, paymentId, signature)) {
      throw new HttpError(400, 'Payment verification failed');
    }
    await creditPayment({ paymentId, orderId, expectedUserId: req.user.id });
    res.json({ wallet: await getWalletWithTransactions(req.user.id) });
  } catch (error) {
    if (error instanceof HttpError) return sendError(res, error);
    console.error('[Razorpay] verify failed:', error.error?.description || error.message);
    res.status(502).json({ error: 'We could not confirm the payment yet. If money was taken, contact support before paying again.' });
  }
};

exports.razorpayWebhook = async (req, res) => {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) return res.status(503).json({ error: 'Webhook is not configured' });
  if (!razorpay.verifyWebhookSignature(req.rawBody || '', req.headers['x-razorpay-signature'])) {
    return res.status(400).json({ error: 'Invalid signature' });
  }
  try {
    if (req.body.event !== 'payment.captured') return res.json({ status: 'ignored' });
    const payment = req.body.payload.payment.entity;
    if (!payment.order_id) return res.json({ status: 'ignored' });
    const credited = await creditPayment({ paymentId: payment.id, orderId: payment.order_id });
    res.json({ status: credited ? 'ok' : 'already_processed' });
  } catch (error) {
    if (error instanceof HttpError) return res.json({ status: 'ignored', reason: error.message });
    console.error('[Razorpay Webhook]', error.message);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
};
