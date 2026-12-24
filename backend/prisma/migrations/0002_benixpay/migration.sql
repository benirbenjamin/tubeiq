-- Add purchased credits balance and BenixPay payment orders
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "purchasedCredits" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "PaymentOrder" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "tier" "PlanTier",
  "credits" INTEGER NOT NULL DEFAULT 0,
  "amountUsd" DOUBLE PRECISION NOT NULL,
  "amountRwf" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'RWF',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "provider" TEXT NOT NULL DEFAULT 'benixpay',
  "providerTransactionId" TEXT,
  "checkoutUrl" TEXT,
  "metadata" JSONB,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PaymentOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaymentOrder_reference_key" ON "PaymentOrder"("reference");
CREATE INDEX IF NOT EXISTS "PaymentOrder_userId_idx" ON "PaymentOrder"("userId");
CREATE INDEX IF NOT EXISTS "PaymentOrder_status_idx" ON "PaymentOrder"("status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PaymentOrder_userId_fkey'
  ) THEN
    ALTER TABLE "PaymentOrder"
      ADD CONSTRAINT "PaymentOrder_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
