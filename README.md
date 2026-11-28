# LifeLine — Blood Donor Finder

LifeLine connects blood donors with urgent requests in their community.

> **Every Second Matters. Every Donor Saves a Life.**  
> Connecting Donors. Saving Lives. One Drop at a Time.

This is a full-stack React + Express application backed by MongoDB. Donor eligibility shown by the app is a **preliminary 90-day donation-interval check only**. It is not medical advice or medical clearance; qualified blood-bank personnel determine final eligibility and compatibility.

## Requirements

- Node.js 20+
- MongoDB 6+ configured as a replica set locally, or a MongoDB Atlas connection string (transfer approvals require transactions)
- npm

## Local setup

1. Copy `.env.example` to `.env` and set `MONGODB_URI` and a unique random `JWT_SECRET` of at least 32 characters. The API refuses to start with the example placeholder.
2. For local MongoDB, run it as a single-node replica set (`--replSet rs0`) and initialize it once with `rs.initiate()` in `mongosh`. A standalone MongoDB instance cannot safely approve stock transfers.
3. Install packages: `npm install`
4. Optional sample data, including local demo accounts: `npm run seed`
5. Start the API and frontend together: `npm run dev`
6. Open the Vite URL printed in the terminal (normally `http://localhost:5173`). If that port is busy, Vite automatically selects the next free port. The API runs at `http://localhost:5000`.

`npm run dev` reuses an existing LifeLine API on port 5000 when its health endpoint identifies it, instead of launching a duplicate. If another service owns that port, startup reports the conflict and does not stop that process. The Vite development proxy sends `/api` requests to port 5000, so frontend fallback ports continue to reach the API. Development CORS permits localhost and 127.0.0.1 Vite ports from 5173 through 5199; production still requires explicitly configured client origins.

The optional seed creates sample patient, verified donor, hospital blood-bank, and super-admin accounts in Pune. Demo sign-in:

- Donor: `aarav.donor@example.com`
- Patient: `nisha.requester@example.com`
- Hospital / blood bank: `bloodbank@example.com`
- Super admin: `moderator@example.com`
- Password for all demo accounts: `LifeLineDemo2026!`

Seed data is for local development only. Change or remove these accounts before using a non-development database.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | Express API port (default `5000`) |
| `NODE_ENV` | Set to `production` for deployment |
| `CLIENT_ORIGIN` | Comma-separated allowed frontend origins |
| `VITE_API_URL` | Optional API base URL for a separately hosted frontend; leave unset when frontend and API share an origin |
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Secret used to sign access tokens; use a high-entropy value |
| `JWT_EXPIRES_IN` | Token lifetime (default `7d`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Optional SMTP transport for donor match email |
| `MAIL_FROM` | Optional sender identity |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` | Optional WhatsApp Cloud API sender credentials |
| `WHATSAPP_ANNIVERSARY_TEMPLATE`, `WHATSAPP_ANNIVERSARY_LANGUAGE` | Approved WhatsApp template and locale; template body should accept donor name and message |
| `WHATSAPP_API_VERSION` | Optional Graph API version (defaults to `v21.0`) |

Without SMTP credentials, matching notifications are recorded in the donor's in-app dashboard when that channel is enabled; opted-in email delivery is disabled. Email transport errors are logged and do not roll back a posted request.

## Features

- Four role-aware accounts: patient, blood donor, hospital/blood-bank admin, and super admin. Donors and facilities must be verified by a super admin before matching, stock updates, or request responses.
- Donor registration, availability, age, donation date, and optional map-location consent controls. Donor age and contact information are private to the donor and are never included in public search results.
- Donor search by blood group, city, and area. Search results include only verified donors who marked themselves available and pass the preliminary 90-day interval check. Public results never include donor phone, email, donation date, age, or exact coordinates.
- Donor availability, donation date, and optional map-location consent controls.
- A donor can switch availability from the dashboard; unavailable donors are excluded from search, maps, and new match alerts. The rare-group finder separately searches AB−, B−, and O− donors.
- Emergency request board with blood group, city, hospital, urgency, and needed-soon filters; Pending, In Progress, Fulfilled, and Cancelled statuses; request reports; and patient, hospital, and super-admin status controls. Patients and verified hospitals can post emergency requests; patients can cancel active requests from their dashboard.
- Optional location-based emergency broadcasts: requesters can share a one-time approximate location to alert compatible, verified, available, preliminarily eligible donors within 25 km, as well as same-area matches. The coordinate is used for matching only and is not stored on the request. Without location permission, matching stays city/area based. Donors control in-app alerts and must explicitly opt in to email alerts; SMS is not configured.
- Hospital inventory for all eight blood groups, tracked by unit count and expiry date. Verified facilities can update batches and share one updatable availability response per local request; patients can search reported live stock from verified facilities. A facility phone is shown on public stock listings only when the facility explicitly opts in.
- Hospital-to-hospital blood sharing: verified facilities can request units from another facility's published stock. The source facility approves or rejects the request; approval automatically reduces source stock and adds the units to the requesting facility.
- If no donors match, the donor finder suggests verified connected facility stock for the requested blood group and city when available. Stock must be confirmed directly with the facility.
- Verified active requests can display an emergency QR code. Scanning it opens a public page with blood group, urgency, quantity, and hospital coordination details only; patient name, contact, and private medical details are not included. Public request cards also omit patient identity and private notes. Cancelled, fulfilled, removed, or unverified requests cannot be opened from the QR link.
- Super-admin console for donor management (search and edit donor profile, contact, location text, donation date, and availability), donor/facility verification, account activation and suspension, account/request reports, emergency request monitoring, and platform analytics. Donor contact details are available only to authenticated super admins in this console.
- Match notifications for available donors with matching blood group and location. A unique recipient/request index prevents duplicate in-app notifications. Optional SMTP email notifications.
- A donor can privately offer to help on a matching request. Their phone number is shared only with that request's owner through the authenticated dashboard.
- Verified donation rewards: a verified facility can confirm a donor's completed donation against a request naming that facility. Confirmed donations earn 100 points, digital milestone awards, and a downloadable certificate with a verification record. Offers alone do not count; the request's facility name and city must identify the confirming facility.
- Annual checkup benefit: the first verified donation in a UTC calendar year unlocks three one-use vouchers for that year. A super admin must explicitly designate verified hospitals as checkup partners; only those facilities can redeem codes. Confirm free checkup availability with a partner before visiting. Rewards do not replace medical advice or eligibility decisions.
- Donor Appreciation & Recognition: facility-confirmed donation dates are synchronized into `donation_history`; a scheduled service checks anniversaries on startup and every 30 minutes. Donors can manage in-app/email/optional WhatsApp preferences, and delivery attempts and outcomes are recorded. February 29 anniversaries are observed on February 28 in non-leap years.
- “Our Real-Life Heroes” gallery: donor photos are opt-in, limited to 2 MB, decoded/re-encoded to remove image metadata, and remain private until approved by a super admin. Donors can remove photos at any time. Public cards show only consented name, blood group, approved donation history, certificates, achievements, and prizes; no contact details are exposed.
- Admin-reviewed recognition: approved donation history unlocks Beginner Hero (1), Life Saver (3), Super Hero (5), and Champion Donor (10) milestones. Certificates receive unique IDs and QR verification links; super admins must issue certificates and approve achievements/rewards before they appear publicly. Sponsored prizes require a real participating sponsor.
- Donor dashboard includes the recognition profile, donation history, certificate PDF downloads, achievements/rewards, next anniversary, notification settings, and delivery history. Recognition milestones do not advise donation frequency or medical eligibility.
- Leaflet/OpenStreetMap map showing verified active requests at city-level locations and approximate locations only for donors who explicitly opted in. Filters cover blood group, city, area, and request urgency. Request pins are currently supported for Pune, Mumbai, Bengaluru, Delhi, Hyderabad, Chennai, Kolkata, and Ahmedabad; other city names are not plotted until a configured city coordinate or geocoding service is provided. Exact donor coordinates are not returned by the public map API.
- General blood-group compatibility reference and live request/donor counts.
- Validation, password hashing with bcrypt, signed JWT sessions, security headers, CORS allow-listing, and API/auth rate limits.

The default donor match rule is same city and area plus red-cell blood-group compatibility; `Any` blood-group requests match all groups. Requests are community posts, not verified clinical instructions. Facility inventory is self-reported and may change; confirm stock directly with the facility. Do not use LifeLine in place of emergency services or medical advice.

The public active-request board, donor responses, and emergency QR details exclude requests whose needed-by time has passed. Expired requests may be cancelled but cannot be reopened; fulfilled and cancelled requests are terminal. Donor notifications remain in the dashboard as history, but are labeled inactive after a request closes or expires.

To open donor management locally, sign in with the seeded super-admin account (`moderator@example.com` / `LifeLineDemo2026!`) and open the dashboard from the account menu. Demo credentials and sample records are for local development only; never use them in a public deployment.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/me`
- `GET /api/donors` (supports `rareOnly=true`), `GET /api/donors/me`, `PATCH /api/donors/me/availability`, `GET /api/donors/map`
- `GET /api/requests`, `POST /api/requests`, `GET /api/requests/:id/emergency` (verified active requests only), `GET /api/requests/mine`, `GET /api/requests/stats`
- `PATCH /api/requests/:id/status`, `POST /api/requests/:id/report`, `POST /api/requests/:id/respond`, `POST /api/requests/:id/hospital-response`
- `GET /api/inventory`, `GET /api/inventory/mine`, `POST /api/inventory`, `PATCH /api/inventory/:id`, `DELETE /api/inventory/:id`
- Hospital transfers: `POST /api/inventory/:id/transfer`, `GET /api/inventory/transfers/mine`, `PATCH /api/inventory/transfers/:id/status`

Stock-transfer approvals atomically update both facilities' inventory and the transfer status in a MongoDB transaction. Configure a replica set locally or use MongoDB Atlas; approval returns an explicit `503` if transactions are unavailable. This records inventory ownership changes only—facilities must coordinate transport and clinical handling directly.
- `GET /api/donations/mine`, `GET /api/donations/hospital/pending`, `PATCH /api/donations/:id/verify`, `GET /api/donations/certificates/:id`
- `GET /api/donations/checkup-partners`, `POST /api/donations/checkups/redeem`; super admins can designate a verified facility using `PATCH /api/admin/users/:id` with `enableCheckups` or `disableCheckups`.
- `GET /api/recognition/heroes`, `GET /api/recognition/heroes/:id/photo`, `GET /api/recognition/certificates/:certificateId` (public, consent/approval-gated)
- Donor-only: `GET /api/recognition/me`, `PATCH /api/recognition/me/preferences`, `PATCH /api/recognition/me/public-consent`, `PUT /api/recognition/me/photo`, `DELETE /api/recognition/me/photo`
- Super-admin-only: `GET /api/recognition/admin/review`, `GET /api/recognition/admin/photo/:id`, `PATCH /api/recognition/admin/review/:kind/:id`, `POST /api/recognition/admin/rewards`, `GET /api/recognition/admin/anniversaries`
- `GET /api/admin/donors` (super admin only; supports `search`, `bloodGroup`, `status`, and `page`), `PATCH /api/admin/donors/:id` (update donor profile details)
- `POST /api/account-reports`; super-admin endpoints under `/api/admin` manage accounts, reports, and analytics
- `GET /api/requests/reported` and `PATCH /api/requests/:id/review` (super admin only), `PATCH /api/requests/notifications/:id/read`
- `GET /api/health` (includes whether transaction-backed blood transfers are available)

Authenticated routes accept `Authorization: Bearer <token>`. Public request details are limited to information needed to coordinate with the named hospital; requester contact information is not exposed. Donor contact details are returned only to the owner of a request after that donor chooses to offer help.

## Production

The repository includes `render.yaml` for a complete Render deployment and `vercel.json` for an optional Vercel frontend deployment.

### Render

1. Connect the repository to Render and deploy the blueprint in `render.yaml`. It builds the frontend with `npm ci --include=dev && npm run build`, then starts the Express server with `npm start`. Express serves the built frontend and API from the same web service.
2. Create a MongoDB Atlas database and set `MONGODB_URI` in the Render service. Configure Atlas network access to allow connections from Render.
3. `render.yaml` generates a unique `JWT_SECRET`; keep it private and do not replace it with the example value. Render supplies `PORT` automatically.
4. No `CLIENT_ORIGIN` is needed for the same-origin Render deployment. If hosting the frontend separately, set `CLIENT_ORIGIN` to its exact HTTPS origin in the Render service.

### Optional Vercel frontend

Set `VITE_API_URL` to the public Render service URL when building the Vercel project, and set `CLIENT_ORIGIN` on Render to the deployed Vercel origin, including `https://`. Vercel serves the generated SPA from `dist/`, and `vercel.json` rewrites frontend routes to `index.html`.

Set optional SMTP and WhatsApp variables only after valid production credentials are available. Use HTTPS, a managed secret store, a production MongoDB deployment, and change or remove seeded demo credentials before public use.

## Checks

- `npm test` — backend unit tests
- `npm run build` — production frontend build
