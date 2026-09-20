-- Automation (month 2): stops/targets evaluated on bars, limit orders resting in
-- queued_orders, the auto square-off penalty on the breakdown, corporate actions
-- ingested from Yahoo. Additive: new nullable/defaulted columns and one unique index.
ALTER TABLE "charge_breakdowns" ADD COLUMN "squareoff_penalty_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "corporate_actions" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "stops_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "sl_widened" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "queued_orders" ADD COLUMN "order_type" text DEFAULT 'MARKET' NOT NULL;--> statement-breakpoint
ALTER TABLE "queued_orders" ADD COLUMN "limit_price_paise" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX "corporate_actions_unique_idx" ON "corporate_actions" USING btree ("instrument_id","action_type","ex_date");