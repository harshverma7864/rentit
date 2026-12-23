// Bookings, chat, wallet, profile, listings and everything else behind sign-in.
import {
  html, useState, useEffect, useRef, useLoad, usePoll, useStore, useBusy, api, go, Link, Load, Empty, Img, Avatar, Badge, Field, Modal, Stars, PhotoPicker,
  money, date, when, words, itemImages, catIcon, CONDITIONS, getCategories, shrink, toast, update, state, refreshUser, loadCounts, signOut, setTheme, canList, loadScript, IMAGE_BASE,
} from './lib.js';
import { startChat } from './pages-browse.js';

const Confirm = ({ title, text, action, danger, onClose, onYes }) => {
  const [busy, run] = useBusy();
  return html`<${Modal} title=${title} onClose=${onClose}><p>${text}</p><div class="row end"><button class="btn ghost" onClick=${onClose}>Not now</button>
    <button class=${`btn ${danger ? 'danger' : ''}`} disabled=${busy} onClick=${async () => { if (await run(onYes)) onClose(); }}>${action}</button></div><//>`;
};
const Tabs = ({ value, options, onChange }) => html`<div class="tabs" role="tablist">${options.map(([v, t]) => html`<button key=${v} role="tab" aria-selected=${v === value} onClick=${() => onChange(v)}>${t}</button>`)}</div>`;

// ---------- Bookings ----------
export const Bookings = ({ query }) => {
  const role = query.get('role') === 'owner' ? 'owner' : 'renter';
  const [status, setStatus] = useState('');
  const q = useLoad(() => api.get('/bookings', { role, status }).then(r => r.bookings), [role, status]);
  usePoll(() => q.reload(true), 30000);
  return html`<h1>Bookings</h1>
    <${Tabs} value=${role} options=${[['renter', 'My rentals'], ['owner', 'Requests to me']]} onChange=${v => go(`/bookings?role=${v}`, { replace: true })}/>
    <label class="inline">Show <select value=${status} onChange=${e => setStatus(e.target.value)}><option value="">All</option>${['pending', 'accepted', 'active', 'completed', 'cancelled', 'rejected'].map(s => html`<option value=${s}>${words(s)}</option>`)}</select></label>
    <${Load} q=${q}>${(list) => list.length ? html`<ul class="plain list">${list.map(b => { const other = role === 'owner' ? b.renter : b.owner; return html`<li key=${b.id}><${Link} class="list-item" href=${`/bookings/${b.id}`}>
      <span class="mini"><${Img} src=${itemImages(b.item)[0]} fallback=${catIcon(b.item?.category)}/></span>
      <span class="grow"><b>${b.item?.title || 'Item'}</b><br/><span class="muted small">${date(b.startDate)} to ${date(b.endDate)} · ${role === 'owner' ? 'From' : 'By'} ${other?.name || 'user'}</span></span>
      <span class="right"><${Badge} status=${b.status}/><br/><b>${money(b.finalPrice ?? b.totalPrice)}</b></span><//></li>`; })}</ul>`
      : html`<${Empty} icon="📅" title=${role === 'owner' ? 'No requests yet' : 'No rentals yet'}><p>${role === 'owner' ? 'When someone wants to rent your items, it shows here.' : 'Find something you need and send a request.'}</p>${role === 'renter' && html`<${Link} class="btn" href="/browse">Browse items<//>`}<//>`}<//>`;
};

const DELIVERY = { none: 'Not started', pending: 'Being prepared', out_for_delivery: 'Out for delivery', delivered: 'Delivered' };
const DEPOSIT = { unpaid: 'Not paid', paid: 'Held by RentPe', refunded: 'Refunded', deducted: 'Partly or fully deducted' };

export const BookingPage = ({ id }) => {
  const { user } = useStore();
  const q = useLoad(() => api.get(`/bookings/${id}`).then(r => r.booking), [id]);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [busy, run] = useBusy();
  const file = useRef();
  usePoll(() => q.reload(true), 20000);
  const close = () => { setModal(null); setForm({}); };
  const act = async (path, body, text) => { await api.patch(`/bookings/${id}/${path}`, body); if (text) toast(text); await q.reload(true); };
  const set = (k) => (v) => setForm(p => ({ ...p, [k]: v }));
  const submit = (fn) => async (e) => { e.preventDefault(); if (await run(fn)) close(); };

  return html`<${Load} q=${q}>${(b) => {
    const isOwner = b.ownerId === user.id;
    const other = isOwner ? b.renter : b.owner;
    const rental = b.finalPrice ?? b.totalPrice;
    const total = rental + b.securityDeposit;
    const paid = b.paymentStatus === 'paid';
    const active = b.status === 'active' && paid;
    const delivery = b.deliveryOption !== 'pickup';
    const started = new Date(b.startDate) <= new Date();
    const canCancel = !isOwner && ['pending', 'accepted', 'active'].includes(b.status) && b.deliveryStatus !== 'delivered' && b.returnStatus === 'none' && !(paid && !delivery && started);
    const offer = b.status === 'pending' && b.proposedPrice && { proposed: b.ownerId, counter: b.renterId }[b.negotiationStatus];
    const loc = b.item?.location;
    const address = [loc?.addressLine1, loc?.addressLine2, loc?.street, loc?.landmark, loc?.city, loc?.state, loc?.pincode].filter(Boolean).join(', ');
    const btn = (label, onClick, cls = '') => html`<button class=${`btn ${cls}`} disabled=${busy} onClick=${onClick}>${label}</button>`;
    return html`
      <div class="row between wrap"><h1>Booking</h1><${Badge} status=${b.status}/></div>
      <div class="booking">
        <div>
          <div class="panel row"><span class="mini"><${Img} src=${itemImages(b.item)[0]} fallback=${catIcon(b.item?.category)}/></span><div class="grow"><${Link} href=${`/items/${b.itemId}`}><b>${b.item?.title}</b><//><br/>
            <span class="muted">${date(b.startDate)} to ${date(b.endDate)}${b.quantity > 1 ? ` · ${b.quantity} units` : ''}</span></div></div>
          <div class="panel row between wrap"><${Link} class="row plain-link" href=${`/users/${other?.id}`}><${Avatar} user=${other}/><span><span class="muted small">${isOwner ? 'Renter' : 'Owner'}</span><br/><b>${other?.name || 'User'}</b></span><//>
            <div class="row">${other?.phone && html`<a class="btn ghost" href=${`tel:${other.phone}`}>Call</a>`}${btn('Chat', () => run(() => startChat(other.id, b.itemId, b.id)), 'ghost')}</div></div>
          ${!isOwner && !delivery && ['accepted', 'active'].includes(b.status) && address && html`<div class="panel"><h2>Pickup address</h2><p>${address}</p>${b.scheduledPickupTime && html`<p class="muted">Planned for ${when(b.scheduledPickupTime)}</p>`}</div>`}
          ${delivery && html`<div class="panel"><h2>Delivery</h2><p>${DELIVERY[b.deliveryStatus]}${b.estimatedDeliveryTime ? ` · ${b.estimatedDeliveryTime}` : ''}</p>
            ${b.receiptImage && html`<img class="receipt" src=${`${IMAGE_BASE}/receipts/${b.id}/${b.receiptImage}`} alt="Item when it was delivered"/>`}</div>`}
          ${b.alterationStatus !== 'none' && html`<div class="panel"><h2>Alterations</h2><p>${b.alterationRequests}</p><p class="muted">${words(b.alterationStatus)}</p>
            ${isOwner && ['accepted', 'active'].includes(b.status) && b.alterationStatus !== 'completed' && btn(b.alterationStatus === 'requested' ? 'Mark in progress' : 'Mark completed', () => run(() => act('alteration-status', { alterationStatus: b.alterationStatus === 'requested' ? 'in_progress' : 'completed' })), 'ghost')}</div>`}
          ${(b.renterNote || b.ownerNote || b.renterSize || b.returnNote) && html`<div class="panel"><h2>Notes</h2>${b.renterSize && html`<p><b>Size:</b> ${b.renterSize}</p>`}${b.renterNote && html`<p><b>Renter:</b> ${b.renterNote}</p>`}${b.ownerNote && html`<p><b>Owner:</b> ${b.ownerNote}</p>`}${b.returnNote && html`<p><b>Return:</b> ${b.returnNote}</p>`}</div>`}
          ${(b.status === 'pending' || b.negotiationHistory?.length > 0) && html`<div class="panel"><h2>Price offers</h2>
            ${b.negotiationHistory?.length ? html`<ul class="plain">${b.negotiationHistory.map(n => html`<li key=${n.id}><b>${money(n.amount)}</b> from the ${n.fromRole}${n.message ? `: ${n.message}` : ''} <span class="muted small">${when(n.createdAt)}</span></li>`)}</ul>` : html`<p class="muted">No offers yet. You can suggest a different price.</p>`}
            ${b.status === 'pending' && html`<div class="row wrap">${offer === user.id && btn(`Accept ${money(b.proposedPrice)}`, () => run(() => act('accept-negotiation', {}, 'Price agreed')))}${btn('Suggest a price', () => setModal('offer'), 'ghost')}</div>`}</div>`}
        </div>
        <aside><div class="panel">
          <dl class="sum"><dt>${b.finalPrice ? 'Agreed price' : 'Rental'}</dt><dd>${money(rental)}</dd><dt>Refundable deposit</dt><dd>${money(b.securityDeposit)}</dd><dt class="total">Total</dt><dd class="total">${money(total)}</dd>
            <dt>Payment</dt><dd>${paid ? 'Paid' : 'Not paid'}</dd>${paid && html`<dt>Deposit</dt><dd>${DEPOSIT[b.securityDepositStatus]}</dd>`}</dl>
          <div class="stack">
            ${isOwner && b.status === 'pending' && html`${btn('Accept request', () => setModal('accept'))}${btn('Decline', () => setModal('decline'), 'ghost')}`}
            ${!isOwner && b.status === 'pending' && html`<p class="muted">Waiting for the owner to reply.</p>`}
            ${!isOwner && b.status === 'accepted' && !paid && btn(`Pay ${money(total)}`, () => setModal('pay'))}
            ${isOwner && b.status === 'accepted' && html`<p class="muted">Waiting for the renter to pay. Do not hand over the item yet.</p>`}
            ${isOwner && active && delivery && b.deliveryStatus !== 'delivered' && btn(b.deliveryStatus === 'out_for_delivery' ? 'Mark delivered' : 'Mark out for delivery', () => run(() => act('delivery-status', { deliveryStatus: b.deliveryStatus === 'out_for_delivery' ? 'delivered' : 'out_for_delivery' })))}
            ${!isOwner && active && b.deliveryStatus === 'out_for_delivery' && html`<input ref=${file} type="file" accept="image/*" hidden onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) run(async () => { const d = new FormData(); d.append('image', await shrink(f, 1200)); await act('confirm-receipt', d); }, 'Receipt confirmed'); }}/>${btn('I received it (add photo)', () => file.current.click())}`}
            ${!isOwner && active && b.returnRequested && b.returnStatus === 'none' && html`<p class="notice">The owner has asked for the item back.</p>`}
            ${!isOwner && active && b.returnStatus === 'none' && (delivery ? b.deliveryStatus === 'delivered' : started) && btn('Return item', () => run(() => act('return-status', { returnStatus: 'pending' }, 'The owner has been told')))}
            ${!isOwner && active && b.returnStatus === 'pending' && html`<p class="muted">Waiting for the owner to confirm the return. Your deposit is refunded after that.</p>`}
            ${isOwner && active && html`${b.returnStatus === 'pending' && html`<p class="notice">The renter has started the return. Check the item before you confirm.</p>`}
              ${btn('Item returned', () => setModal('returned'))}${btn('Report damage', () => setModal('damage'), 'ghost')}
              ${new Date(b.endDate) < new Date() && !b.returnRequested && b.returnStatus === 'none' && btn('Ask for it back (overdue)', () => run(() => act('request-return', {}, 'Return requested')), 'ghost')}`}
            ${b.status === 'completed' && btn('Leave a review', () => setModal('review'))}
            ${['accepted', 'active', 'completed'].includes(b.status) && html`<${Link} class="btn ghost" href=${`/disputes/new?booking=${b.id}`}>Raise a dispute<//>`}
            ${canCancel && btn(b.status === 'pending' ? 'Cancel request' : 'Cancel booking', () => setModal('cancel'), 'ghost danger-text')}
          </div></div></aside>
      </div>
      ${modal === 'accept' && html`<${Modal} title="Accept request" onClose=${close}><form onSubmit=${submit(() => act('respond', { status: 'accepted', ...(form.eta ? { estimatedDeliveryTime: form.eta } : {}), ...(form.note ? { ownerNote: form.note } : {}) }, 'Request accepted'))}>
        ${delivery && html`<${Field} label="Estimated delivery time" placeholder="e.g. Friday, 2 to 4 pm" value=${form.eta || ''} onInput=${set('eta')}/>`}<${Field} label="Note (optional)" as="textarea" value=${form.note || ''} onInput=${set('note')}/><button class="btn wide" disabled=${busy}>Accept</button></form><//>`}
      ${modal === 'decline' && html`<${Confirm} title="Decline this request?" text="The renter will be told. This cannot be undone." action="Decline" danger onClose=${close} onYes=${() => act('respond', { status: 'rejected' })}/>`}
      ${modal === 'cancel' && html`<${Confirm} title="Cancel this booking?" danger action="Cancel it" onClose=${close} onYes=${() => act('cancel', {}, 'Booking cancelled')} text=${!paid ? 'Nothing has been paid, so there is nothing to refund.' : b.deliveryStatus === 'out_for_delivery' ? 'It is already on its way, so the delivery fee is not refunded. The rest goes back to your wallet.' : `${money(total)} goes back to your wallet.`}/>`}
      ${modal === 'returned' && html`<${Confirm} title="Item returned in good condition?" text=${`This pays you ${money(rental)} and refunds the full deposit of ${money(b.securityDeposit)} to the renter. It cannot be undone.`} action="Confirm return" onClose=${close} onYes=${() => act('return-status', { returnStatus: 'returned' }, 'Rental completed')}/>`}
      ${modal === 'pay' && html`<${PayModal} booking=${b} total=${total} onClose=${close} onPaid=${() => q.reload(true)}/>`}
      ${modal === 'offer' && html`<${Modal} title="Suggest a price" onClose=${close}><form onSubmit=${submit(() => act('negotiate', { proposedPrice: Number(form.price), ...(form.message ? { message: form.message } : {}) }, 'Offer sent'))}><p class="muted">Current price: ${money(rental)} for the whole rental, without the deposit.</p>
        <${Field} label="Your price (₹)" type="number" min="1" step="0.01" required value=${form.price || ''} onInput=${set('price')}/><${Field} label="Message (optional)" value=${form.message || ''} onInput=${set('message')}/><button class="btn wide" disabled=${busy}>Send offer</button></form><//>`}
      ${modal === 'damage' && html`<${Modal} title="Report damage" onClose=${close}><form onSubmit=${submit(() => act('return-status', { returnStatus: 'damaged', deductionAmount: Number(form.amount), returnNote: form.note }, 'Damage recorded'))}><p class="muted">You can keep up to ${money(b.securityDeposit)}. The rest goes back to the renter, who can raise a dispute. This also completes the rental.</p>
        <${Field} label="Amount to deduct (₹)" type="number" min="1" max=${b.securityDeposit} step="0.01" required value=${form.amount || ''} onInput=${set('amount')}/><${Field} label="What is damaged?" as="textarea" required value=${form.note || ''} onInput=${set('note')}/><button class="btn wide danger" disabled=${busy}>Deduct and complete</button></form><//>`}
      ${modal === 'review' && html`<${Modal} title=${`Review ${other?.name || 'user'}`} onClose=${close}><form onSubmit=${submit(async () => { await api.post('/reviews', { bookingId: b.id, rating: Number(form.rating || 5), comment: form.comment || '' }); toast('Thanks for your review'); })}>
        <${Field} label="Rating" as="select" value=${form.rating || 5} onInput=${set('rating')}>${[5, 4, 3, 2, 1].map(n => html`<option value=${n}>${n} out of 5</option>`)}<//><${Field} label="Comment" as="textarea" value=${form.comment || ''} onInput=${set('comment')}/><button class="btn wide" disabled=${busy}>Post review</button></form><//>`}`;
  }}<//>`;
};

const PayModal = ({ booking, total, onClose, onPaid }) => {
  const w = useLoad(() => api.get('/wallet').then(r => r.wallet));
  const [busy, run] = useBusy();
  return html`<${Modal} title="Pay for this rental" onClose=${onClose}><${Load} q=${w}>${(wallet) => {
    const short = Math.max(0, total - wallet.balance);
    return html`<dl class="sum"><dt>To pay</dt><dd>${money(total)}</dd><dt>Wallet balance</dt><dd>${money(wallet.balance)}</dd></dl>
      <p class="muted">RentPe holds this money. The owner is paid, and your deposit refunded, when the rental is completed.</p>
      ${short > 0 ? html`<p class="notice">You need ${money(short)} more in your wallet.</p><button class="btn wide" disabled=${busy} onClick=${() => run(async () => { await topUp(Math.ceil(short)); await w.reload(true); })}>Add ${money(Math.ceil(short))}</button>`
      : html`<button class="btn wide" disabled=${busy} onClick=${async () => { if (await run(() => api.post('/wallet/pay', { bookingId: booking.id }), 'Payment complete')) { onClose(); onPaid(); } }}>${busy ? 'Paying…' : `Pay ${money(total)}`}</button>`}`;
  }}<//><//>`;
};

// ---------- Wallet ----------
const topUp = async (amount) => {
  await loadScript('https://checkout.razorpay.com/v1/checkout.js');
  const order = await api.post('/wallet/create-order', { amount });
  // Razorpay's window must sit above any open dialog.
  const dialogs = [...document.querySelectorAll('dialog[open]')];
  dialogs.forEach(d => d.close());
  try {
    const paid = await new Promise((ok, fail) => {
      const checkout = new window.Razorpay({
        key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency, name: 'RentPe', description: 'Add money to wallet',
        prefill: { name: state.user.name, email: state.user.email || '', contact: state.user.phone || '' }, theme: { color: '#D3105A' },
        handler: ok, modal: { ondismiss: () => fail(new Error('Payment cancelled. No money was added.')) },
      });
      checkout.open();
    });
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = paid;
    await api.post('/wallet/verify-payment', { razorpay_order_id, razorpay_payment_id, razorpay_signature });
    toast(`${money(amount)} added to your wallet`);
  } finally { dialogs.forEach(d => d.isConnected && d.showModal()); }
};
export const Wallet = () => {
  const q = useLoad(() => api.get('/wallet').then(r => r.wallet));
  const [amount, setAmount] = useState('');
  const [busy, run] = useBusy();
  const add = async (e) => { e.preventDefault(); if (await run(() => topUp(Number(amount)))) { setAmount(''); q.reload(true); } };
  return html`<h1>Wallet</h1><${Load} q=${q}>${(w) => html`
    <div class="panel balance"><span>Balance</span><strong>${money(w.balance)}</strong></div>
    <form class="panel" onSubmit=${add}><h2>Add money</h2><div class="chips">${[500, 1000, 2000, 5000].map(n => html`<button type="button" class="chip" onClick=${() => setAmount(String(n))}>${money(n)}</button>`)}</div>
      <${Field} label="Amount (₹)" type="number" min="1" max="100000" step="0.01" required value=${amount} onInput=${setAmount}/><button class="btn" disabled=${busy}>${busy ? 'Opening payment…' : 'Pay with Razorpay'}</button></form>
    <h2>Transactions</h2>${w.transactions.length ? html`<ul class="plain list">${w.transactions.map(t => { const plus = ['credit', 'refund'].includes(t.type); return html`<li key=${t.id} class="list-item"><span class="grow">${t.description}<br/><span class="muted small">${when(t.createdAt)}</span></span><b class=${plus ? 'plus' : ''}>${plus ? '+' : '−'}${money(t.amount)}</b></li>`; })}</ul>` : html`<p class="muted">No transactions yet.</p>`}`}<//>`;
};

// ---------- Chat ----------
const otherPerson = (c, me) => c.participants?.find(p => p.id !== me) || c.participants?.[0];
export const Chats = () => {
  const { user } = useStore();
  const q = useLoad(() => api.get('/chats').then(r => r.chats));
  usePoll(() => q.reload(true), 15000);
  return html`<h1>Chats</h1><${Load} q=${q}>${(list) => list.length ? html`<ul class="plain list">${list.map(c => { const o = otherPerson(c, user.id); return html`<li key=${c.id}><${Link} class="list-item" href=${`/chats/${c.id}`}><${Avatar} user=${o}/><span class="grow"><b>${o?.name || 'User'}</b>${c.item && html` <span class="muted small">· ${c.item.title}</span>`}<br/><span class="muted clip">${c.lastMessage || 'No messages yet'}</span></span>${c.lastMessageAt && c.lastMessage && html`<span class="muted small">${when(c.lastMessageAt)}</span>`}<//></li>`; })}</ul>`
    : html`<${Empty} icon="💬" title="No chats yet"><p>Start one from any item or booking.</p><//>`}<//>`;
};
export const ChatPage = ({ id }) => {
  const { user } = useStore();
  const chat = useLoad(() => api.get('/chats').then(r => { const c = r.chats.find(x => x.id === id); if (!c) throw Object.assign(new Error('This chat was not found.'), { status: 404 }); return c; }), [id]);
  const msgs = useLoad(() => api.get(`/chats/${id}/messages`).then(r => r.messages), [id]);
  const [text, setText] = useState('');
  const [busy, run] = useBusy();
  const end = useRef();
  const count = msgs.data?.length || 0;
  usePoll(() => msgs.reload(true), 4000);
  useEffect(() => { if (count) end.current?.scrollIntoView({ block: 'end' }); api.patch(`/chats/${id}/read`).then(loadCounts).catch(() => {}); }, [count, id]);
  const send = async (e) => { e.preventDefault(); const t = text.trim(); if (t && await run(() => api.post(`/chats/${id}/messages`, { text: t }))) { setText(''); msgs.reload(true); } };
  return html`<${Load} q=${chat}>${(c) => { const o = otherPerson(c, user.id); return html`<div class="chat">
    <header class="row"><${Link} class="btn ghost" href="/chats" aria-label="Back to chats">←<//><${Link} class="row plain-link" href=${`/users/${o?.id}`}><${Avatar} user=${o} size=${38}/><b>${o?.name || 'User'}</b><//>${c.item && html`<${Link} class="muted small" href=${`/items/${c.item.id}`}>${c.item.title}<//>`}</header>
    <div class="messages" aria-live="polite"><${Load} q=${msgs}>${(list) => html`${!list.length && html`<p class="muted center">Say hello. Phone numbers, emails and addresses are blocked here.</p>`}
      ${list.map(m => html`<div key=${m.id} class=${`msg ${m.senderId === user.id ? 'me' : ''}`}><p>${m.text}</p><small>${when(m.createdAt)}</small></div>`)}`}<//><div ref=${end}></div></div>
    <form class="composer" onSubmit=${send}><input aria-label="Message" placeholder="Write a message" maxlength="5000" value=${text} onInput=${e => setText(e.target.value)}/><button class="btn" disabled=${busy || !text.trim()}>Send</button></form></div>`; }}<//>`;
};

// ---------- Notifications ----------
export const Notifications = () => {
  const q = useLoad(() => api.get('/notifications').then(r => r.notifications));
  const [busy, run] = useBusy();
  const open = async (n) => {
    if (!n.isRead) api.patch(`/notifications/${n.id}/read`).then(loadCounts).catch(() => {});
    if (n.data?.disputeId) go('/disputes'); else if (n.data?.bookingId) go(`/bookings/${n.data.bookingId}`); else if (n.data?.itemId) go(`/items/${n.data.itemId}`); else if (n.data?.applicationId) { await refreshUser().catch(() => {}); go('/become-seller'); }
  };
  return html`<div class="row between"><h1>Notifications</h1><button class="btn ghost" disabled=${busy} onClick=${() => run(async () => { await api.patch('/notifications/read-all'); await q.reload(true); loadCounts(); })}>Mark all read</button></div>
    <${Load} q=${q}>${(list) => list.length ? html`<ul class="plain list">${list.map(n => html`<li key=${n.id}><button class=${`list-item ${n.isRead ? '' : 'unread'}`} onClick=${() => open(n)}><span class="grow"><b>${n.title}</b><br/>${n.message}<br/><span class="muted small">${when(n.createdAt)}</span></span></button></li>`)}</ul>` : html`<${Empty} icon="🔔" title="No notifications">You are all caught up.<//>`}<//>`;
};

// ---------- Profile ----------
export const Profile = () => {
  const { user, theme } = useStore();
  const missing = [!user.name && 'your name', !user.email && 'an email', !user.avatar && 'a photo', !user.location?.city && 'your city'].filter(Boolean);
  const row = (href, icon, title, sub) => html`<${Link} class="list-item" href=${href}><span aria-hidden="true">${icon}</span><span class="grow"><b>${title}</b><br/><span class="muted small">${sub}</span></span><span aria-hidden="true">›</span><//>`;
  return html`<div class="panel profile-head"><${Avatar} user=${user} size=${84}/><div class="grow"><h1>${user.name || 'Your profile'}</h1><p class="muted">${[user.email, user.phone, user.rating > 0 && `★ ${user.rating}`].filter(Boolean).join(' · ')}</p></div><${Link} class="btn ghost" href="/profile/edit">Edit<//></div>
    ${missing.length > 0 && html`<p class="notice">Complete your profile: add ${missing.join(', ')}.</p>`}
    <h2>Renting out</h2><div class="list">${canList(user) ? html`${row('/list-item', '➕', 'List an item', 'Add something to rent out')}${row('/my-listings', '📦', 'My listings', 'Edit, boost or remove items')}` : row('/become-seller', '🏪', 'Become a seller', 'Verify your ID to list items')}</div>
    <h2>Account</h2><div class="list">
      ${row('/favorites', '♡', 'Saved items', 'Items you liked')}${row('/wallet', '👛', 'Wallet', 'Add money and see transactions')}${row('/addresses', '📍', 'Addresses', 'Pickup and delivery addresses')}
      ${row('/subscription', '⭐', 'Subscription', 'Listing and contact limits')}${row('/disputes', '⚖️', 'Disputes', 'Problems you have reported')}${row('/notifications', '🔔', 'Notifications', 'All your alerts')}
      <button class="list-item" onClick=${() => setTheme(theme === 'dark' ? 'light' : 'dark')}><span aria-hidden="true">${theme === 'dark' ? '☀️' : '🌙'}</span><b>Switch to ${theme === 'dark' ? 'light' : 'dark'} mode</b></button>
      <button class="list-item danger-text" onClick=${() => { signOut(); go('/'); }}><span aria-hidden="true">↩</span><b>Sign out</b></button></div>`;
};
export const EditProfile = () => {
  const { user } = useStore();
  const [f, setF] = useState({ name: user.name || '', email: user.email || '', phone: user.phone || '', city: user.location?.city || '' });
  const [photo, setPhoto] = useState([]);
  const [busy, run] = useBusy();
  const set = (k) => (v) => setF(p => ({ ...p, [k]: v }));
  const save = async (e) => { e.preventDefault(); if (await run(async () => {
    const d = new FormData();
    for (const k of ['name', 'email', 'phone']) if (f[k] !== (user[k] || '')) d.append(k, f[k].trim());
    if (photo[0]) d.append('avatar', await shrink(photo[0], 500));
    if ([...d.keys()].length) await api.patch('/auth/profile', d);
    if (f.city !== (user.location?.city || '')) await api.patch('/auth/location', { latitude: user.latitude || 0, longitude: user.longitude || 0, address: user.location?.address || '', city: f.city });
    await refreshUser();
  }, 'Profile saved')) go('/profile'); };
  return html`<h1>Edit profile</h1><form class="panel narrow" onSubmit=${save}><${PhotoPicker} files=${photo} onChange=${setPhoto} max=${1}/>
    <${Field} label="Full name" required maxlength="100" value=${f.name} onInput=${set('name')}/><${Field} label="Email" type="email" value=${f.email} onInput=${set('email')}/>
    <${Field} label="Phone" type="tel" required minlength="10" maxlength="15" value=${f.phone} onInput=${set('phone')}/><${Field} label="City" value=${f.city} onInput=${set('city')}/><button class="btn" disabled=${busy}>${busy ? 'Saving…' : 'Save'}</button></form>`;
};

const ADDRESS = { label: 'Home', addressLine1: '', addressLine2: '', street: '', landmark: '', city: '', state: '', pincode: '' };
export const Addresses = () => {
  const { user } = useStore();
  const [edit, setEdit] = useState(null);
  const [remove, setRemove] = useState(null);
  const [busy, run] = useBusy();
  const apply = (r) => update({ user: { ...state.user, addresses: r.addresses } });
  const set = (k) => (v) => setEdit(p => ({ ...p, [k]: v }));
  const save = async (e) => { e.preventDefault(); const body = Object.fromEntries(Object.keys(ADDRESS).map(k => [k, edit[k] || ''])); if (await run(async () => apply(edit.id ? await api.patch(`/auth/address/${edit.id}`, body) : await api.post('/auth/address', body)), 'Address saved')) setEdit(null); };
  const list = user.addresses || [];
  return html`<div class="row between"><h1>Addresses</h1><button class="btn" onClick=${() => setEdit({ ...ADDRESS })}>Add address</button></div>
    ${list.length ? list.map(a => html`<div class="panel" key=${a.id}><b>${a.label}</b> ${a.isDefault && html`<span class="tag">Default</span>`}<p>${[a.addressLine1, a.addressLine2, a.street, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(', ')}</p>
      <div class="row wrap"><button class="btn ghost" onClick=${() => setEdit({ ...a })}>Edit</button>${!a.isDefault && html`<button class="btn ghost" disabled=${busy} onClick=${() => run(async () => apply(await api.patch(`/auth/address/${a.id}/default`)))}>Make default</button>`}<button class="btn ghost danger-text" onClick=${() => setRemove(a)}>Delete</button></div></div>`) : html`<${Empty} icon="📍" title="No addresses yet">Add one to use for pickups and deliveries.<//>`}
    ${edit && html`<${Modal} title=${edit.id ? 'Edit address' : 'Add address'} onClose=${() => setEdit(null)}><form onSubmit=${save}>
      <${Field} label="Label" value=${edit.label} onInput=${set('label')}/><${Field} label="Address line 1" required value=${edit.addressLine1} onInput=${set('addressLine1')}/><${Field} label="Address line 2" value=${edit.addressLine2} onInput=${set('addressLine2')}/>
      <div class="two"><${Field} label="Street" value=${edit.street} onInput=${set('street')}/><${Field} label="Landmark" value=${edit.landmark} onInput=${set('landmark')}/><${Field} label="City" required value=${edit.city} onInput=${set('city')}/><${Field} label="State" value=${edit.state} onInput=${set('state')}/><${Field} label="PIN code" inputmode="numeric" value=${edit.pincode} onInput=${set('pincode')}/></div>
      <button class="btn wide" disabled=${busy}>Save address</button></form><//>`}
    ${remove && html`<${Confirm} title="Delete this address?" text=${remove.addressLine1} action="Delete" danger onClose=${() => setRemove(null)} onYes=${async () => apply(await api.del(`/auth/address/${remove.id}`))}/>`}`;
};

// ---------- Selling ----------
export const BecomeSeller = () => {
  const q = useLoad(async () => { const r = await api.get('/auth/seller-application'); if (r.application?.status === 'approved' && !canList(state.user)) await refreshUser(); return r; });
  const { user } = useStore();
  const [files, setFiles] = useState([null, null, null, null]);
  const [busy, run] = useBusy();
  const labels = ['Aadhaar card, front', 'Aadhaar card, back', 'PAN card, front', 'PAN card, back'];
  const pick = (i) => async (e) => { const f = e.target.files[0]; if (!f) return; try { const s = await shrink(f, 1400, 0.75); setFiles(p => p.map((x, j) => j === i ? s : x)); } catch (err) { e.target.value = ''; toast(err.message, 'bad'); } };
  const send = async (e) => { e.preventDefault(); if (await run(() => { const d = new FormData(); files.forEach(f => d.append('images', f)); return api.post('/auth/seller-application', d); }, 'Application sent')) q.reload(); };
  return html`<h1>Become a seller</h1><${Load} q=${q}>${({ application: a }) => canList(user) ? html`<${Empty} icon="✅" title="You are verified"><p>You can list items for rent.</p><${Link} class="btn" href="/list-item">List an item<//><//>`
    : a?.status === 'pending' ? html`<${Empty} icon="⏳" title="Your documents are being checked">You will get a notification when it is done.<//>`
    : html`<form class="panel narrow" onSubmit=${send}>${a?.status === 'rejected' && html`<p class="notice">Your last application was not approved${a.rejectionReason ? `: ${a.rejectionReason}` : '.'}</p>`}
      <p>To list items, we need to check who you are. Your documents are stored encrypted, and only our review team can open them.</p>
      ${labels.map((l, i) => html`<label class=${`doc ${files[i] ? 'done' : ''}`} key=${l}><span class="grow">${l}</span><span class="muted">${files[i] ? 'Added ✓' : 'Choose photo'}</span><input type="file" accept="image/*" onChange=${pick(i)}/></label>`)}
      <button class="btn wide" disabled=${busy || files.some(f => !f)}>${busy ? 'Sending…' : 'Submit for review'}</button></form>`}<//>`;
};

export const ItemForm = ({ id }) => {
  const { user } = useStore();
  const q = useLoad(async () => { const [cats, item] = await Promise.all([getCategories(), id ? api.get(`/items/${id}`).then(r => r.item) : null]); if (item && item.ownerId !== user.id) throw Object.assign(new Error('This is not your listing.'), { status: 404 }); return { cats, item }; }, [id]);
  if (!canList(user)) return html`<${Empty} icon="🏪" title="Verify your ID first"><p>Only verified sellers can list items.</p><${Link} class="btn" href="/become-seller">Become a seller<//><//>`;
  return html`<h1>${id ? 'Edit listing' : 'List an item'}</h1><${Load} q=${q}>${(d) => html`<${ItemFields} key=${id || 'new'} ...${d}/>`}<//>`;
};
const ItemFields = ({ cats, item }) => {
  const { user } = useStore();
  const def = (user.addresses || []).find(a => a.isDefault) || user.addresses?.[0];
  const parent = item && cats.find(c => c.id === item.category || c.subcategories.some(s => s.id === item.category));
  const [f, setF] = useState(() => item ? { ...item, parent: parent?.id || 'other', sub: parent && parent.id !== item.category ? item.category : '', city: item.location.city, address: '' }
    : { title: '', description: '', parent: '', sub: '', pricePerDay: '', pricePerHour: '', pricePerWeek: '', securityDeposit: '', condition: 'good', quantity: 1, maxRentalDays: 30, rules: '', deliveryFee: '', deliveryOptions: ['self_pickup'], isAvailable: true, specs: {}, city: def?.city || user.location?.city || '', address: def?.id || '' });
  const [files, setFiles] = useState([]);
  const [kept, setKept] = useState(item?.images || []);
  const [geo, setGeo] = useState(null);
  const [busy, run] = useBusy();
  const set = (k) => (v) => setF(p => ({ ...p, [k]: v }));
  const cat = cats.find(c => c.id === f.parent);
  const opt = (o) => f.deliveryOptions.includes(o);
  const flip = (o) => set('deliveryOptions')(opt(o) ? f.deliveryOptions.filter(x => x !== o) : [...f.deliveryOptions, o]);
  const delivers = opt('seller_delivery') || opt('in_app_delivery');
  const save = async (e) => {
    e.preventDefault();
    if (!f.deliveryOptions.length) return toast('Choose at least one way to hand over the item', 'bad');
    await run(async () => {
      const d = new FormData();
      const specs = Object.fromEntries((cat?.fields || []).map(x => [x.key, f.specs[x.key]]).filter(([, v]) => v !== undefined && v !== ''));
      const body = { title: f.title.trim(), description: f.description.trim(), category: f.sub || f.parent, condition: f.condition, rules: f.rules, pricePerDay: f.pricePerDay, pricePerHour: f.pricePerHour || 0, pricePerWeek: f.pricePerWeek || 0, securityDeposit: f.securityDeposit || 0, quantity: f.quantity, maxRentalDays: f.maxRentalDays, deliveryAvailable: delivers, deliveryFee: delivers ? f.deliveryFee || 0 : 0, deliveryOptions: JSON.stringify(f.deliveryOptions), specs: JSON.stringify(specs), isAvailable: f.isAvailable };
      const a = (user.addresses || []).find(x => x.id === f.address);
      const old = item?.location;
      if (!item || a || geo || f.city !== old.city) {
        const coords = geo || (a && (a.latitude || a.longitude) ? [a.longitude, a.latitude] : old?.coordinates || [0, 0]);
        const src = a || (item && f.city === old.city ? old : {});
        body.location = JSON.stringify({ coordinates: coords, city: f.city, address: src.addressLine1 || '', addressLine1: src.addressLine1 || '', addressLine2: src.addressLine2 || '', street: src.street || '', state: src.state || '', pincode: src.pincode || '', landmark: src.landmark || '' });
      }
      Object.entries(body).forEach(([k, v]) => d.append(k, v));
      if (item) d.append('images', JSON.stringify(kept));
      files.forEach(x => d.append('images', x));
      const r = item ? await api.patch(`/items/${item.id}`, d) : await api.post('/items', d);
      toast(r.item.approvalStatus === 'approved' ? 'Listing saved' : 'Sent for review. It goes live once approved.');
      go('/my-listings');
    });
  };
  return html`<form class="narrow" onSubmit=${save}>
    <div class="panel"><h2>Photos</h2><${PhotoPicker} files=${files} onChange=${setFiles} existing=${kept.map(n => `${IMAGE_BASE}/items/${item?.id}/${n}`)} onRemoveExisting=${i => setKept(kept.filter((_, j) => j !== i))}/></div>
    <div class="panel"><h2>About</h2><${Field} label="Title" required maxlength="200" placeholder="e.g. 3-piece wedding suit" value=${f.title} onInput=${set('title')}/>
      <div class="two"><${Field} label="Category" as="select" required value=${f.parent} onInput=${v => setF(p => ({ ...p, parent: v, sub: '', specs: {} }))}><option value="" disabled>Choose one</option>${cats.map(c => html`<option value=${c.id}>${c.name}</option>`)}<//>
      ${cat?.subcategories.length > 0 && html`<${Field} label="Type" as="select" value=${f.sub} onInput=${set('sub')}><option value="">Other</option>${cat.subcategories.map(s => html`<option value=${s.id}>${s.name}</option>`)}<//>`}
      <${Field} label="Condition" as="select" value=${f.condition} onInput=${set('condition')}>${Object.entries(CONDITIONS).map(([v, t]) => html`<option value=${v}>${t}</option>`)}<//></div>
      <${Field} label="Description" as="textarea" required value=${f.description} onInput=${set('description')}/>
      ${cat?.fields.length > 0 && html`<div class="two">${cat.fields.map(x => { const v = f.specs[x.key]; const on = (y) => set('specs')({ ...f.specs, [x.key]: y }); return x.type === 'boolean' ? html`<label class="check" key=${x.key}><input type="checkbox" checked=${!!v} onChange=${e => on(e.target.checked)}/>${x.label}</label>` : x.type === 'select' ? html`<${Field} key=${x.key} label=${x.label} as="select" value=${v || ''} onInput=${on}><option value="">Not set</option>${x.options.map(o => html`<option value=${o}>${words(o)}</option>`)}<//>` : html`<${Field} key=${x.key} label=${x.label} type=${x.type === 'number' ? 'number' : 'text'} value=${v ?? ''} onInput=${y => on(x.type === 'number' && y !== '' ? Number(y) : y)}/>`; })}</div>`}</div>
    <div class="panel"><h2>Price and stock</h2><div class="two"><${Field} label="Per day (₹)" type="number" min="1" step="0.01" required value=${f.pricePerDay} onInput=${set('pricePerDay')}/><${Field} label="Refundable deposit (₹)" type="number" min="0" step="0.01" required value=${f.securityDeposit} onInput=${set('securityDeposit')}/>
      <${Field} label="Per hour (₹, optional)" type="number" min="0" step="0.01" value=${f.pricePerHour || ''} onInput=${set('pricePerHour')}/><${Field} label="Per week (₹, optional)" type="number" min="0" step="0.01" value=${f.pricePerWeek || ''} onInput=${set('pricePerWeek')}/>
      <${Field} label="How many do you have?" type="number" min="1" required value=${f.quantity} onInput=${set('quantity')}/><${Field} label="Longest rental (days)" type="number" min="1" required value=${f.maxRentalDays} onInput=${set('maxRentalDays')}/></div>
      ${item && html`<label class="check"><input type="checkbox" checked=${f.isAvailable} onChange=${e => set('isAvailable')(e.target.checked)}/>Available to rent</label>`}</div>
    <div class="panel"><h2>Location and handover</h2>${user.addresses?.length > 0 && html`<${Field} label="Saved address" as="select" value=${f.address} onInput=${v => { const a = user.addresses.find(x => x.id === v); setF(p => ({ ...p, address: v, city: a?.city || p.city })); }}><option value="">${item ? 'Keep current address' : 'City only'}</option>${user.addresses.map(a => html`<option value=${a.id}>${a.label}: ${a.addressLine1}</option>`)}<//>`}
      <${Field} label="City" required value=${f.city} onInput=${set('city')} hint="Renters see only the city until you accept their request"/>
      <button type="button" class="btn ghost" onClick=${() => navigator.geolocation?.getCurrentPosition(p => { setGeo([p.coords.longitude, p.coords.latitude]); toast('Location added'); }, () => toast('Allow location access to add it', 'bad'))}>${geo ? 'Location added ✓' : 'Use my location for distance search'}</button>
      <fieldset><legend>Ways to hand over</legend>${[['self_pickup', 'Renter picks it up'], ['seller_delivery', 'I deliver it'], ['in_app_delivery', 'RentPe delivery']].map(([v, t]) => html`<label class="check"><input type="checkbox" checked=${opt(v)} onChange=${() => flip(v)}/>${t}</label>`)}</fieldset>
      ${delivers && html`<${Field} label="Delivery fee (₹)" type="number" min="0" step="0.01" value=${f.deliveryFee} onInput=${set('deliveryFee')}/>`}
      <${Field} label="Rental rules (optional)" as="textarea" value=${f.rules} onInput=${set('rules')}/></div>
    <button class="btn wide" disabled=${busy}>${busy ? 'Saving…' : item ? 'Save listing' : 'Submit for approval'}</button></form>`;
};

export const MyListings = () => {
  const q = useLoad(() => api.get('/items/mine').then(r => r.items));
  const [boost, setBoost] = useState(null);
  const [remove, setRemove] = useState(null);
  const [busy, run] = useBusy();
  const label = (i) => i.approvalStatus === 'pending_approval' ? 'In review' : i.approvalStatus === 'rejected' ? 'Rejected' : i.isAvailable ? 'Live' : 'Hidden';
  return html`<div class="row between"><h1>My listings</h1><${Link} class="btn" href="/list-item">List an item<//></div>
    <${Load} q=${q}>${(list) => list.length ? list.map(i => html`<div class="panel row wrap" key=${i.id}><span class="mini"><${Img} src=${itemImages(i)[0]} fallback=${catIcon(i.category)}/></span><div class="grow"><${Link} href=${`/items/${i.id}`}><b>${i.title}</b><//><br/><span class="muted small">${money(i.pricePerDay)} per day · ${label(i)}${i.isBoosted && new Date(i.boostExpiresAt) > new Date() ? ` · Boosted until ${when(i.boostExpiresAt)}` : ''}</span>${i.approvalStatus === 'rejected' && html`<p class="notice">${i.rejectionReason || 'Not approved'}. Edit it to send it again.</p>`}</div>
      <div class="row">${i.approvalStatus === 'approved' && html`<button class="btn ghost" onClick=${() => setBoost(i)}>Boost</button>`}<${Link} class="btn ghost" href=${`/items/${i.id}/edit`}>Edit<//><button class="btn ghost danger-text" onClick=${() => setRemove(i)}>Delete</button></div></div>`) : html`<${Empty} icon="📦" title="Nothing listed yet">List something you own and start earning.<//>`}<//>
    ${boost && html`<${Modal} title=${`Boost ${boost.title}`} onClose=${() => setBoost(null)}><p class="muted">Boosted items appear first. The price comes from your wallet.</p><div class="stack">${[['30min', '30 minutes', 10], ['1hour', '1 hour', 20], ['3hours', '3 hours', 50]].map(([t, l, p]) => html`<button class="btn ghost" disabled=${busy} onClick=${async () => { if (await run(() => api.post(`/items/${boost.id}/boost`, { tier: t }), `Boosted for ${l}`)) { setBoost(null); q.reload(true); } }}>${l} for ${money(p)}</button>`)}</div><//>`}
    ${remove && html`<${Confirm} title=${`Delete ${remove.title}?`} text="It will no longer be listed. Items with open bookings cannot be deleted." action="Delete" danger onClose=${() => setRemove(null)} onYes=${async () => { await api.del(`/items/${remove.id}`); q.reload(true); }}/>`}`;
};

// ---------- Subscription ----------
export const SubscriptionPage = () => {
  const q = useLoad(() => api.get('/subscription'));
  const [buy, setBuy] = useState(null);
  const n = (v) => v < 0 ? 'Unlimited' : v;
  return html`<h1>Subscription</h1><${Load} q=${q}>${({ subscription: s, plans }) => html`<div class="panel"><p>You are on the <b>${words(s.plan)}</b> plan${s.expiresAt ? ` until ${date(s.expiresAt)}` : ''}.</p><p class="muted">Listings left: ${n(s.freeListingsRemaining)} · Contact views left: ${n(s.freeContactViewsRemaining)}</p></div>
    <div class="plans">${Object.entries(plans).map(([k, p]) => html`<div class=${`panel plan ${s.plan === k ? 'current' : ''}`} key=${k}><h2>${words(k)}</h2><p class="price big"><b>${money(p.price)}</b>${p.durationDays ? ` for ${p.durationDays} days` : ''}</p><p>${n(p.listings)} listings<br/>${n(p.contactViews)} contact views</p>
      ${s.plan === k ? html`<span class="tag">Your plan</span>` : p.price > (plans[s.plan]?.price || 0) && html`<button class="btn wide" onClick=${() => setBuy([k, p])}>Upgrade</button>`}</div>`)}</div>
    ${buy && html`<${Confirm} title=${`Upgrade to ${words(buy[0])}?`} text=${`${money(buy[1].price)} will be taken from your wallet. It lasts ${buy[1].durationDays} days and does not renew by itself.`} action=${`Pay ${money(buy[1].price)}`} onClose=${() => setBuy(null)} onYes=${async () => { await api.post('/subscription/purchase', { plan: buy[0] }); toast('Plan upgraded'); q.reload(true); }}/>`}`}<//>`;
};

// ---------- Disputes ----------
export const Disputes = () => {
  const { user } = useStore();
  const q = useLoad(() => api.get('/disputes').then(r => r.disputes));
  return html`<h1>Disputes</h1><${Load} q=${q}>${(list) => list.length ? list.map(d => html`<div class="panel" key=${d.id}><div class="row between"><b>${d.reason}</b><${Badge} status=${d.status}/></div><p class="muted small">${d.raisedById === user.id ? `You reported ${d.againstUser?.name || 'the other person'}` : `${d.raisedBy?.name || 'The other person'} reported you`} · ${date(d.createdAt)}</p><p class="pre">${d.description}</p>
    ${d.images?.length > 0 && html`<div class="strip">${d.images.map(n => { const u = `${IMAGE_BASE}/disputes/${d.bookingId}/${n}`; return html`<a href=${u} target="_blank" rel="noopener"><${Img} src=${u} alt="Evidence"/></a>`; })}</div>`}${d.resolution && html`<p class="notice"><b>Decision:</b> ${d.resolution}</p>`}<${Link} href=${`/bookings/${d.bookingId}`}>View booking<//></div>`) : html`<${Empty} icon="⚖️" title="No disputes">If something goes wrong with a rental, raise a dispute from the booking.<//>`}<//>`;
};
export const NewDispute = ({ query }) => {
  const bookingId = query.get('booking');
  const [f, setF] = useState({ reason: '', description: '' });
  const [files, setFiles] = useState([]);
  const [busy, run] = useBusy();
  const save = async (e) => { e.preventDefault(); if (await run(() => { const d = new FormData(); d.append('bookingId', bookingId); d.append('reason', f.reason); d.append('description', f.description); files.forEach(x => d.append('images', x)); return api.post('/disputes', d); }, 'Dispute raised. Our team will look into it.')) go('/disputes', { replace: true }); };
  return html`<h1>Raise a dispute</h1><form class="panel narrow" onSubmit=${save}><${Field} label="What went wrong?" as="select" required value=${f.reason} onInput=${v => setF({ ...f, reason: v })}><option value="" disabled>Choose one</option>${['Item damaged', 'Item not as described', 'Item not received', 'Late return', 'Item not returned', 'Payment issue', 'Other'].map(r => html`<option value=${r}>${r}</option>`)}<//>
    <${Field} label="Describe what happened" as="textarea" required maxlength="5000" value=${f.description} onInput=${v => setF({ ...f, description: v })}/><h2>Photos (optional)</h2><${PhotoPicker} files=${files} onChange=${setFiles}/><button class="btn" disabled=${busy}>${busy ? 'Sending…' : 'Submit'}</button></form>`;
};
