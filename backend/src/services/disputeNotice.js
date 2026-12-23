const { Notification } = require('../models');

const TITLES = { under_review: 'Dispute under review', resolved: 'Dispute resolved', dismissed: 'Dispute dismissed' };

// Tells both sides when an admin changes a dispute. Money is never moved here.
const notifyDisputeUpdate = async (dispute, before) => {
  if (!TITLES[dispute.status] || (dispute.status === before.status && dispute.resolution === before.resolution)) return;
  const message = dispute.resolution
    ? `Decision: ${dispute.resolution}`
    : `Your dispute "${dispute.reason}" is now ${dispute.status.replace('_', ' ')}.`;
  await Notification.bulkCreate([dispute.raisedById, dispute.againstUserId].map(userId => ({
    userId, type: 'general', title: TITLES[dispute.status], message,
    data: { disputeId: dispute.id, bookingId: dispute.bookingId },
  })));
};

module.exports = { notifyDisputeUpdate };
