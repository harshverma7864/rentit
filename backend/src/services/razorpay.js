const Razorpay = require('razorpay');
const crypto = require('crypto');

let instance = null;

function getInstance() {
  if (!instance) {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
    instance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return instance;
}

function requireInstance() {
  const razorpay = getInstance();
  if (!razorpay) throw new Error('Payments are not configured');
  return razorpay;
}

// Razorpay rejects receipts longer than 40 characters, so the user id goes in notes.
async function createWalletOrder(userId, amountInPaise) {
  const receipt = `w_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
  return requireInstance().orders.create({
    amount: amountInPaise,
    currency: 'INR',
    receipt,
    notes: { userId, purpose: 'wallet_topup' },
  });
}

const fetchOrder = (orderId) => requireInstance().orders.fetch(orderId);
const fetchPayment = (paymentId) => requireInstance().payments.fetch(paymentId);
const capturePayment = (paymentId, amount, currency) => requireInstance().payments.capture(paymentId, amount, currency);

const hmacMatches = (secret, payload, signature) => {
  if (!secret || !signature) return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(payload).digest('hex'));
  const given = Buffer.from(String(signature));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};

const verifySignature = (orderId, paymentId, signature) =>
  hmacMatches(process.env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`, signature);

const verifyWebhookSignature = (rawBody, signature) =>
  hmacMatches(process.env.RAZORPAY_WEBHOOK_SECRET, rawBody, signature);

module.exports = {
  getInstance, createWalletOrder, fetchOrder, fetchPayment, capturePayment, verifySignature, verifyWebhookSignature,
};
