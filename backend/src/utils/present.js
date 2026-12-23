// Shapes records for the person who is asking, so private fields never leak.

const publicUser = (user) => {
  if (!user) return user;
  const u = user.toJSON ? user.toJSON() : { ...user };
  for (const k of ['email', 'phone', 'firebaseUid', 'addresses', 'latitude', 'longitude', 'locationAddress', 'role']) delete u[k];
  u.location = { type: 'Point', coordinates: [0, 0], address: '', city: u.locationCity || '' };
  return u;
};

const PRIVATE_ITEM_FIELDS = [
  'locationAddress', 'locationAddressLine1', 'locationAddressLine2', 'locationStreet', 'locationPincode', 'locationLandmark',
];

// Exact pickup address is shared only after a booking is accepted.
const publicItem = (item) => {
  const i = item.toJSON ? item.toJSON() : { ...item };
  const blur = (n) => Math.round((n || 0) * 100) / 100;
  for (const k of PRIVATE_ITEM_FIELDS) delete i[k];
  i.latitude = blur(i.latitude);
  i.longitude = blur(i.longitude);
  i.location = {
    type: 'Point', coordinates: [i.longitude, i.latitude],
    address: '', addressLine1: '', addressLine2: '', street: '', pincode: '', landmark: '',
    city: i.locationCity || '', state: i.locationState || '',
  };
  if (item.owner && typeof item.owner === 'object') i.owner = publicUser(item.owner);
  return i;
};

const CONTACT_VISIBLE = ['accepted', 'active', 'completed'];

const presentBooking = (booking) => {
  const b = booking.toJSON();
  if (CONTACT_VISIBLE.includes(b.status)) {
    for (const side of ['renter', 'owner']) {
      if (booking[side] && typeof booking[side] === 'object') {
        const u = booking[side].toJSON();
        delete u.email; delete u.firebaseUid;
        b[side] = u;
      }
    }
    return b;
  }
  if (booking.renter && typeof booking.renter === 'object') b.renter = publicUser(booking.renter);
  if (booking.owner && typeof booking.owner === 'object') b.owner = publicUser(booking.owner);
  if (booking.item && typeof booking.item === 'object') b.item = publicItem(booking.item);
  return b;
};

module.exports = { publicUser, publicItem, presentBooking };
