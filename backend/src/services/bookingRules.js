const { Op } = require('sequelize');
const { Booking, WalletTransaction } = require('../models');
const { applyToWallet } = require('./wallet');
const { round2 } = require('../utils/money');

const DAY = 24 * 60 * 60 * 1000;
const HOLDS_STOCK = ['accepted', 'active'];

// Highest number of units in use at any moment between two dates.
// item.quantity is the total stock and is never changed by a booking.
const peakUnitsInUse = async ({ itemId, startDate, endDate, excludeId }, transaction) => {
  const where = {
    itemId,
    status: { [Op.in]: HOLDS_STOCK },
    startDate: { [Op.lt]: endDate },
    endDate: { [Op.gt]: startDate },
  };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const rows = await Booking.findAll({ where, attributes: ['startDate', 'endDate', 'quantity'], transaction });
  const points = [startDate, ...rows.map(r => r.startDate).filter(d => d > startDate)];
  return Math.max(0, ...points.map(p => rows
    .filter(r => r.startDate <= p && r.endDate > p)
    .reduce((sum, r) => sum + (r.quantity || 1), 0)));
};

const rentalAmount = (booking) => booking.finalPrice || booking.totalPrice;

// Bookings paid before escrow was introduced already credited the owner.
const ownerAlreadyPaid = async (booking, t) => {
  const count = await WalletTransaction.count({
    where: { bookingId: booking.id, type: 'credit', description: { [Op.like]: 'Received rental payment%' } },
    transaction: t,
  });
  return count > 0;
};

// Rental and deposit are held by the platform from payment until this runs.
// deduction is the part of the deposit kept by the owner for damage.
const settleBooking = async (booking, { deduction = 0 } = {}, t) => {
  const deposit = booking.securityDeposit;
  const kept = Math.min(Math.max(0, round2(deduction)), deposit);
  if (!(await ownerAlreadyPaid(booking, t))) {
    await applyToWallet({
      userId: booking.ownerId, amount: rentalAmount(booking), type: 'credit', bookingId: booking.id,
      description: 'Rental payment released',
    }, t);
  }
  await applyToWallet({
    userId: booking.ownerId, amount: kept, type: 'credit', bookingId: booking.id,
    description: 'Damage deduction from security deposit',
  }, t);
  await applyToWallet({
    userId: booking.renterId, amount: deposit - kept, type: 'refund', bookingId: booking.id,
    description: kept ? `Security deposit refund (₹${kept} deducted for damage)` : 'Security deposit refunded',
  }, t);
  return kept > 0 ? 'deducted' : 'refunded';
};

// Refund a paid booking that never went ahead.
const refundBooking = async (booking, { feeToOwner = 0 } = {}, t) => {
  const rental = rentalAmount(booking);
  const fee = Math.min(Math.max(0, feeToOwner), rental);
  if (await ownerAlreadyPaid(booking, t)) {
    await applyToWallet({
      userId: booking.ownerId, amount: -(rental - fee), type: 'debit', bookingId: booking.id,
      description: 'Rental payment reversed (booking cancelled)', allowNegative: true,
    }, t);
  } else {
    await applyToWallet({
      userId: booking.ownerId, amount: fee, type: 'credit', bookingId: booking.id,
      description: 'Delivery fee for cancelled booking',
    }, t);
  }
  await applyToWallet({
    userId: booking.renterId, amount: rental + booking.securityDeposit - fee, type: 'refund', bookingId: booking.id,
    description: fee ? `Cancellation refund (delivery fee ₹${fee} deducted)` : 'Full cancellation refund',
  }, t);
};

module.exports = { DAY, peakUnitsInUse, rentalAmount, settleBooking, refundBooking };
