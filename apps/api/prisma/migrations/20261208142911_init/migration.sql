-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'FINANCE_COMPLIANCE', 'CAMPAIGN_MANAGER', 'FIELD_COORDINATOR', 'DONOR');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('USD', 'GBP', 'EUR', 'AED', 'SAR', 'MYR', 'INR');

-- CreateEnum
CREATE TYPE "CauseCategory" AS ENUM ('CORE_ISLAMIC_SEASONAL', 'SADAQAH_JARIYAH', 'FOOD_HUNGER_RELIEF', 'SOCIAL_EDUCATION_WELFARE', 'HEALTHCARE_RELIEF');

-- CreateEnum
CREATE TYPE "PaymentGateway" AS ENUM ('STRIPE', 'RAZORPAY', 'MANUAL_WIRE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "FulfillmentStatus" AS ENUM ('QUEUED', 'SCHEDULED', 'EXECUTED', 'PROOF_SENT');

-- CreateEnum
CREATE TYPE "DispatchStatus" AS ENUM ('NOT_SENT', 'QUEUED', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "ExecutionMode" AS ENUM ('DIRECT_EXECUTION');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'DONOR',
    "passwordHash" TEXT,
    "totpSecret" TEXT,
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "assignedState" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OtpToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cause" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "description" TEXT NOT NULL,
    "category" "CauseCategory" NOT NULL,
    "fundTag" TEXT NOT NULL DEFAULT 'GENERAL',
    "isRecurringEligible" BOOLEAN NOT NULL DEFAULT false,
    "requiresRitualData" BOOLEAN NOT NULL DEFAULT false,
    "fcraPurposeCode" TEXT NOT NULL,
    "targetIndianState" TEXT NOT NULL,
    "executionMode" "ExecutionMode" NOT NULL DEFAULT 'DIRECT_EXECUTION',
    "is80gEligible" BOOLEAN NOT NULL DEFAULT true,
    "maxSlotCapacity" INTEGER,
    "soldSlots" INTEGER NOT NULL DEFAULT 0,
    "istCutoffAt" TIMESTAMP(3),
    "hijriLabel" TEXT,
    "gregorianLabel" TEXT,
    "heroImageUrl" TEXT,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CauseTier" (
    "id" TEXT NOT NULL,
    "causeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "slotsCost" INTEGER NOT NULL DEFAULT 1,
    "pricesMinor" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CauseTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeerFundraiser" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "causeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "inMemoryOf" TEXT,
    "story" TEXT NOT NULL,
    "goalCurrency" "Currency" NOT NULL DEFAULT 'USD',
    "goalMinor" INTEGER NOT NULL,
    "raisedMinor" INTEGER NOT NULL DEFAULT 0,
    "isApproved" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PeerFundraiser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DonationOrder" (
    "id" TEXT NOT NULL,
    "publicRef" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "donorId" TEXT,
    "fundraiserId" TEXT,
    "donorEmail" TEXT NOT NULL,
    "donorPhone" TEXT,
    "donorFirstName" TEXT NOT NULL,
    "donorLastName" TEXT NOT NULL,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "currency" "Currency" NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "fxRateToInr" DECIMAL(12,6) NOT NULL,
    "inrEquivalentMinor" INTEGER NOT NULL,
    "gateway" "PaymentGateway" NOT NULL,
    "gatewayOrderId" TEXT,
    "gatewayPaymentId" TEXT,
    "gatewaySubId" TEXT,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "metaEventId" TEXT NOT NULL,
    "fbp" TEXT,
    "fbc" TEXT,
    "fbclid" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "utmTerm" TEXT,
    "clientIp" TEXT,
    "clientUserAgent" TEXT,
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "receiptUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DonationOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DonationLineItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "causeId" TEXT NOT NULL,
    "tierId" TEXT,
    "fundTag" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitAmountMinor" INTEGER NOT NULL,
    "totalAmountMinor" INTEGER NOT NULL,
    "slotsReserved" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DonationLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RitualFulfillment" (
    "id" TEXT NOT NULL,
    "lineItemId" TEXT NOT NULL,
    "beneficiaryNamesForDua" TEXT[],
    "animalOrShareOption" TEXT,
    "preferredIndianState" TEXT,
    "assignedDistrict" TEXT,
    "specialInstructions" TEXT,
    "coordinatorId" TEXT,
    "status" "FulfillmentStatus" NOT NULL DEFAULT 'QUEUED',
    "whatsappDispatchStatus" "DispatchStatus" NOT NULL DEFAULT 'NOT_SENT',
    "emailDispatchStatus" "DispatchStatus" NOT NULL DEFAULT 'NOT_SENT',
    "dispatchError" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "executedAt" TIMESTAMP(3),
    "proofSentAt" TIMESTAMP(3),
    "proofMediaUrls" TEXT[],
    "whatsappMediaUrls" TEXT[],
    "geoLat" DECIMAL(9,6),
    "geoLng" DECIMAL(9,6),
    "coordinatorNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RitualFulfillment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceRecord" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "isForeignContribution" BOOLEAN NOT NULL,
    "donorNationality" TEXT NOT NULL,
    "donorCountry" TEXT NOT NULL,
    "donorAddress" TEXT,
    "donorPan" TEXT,
    "kycNotes" TEXT,
    "fcraPurposeCodes" TEXT[],
    "targetIndianStates" TEXT[],
    "isDirectExecution" BOOLEAN NOT NULL DEFAULT true,
    "exceeds50kInrThreshold" BOOLEAN NOT NULL DEFAULT false,
    "is80gEligible" BOOLEAN NOT NULL DEFAULT false,
    "receiptSerialNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseLedger" (
    "id" TEXT NOT NULL,
    "fiscalYear" TEXT NOT NULL,
    "isFcraAccount" BOOLEAN NOT NULL,
    "isAdminExpense" BOOLEAN NOT NULL,
    "category" TEXT NOT NULL,
    "amountInrMinor" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "incurredAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsPage" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "blocks" JSONB NOT NULL,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CmsPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImpactStory" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "indianState" TEXT NOT NULL,
    "coverImageUrl" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImpactStory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaCapiLog" (
    "id" TEXT NOT NULL,
    "orderId" TEXT,
    "eventName" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "apiVersion" TEXT NOT NULL DEFAULT 'v27.0',
    "httpStatus" INTEGER NOT NULL,
    "success" BOOLEAN NOT NULL,
    "responseBody" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaCapiLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundTagConfig" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "showInNav" BOOLEAN NOT NULL DEFAULT false,
    "navHref" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isZakatRingFenced" BOOLEAN NOT NULL DEFAULT false,
    "requiresRitualProof" BOOLEAN NOT NULL DEFAULT false,
    "defaultFcraPurposeCode" TEXT,
    "badgeColor" TEXT NOT NULL DEFAULT '#14532D',
    "isSystemLocked" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundTagConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_isActive_idx" ON "User"("role", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE INDEX "OtpToken_userId_expiresAt_idx" ON "OtpToken"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Cause_slug_key" ON "Cause"("slug");

-- CreateIndex
CREATE INDEX "Cause_slug_isPublished_idx" ON "Cause"("slug", "isPublished");

-- CreateIndex
CREATE INDEX "Cause_fundTag_category_idx" ON "Cause"("fundTag", "category");

-- CreateIndex
CREATE INDEX "CauseTier_causeId_idx" ON "CauseTier"("causeId");

-- CreateIndex
CREATE UNIQUE INDEX "PeerFundraiser_slug_key" ON "PeerFundraiser"("slug");

-- CreateIndex
CREATE INDEX "PeerFundraiser_slug_isActive_idx" ON "PeerFundraiser"("slug", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DonationOrder_publicRef_key" ON "DonationOrder"("publicRef");

-- CreateIndex
CREATE UNIQUE INDEX "DonationOrder_idempotencyKey_key" ON "DonationOrder"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "DonationOrder_gatewayOrderId_key" ON "DonationOrder"("gatewayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "DonationOrder_gatewayPaymentId_key" ON "DonationOrder"("gatewayPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "DonationOrder_metaEventId_key" ON "DonationOrder"("metaEventId");

-- CreateIndex
CREATE INDEX "DonationOrder_publicRef_idx" ON "DonationOrder"("publicRef");

-- CreateIndex
CREATE INDEX "DonationOrder_paymentStatus_paidAt_idx" ON "DonationOrder"("paymentStatus", "paidAt");

-- CreateIndex
CREATE INDEX "DonationOrder_donorEmail_idx" ON "DonationOrder"("donorEmail");

-- CreateIndex
CREATE INDEX "DonationLineItem_orderId_idx" ON "DonationLineItem"("orderId");

-- CreateIndex
CREATE INDEX "DonationLineItem_causeId_fundTag_idx" ON "DonationLineItem"("causeId", "fundTag");

-- CreateIndex
CREATE UNIQUE INDEX "RitualFulfillment_lineItemId_key" ON "RitualFulfillment"("lineItemId");

-- CreateIndex
CREATE INDEX "RitualFulfillment_status_preferredIndianState_assignedDistr_idx" ON "RitualFulfillment"("status", "preferredIndianState", "assignedDistrict");

-- CreateIndex
CREATE INDEX "RitualFulfillment_coordinatorId_status_idx" ON "RitualFulfillment"("coordinatorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ComplianceRecord_orderId_key" ON "ComplianceRecord"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "ComplianceRecord_receiptSerialNumber_key" ON "ComplianceRecord"("receiptSerialNumber");

-- CreateIndex
CREATE INDEX "ComplianceRecord_isForeignContribution_exceeds50kInrThresho_idx" ON "ComplianceRecord"("isForeignContribution", "exceeds50kInrThreshold");

-- CreateIndex
CREATE INDEX "ComplianceRecord_receiptSerialNumber_idx" ON "ComplianceRecord"("receiptSerialNumber");

-- CreateIndex
CREATE INDEX "ExpenseLedger_fiscalYear_isFcraAccount_isAdminExpense_idx" ON "ExpenseLedger"("fiscalYear", "isFcraAccount", "isAdminExpense");

-- CreateIndex
CREATE UNIQUE INDEX "CmsPage_slug_key" ON "CmsPage"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ImpactStory_slug_key" ON "ImpactStory"("slug");

-- CreateIndex
CREATE INDEX "ImpactStory_isPublished_publishedAt_idx" ON "ImpactStory"("isPublished", "publishedAt");

-- CreateIndex
CREATE INDEX "MetaCapiLog_eventId_idx" ON "MetaCapiLog"("eventId");

-- CreateIndex
CREATE INDEX "MetaCapiLog_success_createdAt_idx" ON "MetaCapiLog"("success", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FundTagConfig_code_key" ON "FundTagConfig"("code");

-- CreateIndex
CREATE UNIQUE INDEX "FundTagConfig_slug_key" ON "FundTagConfig"("slug");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtpToken" ADD CONSTRAINT "OtpToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CauseTier" ADD CONSTRAINT "CauseTier_causeId_fkey" FOREIGN KEY ("causeId") REFERENCES "Cause"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeerFundraiser" ADD CONSTRAINT "PeerFundraiser_causeId_fkey" FOREIGN KEY ("causeId") REFERENCES "Cause"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PeerFundraiser" ADD CONSTRAINT "PeerFundraiser_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationOrder" ADD CONSTRAINT "DonationOrder_donorId_fkey" FOREIGN KEY ("donorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationOrder" ADD CONSTRAINT "DonationOrder_fundraiserId_fkey" FOREIGN KEY ("fundraiserId") REFERENCES "PeerFundraiser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationLineItem" ADD CONSTRAINT "DonationLineItem_causeId_fkey" FOREIGN KEY ("causeId") REFERENCES "Cause"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationLineItem" ADD CONSTRAINT "DonationLineItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DonationOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationLineItem" ADD CONSTRAINT "DonationLineItem_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "CauseTier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RitualFulfillment" ADD CONSTRAINT "RitualFulfillment_coordinatorId_fkey" FOREIGN KEY ("coordinatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RitualFulfillment" ADD CONSTRAINT "RitualFulfillment_lineItemId_fkey" FOREIGN KEY ("lineItemId") REFERENCES "DonationLineItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceRecord" ADD CONSTRAINT "ComplianceRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DonationOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaCapiLog" ADD CONSTRAINT "MetaCapiLog_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DonationOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
