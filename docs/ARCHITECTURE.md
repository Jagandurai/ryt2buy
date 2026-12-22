# Architecture

## Folders
```
src/
  app/
    api/v1/[...path]/   single entry point for all REST endpoints
    api/health/         liveness and readiness
    admin/              admin portal pages
  components/admin/     shell, list, form, media (crop) and product form
  server/
    http/               router (auth, permissions, validation, errors), query helpers
    auth/               password hashing, TOTP, sessions, rate limiting
    models/             Mongoose schemas
    services/           business rules: pricing, inventory, orders, returns, media
    providers/          storage, payment, email (swappable)
    routes/             endpoint definitions and Zod schemas
  shared/constants.ts   media profiles, permissions, order state machine
tests/                  integration tests and e2e/
scripts/                owner setup, connection check, API docs
```

## Database collections
All have `_id`, `createdAt`, `updatedAt`. Money is stored in integer minor units (paise).

| Collection | Key fields and relationships |
|---|---|
| Admin | email (unique), passwordHash, role → Role, status, 2FA |
| Role | name, permissions `module:action` or `*` |
| Session | tokenHash, kind, userId, TTL expiry |
| Customer / Address | email (unique), googleId / customer → Customer |
| Category | slug (unique), parent → Category, image → MediaAsset |
| Product | slug, sku (unique), category, images, video, price, stock, reserved, codEnabled, status |
| ProductVariant | product, sku (unique), options (free-form), price, stock, reserved |
| InventoryTransaction | product, variant, type, quantity, resulting stock, order |
| MediaAsset | urls, storage ids, crop, dimensions, original and optimised bytes |
| Cart / Wishlist | one per customer |
| Order | number, snapshots of customer, address and items, totals, payment and fulfilment status, timeline |
| Payment / Shipment / Refund | order → Order; refund has a unique idempotency key |
| Coupon / CouponUsage | code (unique), limits, eligibility / coupon, customer, order |
| ReturnRequest | order, items with amounts, status, inspection |
| Review | unique per customer, product and order |
| SupportTicket / SupportMessage | ticket thread |
| Blog / PromotionalBanner | content with media references |
| StoreSettings | one document with a sub-object per settings tab |
| AuditLog | append-only actor, action, entity, redacted before/after |
| Notification | unique dedupeKey, delivery status |
| WebhookEvent | unique provider + eventId |
| PasswordResetToken | hashed, single-use, TTL |
| Counter, RateLimit | sequence numbers and request limiting |

## Business rules
- **Prices** are always recalculated on the server; client amounts are ignored.
- **Stock**: every change is one conditional atomic update. COD deducts at order creation. Online payment reserves, then deducts on verified payment; unpaid reservations expire (default 30 minutes).
- **COD** requires the store switch, every cart item COD-enabled, and the amount and PIN limits.
- **Payment** becomes paid only through signature verification plus a gateway lookup, a signed webhook, or reconciliation, with matching amount and currency.
- **Refunds** reserve the amount atomically before calling the gateway, so the total can never exceed what was paid.
- **Order states**: see `ORDER_TRANSITIONS`. Online orders cannot advance until paid.
- **Tax** is computed per line after discount; settings choose tax-inclusive or exclusive prices.

## Media profiles
Defined in `src/shared/constants.ts`. Images are cropped to the profile ratio, never upscaled, stored as WebP with metadata removed. Video is transcoded by Cloudinary to H.264/AAC MP4.
