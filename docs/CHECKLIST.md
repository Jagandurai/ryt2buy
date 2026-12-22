# Implementation checklist

"API test" means covered by `tests/workflow.test.ts`; "browser test" by `tests/e2e/admin.spec.ts`.

| Module | Backend | Admin UI | Verified by |
|---|---|---|---|
| Auth, 2FA, sessions, password reset | done | done | API, browser (login, logout) |
| Roles and administrators | done | done | API |
| Categories | done | done | API, browser |
| Products, variants, CSV | done | done | API, browser (product) |
| Inventory | done | in Products | API |
| Media: image crop and compression | done | done | API with fake storage, browser (crop dialog) |
| Media: video | done | done | API with fake storage only |
| Cart, wishlist, checkout, COD | done | n/a | API (wishlist and move-to-cart untested) |
| Coupons | done | done | API |
| Orders, shipping, invoice | done | done | API, browser |
| Payments | done | in Orders | API with fake gateway |
| Returns and refunds | done | done | API |
| Customers | done | done | pages load in browser |
| Dashboard | done | done | API, browser |
| Blog, banners, reviews, support | done | done | API, pages load in browser |
| Settings | done | done | API, browser |
| Audit log | done | done | API |
| Email notifications | done | templates in Settings | API with fake mailer |

## Pending before production
- [ ] Allow this machine's and the host's IP in Atlas Network Access; then `npm run db:check` and `npm run setup:owner`.
- [ ] Rotate the database password, Cloudinary secret and `AUTH_SECRET` (they were shared in plain text).
- [ ] Razorpay keys and webhook secret; test in Razorpay test mode.
- [ ] Email provider and sender address.
- [ ] Google OAuth client.
- [ ] Upload one real image and video to Cloudinary and check the results.
- [ ] Atlas backups.

## Known limitations
- Only Razorpay is implemented (the interface allows others). Cloudinary only, no S3.
- Invoices download as printable HTML, not PDF. Confirm the GST invoice layout with an accountant; there is no CGST/SGST/IGST split.
- Expired stock reservations are released on the next checkout or dashboard load; there is no scheduled job.
- Notification emails are sent inline with no retry queue.
- Image uploads pass through the app server. Hosts with small body limits (Vercel: 4.5 MB) need a lower `MAX_IMAGE_MB` or a different host. Video uploads go directly to Cloudinary.
- A direct video upload that is never attached to a product stays in Cloudinary.
- Verification and password-reset emails link to storefront pages (`/verify-email`, `/reset-password`) that arrive with the storefront.
- XML sitemap and product structured data belong to the storefront phase.
- "Today" in the daily dashboard filter starts at server midnight, not the store time zone.
- The OpenAPI file documents request bodies and permissions; response bodies are only described generically.
