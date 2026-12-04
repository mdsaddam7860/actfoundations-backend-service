# Act Foundations — Full-Stack Humanitarian & Islamic Giving Platform

Complete production monorepo for **Act Foundations** (India ground execution + international & domestic donors).

## Architecture
- `apps/api`: Express.js + TypeScript + PostgreSQL (Prisma ORM) + Redis/BullMQ + Stripe/Razorpay + Meta WhatsApp Cloud API + Resend + Meta CAPI `v27.0` + PDFKit Receipts.
- `apps/web`: Next.js 15 App Router + Tailwind CSS with Dual Design System:
  - `(public)` **Organic Editorial** (`#FAF8F5`, `#F2ECE1`, `#14532D`, `#D97706`, Newsreader + Plus Jakarta Sans).
  - `(admin)` **Clean Minimalist / Utility** (`#F8FAFC`, crisp white cards, high-density tables).
- `packages/shared`: Shared Zod schemas, currency helpers, FCRA constants, and Zakat calculation engine.

## Quick Start
1. Copy `.env.example` to `.env` (and `apps/api/.env` / `apps/web/.env.local`).
2. Start PostgreSQL & Redis:
   ```bash
   docker compose up -d
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Push Prisma schema and seed initial staff & causes:
   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   npm run prisma:seed
   ```
5. Run API and Web concurrently:
   ```bash
   npm run dev:api
   npm run dev:web
   ```

## Off-Page SEO & Google for Nonprofits Readiness
- Organization/NGO JSON-LD injected on all public routes with Indian headquarters schema.
- Dedicated India-focused landing routes (`/qurbani-in-india`, `/aqiqah-in-india`, `/zakat-in-india`, `/ramadan-in-india`, `/water-wells-india`, `/orphan-sponsorship-india`, `/transparency`, `/track`, `/portal`, `/fundraise/[slug]`).
- Dynamic `sitemap.ts` and `robots.ts` blocking `/admin` and `/api`.
- Public `/transparency` page includes 12A/80G/FCRA disclosures, direct-execution policy, and live 20% administrative expense ratio compliance to satisfy Google for Nonprofits, Google Ad Grants, and charity directory verification.
