const { Wallet, WalletTransaction } = require('../models');
const { HttpError } = require('../utils/httpError');
const { round2 } = require('../utils/money');

// All balance changes go through this file, inside a transaction, with the
// wallet row locked.
const lockWallet = async (userId, t) => {
  await Wallet.findOrCreate({ where: { userId }, defaults: { userId, balance: 0 }, transaction: t });
  return Wallet.findOne({ where: { userId }, transaction: t, lock: t.LOCK.UPDATE });
};

// amount > 0 adds money, amount < 0 takes money.
const applyToWallet = async ({ userId, amount, type, description, bookingId = null, allowNegative = false }, t) => {
  const value = round2(amount);
  if (!value) return null;
  const wallet = await lockWallet(userId, t);
  const next = round2(wallet.balance + value);
  if (next < 0 && !allowNegative) {
    throw new HttpError(400, 'Insufficient wallet balance', { required: Math.abs(value), available: wallet.balance });
  }
  await wallet.update({ balance: next }, { transaction: t });
  await WalletTransaction.create({
    walletId: wallet.id, type, amount: Math.abs(value), description, bookingId,
  }, { transaction: t });
  return wallet;
};

const getWalletWithTransactions = async (userId) => {
  const [wallet] = await Wallet.findOrCreate({ where: { userId }, defaults: { userId, balance: 0 } });
  const transactions = await WalletTransaction.findAll({
    where: { walletId: wallet.id }, order: [['createdAt', 'DESC']], limit: 200,
  });
  return { ...wallet.toJSON(), transactions };
};

module.exports = { lockWallet, applyToWallet, getWalletWithTransactions };
