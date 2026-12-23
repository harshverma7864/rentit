require('dotenv').config();

// Hosted databases (Neon, Supabase) need SSL. The local Docker database has none.
const url = process.env.DATABASE_URL || '';
const needsSSL = url.includes('neon.tech') || url.includes('supabase')
  || !!process.env.DATABASE_SSL || process.env.NODE_ENV === 'production';

const base = {
  use_env_variable: 'DATABASE_URL',
  dialect: 'postgres',
  dialectOptions: needsSSL ? { ssl: { require: true, rejectUnauthorized: false } } : {},
};

module.exports = { development: base, test: base, production: base };
