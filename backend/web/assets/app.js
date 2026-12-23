// App shell and routes.
import { render } from './vendor/preact-htm.js';
import { html, useState, useEffect, useStore, usePoll, Link, Empty, Loading, Avatar, startSession, loadCounts, hasToken, go, toast, update, setTheme } from './lib.js';
import { Home, Browse, ItemPage, SellerPage, Favorites } from './pages-browse.js';
import { Login, Register, PhoneLogin } from './pages-auth.js';
import {
  Bookings, BookingPage, Wallet, Chats, ChatPage, Notifications, Profile, EditProfile, Addresses, BecomeSeller, ItemForm, MyListings, SubscriptionPage, Disputes, NewDispute,
} from './pages-account.js';

// [pattern, page, title, needs sign-in]
const ROUTES = [
  ['/', Home, 'Rent anything nearby'], ['/browse', Browse, 'Browse'], ['/items/:id', ItemPage, 'Item'], ['/items/:id/edit', ItemForm, 'Edit listing', 1],
  ['/login', Login, 'Sign in'], ['/login/phone', PhoneLogin, 'Sign in with phone'], ['/register', Register, 'Create account'],
  ['/users/:id', SellerPage, 'Profile', 1], ['/favorites', Favorites, 'Saved items', 1], ['/bookings', Bookings, 'Bookings', 1], ['/bookings/:id', BookingPage, 'Booking', 1],
  ['/chats', Chats, 'Chats', 1], ['/chats/:id', ChatPage, 'Chat', 1], ['/notifications', Notifications, 'Notifications', 1], ['/wallet', Wallet, 'Wallet', 1],
  ['/profile', Profile, 'Profile', 1], ['/profile/edit', EditProfile, 'Edit profile', 1], ['/addresses', Addresses, 'Addresses', 1], ['/become-seller', BecomeSeller, 'Become a seller', 1],
  ['/list-item', ItemForm, 'List an item', 1], ['/my-listings', MyListings, 'My listings', 1], ['/subscription', SubscriptionPage, 'Subscription', 1],
  ['/disputes', Disputes, 'Disputes', 1], ['/disputes/new', NewDispute, 'Raise a dispute', 1],
].map(([p, page, title, auth]) => ({ re: new RegExp(`^${p.replace(/:id/, '(?<id>[\\w-]+)')}/?$`), page, title, auth }));

const Dot = ({ n }) => n > 0 && html`<span class="dot">${n > 99 ? '99+' : n}</span>`;
const useLocation = () => {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick(n => n + 1); addEventListener('popstate', f); addEventListener('routechange', f); return () => { removeEventListener('popstate', f); removeEventListener('routechange', f); }; }, []);
  return location;
};

const App = () => {
  const s = useStore();
  const { pathname, search } = useLocation();
  usePoll(loadCounts, 30000);
  const route = ROUTES.find(r => r.re.test(pathname));
  const blocked = route?.auth && s.ready && !s.user;
  useEffect(() => { document.title = `${route?.title || 'Not found'} | RentPe`; }, [route]);
  useEffect(() => { if (blocked) go(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true }); }, [blocked]);
  const on = (p) => (p === '/' ? pathname === '/' : pathname.startsWith(p)) ? 'page' : undefined;
  const Page = route?.page;
  return html`
    <a class="skip" href="#main">Skip to content</a>
    <header class="top"><div class="bar">
      <${Link} class="brand" href="/"><img src="/assets/logo.png" alt="" width="34" height="34"/>RentPe<//>
      <nav class="desk" aria-label="Main"><${Link} href="/browse" aria-current=${on('/browse')}>Browse<//>${s.user && html`<${Link} href="/bookings" aria-current=${on('/bookings')}>Bookings<//><${Link} href="/chats" aria-current=${on('/chats')}>Chats<${Dot} n=${s.chats}/><//>`}<${Link} href="/list-item" aria-current=${on('/list-item')}>List an item<//></nav>
      <div class="row"><button class="icon-btn" aria-label=${`Switch to ${s.theme === 'dark' ? 'light' : 'dark'} mode`} onClick=${() => setTheme(s.theme === 'dark' ? 'light' : 'dark')}>${s.theme === 'dark' ? '☀️' : '🌙'}</button>${s.user ? html`<${Link} class="icon-btn" href="/notifications" aria-label=${`Notifications, ${s.notifications} unread`}>🔔<${Dot} n=${s.notifications}/><//><${Link} class="desk" href="/profile" aria-label="Your profile"><${Avatar} user=${s.user} size=${36}/><//>`
        : s.ready && html`<${Link} class="btn ghost" href="/login">Sign in<//><${Link} class="btn desk" href="/register">Sign up<//>`}</div>
    </div></header>
    <main id="main" tabindex="-1">${!route ? html`<${Empty} icon="🧭" title="Page not found"><${Link} class="btn" href="/">Go home<//><//>` : (!s.ready || blocked) ? html`<${Loading}/>` : html`<${Page} key=${pathname} id=${pathname.match(route.re).groups?.id} query=${new URLSearchParams(search)}/>`}</main>
    <footer class="foot"><b>RentPe</b><span>Rent from people near you.</span></footer>
    <nav class="tabbar" aria-label="Main">${[['/', '🏠', 'Home'], ['/bookings', '📅', 'Bookings'], ['/list-item', '➕', 'List'], ['/chats', '💬', 'Chats', s.chats], ['/profile', '👤', 'Profile']].map(([h, i, t, n]) => html`<${Link} key=${h} href=${h} aria-current=${on(h)}><span aria-hidden="true">${i}<${Dot} n=${n}/></span>${t}<//>`)}</nav>
    ${s.toast && html`<div class=${`toast ${s.toast.kind}`} role="status"><span>${s.toast.text}</span><button aria-label="Dismiss" onClick=${() => update({ toast: null })}>✕</button></div>`}`;
};

const root = document.getElementById('app');
root.textContent = '';
render(html`<${App}/>`, root);
startSession();
