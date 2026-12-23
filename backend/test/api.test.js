// Integration tests. They need an empty, migrated Postgres database:
//   DATABASE_URL=postgres://... npm run migrate && npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.JWT_SECRET ||= 'test-secret';
process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
process.env.RAZORPAY_KEY_SECRET = 'key-secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'hook-secret';
process.env.IMAGE_UPLOAD_URL = 'http://127.0.0.1:1/none';

const razorpay = require('../src/services/razorpay');
const orders = {};
const payments = {};
razorpay.createWalletOrder = async (userId, amount) => {
  const id = `order_${crypto.randomBytes(4).toString('hex')}`;
  return (orders[id] = { id, amount, currency: 'INR', notes: { userId, purpose: 'wallet_topup' } });
};
razorpay.fetchOrder = async (id) => orders[id];
razorpay.fetchPayment = async (id) => payments[id];
razorpay.capturePayment = async (id) => (payments[id] = { ...payments[id], status: 'captured' });
const firebase = require('../src/services/firebase');
const phones = { tokA: { uid: 'uidA', phone_number: '+919000000009' }, tokB: { uid: 'uidB', phone_number: '+919111111111' } };
Object.defineProperty(firebase, 'auth', { value: () => ({ verifyIdToken: async (t) => phones[t] }) });

const app = require('../src/index');
const { sequelize, User, Item, Wallet, Booking, WalletTransaction, SellerApplication } = require('../src/models');
let server, base, owner, renter, other;

const call = async (method, path, who, body, headers = {}) => {
  const isForm = body instanceof FormData;
  const res = await fetch(base + path, {
    method, redirect: 'manual',
    headers: { ...(isForm || !body ? {} : { 'Content-Type': 'application/json' }), ...(who ? { Authorization: `Bearer ${who.token}` } : {}), ...headers },
    body: isForm ? body : body && JSON.stringify(body),
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { text }; }
  return { status: res.status, ...json };
};
const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
const balance = async (u) => (await call('GET', '/api/wallet', u)).wallet.balance;
const sign = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('hex');
const register = async (name, phone) => {
  const r = await call('POST', '/api/auth/register', null, { name, email: `${name}@test.in`, password: 'secret12', phone });
  assert.equal(r.status, 201);
  return { id: r.user.id, token: r.token };
};
const makeItem = async (extra = {}) => {
  const r = await call('POST', '/api/items', owner, {
    title: 'Canon R6', description: 'Mirrorless camera', category: 'cameras', pricePerDay: 500, securityDeposit: 2000,
    deliveryAvailable: true, deliveryFee: 100, locationAddress: '12 Secret Street', locationCity: 'Delhi', ...extra,
  });
  assert.equal(r.status, 201, r.error);
  await Item.update({ approvalStatus: 'approved' }, { where: { id: r.item.id } });
  return r.item.id;
};
// Midnight-aligned dates give exact day counts
const start = new Date(Date.UTC(2100, 0, 1));
const on = (n) => new Date(start.getTime() + n * 864e5).toISOString();
const book = (itemId, a = 0, b = 2, who = renter, extra = {}) =>
  call('POST', '/api/bookings', who, { itemId, startDate: on(a), endDate: on(b), ...extra });
const paidBooking = async (extra) => {
  const itemId = await makeItem();
  const { booking } = await book(itemId, 0, 2, renter, extra);
  assert.equal((await call('PATCH', `/api/bookings/${booking.id}/respond`, owner, { status: 'accepted' })).status, 200);
  assert.equal((await call('POST', '/api/wallet/pay', renter, { bookingId: booking.id })).status, 200);
  return booking;
};

before(async () => {
  const name = sequelize.config.database;
  assert.match(name, /test/, 'Refusing to run: the database name must contain "test"');
  await sequelize.query('TRUNCATE users, items, bookings CASCADE');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  owner = await register('owner', '9000000001');
  renter = await register('renter', '9000000002');
  other = await register('other', '9000000003');
  await User.update({ role: 'seller', isSeller: true }, { where: { id: owner.id } });
  await call('GET', '/api/subscription', owner);
  await sequelize.query('UPDATE subscriptions SET free_listings_remaining = 100');
  await call('GET', '/api/wallet', renter);
  await Wallet.update({ balance: 100000 }, { where: { userId: renter.id } });
});
after(async () => { server.close(); await sequelize.close(); });

test('money is sent as JSON numbers', async () => {
  const id = await makeItem();
  const { item } = await call('GET', `/api/items/${id}`);
  assert.strictEqual(item.pricePerDay, 500);
  assert.strictEqual((await call('GET', '/api/wallet', renter)).wallet.balance, 100000);
});

test('the free top-up and repeat refund endpoints are gone', async () => {
  assert.equal((await call('POST', '/api/wallet/add', renter, { amount: 500 })).status, 404);
  assert.equal((await call('POST', '/api/wallet/refund', renter, { bookingId: crypto.randomUUID() })).status, 404);
});

test('Razorpay credits once, only to the payer', async () => {
  const { orderId } = await call('POST', '/api/wallet/create-order', other, { amount: 250 });
  payments.pay_1 = { id: 'pay_1', order_id: orderId, amount: 25000, currency: 'INR', status: 'authorized' };
  const body = { razorpay_order_id: orderId, razorpay_payment_id: 'pay_1', razorpay_signature: sign('key-secret', `${orderId}|pay_1`) };
  assert.equal((await call('POST', '/api/wallet/verify-payment', other, { ...body, razorpay_signature: 'bad' })).status, 400);
  assert.equal((await call('POST', '/api/wallet/verify-payment', renter, body)).status, 403);
  const hook = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: orderId } } } };
  const sig = { 'x-razorpay-signature': sign('hook-secret', JSON.stringify(hook)) };
  await Promise.all([1, 2, 3].flatMap(() => [
    call('POST', '/api/wallet/verify-payment', other, body), call('POST', '/api/wallet/razorpay-webhook', null, hook, sig),
  ]));
  assert.equal(await balance(other), 250);
  assert.equal((await call('POST', '/api/wallet/razorpay-webhook', null, hook, { 'x-razorpay-signature': 'x' })).status, 400);
});

test('payment is held, then released on completion by the owner only', async () => {
  const [r0, o0] = [await balance(renter), await balance(owner)];
  const b = await paidBooking();
  assert.equal(b.totalPrice, 1000);
  assert.equal(await balance(renter), r0 - 3000);
  assert.equal(await balance(owner), o0);
  assert.equal((await call('PATCH', `/api/bookings/${b.id}/complete`, renter)).status, 403);
  const results = await Promise.all([1, 2, 3].map(() => call('PATCH', `/api/bookings/${b.id}/complete`, owner)));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.equal(await balance(renter), r0 - 1000);
  assert.equal(await balance(owner), o0 + 1000);
});

test('double payment is refused', async () => {
  const itemId = await makeItem();
  const { booking } = await book(itemId);
  await call('PATCH', `/api/bookings/${booking.id}/respond`, owner, { status: 'accepted' });
  const r0 = await balance(renter);
  const res = await Promise.all([1, 2, 3].map(() => call('POST', '/api/wallet/pay', renter, { bookingId: booking.id })));
  assert.equal(res.filter(r => r.status === 200).length, 1);
  assert.equal(await balance(renter), r0 - 3000);
});

test('cancelling creates no money', async () => {
  const [r0, o0] = [await balance(renter), await balance(owner)];
  const b = await paidBooking();
  assert.equal((await call('PATCH', `/api/bookings/${b.id}/cancel`, renter)).status, 200);
  assert.deepEqual([await balance(renter), await balance(owner)], [r0, o0]);
  assert.equal((await call('PATCH', `/api/bookings/${b.id}/cancel`, renter)).status, 400);
});

test('cancelling while out for delivery pays the owner the delivery fee', async () => {
  const [r0, o0] = [await balance(renter), await balance(owner)];
  const b = await paidBooking({ deliveryOption: 'delivery' });
  await call('PATCH', `/api/bookings/${b.id}/delivery-status`, owner, { deliveryStatus: 'out_for_delivery' });
  await call('PATCH', `/api/bookings/${b.id}/cancel`, renter);
  assert.deepEqual([await balance(renter), await balance(owner)], [r0 - 100, o0 + 100]);
});

test('bookings paid before escrow are not paid out twice', async () => {
  const b = await paidBooking();
  const [r0, o0] = [await balance(renter), await balance(owner)];
  const w = await Wallet.findOne({ where: { userId: owner.id } });
  await WalletTransaction.create({ walletId: w.id, type: 'credit', amount: 1000, bookingId: b.id, description: 'Received rental payment (old)' });
  await call('PATCH', `/api/bookings/${b.id}/cancel`, renter);
  assert.deepEqual([await balance(renter), await balance(owner)], [r0 + 3000, o0 - 1000]);
});

test('a damage deduction reaches the owner and cannot repeat', async () => {
  const [r0, o0] = [await balance(renter), await balance(owner)];
  const b = await paidBooking();
  assert.equal((await call('PATCH', `/api/bookings/${b.id}/return-status`, renter, { returnStatus: 'damaged' })).status, 403);
  assert.equal((await call('PATCH', `/api/bookings/${b.id}/return-status`, renter, { returnStatus: 'pending' })).status, 200);
  const r = await call('PATCH', `/api/bookings/${b.id}/return-status`, owner, { returnStatus: 'damaged', deductionAmount: 1500 });
  assert.equal(r.booking.securityDepositStatus, 'deducted');
  assert.equal((await call('PATCH', `/api/bookings/${b.id}/return-status`, owner, { returnStatus: 'returned' })).status, 400);
  assert.deepEqual([await balance(renter), await balance(owner)], [r0 - 2500, o0 + 2500]);
});

test('nobody can accept their own price offer', async () => {
  const { booking } = await book(await makeItem());
  await call('PATCH', `/api/bookings/${booking.id}/negotiate`, renter, { proposedPrice: 1 });
  assert.equal((await call('PATCH', `/api/bookings/${booking.id}/accept-negotiation`, renter)).status, 403);
  await call('PATCH', `/api/bookings/${booking.id}/negotiate`, owner, { proposedPrice: 900 });
  assert.equal((await call('PATCH', `/api/bookings/${booking.id}/accept-negotiation`, owner)).status, 403);
  const r = await call('PATCH', `/api/bookings/${booking.id}/accept-negotiation`, renter);
  assert.equal(r.booking.finalPrice, 900);
  assert.equal(r.booking.negotiationHistory.length, 2);
});

test('stock is counted per date', async () => {
  const id = await makeItem({ quantity: 2 });
  const accept = (r) => call('PATCH', `/api/bookings/${r.booking.id}/respond`, owner, { status: 'accepted' });
  const [a, b, c] = [await book(id), await book(id, 1, 3, other), await book(id, 1, 2, other)];
  assert.equal((await accept(a)).status, 200);
  assert.equal((await accept(b)).status, 200);
  assert.equal((await accept(c)).status, 400);
  assert.equal((await book(id, 1, 2, other)).status, 400);
  assert.equal((await book(id, 30, 32, other)).status, 201);
  assert.equal((await Item.findByPk(id)).quantity, 2);
});

test('bad dates and delivery choices are refused', async () => {
  const id = await makeItem({ deliveryAvailable: false });
  assert.equal((await book(id, 5, 1)).status, 400);
  assert.equal((await call('POST', '/api/bookings', renter, { itemId: id, startDate: day(-9), endDate: day(-7) })).status, 400);
  assert.equal((await book(id, 0, 2, renter, { deliveryOption: 'delivery' })).status, 400);
  assert.equal((await book(id, 0, 90)).status, 400);
  assert.equal((await book(id, 0, 2, renter, { sizeDetails: { chest: 38 } })).status, 201);
});

test('contact details stay private until allowed', async () => {
  const id = await makeItem();
  for (const who of [null, renter]) {
    assert.doesNotMatch(JSON.stringify(await call('GET', `/api/items/${id}`, who)), /9000000001|Secret Street|owner@test/);
  }
  assert.doesNotMatch(JSON.stringify(await call('GET', '/api/items')), /9000000001|Secret Street|owner@test/);
  await call('POST', '/api/auth/address', owner, { addressLine1: '12 Secret Street', city: 'Delhi' });
  const profile = await call('GET', `/api/auth/user/${owner.id}`, other);
  assert.equal(profile.user.contactLocked, true);
  assert.doesNotMatch(JSON.stringify(profile), /9000000001|Secret Street|owner@test/);
  assert.equal(profile.contactViewsRemaining, 5);
  assert.equal((await call('POST', `/api/auth/user/${owner.id}/contact`, other)).contactViewsRemaining, 4);
  assert.equal((await call('POST', `/api/auth/user/${owner.id}/contact`, other)).contactViewsRemaining, 4);
  assert.equal((await call('GET', `/api/auth/user/${owner.id}`, other)).user.phone, '9000000001');
  const { booking } = await book(id);
  assert.doesNotMatch(JSON.stringify(await call('GET', `/api/bookings/${booking.id}`, renter)), /9000000001|Secret Street/);
  await call('PATCH', `/api/bookings/${booking.id}/respond`, owner, { status: 'accepted' });
  assert.match(JSON.stringify(await call('GET', `/api/bookings/${booking.id}`, renter)), /9000000001.*|Secret Street/);
});

test('editing an approved listing sends it back for review', async () => {
  const id = await makeItem();
  assert.equal((await call('PATCH', `/api/items/${id}`, owner, { pricePerDay: 600 })).item.approvalStatus, 'approved');
  assert.equal((await call('PATCH', `/api/items/${id}`, owner, { title: 'Something else' })).item.approvalStatus, 'pending_approval');
  assert.equal((await call('GET', `/api/items/${id}`)).status, 404);
  assert.equal((await call('GET', `/api/items/${id}`, owner)).status, 200);
  assert.equal((await call('PATCH', `/api/items/${id}`, owner, { pricePerDay: -5 })).status, 400);
});

test('only past renters can review an item', async () => {
  const b = await paidBooking();
  const itemId = (await Booking.findByPk(b.id)).itemId;
  assert.equal((await call('POST', `/api/reviews/item/${itemId}`, other, { rating: 1 })).status, 403);
  await call('PATCH', `/api/bookings/${b.id}/complete`, owner);
  assert.equal((await call('POST', `/api/reviews/item/${itemId}`, renter, { rating: 5 })).status, 201);
  assert.equal((await User.findByPk(owner.id)).rating, 5);
});

test('OTP login does not join an unverified password account', async () => {
  const squatter = await register('squatter', '9000000009');
  const r = await call('POST', '/api/auth/firebase-auth', null, { firebaseToken: 'tokA' });
  assert.equal(r.status, 409);
  assert.equal((await User.findByPk(squatter.id)).firebaseUid, null);
  assert.equal((await call('POST', '/api/auth/firebase-auth', null, { firebaseToken: 'tokB' })).isNewUser, true);
  assert.equal((await call('POST', '/api/auth/firebase-auth', null, { firebaseToken: 'tokB' })).isNewUser, false);
});

test('ID documents are encrypted and only admins can open them', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(500)]);
  const form = () => { const f = new FormData(); for (let i = 0; i < 4; i++) f.append('images', new Blob([jpeg], { type: 'image/jpeg' }), `${i}.jpg`); return f; };
  const r = await call('POST', '/api/auth/seller-application', renter, form());
  assert.equal(r.status, 201, r.error);
  assert.deepEqual(Object.keys(r.application).filter(k => /aadhaar|pan/i.test(k)), []);
  const row = await SellerApplication.findByPk(r.application.id);
  assert.match(row.aadhaarFront, /^enc:v1:image\/jpeg:/);
  const url = `${base}/admin/seller-applications/${row.id}/document/aadhaarFront`;
  assert.equal((await fetch(url, { redirect: 'manual' })).status, 302);
  assert.equal((await fetch(url, { redirect: 'manual', headers: { Cookie: `admin_token=${renter.token}` } })).status, 302);
  await User.update({ role: 'admin' }, { where: { id: other.id } });
  const ok = await fetch(url, { headers: { Cookie: `admin_token=${other.token}` } });
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), jpeg);
  assert.equal((await fetch(`${base}/admin/seller-applications?status=pending`, { headers: { Cookie: `admin_token=${other.token}` } })).status, 200);
});

test('boosting takes money once per boost', async () => {
  const id = await makeItem();
  await Wallet.update({ balance: 25 }, { where: { userId: owner.id } });
  const res = await Promise.all([1, 2, 3, 4].map(() => call('POST', `/api/items/${id}/boost`, owner, { tier: '30min' })));
  assert.equal(res.filter(r => r.status === 200).length, 2);
  assert.equal(await balance(owner), 5);
});

test('chat blocks contact details but not ordinary messages', () => {
  const { containsBlockedContent: blocked } = require('../src/utils/chatFilter');
  for (const t of ['call 98765 43210', '9876-54-3210', 'a@b.com', 'come to 12 road', 'come to 12 MG road', '221, 5th Main Road',
    'flat 402, Lake View', 'sector 62 Noida', 'house no. 5', '3rd floor', '14 Gandhi Nagar', 'on 24-12-2026 call 9876543210']) {
    assert.equal(blocked(t), true, `should block: ${t}`);
  }
  for (const t of ['see you on 1st', 'I can pay 1500 rs on 1st', 'from 24-12-2026 to 26-12-2026', '2026-12-24 works',
    'can you block 2 days?', 'flat 50% off', 'I will be on the road in 2 days', 'need it for 3 days, 2nd hand is fine', 'the 21st at 10 am']) {
    assert.equal(blocked(t), false, `should allow: ${t}`);
  }
});

test('distance search uses the city centre when a listing has no map location', async () => {
  const id = await makeItem({ title: 'No pin lamp', locationCity: 'Greater Noida' });
  const found = async (lat, lng, extra = '') => (await call('GET', `/api/items?latitude=${lat}&longitude=${lng}&radius=15${extra}`)).items.some(i => i.id === id);
  assert.equal(await found(28.47, 77.50), true);
  assert.equal(await found(28.47, 77.50, '&search=pin'), true);
  assert.equal(await found(19.07, 72.87), false);
});

test('both sides are told when a dispute is decided', async () => {
  const b = await paidBooking();
  const form = new FormData();
  Object.entries({ bookingId: b.id, reason: 'Other', description: 'Something broke' }).forEach(([k, v]) => form.append(k, v));
  const { dispute } = await call('POST', '/api/disputes', renter, form);
  await User.update({ role: 'admin' }, { where: { id: other.id } });
  const before = [await balance(renter), await balance(owner)];
  const decide = () => call('PATCH', `/api/admin/disputes/${dispute.id}/status`, other, { status: 'resolved', resolution: 'Refund agreed' });
  assert.equal((await decide()).status, 200);
  await decide();
  for (const who of [renter, owner]) {
    const { notifications } = await call('GET', '/api/notifications', who);
    assert.equal(notifications.filter(n => n.data?.disputeId === dispute.id && n.message.includes('Refund agreed')).length, 1);
  }
  assert.deepEqual([await balance(renter), await balance(owner)], before);
});

test('photos go to Cloudinary when it is configured', async () => {
  const realFetch = global.fetch;
  let sent;
  global.fetch = async (url, opts) => {
    if (!String(url).startsWith('https://api.cloudinary.com/')) return realFetch(url, opts);
    sent = { url: String(url), form: Object.fromEntries(opts.body) };
    return Response.json({ secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/rentpe/a.jpg' });
  };
  process.env.CLOUDINARY_URL = 'cloudinary://key:sekret@demo';
  try {
    const id = await makeItem();
    const form = new FormData();
    form.append('images', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])], { type: 'image/jpeg' }), 'a.jpg');
    const { item } = await call('PATCH', `/api/items/${id}`, owner, form);
    assert.deepEqual(item.images, ['https://res.cloudinary.com/demo/image/upload/v1/rentpe/a.jpg']);
    assert.equal(sent.url, 'https://api.cloudinary.com/v1_1/demo/image/upload');
    const f = sent.form;
    const signed = `allowed_formats=${f.allowed_formats}&folder=rentpe/items/${id}&timestamp=${f.timestamp}&transformation=${f.transformation}sekret`;
    assert.equal(f.signature, crypto.createHash('sha1').update(signed).digest('hex'));
    // The photo survives an edit, and a listing cannot be pointed at another address.
    const kept = await call('PATCH', `/api/items/${id}`, owner, { images: [...item.images, 'https://evil.example/x.jpg'] });
    assert.deepEqual(kept.item.images, item.images);
  } finally {
    global.fetch = realFetch;
    delete process.env.CLOUDINARY_URL;
  }
});
