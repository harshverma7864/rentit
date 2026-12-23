// Shared helpers: API client, session, routing and small UI pieces.
import { html, useState, useEffect, useRef } from './vendor/preact-htm.js';

const IMAGE_BASE = 'https://rentpe.store/uploads/images';
// Newer photos are stored as full URLs, older ones as file names on the image server.
export const imageSrc = (folder, name) => /^https?:\/\//.test(name) ? name : `${IMAGE_BASE}/${folder}/${name}`;

// ---------- Storage ----------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

// ---------- Shared state ----------
const listeners = new Set();
let version = 0;
export const state = { user: null, ready: false, favorites: new Set(), notifications: 0, chats: 0, toast: null, theme: store.get('theme') || 'light' };
export const update = (patch) => { Object.assign(state, patch); version++; listeners.forEach(fn => fn()); };
export const useStore = () => {
  const [seen, tick] = useState(version);
  // The state can change between the first render and this effect, so compare on subscribe.
  useEffect(() => { const fn = () => tick(version); listeners.add(fn); if (seen !== version) fn(); return () => listeners.delete(fn); }, []);
  return state;
};

let toastTimer;
export const toast = (text, kind = 'ok') => {
  clearTimeout(toastTimer);
  update({ toast: { text, kind } });
  toastTimer = setTimeout(() => update({ toast: null }), 5000);
};

export const setTheme = (theme) => {
  document.documentElement.dataset.theme = theme;
  store.set('theme', theme);
  update({ theme });
};

// ---------- API ----------
let token = store.get('token');
export const hasToken = () => !!token;

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

const request = async (method, path, body) => {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: isForm ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
  let data = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    if (res.status === 401 && token && !path.startsWith('/auth/login')) signOut();
    let message = data.error || (res.status === 413 ? 'Those images are too large' : 'Something went wrong. Please try again.');
    if (data.details?.length) message = data.details.map(d => `${d.field.replace(/^body\./, '')}: ${d.message}`).join('. ');
    throw new ApiError(message, res.status, data);
  }
  return data;
};
export const api = {
  get: (p, params) => {
    const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));
    return request('GET', p + (q.size ? `?${q}` : ''));
  },
  post: (p, b = {}) => request('POST', p, b),
  patch: (p, b = {}) => request('PATCH', p, b),
  del: (p) => request('DELETE', p),
};

// ---------- Session ----------
export const canList = (u) => ['seller', 'admin', 'superadmin'].includes(u?.role);
export const loadCounts = async () => {
  if (!state.user) return;
  const [n, c] = await Promise.allSettled([api.get('/notifications/unread-count'), api.get('/chats/unread-count')]);
  if (!state.user) return;
  update({ notifications: n.value?.count ?? state.notifications, chats: c.value?.unreadCount ?? state.chats });
};
export const refreshUser = async () => { const { user } = await api.get('/auth/profile'); update({ user }); return user; };
const loadFavorites = async () => {
  const { items } = await api.get('/favorites');
  update({ favorites: new Set(items.map(i => i.id)) });
};
export const startSession = async (newToken) => {
  if (newToken) { token = newToken; store.set('token', newToken); }
  if (token) {
    try { await refreshUser(); loadCounts(); loadFavorites().catch(() => {}); } catch (e) { if (e.status !== 401) toast(e.message, 'bad'); }
  }
  update({ ready: true });
};
export function signOut() {
  token = null; store.set('token', null);
  update({ user: null, favorites: new Set(), notifications: 0, chats: 0 });
}
export const toggleFavorite = async (id) => {
  if (!state.user) return go(`/login?next=${encodeURIComponent(location.pathname)}`);
  const flip = () => { const f = new Set(state.favorites); f.has(id) ? f.delete(id) : f.add(id); update({ favorites: f }); };
  flip();
  try { await api.post(`/favorites/${id}/toggle`); } catch (e) { flip(); toast(e.message, 'bad'); }
};

// ---------- Routing ----------
export const go = (path, { replace } = {}) => {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  dispatchEvent(new Event('routechange'));
  scrollTo(0, 0);
};
export const Link = ({ href, children, ...rest }) => html`<a href=${href} ...${rest} onClick=${(e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault(); rest.onClick?.(e); go(href);
}}>${children}</a>`;

// ---------- Data loading ----------
export const useLoad = (fn, deps = []) => {
  const [s, set] = useState({ loading: true });
  const run = useRef(0);
  const load = async (quiet) => {
    const id = ++run.current;
    if (!quiet) set(p => ({ ...p, loading: true, error: null }));
    try { const data = await fn(); if (id === run.current) set({ data, loading: false }); }
    catch (error) { if (id === run.current) set(p => ({ ...p, loading: false, error: quiet && p.data ? null : error })); }
  };
  useEffect(() => { load(); return () => { run.current++; }; }, deps);
  return { ...s, reload: load };
};
// Runs a function on a timer while the tab is visible.
export const usePoll = (fn, ms, deps = []) => {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) ref.current(); }, ms); return () => clearInterval(t); }, deps);
};
export const useBusy = () => {
  const [busy, set] = useState(false);
  const run = async (fn, okText) => {
    if (busy) return false;
    set(true);
    try { await fn(); if (okText) toast(okText); return true; }
    catch (e) { toast(e.message, 'bad'); return false; }
    finally { set(false); }
  };
  return [busy, run];
};

// ---------- Formatting ----------
export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const date = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d).toLocaleDateString('en-IN', opts);
export const when = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const words = (s) => { const t = String(s ?? '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
export const itemImages = (i) => (i?.images || []).map(n => imageSrc(`items/${i.id}`, n));
export const CONDITIONS = { new: 'Brand new', like_new: 'Like new', good: 'Good', fair: 'Fair' };
const ICONS = { electronics: '📱', vehicles: '🚗', furniture: '🪑', clothing: '👗', sports: '⚽', tools: '🔧', books: '📚', party: '🎉', cameras: '📷', sherwani: '🤵', suit: '👔', bridal: '💍', accessories: '👜', other: '📦' };
export const catIcon = (c) => ICONS[c] || (['lehenga', 'saree', 'gown', 'dress', 'kurta', 'indo_western'].includes(c) ? '👗' : '📦');
// One colour per category, used for tiles and photo placeholders.
const HUES = { clothing: 'rani', electronics: 'indigo', vehicles: 'teal', furniture: 'marigold', sports: 'lime', tools: 'tangerine', books: 'sky', party: 'violet', cameras: 'coral', other: 'sand' };
export const catHue = (c) => HUES[c] || (['lehenga', 'saree', 'gown', 'dress', 'kurta', 'indo_western', 'sherwani', 'suit', 'bridal', 'accessories'].includes(c) ? 'rani' : 'sand');
export const isoDay = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

let categoriesPromise;
export const getCategories = () => (categoriesPromise ||= api.get('/items/categories').then(r => r.categories).catch(e => { categoriesPromise = null; throw e; }));

// Shrinks photos before upload: hosting accepts about 4 MB per request.
export const shrink = async (file, max = 1400, quality = 0.8) => {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`${file.name} could not be opened. Use a JPEG, PNG or WebP photo.`); }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
};

// ---------- Small components ----------
export const Img = ({ src, alt = '', fallback = '📦', ...rest }) => {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return src && !bad ? html`<img src=${src} alt=${alt} loading="lazy" onError=${() => setBad(true)} ...${rest}/>`
    : html`<span class="img-fallback" aria-hidden="true">${fallback}</span>`;
};
export const Avatar = ({ user, size = 44 }) => html`<span class="avatar" style=${{ width: size, height: size, fontSize: size * 0.42 }}>
  <${Img} src=${user?.avatar ? imageSrc(`avatars/${user.id}`, user.avatar) : ''} fallback=${(user?.name || '?').charAt(0).toUpperCase()}/></span>`;
export const Loading = () => html`<div class="loading" role="status"><span class="spin"></span>Loading</div>`;
export const Empty = ({ icon = '📭', title, children }) => html`<div class="empty"><div class="empty-icon" aria-hidden="true">${icon}</div><h2>${title}</h2><div>${children}</div></div>`;
export const Failed = ({ error, retry }) => html`<${Empty} icon="⚠️" title=${error?.status === 404 ? 'Not found' : 'This did not load'}>
  <p>${error?.message}</p>${retry && error?.status !== 404 && html`<button class="btn ghost" onClick=${() => retry()}>Try again</button>`}<//>`;
export const Load = ({ q, children }) => q.data ? children(q.data) : q.error ? html`<${Failed} error=${q.error} retry=${q.reload}/>` : html`<${Loading}/>`;
export const Badge = ({ status }) => html`<span class=${`badge s-${status}`}>${words(status)}</span>`;
export const Stars = ({ value }) => html`<span class="stars" role="img" aria-label=${`${value} out of 5`}>${'★'.repeat(Math.round(value))}<span class="dim">${'★'.repeat(5 - Math.round(value))}</span></span>`;
let ids = 0;
export const Field = ({ label, hint, children, ...p }) => {
  const id = useRef(`f${++ids}`).current;
  const { as, onInput, ...rest } = p;
  return html`<div class="field"><label for=${id}>${label}</label>
    ${as === 'textarea' ? html`<textarea id=${id} rows="4" ...${rest} onInput=${e => onInput(e.target.value)}></textarea>`
      : as === 'select' ? html`<select id=${id} ...${rest} onChange=${e => onInput(e.target.value)}>${children}</select>`
      : html`<input id=${id} ...${rest} onInput=${e => onInput(e.target.value)}/>`}
    ${hint && html`<small>${hint}</small>`}</div>`;
};
export const Modal = ({ title, onClose, children }) => {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.open && d.close(); }, []);
  return html`<dialog ref=${ref} onCancel=${(e) => { e.preventDefault(); onClose(); }} onClick=${(e) => e.target === ref.current && onClose()}>
    <div class="modal"><header><h2>${title}</h2><button class="icon-btn" aria-label="Close" onClick=${onClose}>✕</button></header>${children}</div></dialog>`;
};
export const ItemCard = ({ item }) => {
  const { favorites, user } = useStore();
  const fav = favorites.has(item.id);
  const boosted = item.isBoosted && new Date(item.boostExpiresAt) > new Date();
  return html`<article class="card">
    <${Link} href=${`/items/${item.id}`} class="card-link">
      <div class=${`thumb hue-${catHue(item.category)}`}><${Img} src=${itemImages(item)[0]} alt="" fallback=${catIcon(item.category)}/>${boosted && html`<span class="promo">Promoted</span>`}</div>
      <h3>${item.title}</h3>
      <p class="muted">${[item.location?.city, CONDITIONS[item.condition]].filter(Boolean).join(' · ')}</p>
      <p class="price"><b>${money(item.pricePerDay)}</b> per day</p>
    <//>
    ${item.ownerId !== user?.id && html`<button class=${`fav ${fav ? 'on' : ''}`} aria-pressed=${fav} aria-label=${`Save ${item.title}`} onClick=${() => toggleFavorite(item.id)}>${fav ? '♥' : '♡'}</button>`}
  </article>`;
};
export const Grid = ({ items }) => html`<div class="grid">${items.map(i => html`<${ItemCard} key=${i.id} item=${i}/>`)}</div>`;
export const PhotoPicker = ({ files, onChange, max = 5, existing = [], onRemoveExisting }) => {
  const [urls, setUrls] = useState([]);
  useEffect(() => { const u = files.map(f => URL.createObjectURL(f)); setUrls(u); return () => u.forEach(x => URL.revokeObjectURL(x)); }, [files]);
  const left = max - files.length - existing.length;
  const add = async (e) => {
    const picked = [...e.target.files].slice(0, left); e.target.value = '';
    try { onChange([...files, ...await Promise.all(picked.map(f => shrink(f, 1200)))]); } catch (err) { toast(err.message, 'bad'); }
  };
  return html`<div class="photos">
    ${existing.map((u, i) => html`<div class="photo" key=${u}><img src=${u} alt=${`Photo ${i + 1}`}/><button type="button" aria-label="Remove photo" onClick=${() => onRemoveExisting(i)}>✕</button></div>`)}
    ${urls.map((u, i) => html`<div class="photo" key=${u}><img src=${u} alt=${`New photo ${i + 1}`}/><button type="button" aria-label="Remove photo" onClick=${() => onChange(files.filter((_, j) => j !== i))}>✕</button></div>`)}
    ${left > 0 && html`<label class="photo add"><input type="file" accept="image/*" multiple onChange=${add}/><span>＋</span>Add photo</label>`}
  </div>`;
};
export const loadScript = (src) => new Promise((ok, fail) => {
  if (document.querySelector(`script[src="${src}"]`)?.dataset.ready) return ok();
  const s = document.createElement('script'); s.src = src;
  s.onload = () => { s.dataset.ready = '1'; ok(); };
  s.onerror = () => { s.remove(); fail(new Error('A required script was blocked. Turn off your ad blocker and try again.')); };
  document.head.append(s);
});
export { html, useState, useEffect, useRef };
