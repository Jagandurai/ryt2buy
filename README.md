# Single-vendor e-commerce: backend and admin portal

Next.js 16, TypeScript, MongoDB (Mongoose), Zod, Cloudinary, Razorpay. The customer storefront UI is a later phase; its APIs exist.

## Local setup

Needs Node 22+ and a MongoDB replica set (MongoDB Atlas is one). Transactions do not work on a standalone server.

```bash
npm install
cp .env.example .env.local      # then fill it in
npm run db:check                # read-only connection test
npm run dev                     # http://localhost:3000/admin/login
```

### Database (Atlas)
Set `MONGODB_URI` and `MONGODB_DB`. In Atlas, open **Network Access** and allow the IP address of the machine or host running the app, or the connection is refused.

### First owner account (once)
Set `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` (10+ characters, a letter and a number) in your shell or `.env.local`, then:

```bash
npm run setup:owner
```

This creates the Owner, Manager and Staff roles and one Owner. It refuses to run a second time. Remove `OWNER_PASSWORD` afterwards. No business data is created.

## Providers

| Provider | Variables | Without them |
|---|---|---|
| Media (Cloudinary) | `CLOUDINARY_URL`, `CLOUDINARY_FOLDER` | Uploads return "not configured". |
| Payments (Razorpay) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Online payment is unavailable; only eligible COD works. |
| Email (Resend or SMTP) | `EMAIL_FROM` with `RESEND_API_KEY` or `SMTP_URL` | Notifications are recorded as `skipped`. |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `/api/v1/auth/google` returns "not configured". |

Razorpay webhook URL: `https://<domain>/api/v1/payments/webhook/razorpay`, events `payment.captured`, `payment.failed`, `order.paid`.
Google redirect URI: `https://<domain>/api/v1/auth/google/callback`.

## Commands

| Command | Purpose |
|---|---|
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm test` | API integration tests on an in-memory replica set with fake providers |
| `npm run test:e2e` | Build, then browser tests of the admin portal (uses installed Edge; set `E2E_BROWSER=chrome` to change) |
| `npm run docs` | Regenerate `docs/openapi.json` and `docs/postman_collection.json` |
| `npm run build` / `npm start` | Production |

## Deployment

1. Set every variable from `.env.example` on the host, with `APP_URL` as the public **HTTPS** origin (this turns on `Secure` cookies and is used for CSRF checks and email links).
2. Use a separate database and Cloudinary folder from development.
3. Allow the host's outbound IP in Atlas.
4. `npm run build`, `npm start` (or deploy to Vercel), then run `npm run setup:owner` once against that database.
5. Check `GET /api/health` and `GET /api/health/ready`.
6. Run behind a proxy that overwrites `X-Forwarded-For`; rate limiting relies on it.

## Backup and recovery
Turn on Atlas Cloud Backup (continuous backup for point-in-time recovery) on the production cluster. Free tiers have no backups; there, schedule `mongodump --uri "$MONGODB_URI" --db "$MONGODB_DB" --gzip --archive=backup.gz` and restore with `mongorestore --gzip --archive=backup.gz`. Test a restore into a separate database before launch. Media stays in Cloudinary and needs its own backup setting there.

## More
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): folders, database schema, business rules
- [docs/CHECKLIST.md](docs/CHECKLIST.md): status, known limitations, pending items

## Production setup

Redis, scheduled jobs, background jobs, webhooks and environment rules are described in [docs/PRODUCTION.md](docs/PRODUCTION.md).
