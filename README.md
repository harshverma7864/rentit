# RentPe (RentIt): peer-to-peer rental marketplace

Rent and list items for short-term use, from the mobile app or the website.

## Parts

| Part | Where | Tech |
|---|---|---|
| API and admin panel | `backend/src` | Node.js, Express, Sequelize, PostgreSQL |
| Website | `backend/web` | Preact, plain ES modules, no build step |
| Mobile app | `frontend` | Flutter (Android, iOS) |

The API, admin panel (`/admin`) and website deploy together to Vercel on every push to `main` (Root Directory: `backend`). Listing photos live on a PHP host (`backend/hosting/upload.php`).

## Run locally

```bash
cd backend
cp .env.example .env
docker compose up -d postgres
npm install
npm run migrate
npm run dev        # website and API on http://localhost:3000
```

Tests need a separate, migrated database whose name contains `test`:

```bash
DATABASE_URL=postgres://rentit:rentit_dev_pass@localhost:5432/rentit_test npm run migrate
DATABASE_URL=postgres://rentit:rentit_dev_pass@localhost:5432/rentit_test npm test
```

Mobile app: set `baseUrl` in `frontend/lib/services/api_service.dart`, then `flutter pub get && flutter run`. The Android emulator reaches your computer at `http://10.0.2.2:3000/api`. CI builds an APK on every push (Actions > run > Artifacts).

## Environment variables

See `backend/.env.example`. Schema changes go in `backend/migrations` and are applied with `npm run migrate`, never automatically.

## How money moves

1. The renter tops up the wallet through Razorpay. The server credits it only after checking the signature and the captured payment.
2. When the owner accepts and the renter pays, RentPe holds the rental and the deposit.
3. The owner confirms the return: the owner gets the rental, the renter gets the deposit. Damage can be deducted from the deposit.
4. Cancelling before handover refunds the renter, minus the delivery fee if the item is already on its way.

All balance changes go through `backend/src/services/wallet.js`; the booking rules are in `backend/src/services/bookingRules.js`. Payouts from the wallet to a bank account are not built yet.

`item.quantity` is total stock. Availability is worked out per date from accepted bookings.
