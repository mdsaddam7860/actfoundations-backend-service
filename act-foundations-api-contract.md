# Act Foundations — Authoritative Backend API Contract (`v1`)

**Version:** `1.0.0`  
**Backend Stack:** Express.js + TypeScript + Prisma ORM + PostgreSQL + Redis / BullMQ  
**Consumers:**
1. **Public Donor Frontend** — Next.js App Router (*Trust-Building Islamic Modern / Organic Editorial* UI)
2. **Unified Admin & CMS Panel** — Next.js App Router (*Data-Dense Dashboard + Minimal & Direct* SaaS UI)

---

## 1. Base URLs, Versioning, Headers & Conventions

### 1.1 Environments & Base Path
All REST endpoints are versioned under `/api/v1`. Health check is unversioned at `GET /health`.

| Environment | Base URL |
| :--- | :--- |
| `local` | `http://localhost:4000/api/v1` |
| `staging` | `https://staging-api.actfoundations.org/api/v1` |
| `production` | `https://api.actfoundations.org/api/v1` |

### 1.2 Required & Optional Headers
- `Content-Type: application/json` for all standard requests.
- `Content-Type: multipart/form-data` exclusively for media/proof uploads (`POST /api/v1/admin/fulfillments/:id/proof`).
- `Authorization: Bearer <accessToken>` for protected Donor Portal and Staff/Admin endpoints.
- `Idempotency-Key: <uuid-or-min-16-char-key>` (**required** on `POST /api/v1/donations/intent` for safe retries without duplicate payment intents or orders; fallback accepted via body `idempotencyKey`).
- `Stripe-Signature` / `X-Razorpay-Signature` on raw-body webhook endpoints.

### 1.3 Standard Response Envelopes

**Success Envelope (`200 OK`, `201 Created`)**
```json
{
  "success": true,
  "data": {}
}
```

**Error Envelope (`4xx`, `5xx`)**
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Human-readable description of the error",
    "details": {
      "fieldErrors": {
        "donor.email": ["Invalid email"]
      }
    }
  }
}
```

### 1.4 HTTP Status Code Semantics
| Status | Usage |
| :--- | :--- |
| `200` | Successful read, update, action, or idempotent replay (`reused: true`). |
| `201` | Resource created (donation intent, peer fundraiser, manual donation, cause, story, staff user). |
| `400` | Malformed request, missing `Idempotency-Key`, invalid webhook signature, Zod schema validation error. |
| `401` | Missing/expired/invalid JWT access token, invalid staff credentials, invalid/expired donor OTP. |
| `403` | Authenticated user lacks required RBAC role (`SUPER_ADMIN`, `FINANCE_COMPLIANCE`, `CAMPAIGN_MANAGER`, `FIELD_COORDINATOR`). |
| `404` | Entity (`cause`, `fundraiser`, `order`, `page`, `subscription`) not found or unpublished. |
| `409` | Conflict (duplicate slug/email, slot capacity exhausted concurrently, already finalized state). |
| `422` | Business-rule rejection (IST cutoff passed, currency not configured for tier, below Nisab/minimum). |
| `429` | Redis rate limit exceeded (`120 requests / 60s` per IP on `/api/v1`). |
| `500` | Unhandled server or downstream gateway error. |

### 1.5 Date/Time, Currency & Monetary Precision Rules
- **Timestamps:** All API timestamps are **ISO-8601 UTC** (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- **IST Cutoffs (`istCutoffAt`):** Stored and transmitted in ISO-8601 UTC; frontend renders countdowns in `Asia/Kolkata` (`UTC+05:30`) and donor local time. Backend enforces cutoff strictly against `nowUtc > cause.istCutoffAt`.
- **Supported Currencies (`Currency`):** `USD`, `GBP`, `EUR`, `AED`, `SAR`, `MYR`, `INR`.
- **Minor Units Rule (CRITICAL):** Every monetary field ending in `Minor` (`totalMinor`, `unitAmountMinor`, `totalAmountMinor`, `inrEquivalentMinor`, `goalMinor`, `raisedMinor`, `amountInrMinor`, `pricesMinor[currency]`, `customUnitMinor`, `amountMinor`) is a **strict integer in minor units** (cents, pence, fils, sen, paise — i.e., `100` = `1.00`).
- **Decimal Fields:** `fxRateToInr` (`Decimal(12,6)` serialized as string/number), `geoLat` / `geoLng` (`Decimal(9,6)`), and percentage metrics (`fcraAdminExpenseRatioPct`) use decimals.

---

## 2. Authentication, Session & RBAC Rules

### 2.1 Staff / Admin Authentication (JWT + Rotating Refresh Tokens)
- **Access Token:** Short-lived JWT (`JWT_ACCESS_TTL`, default `15m`) signed with `JWT_ACCESS_SECRET`. Claims: `{ sub, email, role, assignedState }`.
- **Refresh Token:** 96-char hex secret (`7d` TTL), stored SHA-256 hashed in `RefreshToken`. Every `POST /api/v1/auth/staff/refresh` **revokes the old token** and issues a new pair (rotation).
- **Logout:** `POST /api/v1/auth/staff/logout` revokes all active refresh tokens for `req.user.sub`.

### 2.2 Staff RBAC Matrix
| Capability / Endpoint Group | `SUPER_ADMIN` | `FINANCE_COMPLIANCE` | `CAMPAIGN_MANAGER` | `FIELD_COORDINATOR` | `DONOR` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Dashboard KPIs (`GET /admin/dashboard/kpis`) | Yes | Yes | Yes | Yes | No |
| Donation Ledger & CSV (`GET /admin/reports/donations`) | Yes | Yes | Yes | No | No |
| Manual Wire Entry (`POST /admin/donations/manual`) | Yes | Yes | No | No | No |
| FCRA Export & 80G (`GET /admin/reports/fcra-export`) | Yes | Yes | No | No | No |
| Fulfillment Queue & Proof Upload/Dispatch | Yes | Yes | Yes | Yes (scoped to `assignedState`) | No |
| Bulk District Assignment (`PATCH /admin/fulfillments/bulk-assign`) | Yes | No | Yes | No | No |
| Causes, CMS Pages & Impact Stories CRUD | Yes | No | Yes | No | No |
| Meta CAPI Diagnostics (`GET /admin/diagnostics/meta-capi`) | Yes | Yes | Yes | No | No |
| Staff User Creation (`POST /admin/users`) | Yes | No | No | No | No |
| Donor Portal (`/donor/*`) & Peer Fundraisers | Yes | Yes | Yes | Yes | Yes (own records) |

### 2.3 Donor Portal Auth (Passwordless Email OTP / Magic Link)
1. Client calls `POST /api/v1/auth/donor/otp/request` with `{ email }`.
2. Backend upserts a `DONOR` user if new, generates a 6-digit numeric OTP (hashed with SHA-256 in `OtpToken`, `10 min` TTL), and emails both the 6-digit OTP and a one-click Magic Link (`/portal?email=...&code=...`).
3. Client submits `{ email, code }` to `POST /api/v1/auth/donor/otp/verify` and receives `{ accessToken, refreshToken, user }`.

---

## 3. Shared Enums & Domain Models / DTOs

```typescript
export type Role =
  | 'SUPER_ADMIN'
  | 'FINANCE_COMPLIANCE'
  | 'CAMPAIGN_MANAGER'
  | 'FIELD_COORDINATOR'
  | 'DONOR';

export type Currency = 'USD' | 'GBP' | 'EUR' | 'AED' | 'SAR' | 'MYR' | 'INR';

export type FundTag = 'ZAKAT' | 'SADAQAH' | 'QURBANI' | 'AQIQAH' | 'GENERAL';

export type CauseCategory =
  | 'CORE_ISLAMIC_SEASONAL'
  | 'SADAQAH_JARIYAH'
  | 'FOOD_HUNGER_RELIEF'
  | 'SOCIAL_EDUCATION_WELFARE'
  | 'HEALTHCARE_RELIEF';

export type PaymentGateway = 'STRIPE' | 'RAZORPAY' | 'MANUAL_WIRE';
export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' | 'DISPUTED';
export type FulfillmentStatus = 'QUEUED' | 'SCHEDULED' | 'EXECUTED' | 'PROOF_SENT';
export type DispatchStatus = 'NOT_SENT' | 'QUEUED' | 'SENT' | 'FAILED';
export type ExecutionMode = 'DIRECT_EXECUTION';
```

### 3.1 Core DTO Interfaces

```typescript
export interface CauseTierDTO {
  id: string;
  causeId: string;
  label: string;
  description: string | null;
  slotsCost: number;
  pricesMinor: Partial<Record<Currency, number>>; // Integer minor units per currency
  sortOrder: number;
  isActive: boolean;
}

export interface CauseDTO {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  category: CauseCategory;
  fundTag: FundTag; // 'ZAKAT' indicates strict Zakat eligibility
  isRecurringEligible: boolean;
  requiresRitualData: boolean;
  fcraPurposeCode: string;
  targetIndianState: string;
  executionMode: ExecutionMode;
  is80gEligible: boolean;
  maxSlotCapacity: number | null;
  soldSlots: number;
  remainingSlots?: number | null;
  istCutoffAt: string | null; // ISO-8601 UTC
  isCutoffPassed?: boolean;
  hijriLabel: string | null;
  gregorianLabel: string | null;
  heroImageUrl: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  isPublished: boolean;
  tiers: CauseTierDTO[];
}

export interface PeerFundraiserDTO {
  id: string;
  slug: string;
  creatorId: string;
  causeId: string;
  title: string;
  inMemoryOf: string | null;
  story: string;
  goalCurrency: Currency;
  goalMinor: number;
  raisedMinor: number;
  isApproved: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface RitualFulfillmentDTO {
  id: string;
  lineItemId: string;
  beneficiaryNamesForDua: string[]; // Line-item Dua / plaque names
  animalOrShareOption: string | null;
  preferredIndianState: string | null;
  assignedDistrict: string | null;
  specialInstructions: string | null;
  coordinatorId: string | null;
  status: FulfillmentStatus;
  whatsappDispatchStatus: DispatchStatus;
  emailDispatchStatus: DispatchStatus;
  dispatchError: string | null;
  scheduledFor: string | null;
  executedAt: string | null;
  proofSentAt: string | null;
  proofMediaUrls: string[];
  whatsappMediaUrls: string[]; // Auto-compressed <= 14.5MB for WhatsApp Cloud API
  geoLat: string | null;
  geoLng: string | null;
  coordinatorNotes: string | null;
}

export interface DonationLineItemDTO {
  id: string;
  orderId: string;
  causeId: string;
  tierId: string | null;
  fundTag: FundTag;
  quantity: number;
  unitAmountMinor: number;
  totalAmountMinor: number;
  slotsReserved: number;
  fulfillment?: RitualFulfillmentDTO | null;
}

export interface ComplianceRecordDTO {
  id: string;
  orderId: string;
  isForeignContribution: boolean;
  donorNationality: string; // ISO-2
  donorCountry: string;     // ISO-2
  donorAddress: string | null;
  donorPan: string | null;
  kycNotes: string | null;
  fcraPurposeCodes: string[];
  targetIndianStates: string[];
  isDirectExecution: boolean;
  exceeds50kInrThreshold: boolean; // True when inrEquivalentMinor >= 5_000_000 (₹50,000)
  is80gEligible: boolean;
  receiptSerialNumber: string | null;
}

export interface DonationOrderDTO {
  id: string;
  publicRef: string;
  idempotencyKey: string;
  donorEmail: string;
  donorPhone: string | null;
  donorFirstName: string;
  donorLastName: string;
  isAnonymous: boolean;
  currency: Currency;
  totalMinor: number;
  fxRateToInr: string;
  inrEquivalentMinor: number;
  gateway: PaymentGateway;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  gatewaySubId: string | null;
  isRecurring: boolean;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  metaEventId: string;
  fbp: string | null;
  fbc: string | null;
  fbclid: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  marketingConsent: boolean;
  lineItems: DonationLineItemDTO[];
  complianceRecord?: ComplianceRecordDTO | null;
  createdAt: string;
}

export interface CmsBlock {
  id: string;
  type: 'HERO' | 'RICH_TEXT' | 'IMPACT_STATS' | 'CAUSE_GRID' | 'FAQ' | 'COMPLIANCE_DOCS' | 'CTA_BANNER';
  order: number;
  isActive: boolean;
  props: Record<string, unknown>;
}

export interface CmsPageDTO {
  id: string;
  slug: string;
  title: string;
  blocks: CmsBlock[];
  seoTitle: string | null;
  seoDescription: string | null;
  isPublished: boolean;
  publishedAt: string | null;
  updatedAt: string;
}

export interface ImpactStoryDTO {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  indianState: string;
  coverImageUrl: string;
  publishedAt: string | null;
  isPublished: boolean;
}

export interface AuditLogDTO {
  id: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface MetaCapiLogDTO {
  id: string;
  orderId: string | null;
  eventName: 'ViewContent' | 'InitiateCheckout' | 'Donate' | 'Purchase';
  eventId: string;
  apiVersion: string;
  httpStatus: number;
  success: boolean;
  responseBody: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
}
```

---

## 4. Complete Endpoint Reference (Grouped by Consumer)

### 4.1 Authentication Endpoints

| Method & Path | Auth / Roles | Request Body | Success (`200`) | Key Errors |
| :--- | :--- | :--- | :--- | :--- |
| `POST /api/v1/auth/staff/login` | Public | `{ email: string, password: string }` | `{ accessToken, refreshToken, user }` | `400`, `401 INVALID_CREDENTIALS` |
| `POST /api/v1/auth/staff/refresh` | Public | `{ refreshToken: string }` | `{ accessToken, refreshToken }` | `401 INVALID_REFRESH_TOKEN` |
| `POST /api/v1/auth/staff/logout` | Bearer (Any) | None | `{ loggedOut: true }` | `401` |
| `GET /api/v1/auth/me` | Bearer (Any) | None | `User` profile | `401`, `404` |
| `POST /api/v1/auth/donor/otp/request` | Public | `{ email: string }` | `{ message, expiresInSeconds: 600 }` | `400`, `429` |
| `POST /api/v1/auth/donor/otp/verify` | Public | `{ email: string, code: string }` | `{ accessToken, refreshToken, user }` | `401 INVALID_OTP` |

---

### 4.2 Public Donor & Checkout Endpoints

#### `GET /api/v1/causes`
- **Auth:** Public
- **Query Params:** `category?: CauseCategory`, `fundTag?: FundTag`, `state?: string`
- **Success (`200`):** `{ causes: CauseDTO[], fxRates: Record<Currency, number> }`

#### `GET /api/v1/causes/:slug`
- **Auth:** Public
- **Path Params:** `slug: string` (e.g. `qurbani-in-india`, `zakat-in-india`)
- **Success (`200`):** `CauseDTO` including computed `remainingSlots` and `isCutoffPassed`.
- **Errors:** `404 CAUSE_NOT_FOUND`

#### `POST /api/v1/fundraisers`
- **Auth:** Bearer (Authenticated Donor or Staff)
- **Body:** `{ causeId: string, title: string, inMemoryOf?: string, story: string, goalCurrency?: Currency, goalMinor: number }`
- **Success (`201`):** `PeerFundraiserDTO` (with auto-generated unique `slug`)
- **Errors:** `400`, `401`

#### `GET /api/v1/fundraisers/:slug`
- **Auth:** Public
- **Success (`200`):** `PeerFundraiserDTO` + `cause`, `creator`, and latest 25 `PAID` donations (respecting `isAnonymous`).
- **Errors:** `404 NOT_FOUND`

#### `POST /api/v1/donations/intent` (Multi-Item Cart Checkout)
- **Auth:** Public (or Bearer)
- **Headers:** `Idempotency-Key: <string>` (**required**)
- **Body:**
```json
{
  "currency": "USD",
  "isRecurring": false,
  "isAnonymous": false,
  "fundraiserSlug": "optional-slug",
  "donor": {
    "email": "donor@example.com",
    "phone": "+14155550199",
    "firstName": "Amina",
    "lastName": "Rahman",
    "nationality": "US",
    "country": "US",
    "address": "123 Crescent Ave, Fremont, CA",
    "pan": "OPTIONAL_FOR_IN_80G"
  },
  "attribution": {
    "metaEventId": "act_1733270400_a1b2c3d4",
    "fbp": "fb.1.1733270000.123456789",
    "fbc": "fb.1.1733270000.IwAR...",
    "fbclid": "IwAR...",
    "utmSource": "facebook",
    "utmMedium": "paid_social",
    "utmCampaign": "qurbani_2027_us",
    "marketingConsent": true
  },
  "items": [
    {
      "causeId": "clx_qurbani_id",
      "tierId": "clx_tier_share",
      "quantity": 2,
      "ritual": {
        "beneficiaryNamesForDua": ["Amina Rahman", "Yusuf Rahman"],
        "animalOrShareOption": "1/7th Large Animal Share",
        "preferredIndianState": "Bihar",
        "specialInstructions": "Please share Dua video on WhatsApp"
      }
    },
    {
      "causeId": "clx_zakat_id",
      "quantity": 1,
      "customUnitMinor": 25000
    }
  ]
}
```
- **Success (`201`, or `200` if idempotency key reused):**
```json
{
  "success": true,
  "data": {
    "orderId": "clx_order_id",
    "publicRef": "ACT-2026-8F92A1",
    "gateway": "STRIPE",
    "gatewayOrderId": "pi_3Q...",
    "clientSecret": "pi_3Q..._secret_...",
    "currency": "USD",
    "totalMinor": 36000,
    "metaEventId": "act_1733270400_a1b2c3d4"
  }
}
```
- **Errors:** `400 MISSING_IDEMPOTENCY_KEY`, `400 VALIDATION_FAILED`, `409` (slot capacity exceeded), `422` (IST cutoff passed or currency unavailable).

#### `GET /api/v1/donations/track?ref=ACT-2026-8F92A1`
- **Auth:** Public
- **Query Params:** `ref: string` (**required**)
- **Success (`200`):** Public order status + per-item `RitualFulfillment` timeline (`QUEUED | SCHEDULED | EXECUTED | PROOF_SENT`, `assignedDistrict`, `executedAt`, `proofMediaUrls`).
- **Errors:** `400 MISSING_REF`, `404 ORDER_NOT_FOUND`

#### Public CMS, Transparency & Tracking Config
| Method & Path | Auth | Success (`200`) |
| :--- | :--- | :--- |
| `GET /api/v1/cms/pages/:slug` | Public | Published `CmsPageDTO` (`404 PAGE_NOT_FOUND`) |
| `GET /api/v1/cms/stories` | Public | `ImpactStoryDTO[]` (latest 30 published) |
| `GET /api/v1/cms/transparency/summary?fy=2026-2027` | Public | `{ fiscalYear, fcraAdminExpenseRatioPct, fcraAdminCapPct: 20, isWithinFcraCap, directExecutionOnly: true, totalDonationsInrMinor, totalDonationsCount }` |
| `GET /api/v1/cms/config/tracking` | Public | `{ metaPixelId, metaGraphApiVersion, supportedCurrencies }` |
| `POST /api/revalidate` (Next.js App) | `x-revalidate-secret` | `{ revalidated: true, path }` |

---

### 4.3 Donor Portal Endpoints
All routes require `Authorization: Bearer <donorAccessToken>`.

| Method & Path | Params | Success (`200`) | Key Errors |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/donor/donations` | None | `DonationOrderDTO[]` (includes line items, fulfillment proofs & compliance receipt serial) | `401` |
| `GET /api/v1/donor/donations/:publicRef/receipt` | `publicRef` | Binary `application/pdf` stream (`ActFoundations-<ref>.pdf`) | `401`, `404` |
| `POST /api/v1/donor/donations/:publicRef/receipt/resend` | `publicRef` | `{ resent: true }` (re-sends PDF via Resend) | `401`, `404` |
| `GET /api/v1/donor/subscriptions` | None | Active/past recurring `DonationOrderDTO[]` | `401` |
| `POST /api/v1/donor/subscriptions/:subId/cancel` | `subId` | `{ subscriptionId, status: "canceled" }` | `401`, `404` |

---

### 4.4 Admin Operations, Proof Loop & Compliance Endpoints
All routes require Staff Bearer JWT + RBAC per Section 2.2.

| Method & Path | Roles | Params / Body | Success (`200`/`201`) |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/admin/dashboard/kpis` | All Staff | None | `{ totalRaisedInrMinor, paidOrdersCount, pendingFulfillmentsCount, fcraHighValueFlagsCount, fcraAdminExpenseRatioPct, fcraAdminExpenseAlert }` |
| `GET /api/v1/admin/reports/donations` | `SUPER_ADMIN`, `FINANCE_COMPLIANCE`, `CAMPAIGN_MANAGER` | Query: `status?`, `fundTag?`, `currency?`, `search?`, `format=json\|csv` | `DonationOrderDTO[]` or `text/csv` attachment |
| `POST /api/v1/admin/donations/manual` | `SUPER_ADMIN`, `FINANCE_COMPLIANCE` | Body: donor info, `donorNationality`, `donorCountry`, `donorPan?`, `currency`, `causeId`, `fundTag`, `amountMinor`, `wireReference`, `kycNotes?` | `201` `DonationOrderDTO` + `ComplianceRecordDTO` |
| `GET /api/v1/admin/reports/fcra-export` | `SUPER_ADMIN`, `FINANCE_COMPLIANCE` | Query: `format=json\|csv` | Foreign `ComplianceRecord[]` (includes purpose codes, Indian states, `exceeds50kInrThreshold`, `isDirectExecution`) or CSV |
| `GET /api/v1/admin/fulfillments` | All Staff (`FIELD_COORDINATOR` auto-scoped to `assignedState`) | Query: `status?`, `state?`, `district?` | `RitualFulfillmentDTO[]` with order & cause details |
| `PATCH /api/v1/admin/fulfillments/bulk-assign` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER` | Body: `{ fulfillmentIds: string[], coordinatorId: string, assignedDistrict: string, scheduledFor?: string }` | `{ updatedCount: number }` |
| `PATCH /api/v1/admin/fulfillments/:id` | All Staff | Body: `{ status?, assignedDistrict?, coordinatorId?, coordinatorNotes?, geoLat?, geoLng? }` | Updated `RitualFulfillmentDTO` |
| `POST /api/v1/admin/fulfillments/:id/proof` | All Staff | `multipart/form-data` field `media` (up to 5 photos/videos, max 50 MB raw each) | Updated `RitualFulfillmentDTO` (`status: EXECUTED`, populated `proofMediaUrls` + `whatsappMediaUrls`) |
| `POST /api/v1/admin/fulfillments/:id/dispatch-proof` | All Staff | None (also used for **retry** if dispatch failed) | `{ queued: true, fulfillmentId }` |
| `POST /api/v1/admin/users` | `SUPER_ADMIN` | Body: `{ email, password, firstName, lastName, role, assignedState? }` | `201` Staff user profile |

---

### 4.5 CMS & Tracking Diagnostics Endpoints

| Method & Path | Roles | Params / Body | Success (`200`/`201`) |
| :--- | :--- | :--- | :--- |
| `POST /api/v1/admin/causes` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER` | Full `Cause` + `tiers` payload | `201` `CauseDTO` |
| `PATCH /api/v1/admin/causes/:id` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER` | Partial `Cause` fields | `200` `CauseDTO` |
| `GET /api/v1/admin/cms/pages` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER` | None | `CmsPageDTO[]` |
| `PUT /api/v1/admin/cms/pages/:slug` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER` | `{ title, blocks: CmsBlock[], seoTitle?, seoDescription?, isPublished }` | `200` `CmsPageDTO` (triggers Next.js `POST /api/revalidate` when `isPublished: true`) |
| `POST /api/v1/admin/cms/stories` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER` | `ImpactStory` payload | `201` `ImpactStoryDTO` |
| `GET /api/v1/admin/diagnostics/meta-capi` | `SUPER_ADMIN`, `CAMPAIGN_MANAGER`, `FINANCE_COMPLIANCE` | None | Latest 100 `MetaCapiLogDTO[]` |

---

## 5. Webhooks, Meta Pixel + CAPI Deduplication & WhatsApp Proof Flow

### 5.1 Payment Webhooks (`POST /api/v1/webhooks/stripe` & `POST /api/v1/webhooks/razorpay`)
1. **Raw Body Verification:** Mounted before `express.json()` using `express.raw({ type: 'application/json' })`.
   - **Stripe:** Verified via `stripe.webhooks.constructEvent(rawBody, Stripe-Signature, STRIPE_WEBHOOK_SECRET)`. Handles `payment_intent.succeeded`.
   - **Razorpay:** Verified via timing-safe HMAC-SHA256 (`X-Razorpay-Signature` vs `RAZORPAY_WEBHOOK_SECRET`). Handles `payment.captured`.
2. **Idempotent Atomic Finalization (Prisma `$transaction`):**
   - Ignores if `order.paymentStatus === 'PAID'`.
   - Marks `DonationOrder` as `PAID` with `gatewayPaymentId` and `paidAt`.
   - Increments `Cause.soldSlots` by `item.slotsReserved` for each line item.
   - Increments `PeerFundraiser.raisedMinor` if linked.
   - Assigns sequential FY `ComplianceRecord.receiptSerialNumber` (`ACT/<FY>/<REF6>`).
3. **Async BullMQ `post-payment` Job (3 retries, exponential backoff 5s):**
   - Generates itemized PDF receipt (80G or FCRA disclosure) via `PDFKit`.
   - Sends receipt email with PDF attachment via Resend/SMTP.
   - Sends approved WhatsApp Cloud API utility template `act_donation_confirmed` if `donorPhone` is present.
   - Fires server-side **Meta Conversions API (`v27.0`)** `Donate` event.

### 5.2 Meta Pixel + Conversions API (`v27.0`) Deduplication Contract
1. **Browser (Next.js):**
   - Generates `eventId = generateMetaEventId('act')` on checkout initiation.
   - Captures `_fbp` and `_fbc` cookies + URL `fbclid`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`.
   - Passes `metaEventId`, `fbp`, `fbc`, `fbclid`, UTMs, and `marketingConsent` in `POST /api/v1/donations/intent`.
   - On payment success (when `marketingConsent === true`), fires:
     ```js
     fbq('track', 'Donate', { currency, value: totalMinor / 100, order_id: publicRef }, { eventID: metaEventId });
     ```
2. **Server (Express Worker):**
   - Posts to `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${META_PIXEL_ID}/events` (`META_GRAPH_API_VERSION=v27.0`).
   - Uses the **exact same `event_id`** (`order.metaEventId`) for Meta deduplication.
   - Normalizes (lowercase, trimmed) and **SHA-256 hashes** all PII: `em`, `ph` (digits only), `fn`, `ln`, `country`.
   - Sends raw `fbp`, `fbc`, `client_ip_address`, `client_user_agent`, `custom_data.currency`, `custom_data.value`, `custom_data.order_id`.
   - Records response/errors in `MetaCapiLog` for Admin diagnostics.

### 5.3 Proof Upload Modal + WhatsApp Cloud API & Email Flow
1. **Upload & Auto-Compression (`POST /api/v1/admin/fulfillments/:id/proof`):**
   - Accepts up to 5 files (`multipart/form-data`, field `media`, raw upload limit `50 MB`).
   - Cloudinary eager transformation automatically generates WhatsApp-safe assets under **15 MB**:
     - **Video:** H.264 `.mp4`, `900k` bitrate, `720px` max width ($\le 14.5\text{ MB}$).
     - **Image:** `jpg`, `quality: auto:good`, `1440px` max width.
   - Persists both `proofMediaUrls` (original high-res) and `whatsappMediaUrls` (compressed) and advances status to `EXECUTED`.
2. **Dispatch & Retry (`POST /api/v1/admin/fulfillments/:id/dispatch-proof`):**
   - Marks `whatsappDispatchStatus = 'QUEUED'`, `emailDispatchStatus = 'QUEUED'` and enqueues BullMQ `proof-dispatch` job (3 retries, exponential backoff 5s).
   - Worker delivers WhatsApp Cloud API template `act_ritual_proof_delivered` (header `image` or `video` using `whatsappMediaUrls[0]`) + Resend email with all `proofMediaUrls`.
   - On completion, marks `status = 'PROOF_SENT'` and sets `proofSentAt`. If a channel fails after retries, admins inspect `dispatchError` in the fulfillment table and re-trigger `POST /api/v1/admin/fulfillments/:id/dispatch-proof`.
