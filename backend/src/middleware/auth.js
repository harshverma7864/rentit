const jwt = require('jsonwebtoken');
const { User } = require('../models');

const auth = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const token = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findByPk(decoded.userId, {
      attributes: ['id', 'name', 'avatar', 'phone', 'email', 'role', 'rating', 'isSeller', 'isVerified'],
    });
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }
    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// For public routes that show more to a signed-in user. Never rejects.
const optionalAuth = async (req, res, next) => {
  try {
    const header = req.header('Authorization') || '';
    if (header.startsWith('Bearer ')) {
      const { userId } = jwt.verify(header.slice(7), process.env.JWT_SECRET);
      req.user = await User.findByPk(userId, { attributes: ['id', 'name', 'role'] });
    }
  } catch (_) { /* treat as signed out */ }
  next();
};

module.exports = auth;
module.exports.optionalAuth = optionalAuth;
