// Home, browse, item detail, seller profile and favourites.
import {
  html, useState, useEffect, useLoad, useStore, useBusy, api, go, Link, Load, Empty, Grid, Img, Avatar, Field, Modal, Stars,
  money, date, words, itemImages, catIcon, catHue, CONDITIONS, getCategories, toggleFavorite, toast, isoDay, canList,
} from './lib.js';

export const Home = () => {
  const { user } = useStore();
  const [q, setQ] = useState('');
  const cats = useLoad(getCategories);
  const rec = useLoad(() => api.get('/items/recommended'));
  const icon = (id) => cats.data?.find(c => c.id === id)?.icon || catIcon(id);
  return html`
    <section class="hero">
      <div class="hero-copy">
        <h1>Rent it for the days you need it</h1>
        <p>Outfits for the wedding, a camera for the trip, a drill for one afternoon. Borrow from people near you.</p>
        <form class="search" role="search" onSubmit=${(e) => { e.preventDefault(); go(`/browse${q ? `?search=${encodeURIComponent(q)}` : ''}`); }}>
          <input type="search" aria-label="Search items" placeholder="Try “camera” or “sherwani”" value=${q} onInput=${e => setQ(e.target.value)}/>
          <button class="btn">Search</button>
        </form>
      </div>
      <nav class="mosaic" aria-label="Popular categories">${FEATURED.map(([id, name, line]) => html`
        <${Link} key=${id} class=${`tile hue-${catHue(id)}`} href=${`/browse?category=${id}`}><b>${name}</b><span>${line}</span><i aria-hidden="true">${icon(id)}</i><//>`)}</nav>
    </section>
    <section><h2>All categories</h2>
      <${Load} q=${cats}>${(list) => html`<div class="cats">${list.map(c => html`<${Link} key=${c.id} class=${`cat hue-${catHue(c.id)}`} href=${`/browse?category=${c.id}`}><span aria-hidden="true">${c.icon}</span>${c.name}<//>`)}</div>`}<//>
    </section>
    <section><div class="row between"><h2>Recommended for you</h2><${Link} href="/browse">See all<//></div>
      <${Load} q=${rec}>${({ items }) => items.length ? html`<${Grid} items=${items}/>` : html`<${Empty} title="No items yet">Be the first to list something.<//>`}<//>
    </section>
    <section class="how"><h2>How renting works</h2>
      <ol>${STEPS.map(([t, d]) => html`<li key=${t}><h3>${t}</h3><p>${d}</p></li>`)}</ol>
    </section>
    ${!canList(user) && html`<section class="cta"><div><h2>Own something people would rent?</h2><p>Verify your ID once, list your items and earn from them.</p></div>
      <${Link} class="btn" href="/become-seller">Become a seller<//></section>`}`;
};

const FEATURED = [['clothing', 'Outfits', 'Lehengas, sherwanis, suits'], ['cameras', 'Cameras', 'For trips and shoots'], ['vehicles', 'Vehicles', 'Get around for a day'], ['party', 'Party gear', 'Make the night'], ['tools', 'Tools', 'Fix it this weekend']];
const STEPS = [['Ask for your dates', 'Send a request. The owner accepts, or you agree a price first.'], ['Pay into RentPe', 'Rent and deposit are held, not handed to the owner yet.'], ['Collect and enjoy', 'Pick it up or get it delivered, and take a photo.'], ['Return it', 'Once the owner confirms, your deposit comes back, less any damage.']];

const DISTANCES = [['', 'Any distance'], ['5', 'Within 5 km'], ['10', 'Within 10 km'], ['15', 'Within 15 km'], ['50', 'Within 50 km']];

export const Browse = ({ query }) => {
  const f = Object.fromEntries(query);
  const [text, setText] = useState(f.search || '');
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState({ items: [], page: 0 });
  const [moreBusy, runMore] = useBusy();
  const cats = useLoad(getCategories);
  const key = query.toString();
  const first = useLoad(async () => { const r = await api.get('/items', { limit: 24, ...f, page: 1 }); setPages({ items: r.items, page: 1 }); return r; }, [key]);
  useEffect(() => setText(f.search || ''), [f.search]);

  const set = (patch) => {
    const next = { ...f, ...patch };
    Object.keys(next).forEach(k => (next[k] === '' || next[k] == null) && delete next[k]);
    const s = new URLSearchParams(next).toString();
    go(`/browse${s ? `?${s}` : ''}`, { replace: true });
  };
  const list = cats.data || [];
  const cat = list.find(c => c.id === f.category || c.subcategories.some(s => s.id === f.category));
  const setCategory = (id) => {
    const keep = Object.fromEntries(['search', 'sort', 'minPrice', 'maxPrice', 'radius', 'latitude', 'longitude'].filter(k => f[k]).map(k => [k, f[k]]));
    const s = new URLSearchParams({ ...keep, ...(id ? { category: id } : {}) }).toString();
    go(`/browse${s ? `?${s}` : ''}`, { replace: true });
  };
  const setDistance = (radius) => {
    if (!radius) return set({ radius: '', latitude: '', longitude: '' });
    if (!navigator.geolocation) return toast('Your browser cannot share your location', 'bad');
    navigator.geolocation.getCurrentPosition(
      (p) => set({ radius, latitude: p.coords.latitude.toFixed(3), longitude: p.coords.longitude.toFixed(3) }),
      () => { toast('Allow location access to search by distance', 'bad'); first.reload(true); },
      { timeout: 10000 },
    );
  };
  const more = () => runMore(async () => {
    const r = await api.get('/items', { limit: 24, ...f, page: pages.page + 1 });
    setPages(p => ({ items: [...p.items, ...r.items], page: p.page + 1 }));
  });

  return html`
    <h1>Browse items</h1>
    <form class="search" role="search" onSubmit=${(e) => { e.preventDefault(); set({ search: text }); }}>
      <input type="search" aria-label="Search items" placeholder="Search items" value=${text} onInput=${e => setText(e.target.value)}/>
      <button class="btn">Search</button>
    </form>
    <div class="chips scroll" role="group" aria-label="Category">
      <button class=${`chip ${!f.category ? 'on' : ''}`} onClick=${() => setCategory('')}>All</button>
      ${list.map(c => html`<button key=${c.id} class=${`chip ${cat?.id === c.id ? 'on' : ''}`} onClick=${() => setCategory(c.id)}>${c.icon} ${c.name}</button>`)}
    </div>
    ${cat?.subcategories.length > 0 && html`<div class="chips scroll" role="group" aria-label="Type">
      <button class=${`chip small ${f.category === cat.id ? 'on' : ''}`} onClick=${() => setCategory(cat.id)}>All ${cat.name}</button>
      ${cat.subcategories.map(s => html`<button key=${s.id} class=${`chip small ${f.category === s.id ? 'on' : ''}`} onClick=${() => setCategory(s.id)}>${s.name}</button>`)}</div>`}
    <div class="row between wrap toolbar">
      <button class="btn ghost" aria-expanded=${open} onClick=${() => setOpen(!open)}>Filters</button>
      <label class="inline">Sort <select value=${f.sort || ''} onChange=${e => set({ sort: e.target.value })}>
        <option value="">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option></select></label>
    </div>
    ${open && html`<div class="panel filters">
      <${Field} label="Lowest price per day" type="number" min="0" value=${f.minPrice || ''} onInput=${() => {}} onChange=${e => set({ minPrice: e.target.value })}/>
      <${Field} label="Highest price per day" type="number" min="0" value=${f.maxPrice || ''} onInput=${() => {}} onChange=${e => set({ maxPrice: e.target.value })}/>
      <${Field} label="Distance" as="select" value=${f.radius || ''} onInput=${setDistance}>${DISTANCES.map(([v, t]) => html`<option value=${v}>${t}</option>`)}<//>
      ${(cat?.fields || []).filter(x => x.filterable).map(x => x.type === 'select'
        ? html`<${Field} key=${x.key} label=${x.label} as="select" value=${f[x.key] || ''} onInput=${v => set({ [x.key]: v })}><option value="">Any</option>${x.options.map(o => html`<option value=${o}>${words(o)}</option>`)}<//>`
        : html`<${Field} key=${x.key} label=${x.label} value=${f[x.key] || ''} onInput=${() => {}} onChange=${e => set({ [x.key]: e.target.value })}/>`)}
      <button class="btn ghost" onClick=${() => go('/browse', { replace: true })}>Clear filters</button>
    </div>`}
    <${Load} q=${first}>${({ pagination }) => pages.items.length ? html`
      <p class="muted" role="status">${pagination.total} ${pagination.total === 1 ? 'item' : 'items'}</p>
      <${Grid} items=${pages.items}/>
      ${pages.page < pagination.pages && html`<div class="center"><button class="btn ghost" disabled=${moreBusy} onClick=${more}>${moreBusy ? 'Loading…' : 'Show more'}</button></div>`}`
      : html`<${Empty} icon="🔍" title="Nothing matches"><p>Try fewer filters or a different search.</p><${Link} class="btn ghost" href="/browse">Clear everything<//><//>`}<//>`;
};

const Gallery = ({ item }) => {
  const images = itemImages(item);
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  return html`<div class="gallery">
    <button class=${`main-photo hue-${catHue(item.category)}`} disabled=${!images.length} aria-label="Enlarge photo" onClick=${() => setZoom(true)}><${Img} src=${images[i]} alt=${item.title} fallback=${catIcon(item.category)}/></button>
    ${images.length > 1 && html`<div class="strip">${images.map((u, n) => html`<button key=${u} class=${n === i ? 'on' : ''} aria-label=${`Photo ${n + 1} of ${images.length}`} onClick=${() => setI(n)}><${Img} src=${u}/></button>`)}</div>`}
    ${zoom && html`<${Modal} title=${item.title} onClose=${() => setZoom(false)}><img class="zoomed" src=${images[i]} alt=${item.title}/><//>`}
  </div>`;
};

const RentForm = ({ item, busyDates }) => {
  const { user } = useStore();
  const day = (n) => isoDay(new Date(Date.now() + n * 864e5));
  const [f, setF] = useState({ start: day(1), end: day(2), time: '10:00', delivery: 'pickup', quantity: 1, note: '', size: '', alteration: '', eventDate: '' });
  const [busy, run] = useBusy();
  const set = (k) => (v) => setF(p => { const n = { ...p, [k]: v }; if (k === 'start' && n.end < v) n.end = v; return n; });
  const days = Math.max(1, Math.round((Date.parse(f.end) - Date.parse(f.start)) / 864e5) || 1);
  const fee = f.delivery === 'pickup' ? 0 : item.deliveryFee;
  const extra = item.deliveryFee > 0 ? `+${money(item.deliveryFee)}` : 'free';
  const rental = (days * item.pricePerDay + fee) * f.quantity;
  const deposit = item.securityDeposit * f.quantity;
  const clothing = item.specs?.size !== undefined || item.specs?.alterationAvailable !== undefined;
  const inApp = item.deliveryOptions?.includes('in_app_delivery');
  const seller = item.deliveryOptions?.includes('seller_delivery') || (item.deliveryAvailable && !inApp);
  const submit = (e) => {
    e.preventDefault();
    if (!user) return go(`/login?next=${encodeURIComponent(location.pathname)}`);
    run(async () => {
      const { booking } = await api.post('/bookings', {
        itemId: item.id, startDate: `${f.start}T00:00:00.000Z`, endDate: `${f.end}T00:00:00.000Z`, deliveryOption: f.delivery, quantity: Number(f.quantity),
        ...(f.note ? { renterNote: f.note } : {}), ...(f.size ? { renterSize: f.size } : {}), ...(f.alteration ? { alterationRequests: f.alteration } : {}),
        ...(f.eventDate ? { eventDate: f.eventDate } : {}), ...(f.time ? { scheduledPickupTime: new Date(`${f.start}T${f.time}`).toISOString() } : {}),
      });
      go(`/bookings/${booking.id}`);
    }, 'Request sent. The owner will reply soon.');
  };
  return html`<form class="panel rent" onSubmit=${submit}>
    <p class="price big"><b>${money(item.pricePerDay)}</b> per day</p>
    <div class="two"><${Field} label="From" type="date" required min=${day(0)} value=${f.start} onInput=${set('start')}/>
      <${Field} label="To" type="date" required min=${f.start} value=${f.end} onInput=${set('end')}/></div>
    ${busyDates.length > 0 && html`<details><summary>Dates already booked</summary><ul class="plain">${busyDates.map(b => html`<li key=${b.id}>${date(b.startDate)} to ${date(b.endDate)}</li>`)}</ul></details>`}
    <div class="two">
      <${Field} label=${f.delivery === 'pickup' ? 'Pickup time' : 'Delivery time'} type="time" value=${f.time} onInput=${set('time')}/>
      ${item.quantity > 1 && html`<${Field} label=${`Quantity (up to ${item.quantity})`} type="number" min="1" max=${item.quantity} required value=${f.quantity} onInput=${v => set('quantity')(Math.max(1, Math.min(item.quantity, Number(v) || 1)))}/>`}
    </div>
    ${item.deliveryAvailable && html`<${Field} label="How you get it" as="select" value=${f.delivery} onInput=${set('delivery')}>
      <option value="pickup">I will pick it up</option>${seller && html`<option value="delivery">Owner delivers (${extra})</option>`}${inApp && html`<option value="in_app_delivery">RentPe delivery (${extra})</option>`}<//>`}
    ${clothing && html`<div class="two"><${Field} label="Your size" value=${f.size} onInput=${set('size')}/><${Field} label="Event date" type="date" value=${f.eventDate} onInput=${set('eventDate')}/></div>
      ${item.specs.alterationAvailable && html`<${Field} label="Alterations needed" value=${f.alteration} onInput=${set('alteration')}/>`}`}
    <${Field} label="Note to the owner (optional)" as="textarea" rows="2" maxlength="2000" value=${f.note} onInput=${set('note')}/>
    <dl class="sum"><dt>${money(item.pricePerDay)} × ${days} ${days === 1 ? 'day' : 'days'}${f.quantity > 1 ? ` × ${f.quantity}` : ''}</dt><dd>${money(days * item.pricePerDay * f.quantity)}</dd>
      ${fee > 0 && html`<dt>Delivery</dt><dd>${money(fee * f.quantity)}</dd>`}
      <dt>Refundable deposit</dt><dd>${money(deposit)}</dd><dt class="total">Total</dt><dd class="total">${money(rental + deposit)}</dd></dl>
    <button class="btn wide" disabled=${busy || !item.isAvailable}>${!item.isAvailable ? 'Not available right now' : busy ? 'Sending…' : user ? 'Request to rent' : 'Sign in to rent'}</button>
    <p class="muted small">You pay only after the owner accepts.</p>
  </form>`;
};

export const startChat = async (userId, itemId, bookingId) => {
  const { chat } = await api.post('/chats', { userId, ...(itemId ? { itemId } : {}), ...(bookingId ? { bookingId } : {}) });
  go(`/chats/${chat.id}`);
};

const ItemReviews = ({ item, isOwner }) => {
  const { user } = useStore();
  const q = useLoad(() => api.get(`/reviews/item/${item.id}`), [item.id]);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, run] = useBusy();
  const save = async (e) => { e.preventDefault(); if (await run(() => api.post(`/reviews/item/${item.id}`, { rating: Number(rating), comment }), 'Thanks for your review')) { setOpen(false); q.reload(true); } };
  return html`<section><div class="row between"><h2>Reviews</h2>${user && !isOwner && html`<button class="btn ghost" onClick=${() => setOpen(true)}>Write a review</button>`}</div>
    <${Load} q=${q}>${({ reviews, avgRating }) => reviews.length ? html`<p><${Stars} value=${avgRating}/> ${avgRating} from ${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'}</p><${ReviewList} reviews=${reviews}/>` : html`<p class="muted">No reviews yet.</p>`}<//>
    ${open && html`<${Modal} title="Write a review" onClose=${() => setOpen(false)}><form onSubmit=${save}>
      <${Field} label="Rating" as="select" value=${rating} onInput=${setRating}>${[5, 4, 3, 2, 1].map(n => html`<option value=${n}>${n} out of 5</option>`)}<//>
      <${Field} label="Comment" as="textarea" value=${comment} onInput=${setComment}/><p class="muted small">You can review an item after you have rented it.</p>
      <button class="btn wide" disabled=${busy}>Post review</button></form><//>`}
  </section>`;
};
const ReviewList = ({ reviews }) => html`<ul class="plain reviews">${reviews.map(r => html`<li key=${r.id}><div class="row"><${Avatar} user=${r.reviewer} size=${36}/><div><b>${r.reviewer?.name || 'User'}</b><br/><${Stars} value=${r.rating}/> <span class="muted small">${date(r.createdAt)}</span></div></div>${r.comment && html`<p>${r.comment}</p>`}</li>`)}</ul>`;

export const ItemPage = ({ id }) => {
  const { user, favorites } = useStore();
  const q = useLoad(() => api.get(`/items/${id}`).then(r => r.item), [id, user?.id]);
  const dates = useLoad(() => api.get(`/items/${id}/availability`).then(r => r.bookings), [id]);
  const [busy, run] = useBusy();
  return html`<${Load} q=${q}>${(item) => {
    const isOwner = user && item.ownerId === user.id;
    const fav = favorites.has(item.id);
    const specs = Object.entries(item.specs || {}).filter(([, v]) => v !== '' && v !== null);
    return html`<div class="item-page">
      <div>
        <${Gallery} item=${item}/>
        <div class="row between"><h1>${item.title}</h1>${!isOwner && html`<button class=${`fav inline-fav ${fav ? 'on' : ''}`} aria-pressed=${fav} aria-label="Save this item" onClick=${() => toggleFavorite(item.id)}>${fav ? '♥' : '♡'}</button>`}</div>
        <div class="chips">${[CONDITIONS[item.condition], `${item.quantity} in stock`, `Up to ${item.maxRentalDays} days`, item.deliveryAvailable ? (item.deliveryFee > 0 ? `Delivery ${money(item.deliveryFee)}` : 'Free delivery') : 'Pickup only', item.location?.city].filter(Boolean).map(t => html`<span class="tag">${t}</span>`)}</div>
        ${!item.deliveryOptions?.includes('in_app_delivery') && html`<p class="notice">RentPe does not handle delivery for this item, so you and the owner are responsible for any damage. Take photos when you hand it over.</p>`}
        <h2>About this item</h2><p class="pre">${item.description}</p>
        ${specs.length > 0 && html`<h2>Details</h2><dl class="specs">${specs.map(([k, v]) => html`<dt>${words(k)}</dt><dd>${typeof v === 'boolean' ? (v ? 'Yes' : 'No') : words(v)}</dd>`)}</dl>`}
        <h2>Prices</h2><dl class="specs"><dt>Per day</dt><dd>${money(item.pricePerDay)}</dd>${item.pricePerHour > 0 && html`<dt>Per hour</dt><dd>${money(item.pricePerHour)}</dd>`}${item.pricePerWeek > 0 && html`<dt>Per week</dt><dd>${money(item.pricePerWeek)}</dd>`}<dt>Refundable deposit</dt><dd>${money(item.securityDeposit)}</dd></dl>
        ${item.rules && html`<h2>Rental rules</h2><p class="pre">${item.rules}</p>`}
        <h2>Listed by</h2>
        <div class="panel row between wrap"><${Link} class="row plain-link" href=${`/users/${item.ownerId}`}><${Avatar} user=${item.owner}/><span><b>${item.owner?.name}</b><br/><span class="muted small">${item.owner?.rating > 0 ? `★ ${item.owner.rating}` : 'No ratings yet'}</span></span><//>
          ${!isOwner && html`<button class="btn ghost" disabled=${busy} onClick=${() => user ? run(() => startChat(item.ownerId, item.id)) : go(`/login?next=/items/${item.id}`)}>Chat with owner</button>`}</div>
        <${ItemReviews} item=${item} isOwner=${isOwner}/>
      </div>
      <aside>${isOwner ? html`<div class="panel"><h2>This is your listing</h2>${item.approvalStatus !== 'approved' && html`<p class="notice">${item.approvalStatus === 'rejected' ? `Not approved: ${item.rejectionReason || 'no reason given'}` : 'Waiting for approval. Only you can see it.'}</p>`}
        <${Link} class="btn wide" href=${`/items/${item.id}/edit`}>Edit listing<//></div>` : html`<${RentForm} item=${item} busyDates=${dates.data || []}/>`}</aside>
    </div>`;
  }}<//>`;
};

export const SellerPage = ({ id }) => {
  const { user } = useStore();
  const q = useLoad(async () => {
    const [p, i, r] = await Promise.all([api.get(`/auth/user/${id}`), api.get(`/auth/user/${id}/items`), api.get(`/auth/user/${id}/reviews`)]);
    return { ...p, items: i.items, reviews: r.reviews };
  }, [id]);
  const [busy, run] = useBusy();
  return html`<${Load} q=${q}>${({ user: s, items, reviews, contactViewsRemaining: left }) => html`
    <div class="panel profile-head"><${Avatar} user=${s} size=${84}/><div class="grow"><h1>${s.name || 'User'}</h1>
      <p class="muted">${[s.location?.city, s.rating > 0 && `★ ${s.rating} (${s.totalRatings})`, `${s.itemCount} listings`, `${s.completedBookings} rentals completed`].filter(Boolean).join(' · ')}</p>
      ${s.id !== user.id && html`<div class="row wrap">
        ${s.contactLocked ? html`<button class="btn ghost" disabled=${busy} onClick=${() => run(async () => { await api.post(`/auth/user/${id}/contact`); await q.reload(true); })}>Show phone number (${left} ${left === 1 ? 'view' : 'views'} left)</button>` : html`<a class="btn ghost" href=${`tel:${s.phone}`}>📞 ${s.phone}</a>`}
        <button class="btn" disabled=${busy} onClick=${() => run(() => startChat(s.id))}>Chat</button></div>`}</div></div>
    <h2>Listings</h2>${items.length ? html`<${Grid} items=${items}/>` : html`<p class="muted">No items listed.</p>`}
    <h2>Reviews</h2>${reviews.length ? html`<${ReviewList} reviews=${reviews}/>` : html`<p class="muted">No reviews yet.</p>`}`}<//>`;
};

export const Favorites = () => {
  const { favorites } = useStore();
  const q = useLoad(() => api.get('/favorites'));
  return html`<h1>Saved items</h1><${Load} q=${q}>${({ items }) => { const list = items.filter(i => favorites.has(i.id)); return list.length ? html`<${Grid} items=${list}/>` : html`<${Empty} icon="♡" title="Nothing saved yet"><p>Tap the heart on an item to keep it here.</p><${Link} class="btn" href="/browse">Browse items<//><//>`; }}<//>`;
};
