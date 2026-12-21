ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "save_offer_claimed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "save_offer_code" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "trial_claims" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL UNIQUE,
  "ip_hash" text NOT NULL UNIQUE,
  "organization_id" text REFERENCES "public"."organization"("id") ON DELETE set null,
  "claimed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "billing_save_offers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL UNIQUE REFERENCES "public"."organization"("id") ON DELETE cascade,
  "user_id" text NOT NULL,
  "subscription_id" text NOT NULL,
  "code" text NOT NULL,
  "discount_percent" integer NOT NULL,
  "cycles" integer NOT NULL,
  "claimed_at" timestamp with time zone DEFAULT now() NOT NULL
);
