// Sign in, sign up and phone OTP.
import { html, useState, useRef, useEffect, useBusy, api, go, Link, Field, startSession, toast, loadScript } from './lib.js';

const nextPath = (query) => { const n = query.get('next') || '/'; return n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '/'; };
const withNext = (path, query) => query.get('next') ? `${path}?next=${encodeURIComponent(query.get('next'))}` : path;
const Shell = ({ title, children }) => html`<div class="auth panel"><img src="/assets/logo.png" alt="" width="56" height="56"/><h1>${title}</h1>${children}</div>`;

export const Login = ({ query }) => {
  const [f, setF] = useState({ email: '', password: '' });
  const [busy, run] = useBusy();
  const submit = (e) => { e.preventDefault(); run(async () => { const r = await api.post('/auth/login', { email: f.email.trim(), password: f.password }); await startSession(r.token); go(nextPath(query), { replace: true }); }); };
  return html`<${Shell} title="Sign in"><form onSubmit=${submit}>
    <${Field} label="Email" type="email" autocomplete="email" required value=${f.email} onInput=${v => setF({ ...f, email: v })}/>
    <${Field} label="Password" type="password" autocomplete="current-password" required value=${f.password} onInput=${v => setF({ ...f, password: v })}/>
    <button class="btn wide" disabled=${busy}>${busy ? 'Signing in…' : 'Sign in'}</button></form>
    <${Link} class="btn ghost wide" href=${withNext('/login/phone', query)}>Sign in with phone OTP<//>
    <p>New here? <${Link} href=${withNext('/register', query)}>Create an account<//></p><//>`;
};

export const Register = ({ query }) => {
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [busy, run] = useBusy();
  const set = (k) => (v) => setF(p => ({ ...p, [k]: v }));
  const submit = (e) => { e.preventDefault(); run(async () => { const r = await api.post('/auth/register', { ...f, name: f.name.trim(), email: f.email.trim(), phone: f.phone.replace(/[\s-]/g, '') }); await startSession(r.token); go(nextPath(query), { replace: true }); }, 'Welcome to RentPe'); };
  return html`<${Shell} title="Create your account"><form onSubmit=${submit}>
    <${Field} label="Full name" autocomplete="name" required maxlength="100" value=${f.name} onInput=${set('name')}/>
    <${Field} label="Email" type="email" autocomplete="email" required value=${f.email} onInput=${set('email')}/>
    <${Field} label="Phone number" type="tel" autocomplete="tel" required minlength="10" maxlength="15" value=${f.phone} onInput=${set('phone')}/>
    <${Field} label="Password" type="password" autocomplete="new-password" required minlength="6" hint="At least 6 characters" value=${f.password} onInput=${set('password')}/>
    <button class="btn wide" disabled=${busy}>${busy ? 'Creating…' : 'Create account'}</button></form>
    <p>Already have an account? <${Link} href=${withNext('/login', query)}>Sign in<//></p><//>`;
};

// Public Firebase identifiers (the same project as the mobile app). Not secrets.
// Phone sign-in works only on domains listed in Firebase > Authentication > Settings > Authorized domains.
const FIREBASE = { projectId: 'rentpe-21675', authDomain: 'rentpe-21675.firebaseapp.com', apiKey: 'AIzaSyCu84VWQLtknRrDdImuf_f121JpQ2Xl-no' };
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
const firebaseAuth = async () => {
  await loadScript(`${SDK}firebase-app-compat.js`); await loadScript(`${SDK}firebase-auth-compat.js`);
  if (!window.firebase.apps.length) window.firebase.initializeApp(FIREBASE);
  return window.firebase.auth();
};
const OTP_ERRORS = {
  'auth/unauthorized-domain': 'Phone sign-in is not switched on for this website yet. Use your email instead.',
  'auth/captcha-check-failed': 'Phone sign-in is not switched on for this website yet. Use your email instead.',
  'auth/operation-not-allowed': 'Phone sign-in is not available. Use your email instead.',
  'auth/invalid-phone-number': 'Enter a valid phone number.', 'auth/too-many-requests': 'Too many attempts. Try again later.',
  'auth/invalid-verification-code': 'That code is not right. Check it and try again.', 'auth/code-expired': 'That code has expired. Ask for a new one.',
};
export const PhoneLogin = ({ query }) => {
  const [cc, setCc] = useState('+91');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);
  const [busy, run] = useBusy();
  const verifier = useRef(null);
  const box = useRef(null);
  useEffect(() => () => verifier.current?.clear(), []);
  const friendly = async (fn) => { try { return await fn(); } catch (e) { throw new Error(OTP_ERRORS[e.code] || e.message); } };
  const send = (e) => { e.preventDefault(); run(() => friendly(async () => {
    const auth = await firebaseAuth();
    verifier.current?.clear();
    const slot = document.createElement('div'); box.current.replaceChildren(slot);
    verifier.current = new window.firebase.auth.RecaptchaVerifier(slot, { size: 'invisible' });
    setSent(await auth.signInWithPhoneNumber(`${cc}${phone.replace(/\D/g, '')}`, verifier.current));
  }), 'Code sent'); };
  const verify = (e) => { e.preventDefault(); run(() => friendly(async () => {
    const cred = await sent.confirm(code.trim());
    const r = await api.post('/auth/firebase-auth', { firebaseToken: await cred.user.getIdToken() });
    await startSession(r.token);
    if (r.isNewUser) toast('Welcome. Add your name to finish your profile.');
    go(r.isNewUser ? '/profile/edit' : nextPath(query), { replace: true });
  })); };
  return html`<${Shell} title="Sign in with phone">
    ${!sent ? html`<form onSubmit=${send}><div class="phone-row"><${Field} label="Code" as="select" value=${cc} onInput=${setCc}>${['+91', '+1', '+44', '+61', '+971'].map(c => html`<option value=${c}>${c}</option>`)}<//>
      <${Field} label="Phone number" type="tel" autocomplete="tel-national" required value=${phone} onInput=${setPhone}/></div>
      <button class="btn wide" disabled=${busy}>${busy ? 'Sending…' : 'Send code'}</button></form>`
    : html`<form onSubmit=${verify}><p>Enter the 6-digit code sent to ${cc} ${phone}.</p><${Field} label="Code" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6" value=${code} onInput=${setCode}/>
      <button class="btn wide" disabled=${busy}>${busy ? 'Checking…' : 'Sign in'}</button><button type="button" class="btn ghost wide" onClick=${() => { setSent(null); setCode(''); }}>Change number</button></form>`}
    <div ref=${box}></div><p><${Link} href=${withNext('/login', query)}>Use email instead<//></p><//>`;
};
