-- Queued (after-hours) orders — Charter §5.1 PENDING → QUEUED → OPEN.
-- Additive: one new table, no change to existing rows. Applied to production
-- with `drizzle-kit migrate` after a snapshot (docs/deployment.md §6).
CREATE TABLE "queued_orders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"instrument_id" bigint NOT NULL,
	"side" text NOT NULL,
	"product" text NOT NULL,
	"quantity" integer NOT NULL,
	"stoploss_paise" bigint,
	"target_paise" bigint,
	"thesis" text NOT NULL,
	"setup_tag" text,
	"conviction" integer,
	"emotion_pre" text,
	"mistakes" text[],
	"lesson" text,
	"reference_ltp_paise" bigint NOT NULL,
	"quote_time" timestamp with time zone NOT NULL,
	"estimated_net_paise" bigint NOT NULL,
	"queued_at" timestamp with time zone NOT NULL,
	"execute_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"resolved_at" timestamp with time zone,
	"order_id" bigint,
	"resolution" text,
	"is_seed_data" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "queued_orders" ADD CONSTRAINT "queued_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queued_orders" ADD CONSTRAINT "queued_orders_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queued_orders" ADD CONSTRAINT "queued_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "queued_orders_user_idx" ON "queued_orders" USING btree ("user_id","queued_at");--> statement-breakpoint
CREATE INDEX "queued_orders_status_idx" ON "queued_orders" USING btree ("status","execute_at");