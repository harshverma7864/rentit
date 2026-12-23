const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');
const { moneyColumn } = require('../utils/money');

const Wallet = sequelize.define('Wallet', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
    unique: true,
  },
  balance: moneyColumn('balance', { defaultValue: 0 }),
}, {
  tableName: 'wallets',
  underscored: true,
  timestamps: true,
});

Wallet.prototype.toJSON = function () {
  const values = Object.assign({}, this.get());
  values._id = values.id;
  return values;
};

module.exports = Wallet;
