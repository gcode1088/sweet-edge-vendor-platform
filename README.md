
# Sweet Edge Vendor Platform

A separate wholesale ordering and vendor-management platform for Sweet Edge.

## Architecture

- Cloudflare Pages: static admin and vendor portal
- Cloudflare Workers: API
- Cloudflare D1: vendor, account, product, pricing, order, invoice, and audit data
- GitHub Actions: sandbox Worker deployment and database migrations

## Existing database migrations

Migrations 001, 002, and 003 are already applied to the sandbox database.

Migration 004 adds:
- Platform login accounts
- Vendor login accounts
- Hashed session tokens
- Password reset / verification token storage
- Login attempt tracking

## Frontend deployment

Create a separate Cloudflare Pages project connected to this repository.

Build settings:

- Framework preset: None
- Build command: leave blank
- Build output directory: `public`
- Root directory: `/`

The Pages site should use its own hostname and must not replace the Sweet Edge customer storefront.

## Worker environment

Set these values in the sandbox Worker settings:

- `APP_ORIGIN`: exact HTTPS origin of the vendor Pages site
- `SESSION_TTL_HOURS`: `24`

Keep `VENDOR_ADMIN_TOKEN` as a Worker secret. Never add it to frontend JavaScript.

The browser API client is configured in:

`public/js/api.js`

Replace the placeholder API URL with the deployed sandbox Worker URL.

## Apply Migration 004

Use the existing GitHub Actions workflow for the vendor sandbox migrations.

The migration file must be committed to:

`migrations/004_vendor_auth_and_sessions.sql`

Do not apply the same migration twice manually after the workflow succeeds.

## Bootstrap the first administrator

The first platform administrator is created once through the protected bootstrap endpoint.

Example request:

```bash
curl -X POST "https://YOUR-SANDBOX-WORKER-URL.workers.dev/api/auth/bootstrap-admin" \
  -H "Authorization: Bearer YOUR_VENDOR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "YOUR-ADMIN-EMAIL",
    "password": "USE-A-UNIQUE-PASSWORD-OF-AT-LEAST-12-CHARACTERS",
    "display_name": "Sweet Edge Admin"
  }'
```

Run this from a secure terminal. Do not paste the token or password into GitHub source files or share them in chat.

After the first administrator is created, the bootstrap endpoint refuses further account creation.

Rotate or remove the bootstrap token after setup if it is no longer needed.

## Vendor approval workflow

1. Vendor submits registration.
2. Vendor and vendor-admin account are created in pending status.
3. Sweet Edge reviews the application.
4. Admin changes vendor status to active.
5. The vendor login account becomes active.
6. Vendor can sign in and submit orders.

## Pricing behavior

Order pricing is resolved in this order:

1. Highest eligible vendor volume tier
2. Vendor-specific negotiated base price
3. Standard wholesale product price

A selected tier price applies to every unit in the order line.

All monetary values are stored as integer cents.

## Billing behavior

Supported billing profile methods:

- `billcom`
- `square`

The portal records billing preferences, custom terms, invoice records, and invoice status.

It does not currently:
- Submit invoices to Bill.com
- Collect Square payments
- Process payment webhooks
- Send transactional email
- Generate downloadable PDF invoices

Those require separate integration work.

## Security notes

- Passwords use PBKDF2-SHA256 with per-account salts.
- Session tokens are stored hashed in D1.
- Vendor endpoints derive vendor identity from the authenticated session.
- Vendors cannot choose another vendor's ID when submitting an order.
- The platform admin bootstrap endpoint requires the existing server-side admin secret.
- Configure `APP_ORIGIN` before browser login is used.
- Keep the Worker and Pages projects in sandbox until the full test pass is complete.

## Known next-stage work

- Password reset and email verification delivery
- Square checkout and payment webhook integration
- Bill.com submission workflow
- Invoice PDF generation
- Email notifications
- Admin account management and invitation workflow
- Production CORS and security review
- Automated tests and end-to-end browser tests
