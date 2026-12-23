const { Booking, Item, Notification, NegotiationEntry, User } = require('../models');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { uploadToHosting } = require('../services/imageUpload');
const { DAY, peakUnitsInUse, settleBooking, refundBooking } = require('../services/bookingRules');
const { HttpError, sendError } = require('../utils/httpError');
const { round2 } = require('../utils/money');
const { presentBooking } = require('../utils/present');

const bookingIncludes = [
  { model: Item, as: 'item', attributes: ['id', 'title', 'images', 'pricePerDay', 'category'], paranoid: false },
  { model: User, as: 'renter', attributes: ['id', 'name', 'avatar', 'phone'] },
  { model: User, as: 'owner', attributes: ['id', 'name', 'avatar', 'phone'] },
];

const historyInclude = { model: NegotiationEntry, as: 'negotiationHistory', separate: true, order: [['createdAt', 'ASC']] };

const loadBooking = async (id) => presentBooking(
  await Booking.findByPk(id, { include: [...bookingIncludes, historyInclude] })
);

const emit = (req, userId, type) => {
  const io = req.app.get('io');
  if (io) io.to(userId).emit('notification', { type });
};

// Loads and locks a booking the current user is part of.
const lockBooking = async (req, t, role) => {
  const mine = { owner: { ownerId: req.user.id }, renter: { renterId: req.user.id } };
  const booking = await Booking.findOne({
    where: { id: req.params.id, ...(role ? mine[role] : { [Op.or]: [mine.owner, mine.renter] }) },
    transaction: t,
    lock: t.LOCK.UPDATE,
  });
  if (!booking) throw new HttpError(404, 'Booking not found');
  return booking;
};

exports.createBooking = async (req, res) => {
  try {
    const { itemId, deliveryOption = 'pickup', renterNote, scheduledPickupTime, quantity = 1,
      eventDate, renterSize, sizeDetails, alterationRequests } = req.body;
    const startDate = new Date(req.body.startDate);
    let endDate = new Date(req.body.endDate);
    if (endDate < startDate) throw new HttpError(400, 'End date must be after the start date');
    if (startDate < new Date(Date.now() - DAY)) throw new HttpError(400, 'Start date cannot be in the past');
    if (endDate - startDate < DAY) endDate = new Date(startDate.getTime() + DAY); // same-day rental counts as one day

    const booking = await sequelize.transaction(async (t) => {
      const item = await Item.findByPk(itemId, { transaction: t, lock: t.LOCK.UPDATE });
      if (!item || item.approvalStatus !== 'approved') throw new HttpError(404, 'Item not found');
      if (!item.isAvailable) throw new HttpError(400, 'Item is not available');
      if (item.ownerId === req.user.id) throw new HttpError(400, 'Cannot rent your own item');
      if (deliveryOption !== 'pickup' && !item.deliveryAvailable) throw new HttpError(400, 'This item is pickup only');

      const days = Math.max(1, Math.ceil((endDate - startDate) / DAY));
      if (item.maxRentalDays && days > item.maxRentalDays) {
        throw new HttpError(400, `This item can be rented for at most ${item.maxRentalDays} days`);
      }
      const free = item.quantity - await peakUnitsInUse({ itemId, startDate, endDate }, t);
      if (free < quantity) {
        throw new HttpError(400, free > 0 ? `Only ${free} available for these dates` : 'Item is already booked for these dates');
      }

      const deliveryFee = deliveryOption === 'pickup' ? 0 : item.deliveryFee;
      const newBooking = await Booking.create({
        itemId,
        renterId: req.user.id,
        ownerId: item.ownerId,
        startDate,
        endDate,
        quantity,
        totalPrice: round2((days * item.pricePerDay + deliveryFee) * quantity),
        securityDeposit: round2(item.securityDeposit * quantity),
        deliveryOption,
        renterNote: renterNote || '',
        scheduledPickupTime: scheduledPickupTime ? new Date(scheduledPickupTime) : null,
        eventDate: eventDate ? new Date(eventDate) : null,
        renterSize: renterSize || '',
        sizeDetails: sizeDetails || {},
        alterationRequests: alterationRequests || '',
        alterationStatus: alterationRequests ? 'requested' : 'none',
        securityDepositStatus: 'unpaid',
      }, { transaction: t });

      await Notification.create({
        userId: item.ownerId,
        type: 'booking_request',
        title: 'New Rental Request',
        message: `${req.user.name} wants to rent your "${item.title}"`,
        data: { bookingId: newBooking.id, itemId: item.id },
      }, { transaction: t });
      return newBooking;
    });

    emit(req, booking.ownerId, 'booking_request');
    res.status(201).json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.respondToBooking = async (req, res) => {
  try {
    const { status, ownerNote, estimatedDeliveryTime } = req.body;
    const booking = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t, 'owner');
      if (b.status !== 'pending') throw new HttpError(400, 'Booking already responded to');
      const item = await Item.findByPk(b.itemId, { transaction: t, lock: t.LOCK.UPDATE, paranoid: false });

      if (status === 'accepted') {
        const used = await peakUnitsInUse({
          itemId: b.itemId, startDate: b.startDate, endDate: b.endDate, excludeId: b.id,
        }, t);
        if (used + b.quantity > item.quantity) {
          throw new HttpError(400, 'You have already accepted other bookings for these dates');
        }
      }

      const updates = { status };
      if (ownerNote) updates.ownerNote = ownerNote;
      if (estimatedDeliveryTime) updates.estimatedDeliveryTime = estimatedDeliveryTime;
      await b.update(updates, { transaction: t });

      const accepted = status === 'accepted';
      await Notification.create({
        userId: b.renterId,
        type: accepted ? 'booking_accepted' : 'booking_rejected',
        title: accepted ? 'Request Accepted!' : 'Request Declined',
        message: accepted
          ? `Your rental request for "${item.title}" has been accepted!${estimatedDeliveryTime ? ` Estimated delivery: ${estimatedDeliveryTime}` : ''}`
          : `Your rental request for "${item.title}" was declined.`,
        data: { bookingId: b.id, itemId: b.itemId },
      }, { transaction: t });
      return b;
    });
    emit(req, booking.renterId, `booking_${status}`);
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// Only the owner can complete a rental: it confirms the item came back.
exports.completeBooking = async (req, res) => {
  try {
    const booking = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t);
      if (b.ownerId !== req.user.id) {
        throw new HttpError(403, 'The owner completes the rental after getting the item back. Use "Return item" instead.');
      }
      if (b.status !== 'active' || b.paymentStatus !== 'paid') throw new HttpError(400, 'Booking cannot be completed');
      const securityDepositStatus = await settleBooking(b, {}, t);
      await b.update({ status: 'completed', returnStatus: 'returned', securityDepositStatus }, { transaction: t });
      await Notification.create({
        userId: b.renterId,
        type: 'booking_completed',
        title: 'Rental Completed',
        message: 'The owner confirmed the return. Your security deposit has been refunded.',
        data: { bookingId: b.id },
      }, { transaction: t });
      return b;
    });
    emit(req, booking.renterId, 'booking_completed');
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.cancelBooking = async (req, res) => {
  try {
    const booking = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t, 'renter');
      if (!['pending', 'accepted', 'active'].includes(b.status)) throw new HttpError(400, 'Booking cannot be cancelled');
      if (b.deliveryStatus === 'delivered' || b.returnStatus !== 'none') {
        throw new HttpError(400, 'Cannot cancel after receiving the item');
      }
      const paid = b.paymentStatus === 'paid';
      if (paid && b.deliveryOption === 'pickup' && b.startDate <= new Date()) {
        throw new HttpError(400, 'This rental has already started. Return the item instead, or raise a dispute.');
      }
      if (paid) {
        let feeToOwner = 0;
        if (b.deliveryStatus === 'out_for_delivery') {
          const item = await Item.findByPk(b.itemId, { transaction: t, paranoid: false });
          feeToOwner = item ? round2(item.deliveryFee * b.quantity) : 0;
        }
        await refundBooking(b, { feeToOwner }, t);
      }
      await b.update({
        status: 'cancelled', deliveryStatus: 'none', ...(paid ? { securityDepositStatus: 'refunded' } : {}),
      }, { transaction: t });
      await Notification.create({
        userId: b.ownerId,
        type: 'booking_cancelled',
        title: 'Booking Cancelled',
        message: 'A rental request has been cancelled by the renter.',
        data: { bookingId: b.id },
      }, { transaction: t });
      return b;
    });
    emit(req, booking.ownerId, 'booking_cancelled');
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.updateDeliveryStatus = async (req, res) => {
  try {
    const { deliveryStatus } = req.body;
    const booking = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t, 'owner');
      if (b.paymentStatus !== 'paid') throw new HttpError(400, 'Payment must be completed before updating delivery status');
      if (b.status !== 'active') throw new HttpError(400, 'Booking is not active');
      if (b.deliveryOption === 'pickup') throw new HttpError(400, 'This booking is for pickup');
      const steps = ['none', 'pending', 'out_for_delivery', 'delivered'];
      if (steps.indexOf(deliveryStatus) <= steps.indexOf(b.deliveryStatus)) {
        throw new HttpError(400, 'Delivery status can only move forward');
      }
      await b.update({ deliveryStatus }, { transaction: t });
      await Notification.create({
        userId: b.renterId,
        type: 'general',
        title: 'Delivery Update',
        message: deliveryStatus === 'out_for_delivery'
          ? 'Your item is out for delivery!'
          : deliveryStatus === 'delivered' ? 'Your item has been delivered!' : 'Delivery is being prepared.',
        data: { bookingId: b.id },
      }, { transaction: t });
      return b;
    });
    emit(req, booking.renterId, 'delivery_update');
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getMyBookings = async (req, res) => {
  try {
    const { role = 'renter', status } = req.query;
    const where = {};

    if (role === 'renter') where.renterId = req.user.id;
    else where.ownerId = req.user.id;

    if (status) where.status = status;

    const bookings = await Booking.findAll({
      where,
      order: [['createdAt', 'DESC']],
      include: [
        ...bookingIncludes,
        historyInclude,
      ],
    });

    res.json({ bookings: bookings.map(presentBooking) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getBookingById = async (req, res) => {
  try {
    const booking = await Booking.findOne({
      where: {
        id: req.params.id,
        [Op.or]: [{ ownerId: req.user.id }, { renterId: req.user.id }],
      },
      include: [
        { model: Item, as: 'item', paranoid: false },
        { model: User, as: 'renter', attributes: ['id', 'name', 'avatar', 'phone', 'latitude', 'longitude', 'locationAddress', 'locationCity'] },
        { model: User, as: 'owner', attributes: ['id', 'name', 'avatar', 'phone', 'latitude', 'longitude', 'locationAddress', 'locationCity'] },
        historyInclude,
      ],
    });

    if (!booking) return res.status(404).json({ error: 'Booking not found' });

    res.json({ booking: presentBooking(booking) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.getItemBookings = async (req, res) => {
  try {
    const item = await Item.findOne({ where: { id: req.params.itemId, ownerId: req.user.id } });
    if (!item) return res.status(404).json({ error: 'Item not found' });

    const bookings = await Booking.findAll({
      where: { itemId: req.params.itemId },
      order: [['startDate', 'DESC']],
      include: [{ model: User, as: 'renter', attributes: ['id', 'name', 'avatar', 'phone'] }],
    });

    res.json({ bookings: bookings.map(presentBooking) });
  } catch (error) {
    sendError(res, error);
  }
};

exports.negotiatePrice = async (req, res) => {
  try {
    const { proposedPrice, message } = req.body;
    const booking = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t);
      if (b.status !== 'pending') throw new HttpError(400, 'Can only negotiate pending bookings');
      const isOwner = b.ownerId === req.user.id;
      await b.update({ proposedPrice, negotiationStatus: isOwner ? 'counter' : 'proposed' }, { transaction: t });
      await NegotiationEntry.create({
        bookingId: b.id, fromRole: isOwner ? 'owner' : 'renter', amount: proposedPrice, message: message || '',
      }, { transaction: t });
      await Notification.create({
        userId: isOwner ? b.renterId : b.ownerId,
        type: 'general',
        title: 'Price Negotiation',
        message: `${isOwner ? 'The owner' : 'The renter'} proposed ₹${proposedPrice} for this booking.`,
        data: { bookingId: b.id },
      }, { transaction: t });
      return b;
    });
    emit(req, booking.ownerId === req.user.id ? booking.renterId : booking.ownerId, 'negotiation');
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// Only the person who received the latest offer can accept it.
exports.acceptNegotiation = async (req, res) => {
  try {
    const booking = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t);
      if (b.status !== 'pending') throw new HttpError(400, 'The price can only change while the request is pending');
      const waitingFor = { proposed: b.ownerId, counter: b.renterId }[b.negotiationStatus];
      if (!b.proposedPrice || !waitingFor) throw new HttpError(400, 'No price proposal to accept');
      if (waitingFor !== req.user.id) throw new HttpError(403, 'You cannot accept your own offer');
      await b.update({
        negotiationStatus: 'accepted', finalPrice: b.proposedPrice, totalPrice: b.proposedPrice,
      }, { transaction: t });
      await Notification.create({
        userId: b.ownerId === req.user.id ? b.renterId : b.ownerId,
        type: 'general',
        title: 'Price Accepted',
        message: `The negotiated price of ₹${b.proposedPrice} has been accepted!`,
        data: { bookingId: b.id },
      }, { transaction: t });
      return b;
    });
    emit(req, booking.ownerId === req.user.id ? booking.renterId : booking.ownerId, 'negotiation');
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Alteration Status Update (Owner/Admin) ----
exports.updateAlterationStatus = async (req, res) => {
  try {
    const { alterationStatus } = req.body;
    if (!['none', 'requested', 'in_progress', 'completed'].includes(alterationStatus)) {
      return res.status(400).json({ error: 'Invalid alteration status' });
    }

    const booking = await Booking.findOne({ where: { id: req.params.id, ownerId: req.user.id } });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });

    await booking.update({ alterationStatus });

    await Notification.create({
      userId: booking.renterId,
      type: 'general',
      title: 'Alteration Update',
      message: alterationStatus === 'in_progress'
        ? 'Your alteration is in progress with the tailor!'
        : alterationStatus === 'completed'
          ? 'Your alteration is complete! Ready for pickup/delivery.'
          : `Alteration status updated to: ${alterationStatus}`,
      data: { bookingId: booking.id },
    });

    if (req.app.get('io')) {
      req.app.get('io').to(booking.renterId).emit('notification', { type: 'alteration_update' });
    }

    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Return Status Update ----
// Renter starts the return ('pending'). Owner confirms it as 'returned' or
// 'damaged', which releases the money and closes the booking.
exports.updateReturnStatus = async (req, res) => {
  try {
    const { returnStatus, returnNote, deductionAmount } = req.body;
    const { booking, notifyUserId } = await sequelize.transaction(async (t) => {
      const b = await lockBooking(req, t);
      if (b.status !== 'active' || b.paymentStatus !== 'paid') throw new HttpError(400, 'Booking is not in a returnable state');
      const isOwner = b.ownerId === req.user.id;
      if (!isOwner && returnStatus !== 'pending') throw new HttpError(403, 'Only the owner can confirm the return');
      if (isOwner && returnStatus === 'pending') throw new HttpError(400, 'The renter starts the return');

      const updates = { returnStatus, returnNote: returnNote || '' };
      let note;
      if (returnStatus === 'pending') {
        if (b.returnStatus === 'pending') throw new HttpError(400, 'Return already started');
        note = { title: 'Return Initiated', message: 'The renter wants to return the item. Please check it and confirm the return.' };
      } else {
        const damaged = returnStatus === 'damaged';
        const deduction = damaged ? Math.min(deductionAmount ?? b.securityDeposit, b.securityDeposit) : 0;
        updates.securityDepositStatus = await settleBooking(b, { deduction }, t);
        updates.status = 'completed';
        note = damaged
          ? { title: 'Return - Damage Reported', message: `Damage was reported and ₹${round2(deduction)} was deducted from your deposit. ${returnNote || ''} You can raise a dispute if you disagree.`.replace(/\s+/g, ' ') }
          : { title: 'Return Processed', message: 'Your return is confirmed and your security deposit has been refunded.' };
      }
      await b.update(updates, { transaction: t });
      const to = isOwner ? b.renterId : b.ownerId;
      await Notification.create({ userId: to, type: 'general', ...note, data: { bookingId: b.id } }, { transaction: t });
      return { booking: b, notifyUserId: to };
    });
    emit(req, notifyUserId, 'return_update');
    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Confirm Receipt (Renter uploads delivery proof image) ----
exports.confirmReceipt = async (req, res) => {
  try {
    const booking = await Booking.findOne({
      where: { id: req.params.id, renterId: req.user.id },
    });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.deliveryStatus !== 'out_for_delivery') {
      return res.status(400).json({ error: 'Booking is not out for delivery' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Receipt image is required' });
    }

    const filename = await uploadToHosting(req.file.buffer, req.file.originalname, req.file.mimetype, `receipts/${booking.id}`);
    await booking.update({ deliveryStatus: 'delivered', receiptImage: filename });

    await Notification.create({
      userId: booking.ownerId,
      type: 'general',
      title: 'Item Received',
      message: 'The renter has confirmed receipt of your item.',
      data: { bookingId: booking.id },
    });

    const io = req.app.get('io');
    if (io) io.to(booking.ownerId).emit('notification', { type: 'receipt_confirmed' });

    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};

// ---- Request Return (Owner requests renter to return overdue item) ----
exports.requestReturn = async (req, res) => {
  try {
    const booking = await Booking.findOne({
      where: { id: req.params.id, ownerId: req.user.id },
    });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (booking.status !== 'active') {
      return res.status(400).json({ error: 'Booking is not active' });
    }
    if (new Date(booking.endDate) > new Date()) {
      return res.status(400).json({ error: 'Booking is not overdue' });
    }
    if (booking.returnRequested) {
      return res.status(400).json({ error: 'Return already requested' });
    }

    await booking.update({ returnRequested: true });

    await Notification.create({
      userId: booking.renterId,
      type: 'general',
      title: 'Return Requested',
      message: 'The owner has requested you return the item.',
      data: { bookingId: booking.id },
    });

    const io = req.app.get('io');
    if (io) io.to(booking.renterId).emit('notification', { type: 'return_requested' });

    res.json({ booking: await loadBooking(booking.id) });
  } catch (error) {
    sendError(res, error);
  }
};
