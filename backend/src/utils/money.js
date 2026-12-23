const { DataTypes } = require('sequelize');

// Postgres returns DECIMAL as a string. The mobile and web clients expect JSON
// numbers, so every money column converts on read.
const moneyColumn = (name, options = {}) => ({
  type: DataTypes.DECIMAL(10, 2),
  ...options,
  get() {
    const value = this.getDataValue(name);
    return value === null || value === undefined ? value : Number(value);
  },
});

// Round to paise so repeated arithmetic cannot drift.
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

module.exports = { moneyColumn, round2 };
