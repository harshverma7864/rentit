const jwt = require('jsonwebtoken');
const { User, Address, Item, Review, Subscription, Booking, ContactView, SellerApplication } = require('../models');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { sendError, HttpError } = require('../utils/httpError');
const { publicUser, publicItem } = require('../utils/present');
const { encryptDocument } = require('../services/kycStorage');
const { uploadToHosting } = require('../services/imageUpload');
const firebaseAdmin = require('../services/firebase');

const generateToken = (userId) => {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '30d' });
};

exports.register = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    const existingUser = await User.findOne({ where: { email: email.toLowerCase().trim() } });
    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    const user = await User.create({ name, email: email.toLowerCase().trim(), password, phone });

    const token = generateToken(user.id);
    res.status(201).json({ user, token });
  } catch (error) {
    sendError(res, error);
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ where: { email: email.toLowerCase().trim() } });
    if (!user || !user.password || !(await user.comparePassword(password))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = generateToken(user.id);
    res.json({ user, token });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getProfile = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id, {
      include: [{ model: Address, as: 'addresses', separate: true, order: [['isDefault', 'DESC'], ['createdAt', 'ASC']] }],
    });
    res.json({ user });
  } catch (error) {
    sendError(res, error);
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const allowedUpdates = ['name', 'email', 'phone'];
    const updates = {};
    for (const key of allowedUpdates) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    if (updates.email !== undefined) updates.email = updates.email.toLowerCase().trim() || null;
    // A new number has not been verified by OTP yet.
    if (updates.phone !== undefined && updates.phone !== req.user.phone) updates.isVerified = false;

    if (req.file) {
      const filename = await uploadToHosting(req.file.buffer, req.file.originalname, req.file.mimetype, `avatars/${req.user.id}`);
      updates.avatar = filename;
    }

    await User.update(updates, { where: { id: req.user.id } });
    const user = await User.findByPk(req.user.id, {
      include: [{ model: Address, as: 'addresses' }],
    });
    res.json({ user });
  } catch (error) {
    sendError(res, error);
  }
};

exports.updateLocation = async (req, res) => {
  try {
    const { latitude, longitude, address, city } = req.body;
    await User.update(
      {
        latitude: latitude || 0,
        longitude: longitude || 0,
        locationAddress: address || '',
        locationCity: city || '',
      },
      { where: { id: req.user.id } }
    );
    const user = await User.findByPk(req.user.id);
    res.json({ user });
  } catch (error) {
    sendError(res, error);
  }
};

const getSubscription = async (userId, t) => {
  const [sub] = await Subscription.findOrCreate({ where: { userId }, defaults: { userId }, transaction: t });
  const active = !sub.expiresAt || sub.expiresAt > new Date();
  return { sub, isPremium: sub.plan === 'premium' && active };
};

// Opening a profile is free. The phone number stays locked until it is unlocked
// with POST /user/:id/contact, which uses one contact view.
exports.getPublicProfile = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { sub, isPremium } = await getSubscription(req.user.id);
    const viewed = await ContactView.count({ where: { subscriptionId: sub.id, viewedUserId: user.id } });
    const unlocked = user.id === req.user.id || isPremium || viewed > 0;

    const [itemCount, completedBookings] = await Promise.all([
      Item.count({ where: { ownerId: user.id, approvalStatus: 'approved' } }),
      Booking.count({ where: { ownerId: user.id, status: 'completed' } }),
    ]);
    res.json({
      user: {
        ...publicUser(user), ...(unlocked ? { phone: user.phone } : {}), contactLocked: !unlocked, itemCount, completedBookings,
      },
      contactViewsRemaining: isPremium ? -1 : Math.max(0, sub.freeContactViewsRemaining),
    });
  } catch (error) {
    sendError(res, error);
  }
};

exports.unlockContact = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) throw new HttpError(404, 'User not found');
    const remaining = await sequelize.transaction(async (t) => {
      const { sub, isPremium } = await getSubscription(req.user.id, t);
      await sub.reload({ transaction: t, lock: t.LOCK.UPDATE });
      if (isPremium || user.id === req.user.id) return -1;
      const viewed = await ContactView.count({ where: { subscriptionId: sub.id, viewedUserId: user.id }, transaction: t });
      if (viewed) return sub.freeContactViewsRemaining;
      if (sub.freeContactViewsRemaining <= 0) throw new HttpError(403, 'No contact views left. Upgrade your plan to see more contacts.');
      await sub.update({ freeContactViewsRemaining: sub.freeContactViewsRemaining - 1 }, { transaction: t });
      await ContactView.create({ subscriptionId: sub.id, viewedUserId: user.id }, { transaction: t });
      return sub.freeContactViewsRemaining;
    });
    res.json({ phone: user.phone, contactViewsRemaining: remaining });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Address CRUD ----

exports.addAddress = async (req, res) => {
  try {
    const { label, addressLine1, addressLine2, street, city, state, pincode, landmark, latitude, longitude, isDefault } = req.body;
    if (!addressLine1 || !city) {
      return res.status(400).json({ error: 'addressLine1 and city are required' });
    }

    if (isDefault) {
      await Address.update({ isDefault: false }, { where: { userId: req.user.id } });
    }

    const existingCount = await Address.count({ where: { userId: req.user.id } });
    const shouldBeDefault = isDefault || existingCount === 0;

    await Address.create({
      userId: req.user.id,
      label: label || 'Home',
      addressLine1,
      addressLine2: addressLine2 || '',
      street: street || '',
      city,
      state: state || '',
      pincode: pincode || '',
      landmark: landmark || '',
      latitude: latitude || 0,
      longitude: longitude || 0,
      isDefault: shouldBeDefault,
    });

    const addresses = await Address.findAll({ where: { userId: req.user.id } });
    res.status(201).json({ addresses });
  } catch (error) {
    sendError(res, error);
  }
};

exports.updateAddress = async (req, res) => {
  try {
    const address = await Address.findOne({ where: { id: req.params.addressId, userId: req.user.id } });
    if (!address) return res.status(404).json({ error: 'Address not found' });

    const fields = ['label', 'addressLine1', 'addressLine2', 'street', 'city', 'state', 'pincode', 'landmark'];
    const updates = {};
    for (const f of fields) {
      if (req.body[f] !== undefined) updates[f] = req.body[f];
    }
    if (req.body.latitude !== undefined) updates.latitude = req.body.latitude;
    if (req.body.longitude !== undefined) updates.longitude = req.body.longitude;

    if (req.body.isDefault) {
      await Address.update({ isDefault: false }, { where: { userId: req.user.id } });
      updates.isDefault = true;
    }

    await address.update(updates);
    const addresses = await Address.findAll({ where: { userId: req.user.id } });
    res.json({ addresses });
  } catch (error) {
    sendError(res, error);
  }
};

exports.deleteAddress = async (req, res) => {
  try {
    const address = await Address.findOne({ where: { id: req.params.addressId, userId: req.user.id } });
    if (!address) return res.status(404).json({ error: 'Address not found' });

    const wasDefault = address.isDefault;
    await address.destroy();

    if (wasDefault) {
      const first = await Address.findOne({ where: { userId: req.user.id }, order: [['createdAt', 'ASC']] });
      if (first) await first.update({ isDefault: true });
    }

    const addresses = await Address.findAll({ where: { userId: req.user.id } });
    res.json({ addresses });
  } catch (error) {
    sendError(res, error);
  }
};

exports.setDefaultAddress = async (req, res) => {
  try {
    const address = await Address.findOne({ where: { id: req.params.addressId, userId: req.user.id } });
    if (!address) return res.status(404).json({ error: 'Address not found' });

    await Address.update({ isDefault: false }, { where: { userId: req.user.id } });
    await address.update({ isDefault: true });

    const addresses = await Address.findAll({ where: { userId: req.user.id } });
    res.json({ addresses });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Seller KYC Application ----

const KYC_FIELDS = ['aadhaarFront', 'aadhaarBack', 'panFront', 'panBack'];

const applicationStatus = (a) => a && {
  id: a.id, status: a.status, rejectionReason: a.rejectionReason, createdAt: a.createdAt, reviewedAt: a.reviewedAt,
};

exports.submitSellerApplication = async (req, res) => {
  try {
    if (!req.files || req.files.length < 4) {
      return res.status(400).json({ error: 'All 4 KYC document images are required (aadhaar front, aadhaar back, pan front, pan back)' });
    }

    // Check for existing application
    const existing = await SellerApplication.findOne({ where: { userId: req.user.id }, attributes: { exclude: KYC_FIELDS } });
    if (existing && ['pending', 'approved'].includes(existing.status)) {
      return res.status(400).json({ error: 'You already have a pending or approved seller application' });
    }

    // Encrypted in the database, never on the public image host
    const filenames = req.files.map(file => encryptDocument(file.buffer));

    if (existing && existing.status === 'rejected') {
      // Allow resubmission
      await existing.update({
        aadhaarFront: filenames[0],
        aadhaarBack: filenames[1],
        panFront: filenames[2],
        panBack: filenames[3],
        status: 'pending',
        rejectionReason: '',
        reviewedBy: null,
        reviewedAt: null,
      });
      return res.json({ application: applicationStatus(existing) });
    }

    const application = await SellerApplication.create({
      userId: req.user.id,
      aadhaarFront: filenames[0],
      aadhaarBack: filenames[1],
      panFront: filenames[2],
      panBack: filenames[3],
    });

    res.status(201).json({ application: applicationStatus(application) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getSellerApplication = async (req, res) => {
  try {
    const application = await SellerApplication.findOne({ where: { userId: req.user.id }, attributes: { exclude: KYC_FIELDS } });
    res.json({ application: applicationStatus(application) || null });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getUserItems = async (req, res) => {
  try {
    const items = await Item.findAll({
      where: { ownerId: req.params.id, isAvailable: true, approvalStatus: 'approved' },
      order: [['isBoosted', 'DESC'], ['createdAt', 'DESC']],
      include: [{ model: User, as: 'owner', attributes: ['id', 'name', 'avatar', 'rating'] }],
    });
    res.json({ items: items.map(publicItem) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getUserReviews = async (req, res) => {
  try {
    const reviews = await Review.findAll({
      where: { revieweeId: req.params.id },
      order: [['createdAt', 'DESC']],
      include: [{ model: User, as: 'reviewer', attributes: ['id', 'name', 'avatar'] }],
    });
    res.json({ reviews });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Firebase OTP Auth ----

exports.firebaseAuth = async (req, res) => {
  try {
    const { firebaseToken, name } = req.body;
    if (!firebaseToken) {
      return res.status(400).json({ error: 'Firebase token is required' });
    }

    // Verify the Firebase ID token
    const decodedToken = await firebaseAdmin.auth().verifyIdToken(firebaseToken);
    const { uid, phone_number } = decodedToken;

    if (!phone_number) {
      return res.status(400).json({ error: 'Phone number not found in token' });
    }

    // Match on the Firebase account first, then on a phone number.
    const include = [{ model: Address, as: 'addresses' }];
    let user = await User.findOne({ where: { firebaseUid: uid }, include });
    if (!user) {
      // Email sign-ups store the number as typed, usually without +91.
      const numbers = [phone_number];
      if (phone_number.startsWith('+91')) numbers.push(phone_number.slice(3), `0${phone_number.slice(3)}`, phone_number.slice(1));
      user = await User.findOne({ where: { phone: { [Op.in]: numbers } }, include });
      if (user && user.password && !user.isVerified) {
        // Anyone can type a number at email sign-up. Linking it here would let that
        // person into the real owner's account, so they must prove the password first.
        return res.status(409).json({
          error: 'This number is on an account that uses email and password. Sign in with your email instead.',
          code: 'USE_EMAIL_LOGIN',
        });
      }
    }

    let isNewUser = false;
    if (user) {
      if (!user.firebaseUid) await user.update({ firebaseUid: uid, isVerified: true });
    } else {
      user = await User.create({ name: name || '', phone: phone_number, firebaseUid: uid, isVerified: true });
      isNewUser = true;
    }

    const token = generateToken(user.id);
    res.json({ user, token, isNewUser });
  } catch (error) {
    if (error.code === 'auth/id-token-expired') {
      return res.status(401).json({ error: 'Firebase token expired' });
    }
    if (error.code === 'auth/argument-error') {
      return res.status(400).json({ error: 'Invalid Firebase token' });
    }
    sendError(res, error);
  }
};
