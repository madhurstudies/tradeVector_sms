/**
 * Full schema per Charter §9.
 *
 * Every table from the charter is defined here, including columns for features
 * deferred past v0.1 (planned SL, r_multiple, emotion, conviction). Sprint plan
 * §2: adding a nullable column to an empty table is free; adding one to a table
 * holding 200 irreplaceable trades is a migration with a backfill decision.
 *
 * Conventions
 *  - Money: bigint paise, `mode: 'number'` (Paise is a branded number).
 *  - Rates: numeric, stored as basis points where the charter says bps.
 *  - Timestamps: timestamptz, stored UTC, rendered IST.
 *  - `isSeedData` marks anything a seed script created (Appendix D §D.11).
 */

import { relations } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Money column shorthand — bigint paise. */
const paiseCol = (name: string) => bigint(name, { mode: 'number' });

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// ══════════════════════════════════════════════════════════════════════════
// IDENTITY
// ══════════════════════════════════════════════════════════════════════════

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(), // argon2id
    displayName: text('display_name'),
    baseCurrency: text('base_currency').notNull().default('INR'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    themePreference: text('theme_preference').notNull().default('system'), // light|dark|system
    isSeedData: boolean('is_seed_data').notNull().default(false),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_email_lower_idx').on(t.email)],
);

// ══════════════════════════════════════════════════════════════════════════
// INSTRUMENT UNIVERSE
// ══════════════════════════════════════════════════════════════════════════

export const instruments = pgTable(
  'instruments',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    symbol: text('symbol').notNull(), // 'RELIANCE'
    exchange: text('exchange').notNull(), // 'NSE' | 'BSE'
    yahooSymbol: text('yahoo_symbol').notNull(), // 'RELIANCE.NS'
    isin: text('isin'), // DP charge grouping + corporate-action matching
    companyName: text('company_name').notNull(),
    series: text('series'), // 'EQ' | 'BE' | 'SM' ...
    lotSize: integer('lot_size').notNull().default(1),
    tickSizePaise: integer('tick_size_paise').notNull().default(5), // ₹0.05
    isActive: boolean('is_active').notNull().default(true),
    delistedOn: date('delisted_on'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('instruments_symbol_exchange_idx').on(t.symbol, t.exchange),
    index('instruments_symbol_idx').on(t.symbol),
    index('instruments_isin_idx').on(t.isin),
  ],
);

export const priceCache = pgTable('price_cache', {
  instrumentId: bigint('instrument_id', { mode: 'number' })
    .primaryKey()
    .references(() => instruments.id, { onDelete: 'cascade' }),
  ltpPaise: paiseCol('ltp_paise').notNull(),
  prevClosePaise: paiseCol('prev_close_paise'),
  dayOpenPaise: paiseCol('day_open_paise'),
  dayHighPaise: paiseCol('day_high_paise'),
  dayLowPaise: paiseCol('day_low_paise'),
  volume: bigint('volume', { mode: 'number' }),
  /** Source timestamp, NOT fetch time. This is what the delayed badge shows. */
  quoteTime: timestamp('quote_time', { withTimezone: true }).notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
  source: text('source').notNull().default('yahoo'),
});

export const marketHolidays = pgTable('market_holidays', {
  holidayDate: date('holiday_date').primaryKey(),
  exchange: text('exchange').notNull().default('NSE'),
  description: text('description'),
});

export const corporateActions = pgTable(
  'corporate_actions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    instrumentId: bigint('instrument_id', { mode: 'number' })
      .notNull()
      .references(() => instruments.id),
    actionType: text('action_type').notNull(), // SPLIT|BONUS|DIVIDEND|RIGHTS|MERGER|SYMBOL_CHANGE
    exDate: date('ex_date').notNull(),
    ratioFrom: integer('ratio_from'), // split 1:5 → from=1, to=5
    ratioTo: integer('ratio_to'),
    amountPaise: paiseCol('amount_paise'), // dividends
    notes: text('notes'),
    /** 'yahoo' (ingested from the chart endpoint's events) or 'manual' (Settings → Corporate actions). */
    source: text('source').notNull().default('manual'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('corporate_actions_instrument_idx').on(t.instrumentId, t.exDate),
    uniqueIndex('corporate_actions_unique_idx').on(t.instrumentId, t.actionType, t.exDate),
  ],
);

// ══════════════════════════════════════════════════════════════════════════
// MONEY
// ══════════════════════════════════════════════════════════════════════════

export const fundTransactions = pgTable(
  'fund_transactions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    txnType: text('txn_type').notNull(), // DEPOSIT | WITHDRAWAL
    amountPaise: paiseCol('amount_paise').notNull(),
    note: text('note'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('fund_txn_user_idx').on(t.userId, t.createdAt)],
);

/** APPEND ONLY. Never UPDATE. Corrections are new reversal rows. */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entryType: text('entry_type').notNull(),
    // DEPOSIT|WITHDRAWAL|TRADE_DEBIT|TRADE_CREDIT|CHARGE|DIVIDEND|AMC|SQUAREOFF_PENALTY
    amountPaise: paiseCol('amount_paise').notNull(), // signed: negative = debit
    balanceAfter: paiseCol('balance_after').notNull(), // running balance, for audit
    referenceType: text('reference_type'), // 'trade' | 'fund_txn' | ...
    referenceId: bigint('reference_id', { mode: 'number' }),
    description: text('description'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('ledger_user_created_idx').on(t.userId, t.createdAt)],
);

// ══════════════════════════════════════════════════════════════════════════
// CHARGES
// ══════════════════════════════════════════════════════════════════════════

export const chargeProfiles = pgTable(
  'charge_profiles',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(1),
    isActive: boolean('is_active').notNull().default(true),
    name: text('name').notNull().default('Zerodha defaults'),

    brokerageDelBps: numeric('brokerage_del_bps').notNull().default('0'),
    brokerageIntraBps: numeric('brokerage_intra_bps').notNull().default('3'), // 0.03%
    brokerageIntraCapPaise: paiseCol('brokerage_intra_cap_paise').notNull().default(2000), // ₹20
    sttDeliveryBps: numeric('stt_delivery_bps').notNull().default('10'), // 0.1%
    sttIntradaySellBps: numeric('stt_intraday_sell_bps').notNull().default('2.5'), // 0.025%
    exchTxnNseBps: numeric('exch_txn_nse_bps').notNull().default('0.297'),
    exchTxnBseBps: numeric('exch_txn_bse_bps').notNull().default('0.375'),
    ipftNseBps: numeric('ipft_nse_bps').notNull().default('0.01'), // NSE IPFT, ₹10/crore; BSE has none
    sebiFeeBps: numeric('sebi_fee_bps').notNull().default('0.01'), // ₹10/crore
    stampDelBuyBps: numeric('stamp_del_buy_bps').notNull().default('1.5'), // 0.015%
    stampIntraBuyBps: numeric('stamp_intra_buy_bps').notNull().default('0.3'), // 0.003%
    gstPct: numeric('gst_pct').notNull().default('18'),
    dpChargePaise: paiseCol('dp_charge_paise').notNull().default(1300), // ₹13
    dpGstApplies: boolean('dp_gst_applies').notNull().default(true),
    dpEnabled: boolean('dp_enabled').notNull().default(true),
    slippageBps: numeric('slippage_bps').notNull().default('5'),
    squareoffPenaltyPaise: paiseCol('squareoff_penalty_paise').notNull().default(5000), // ₹50
    misLeverage: numeric('mis_leverage').notNull().default('5'),

    isSeedData: boolean('is_seed_data').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('charge_profiles_user_idx').on(t.userId, t.isActive)],
);

/** Immutable snapshot, one per trade. */
export const chargeBreakdowns = pgTable('charge_breakdowns', {
  tradeId: bigint('trade_id', { mode: 'number' })
    .primaryKey()
    .references(() => trades.id),
  brokeragePaise: paiseCol('brokerage_paise').notNull().default(0),
  sttPaise: paiseCol('stt_paise').notNull().default(0),
  exchangeTxnPaise: paiseCol('exchange_txn_paise').notNull().default(0),
  sebiFeePaise: paiseCol('sebi_fee_paise').notNull().default(0),
  stampDutyPaise: paiseCol('stamp_duty_paise').notNull().default(0),
  gstPaise: paiseCol('gst_paise').notNull().default(0),
  dpChargePaise: paiseCol('dp_charge_paise').notNull().default(0),
  slippageCostPaise: paiseCol('slippage_cost_paise').notNull().default(0),
  /** Charter §4.4: ₹50 + GST when the broker's auto square-off closed the position. Inside `totalPaise`. */
  squareoffPenaltyPaise: paiseCol('squareoff_penalty_paise').notNull().default(0),
  totalPaise: paiseCol('total_paise').notNull(),
  profileVersion: integer('profile_version').notNull(),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
});

// ══════════════════════════════════════════════════════════════════════════
// TRADING
// ══════════════════════════════════════════════════════════════════════════

export const orders = pgTable(
  'orders',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    instrumentId: bigint('instrument_id', { mode: 'number' })
      .notNull()
      .references(() => instruments.id),
    side: text('side').notNull(), // BUY | SELL
    product: text('product').notNull(), // CNC | MIS
    orderType: text('order_type').notNull(), // MARKET|LIMIT|SL|SL_M|BRACKET
    quantity: integer('quantity').notNull(),
    limitPricePaise: paiseCol('limit_price_paise'),
    triggerPricePaise: paiseCol('trigger_price_paise'),
    stoplossPaise: paiseCol('stoploss_paise'),
    targetPaise: paiseCol('target_paise'),
    status: text('status').notNull(), // DRAFT|PENDING|QUEUED|OPEN|PARTIAL|FILLED|CANCELLED|REJECTED|EXPIRED
    rejectionReason: text('rejection_reason'),
    placedAt: timestamp('placed_at', { withTimezone: true }).notNull(), // SERVER TIME
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    parentOrderId: bigint('parent_order_id', { mode: 'number' }),
    isSeedData: boolean('is_seed_data').notNull().default(false),
  },
  (t) => [
    index('orders_user_placed_idx').on(t.userId, t.placedAt),
    index('orders_status_idx').on(t.status),
  ],
);

/** Did you move your stop loss? This table proves it. */
/**
 * Orders placed outside market hours, waiting for the next open (Charter §5.1
 * PENDING → QUEUED → OPEN). Not one of the append-only tables: a row here is
 * a request, not history. When the fill job runs it becomes an `orders` row
 * (FILLED or REJECTED) through `placeMarketOrder`, and the request records
 * which one; a cancel or an expiry is recorded the same way. The journal and
 * the plan are captured here at queue time and copied to the order untouched,
 * so the thesis is still written before the outcome is known.
 */
export const queuedOrders = pgTable(
  'queued_orders',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    instrumentId: bigint('instrument_id', { mode: 'number' })
      .notNull()
      .references(() => instruments.id),
    side: text('side').notNull(), // BUY | SELL
    product: text('product').notNull(), // CNC | MIS
    /** MARKET waits for the open; LIMIT rests until the price reaches `limitPricePaise` or the session ends. */
    orderType: text('order_type').notNull().default('MARKET'),
    limitPricePaise: paiseCol('limit_price_paise'),
    quantity: integer('quantity').notNull(),
    stoplossPaise: paiseCol('stoploss_paise'),
    targetPaise: paiseCol('target_paise'),
    thesis: text('thesis').notNull(),
    setupTag: text('setup_tag'),
    conviction: integer('conviction'),
    emotionPre: text('emotion_pre'),
    mistakes: text('mistakes').array(),
    lesson: text('lesson'),
    /** The last price the user saw when queueing, and its time — the estimate was built on it. */
    referenceLtpPaise: paiseCol('reference_ltp_paise').notNull(),
    quoteTime: timestamp('quote_time', { withTimezone: true }).notNull(),
    /** Estimated debit (BUY) or credit (SELL) at the reference price, for the cash reservation and the list. */
    estimatedNetPaise: paiseCol('estimated_net_paise').notNull(),
    queuedAt: timestamp('queued_at', { withTimezone: true }).notNull(), // SERVER TIME
    /** The 09:15 IST instant it is meant to fill at. Valid for that session only. */
    executeAt: timestamp('execute_at', { withTimezone: true }).notNull(),
    status: text('status').notNull(), // QUEUED | FILLED | REJECTED | CANCELLED | EXPIRED
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    /** The orders row this became, when FILLED or REJECTED. */
    orderId: bigint('order_id', { mode: 'number' }).references(() => orders.id),
    resolution: text('resolution'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
  },
  (t) => [
    index('queued_orders_user_idx').on(t.userId, t.queuedAt),
    index('queued_orders_status_idx').on(t.status, t.executeAt),
  ],
);

export const orderModifications = pgTable(
  'order_modifications',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fieldChanged: text('field_changed').notNull(), // 'stoploss'|'target'|'quantity'
    oldValuePaise: paiseCol('old_value_paise'),
    newValuePaise: paiseCol('new_value_paise'),
    reason: text('reason'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('order_mods_order_idx').on(t.orderId)],
);

/** Actual executions. APPEND ONLY. */
export const trades = pgTable(
  'trades',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    instrumentId: bigint('instrument_id', { mode: 'number' })
      .notNull()
      .references(() => instruments.id),
    positionId: bigint('position_id', { mode: 'number' }),
    side: text('side').notNull(),
    product: text('product').notNull(),
    quantity: integer('quantity').notNull(),
    fillPricePaise: paiseCol('fill_price_paise').notNull(),
    referenceLtpPaise: paiseCol('reference_ltp_paise'), // LTP at decision time
    quoteTime: timestamp('quote_time', { withTimezone: true }), // age of the price used
    turnoverPaise: paiseCol('turnover_paise').notNull(),
    executedAt: timestamp('executed_at', { withTimezone: true }).notNull(),
    fillMethod: text('fill_method').notNull().default('live_ltp'), // live_ltp|candle_reconstruct
    isVoided: boolean('is_voided').notNull().default(false),
    voidReason: text('void_reason'),
    isSeedData: boolean('is_seed_data').notNull().default(false),
  },
  (t) => [
    index('trades_user_executed_idx').on(t.userId, t.executedAt),
    index('trades_instrument_executed_idx').on(t.instrumentId, t.executedAt),
    index('trades_position_idx').on(t.positionId),
  ],
);

export const positions = pgTable(
  'positions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    instrumentId: bigint('instrument_id', { mode: 'number' })
      .notNull()
      .references(() => instruments.id),
    product: text('product').notNull(), // CNC | MIS
    status: text('status').notNull().default('OPEN'), // OPEN | CLOSED
    quantity: integer('quantity').notNull(),
    avgEntryPaise: paiseCol('avg_entry_paise').notNull(),
    avgExitPaise: paiseCol('avg_exit_paise'),
    realisedPnlPaise: paiseCol('realised_pnl_paise'),
    totalChargesPaise: paiseCol('total_charges_paise').notNull().default(0),
    netPnlPaise: paiseCol('net_pnl_paise'),
    // Captured at ENTRY, not exit — this is what makes R-multiples possible.
    plannedSlPaise: paiseCol('planned_sl_paise'),
    plannedTargetPaise: paiseCol('planned_target_paise'),
    riskPerSharePaise: paiseCol('risk_per_share_paise'), // |entry - planned_sl|
    rMultiple: numeric('r_multiple'), // computed on close
    exitReason: text('exit_reason'), // SL_HIT|TP_HIT|MANUAL|AUTO_SQUAREOFF
    /** How far the stop / target evaluation has walked the bars. Null = not yet evaluated since entry. */
    stopsCheckedAt: timestamp('stops_checked_at', { withTimezone: true }),
    /** Charter §15.3 stop-loss adherence: set when the stop is ever widened after entry. */
    slWidened: boolean('sl_widened').notNull().default(false),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    holdingPeriodSec: bigint('holding_period_sec', { mode: 'number' }),
    tradeStyle: text('trade_style'), // INTRADAY | SWING | POSITIONAL (derived)
    isSeedData: boolean('is_seed_data').notNull().default(false),
  },
  (t) => [
    index('positions_user_status_idx').on(t.userId, t.status),
    index('positions_user_closed_idx').on(t.userId, t.closedAt),
  ],
);

// ══════════════════════════════════════════════════════════════════════════
// BEHAVIOURAL LAYER  ← the part that makes you better
// ══════════════════════════════════════════════════════════════════════════

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    thesis: text('thesis').notNull(), // WHY. Required before entry.
    setupTag: text('setup_tag'), // breakout|pullback|earnings|...
    conviction: integer('conviction'), // 1-5
    emotionPre: text('emotion_pre'), // calm|fomo|revenge|bored|confident
    emotionPost: text('emotion_post'), // filled in after close
    mistakes: text('mistakes').array(), // ['moved_sl','oversized','no_plan']
    lesson: text('lesson'),
    lockedAt: timestamp('locked_at', { withTimezone: true }), // thesis frozen on open
    isSeedData: boolean('is_seed_data').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('journal_order_idx').on(t.orderId),
    index('journal_user_idx').on(t.userId, t.createdAt),
  ],
);

export const watchlists = pgTable(
  'watchlists',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('watchlists_user_idx').on(t.userId)],
);

export const watchlistItems = pgTable(
  'watchlist_items',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    watchlistId: bigint('watchlist_id', { mode: 'number' })
      .notNull()
      .references(() => watchlists.id, { onDelete: 'cascade' }),
    instrumentId: bigint('instrument_id', { mode: 'number' })
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    isSeedData: boolean('is_seed_data').notNull().default(false),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('watchlist_item_unique_idx').on(t.watchlistId, t.instrumentId)],
);

// ══════════════════════════════════════════════════════════════════════════
// ANALYTICS SUPPORT
// ══════════════════════════════════════════════════════════════════════════

export const dailySnapshots = pgTable(
  'daily_snapshots',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    snapshotDate: date('snapshot_date').notNull(),
    cashPaise: paiseCol('cash_paise').notNull().default(0),
    holdingsValuePaise: paiseCol('holdings_value_paise').notNull().default(0),
    totalEquityPaise: paiseCol('total_equity_paise').notNull().default(0),
    realisedPnlPaise: paiseCol('realised_pnl_paise').notNull().default(0),
    unrealisedPnlPaise: paiseCol('unrealised_pnl_paise').notNull().default(0),
    chargesPaidPaise: paiseCol('charges_paid_paise').notNull().default(0),
    niftyClose: numeric('nifty_close'), // benchmark
    isSeedData: boolean('is_seed_data').notNull().default(false),
  },
  (t) => [uniqueIndex('snapshot_user_date_idx').on(t.userId, t.snapshotDate)],
);

/**
 * Appendix C §C.4 Fix B: the dashboard reads this, never aggregates across the
 * full trades table on request.
 */
export const analyticsCache = pgTable('analytics_cache', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  payload: text('payload').notNull(), // JSON, all dashboard metrics precomputed
});

/** Idempotency ledger for the GitHub Actions jobs (Appendix C §C.4 Fix C). */
export const jobRuns = pgTable(
  'job_runs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    jobName: text('job_name').notNull(),
    tradingDay: date('trading_day').notNull(),
    status: text('status').notNull(), // RUNNING | SUCCEEDED | FAILED
    detail: text('detail'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('job_runs_name_day_idx').on(t.jobName, t.tradingDay)],
);

// ══════════════════════════════════════════════════════════════════════════
// RELATIONS
// ══════════════════════════════════════════════════════════════════════════

export const usersRelations = relations(users, ({ many, one }) => ({
  orders: many(orders),
  trades: many(trades),
  positions: many(positions),
  ledgerEntries: many(ledgerEntries),
  fundTransactions: many(fundTransactions),
  watchlists: many(watchlists),
  chargeProfiles: many(chargeProfiles),
  analyticsCache: one(analyticsCache),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  instrument: one(instruments, {
    fields: [orders.instrumentId],
    references: [instruments.id],
  }),
  trades: many(trades),
  journalEntry: one(journalEntries),
  modifications: many(orderModifications),
}));

export const tradesRelations = relations(trades, ({ one }) => ({
  order: one(orders, { fields: [trades.orderId], references: [orders.id] }),
  instrument: one(instruments, {
    fields: [trades.instrumentId],
    references: [instruments.id],
  }),
  chargeBreakdown: one(chargeBreakdowns),
}));

export const positionsRelations = relations(positions, ({ one }) => ({
  user: one(users, { fields: [positions.userId], references: [users.id] }),
  instrument: one(instruments, {
    fields: [positions.instrumentId],
    references: [instruments.id],
  }),
}));

export const watchlistsRelations = relations(watchlists, ({ one, many }) => ({
  user: one(users, { fields: [watchlists.userId], references: [users.id] }),
  items: many(watchlistItems),
}));

export const watchlistItemsRelations = relations(watchlistItems, ({ one }) => ({
  watchlist: one(watchlists, {
    fields: [watchlistItems.watchlistId],
    references: [watchlists.id],
  }),
  instrument: one(instruments, {
    fields: [watchlistItems.instrumentId],
    references: [instruments.id],
  }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Instrument = typeof instruments.$inferSelect;
export type QueuedOrder = typeof queuedOrders.$inferSelect;
export type CorporateAction = typeof corporateActions.$inferSelect;
export type OrderModification = typeof orderModifications.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type ChargeProfile = typeof chargeProfiles.$inferSelect;
export type Position = typeof positions.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Trade = typeof trades.$inferSelect;
export type ChargeBreakdown = typeof chargeBreakdowns.$inferSelect;
export type JournalEntry = typeof journalEntries.$inferSelect;
