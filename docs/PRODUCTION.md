# Production infrastructure

## Environments
Use a separate database, Redis instance, Cloudinary folder and set of keys for development, staging and production.
`APP_ENV=production` (or a Vercel production deployment) refuses to start without `CRON_SECRET`, Cloudinary, Upstash, an https `APP_URL` and a database name that does not contain "test" or "dev". Tests refuse any database whose name does not contain "test".

## Redis (Upstash)
| Used for | Behaviour when Redis is unavailable |
|---|---|
| Cache for products, categories, home page, banners, public settings, dashboard summary | Read from MongoDB |
| Rate limits | Counted in MongoDB instead (still shared by all servers) |
| Job locks | MongoDB lock only |

MongoDB is always the source of truth. Stock, coupon, order, payment and refund safety comes from MongoDB transactions, conditional updates and unique indexes, not from locks.
One version number invalidates the whole cache after any change. If Redis is down at the moment of a change, stale pages can last until their TTL ends.

## Scheduled jobs
Call each endpoint with `Authorization: Bearer $CRON_SECRET`.

| Endpoint | Schedule (UTC) |
|---|---|
| `/api/cron/release-reservations` | `*/5 * * * *` |
| `/api/cron/expire-orders` | `*/5 * * * *` |
| `/api/cron/reconcile-payments` | `*/15 * * * *` |
| `/api/cron/retry-notifications` | `*/5 * * * *` |
| `/api/cron/retry-webhooks` | `*/5 * * * *` |
| `/api/cron/process-jobs` | `*/5 * * * *` |
| `/api/cron/refresh-promotions` | `*/5 * * * *` |
| `/api/cron/cleanup-sessions` | `0 2 * * *` |
| `/api/cron/cleanup-media` | `0 3 * * *` |
| `/api/cron/cleanup-support` | `0 4 * * *` |
| `/api/cron/stock-alerts` | `0 8 * * *` |

No `vercel.json` is included: the Vercel Hobby plan rejects schedules more frequent than daily.
- **Vercel Pro:** add a `crons` array to `vercel.json` with the paths and schedules above. Vercel sends the `CRON_SECRET` header itself.
- **Any plan:** create Upstash QStash schedules for the same URLs and add the forwarded header `Upstash-Forward-Authorization: Bearer <CRON_SECRET>`.

## Background jobs
Emails are stored as jobs, sent right after the response, and retried with exponential backoff (1, 2, 4, 8 minutes). After `JOB_MAX_RETRIES` a job is marked dead. Failed jobs are listed, and can be retried, under Store Settings → System.

## Razorpay
Webhook URL: `https://<domain>/api/v1/payments/webhook/razorpay`. Enable `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`.

## Email domain
Before going live, verify the sending domain with your provider and add its SPF and DKIM records, plus a DMARC record (start with `v=DMARC1; p=none; rua=mailto:<address>`, then tighten).

## Health
`/api/health` and `/api/health/live` report that the app is running; `/api/health/ready` also checks the database. Details are under Store Settings → System (administrators only).

## Wallet and store credit
Off by default. Turning it on (Store Settings → Payments) requires confirming client approval and compliance. Every change to a balance is a new ledger entry that cannot be edited. Turning it off stops top-ups and new store credit; existing balances can still be spent and wallet payments can still be refunded to the wallet. No withdrawals or transfers.

## Refunds
A refund is complete only when Razorpay reports it processed; until then it stays pending and reconciliation checks it. Refunding card or bank money to the wallet needs the customer's consent. Manual refunds always need the returns approval permission.

## Monitoring
Set `SENTRY_DSN` (server) and `NEXT_PUBLIC_SENTRY_DSN` (browser). Request data, cookies, user details, email addresses, phone numbers, tokens and connection strings are removed before sending.

## Not included
- Admin API key: none exists, so there is nothing to disable.
- `SESSION_SECRET` is not used: sessions are random tokens stored hashed in the database.
- Browser-to-Cloudinary direct upload is used for video signing only; images go through the server, which validates and resizes them.
- Only one video size is produced (MP4, at most 1280 px).
- Reservations are recorded on the order (items, state, expiry, release reason) and in inventory transactions, not in a separate collection.
- A paid order whose stock is gone is cancelled. It is refunded automatically only if that setting is on; otherwise an administrator approves it.
