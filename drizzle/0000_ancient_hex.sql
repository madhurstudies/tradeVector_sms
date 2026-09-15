CREATE TABLE "analytics_cache" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "charge_breakdowns" (
	"trade_id" bigint PRIMARY KEY NOT NULL,
	"brokerage_paise" bigint DEFAULT 0 NOT NULL,
	"stt_paise" bigint DEFAULT 0 NOT NULL,
	"exchange_txn_paise" bigint DEFAULT 0 NOT NULL,
	"sebi_fee_paise" bigint DEFAULT 0 NOT NULL,
	"stamp_duty_paise" bigint DEFAULT 0 NOT NULL,
	"gst_paise" bigint DEFAULT 0 NOT NULL,
	"dp_charge_paise" bigint DEFAULT 0 NOT NULL,
	"slippage_cost_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint NOT NULL,
	"profile_version" integer NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "charge_profiles" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"name" text DEFAULT 'Zerodha defaults' NOT NULL,
	"brokerage_del_bps" numeric DEFAULT '0' NOT NULL,
	"brokerage_intra_bps" numeric DEFAULT '3' NOT NULL,
	"brokerage_intra_cap_paise" bigint DEFAULT 2000 NOT NULL,
	"stt_delivery_bps" numeric DEFAULT '10' NOT NULL,
	"stt_intraday_sell_bps" numeric DEFAULT '2.5' NOT NULL,
	"exch_txn_nse_bps" numeric DEFAULT '0.297' NOT NULL,
	"exch_txn_bse_bps" numeric DEFAULT '0.375' NOT NULL,
	"sebi_fee_bps" numeric DEFAULT '0.01' NOT NULL,
	"stamp_del_buy_bps" numeric DEFAULT '1.5' NOT NULL,
	"stamp_intra_buy_bps" numeric DEFAULT '0.3' NOT NULL,
	"gst_pct" numeric DEFAULT '18' NOT NULL,
	"dp_charge_paise" bigint DEFAULT 1300 NOT NULL,
	"dp_gst_applies" boolean DEFAULT true NOT NULL,
	"dp_enabled" boolean DEFAULT true NOT NULL,
	"slippage_bps" numeric DEFAULT '5' NOT NULL,
	"squareoff_penalty_paise" bigint DEFAULT 5000 NOT NULL,
	"mis_leverage" numeric DEFAULT '5' NOT NULL,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "corporate_actions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"instrument_id" bigint NOT NULL,
	"action_type" text NOT NULL,
	"ex_date" date NOT NULL,
	"ratio_from" integer,
	"ratio_to" integer,
	"amount_paise" bigint,
	"notes" text,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"snapshot_date" date NOT NULL,
	"cash_paise" bigint DEFAULT 0 NOT NULL,
	"holdings_value_paise" bigint DEFAULT 0 NOT NULL,
	"total_equity_paise" bigint DEFAULT 0 NOT NULL,
	"realised_pnl_paise" bigint DEFAULT 0 NOT NULL,
	"unrealised_pnl_paise" bigint DEFAULT 0 NOT NULL,
	"charges_paid_paise" bigint DEFAULT 0 NOT NULL,
	"nifty_close" numeric,
	"is_seed_data" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fund_transactions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"txn_type" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"note" text,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instruments" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"exchange" text NOT NULL,
	"yahoo_symbol" text NOT NULL,
	"isin" text,
	"company_name" text NOT NULL,
	"series" text,
	"lot_size" integer DEFAULT 1 NOT NULL,
	"tick_size_paise" integer DEFAULT 5 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"delisted_on" date,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"job_name" text NOT NULL,
	"trading_day" date NOT NULL,
	"status" text NOT NULL,
	"detail" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"order_id" bigint NOT NULL,
	"user_id" uuid NOT NULL,
	"thesis" text NOT NULL,
	"setup_tag" text,
	"conviction" integer,
	"emotion_pre" text,
	"emotion_post" text,
	"mistakes" text[],
	"lesson" text,
	"locked_at" timestamp with time zone,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"entry_type" text NOT NULL,
	"amount_paise" bigint NOT NULL,
	"balance_after" bigint NOT NULL,
	"reference_type" text,
	"reference_id" bigint,
	"description" text,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_holidays" (
	"holiday_date" date PRIMARY KEY NOT NULL,
	"exchange" text DEFAULT 'NSE' NOT NULL,
	"description" text
);
--> statement-breakpoint
CREATE TABLE "order_modifications" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"order_id" bigint NOT NULL,
	"field_changed" text NOT NULL,
	"old_value_paise" bigint,
	"new_value_paise" bigint,
	"reason" text,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"instrument_id" bigint NOT NULL,
	"side" text NOT NULL,
	"product" text NOT NULL,
	"order_type" text NOT NULL,
	"quantity" integer NOT NULL,
	"limit_price_paise" bigint,
	"trigger_price_paise" bigint,
	"stoploss_paise" bigint,
	"target_paise" bigint,
	"status" text NOT NULL,
	"rejection_reason" text,
	"placed_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"parent_order_id" bigint,
	"is_seed_data" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "positions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"instrument_id" bigint NOT NULL,
	"product" text NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"quantity" integer NOT NULL,
	"avg_entry_paise" bigint NOT NULL,
	"avg_exit_paise" bigint,
	"realised_pnl_paise" bigint,
	"total_charges_paise" bigint DEFAULT 0 NOT NULL,
	"net_pnl_paise" bigint,
	"planned_sl_paise" bigint,
	"planned_target_paise" bigint,
	"risk_per_share_paise" bigint,
	"r_multiple" numeric,
	"exit_reason" text,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"holding_period_sec" bigint,
	"trade_style" text,
	"is_seed_data" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_cache" (
	"instrument_id" bigint PRIMARY KEY NOT NULL,
	"ltp_paise" bigint NOT NULL,
	"prev_close_paise" bigint,
	"day_open_paise" bigint,
	"day_high_paise" bigint,
	"day_low_paise" bigint,
	"volume" bigint,
	"quote_time" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"source" text DEFAULT 'yahoo' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trades" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"order_id" bigint NOT NULL,
	"user_id" uuid NOT NULL,
	"instrument_id" bigint NOT NULL,
	"position_id" bigint,
	"side" text NOT NULL,
	"product" text NOT NULL,
	"quantity" integer NOT NULL,
	"fill_price_paise" bigint NOT NULL,
	"reference_ltp_paise" bigint,
	"quote_time" timestamp with time zone,
	"turnover_paise" bigint NOT NULL,
	"executed_at" timestamp with time zone NOT NULL,
	"fill_method" text DEFAULT 'live_ltp' NOT NULL,
	"is_voided" boolean DEFAULT false NOT NULL,
	"void_reason" text,
	"is_seed_data" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text,
	"base_currency" text DEFAULT 'INR' NOT NULL,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"theme_preference" text DEFAULT 'system' NOT NULL,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "watchlist_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"watchlist_id" bigint NOT NULL,
	"instrument_id" bigint NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "watchlists" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_seed_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "analytics_cache" ADD CONSTRAINT "analytics_cache_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charge_breakdowns" ADD CONSTRAINT "charge_breakdowns_trade_id_trades_id_fk" FOREIGN KEY ("trade_id") REFERENCES "public"."trades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charge_profiles" ADD CONSTRAINT "charge_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "corporate_actions" ADD CONSTRAINT "corporate_actions_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_snapshots" ADD CONSTRAINT "daily_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_transactions" ADD CONSTRAINT "fund_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_modifications" ADD CONSTRAINT "order_modifications_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_cache" ADD CONSTRAINT "price_cache_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_watchlist_id_watchlists_id_fk" FOREIGN KEY ("watchlist_id") REFERENCES "public"."watchlists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist_items" ADD CONSTRAINT "watchlist_items_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "public"."instruments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlists" ADD CONSTRAINT "watchlists_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "charge_profiles_user_idx" ON "charge_profiles" USING btree ("user_id","is_active");--> statement-breakpoint
CREATE INDEX "corporate_actions_instrument_idx" ON "corporate_actions" USING btree ("instrument_id","ex_date");--> statement-breakpoint
CREATE UNIQUE INDEX "snapshot_user_date_idx" ON "daily_snapshots" USING btree ("user_id","snapshot_date");--> statement-breakpoint
CREATE INDEX "fund_txn_user_idx" ON "fund_transactions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "instruments_symbol_exchange_idx" ON "instruments" USING btree ("symbol","exchange");--> statement-breakpoint
CREATE INDEX "instruments_symbol_idx" ON "instruments" USING btree ("symbol");--> statement-breakpoint
CREATE INDEX "instruments_isin_idx" ON "instruments" USING btree ("isin");--> statement-breakpoint
CREATE UNIQUE INDEX "job_runs_name_day_idx" ON "job_runs" USING btree ("job_name","trading_day");--> statement-breakpoint
CREATE UNIQUE INDEX "journal_order_idx" ON "journal_entries" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "journal_user_idx" ON "journal_entries" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ledger_user_created_idx" ON "ledger_entries" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "order_mods_order_idx" ON "order_modifications" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_user_placed_idx" ON "orders" USING btree ("user_id","placed_at");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "positions_user_status_idx" ON "positions" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "positions_user_closed_idx" ON "positions" USING btree ("user_id","closed_at");--> statement-breakpoint
CREATE INDEX "trades_user_executed_idx" ON "trades" USING btree ("user_id","executed_at");--> statement-breakpoint
CREATE INDEX "trades_instrument_executed_idx" ON "trades" USING btree ("instrument_id","executed_at");--> statement-breakpoint
CREATE INDEX "trades_position_idx" ON "trades" USING btree ("position_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "watchlist_item_unique_idx" ON "watchlist_items" USING btree ("watchlist_id","instrument_id");--> statement-breakpoint
CREATE INDEX "watchlists_user_idx" ON "watchlists" USING btree ("user_id");