import { describe, expect, it } from 'vitest';

import type { OrderRow } from '@/lib/db/queries/orders';
import type { Instrument, LedgerEntry, Position } from '@/lib/db/schema';
import { JOURNAL_HEADER, LEDGER_HEADER, POSITIONS_HEADER, TRADES_HEADER, journalCsv, ledgerCsv, positionsCsv, tradesCsv } from '@/lib/export/datasets';

const AT = new Date('2026-09-16T07:00:00.000Z'); // 12:30 IST

const instrument: Instrument = {
  id: 33, symbol: 'RELIANCE', exchange: 'NSE', yahooSymbol: 'RELIANCE.NS', isin: 'INE002A01018', companyName: 'Reliance Industries, Ltd', series: 'EQ', lotSize: 1,
  isActive: true, delistedOn: null, isSeedData: false, updatedAt: AT,
} as Instrument;

const filled: OrderRow = {
  instrument,
  order: {
    id: 7, userId: 'u', instrumentId: 33, side: 'BUY', product: 'CNC', orderType: 'MARKET', quantity: 50, limitPricePaise: null, triggerPricePaise: null,
    stoplossPaise: 123_000, targetPaise: 131_000, status: 'FILLED', rejectionReason: null, placedAt: AT, resolvedAt: AT, parentOrderId: null, isSeedData: false,
  },
  trade: {
    id: 9, orderId: 7, userId: 'u', instrumentId: 33, positionId: 4, side: 'BUY', product: 'CNC', quantity: 50, fillPricePaise: 125_815, referenceLtpPaise: 125_750,
    quoteTime: new Date(AT.getTime() - 900_000), turnoverPaise: 6_290_750, executedAt: AT, fillMethod: 'live_ltp', isVoided: false, voidReason: null, isSeedData: false,
  },
  charges: {
    tradeId: 9, brokeragePaise: 0, sttPaise: 6300, exchangeTxnPaise: 193, sebiFeePaise: 6, stampDutyPaise: 900, gstPaise: 36, dpChargePaise: 0, slippageCostPaise: 3250, squareoffPenaltyPaise: 0,
    totalPaise: 7435, profileVersion: 1, computedAt: AT,
  },
  journal: {
    id: 1, orderId: 7, userId: 'u', thesis: 'Breakout above 1250 resistance on volume, "clean" close', setupTag: 'breakout', conviction: 4, emotionPre: 'calm', emotionPost: 'anxious',
    mistakes: ['early_exit', 'no_plan'], lesson: 'Decide the exit first', lockedAt: AT, isSeedData: false, createdAt: AT,
  },
};

const rejected: OrderRow = {
  ...filled,
  order: { ...filled.order, id: 8, status: 'REJECTED', rejectionReason: 'Insufficient funds: ₹499.95 for the shares plus ₹0.02 in charges' },
  trade: null,
  charges: null,
  journal: { ...filled.journal!, id: 2, orderId: 8, mistakes: null, lesson: null, emotionPost: null },
};

const lines = (csv: string) => csv.slice(1).split('\r\n').filter((l) => l !== '');

describe('trades.csv', () => {
  it('has one row per fill with every charge line, money in rupees, times in IST', () => {
    const out = tradesCsv([filled, rejected]);
    const [header, row, ...rest] = lines(out);
    expect(header).toBe(TRADES_HEADER.join(','));
    expect(rest).toEqual([]); // the rejected attempt is not a trade
    expect(row).toBe(
      '9,7,4,2026-09-16 12:30:00,2026-09-16,RELIANCE,NSE,INE002A01018,"Reliance Industries, Ltd",BUY,CNC,MARKET,50,' +
        '1257.50,2026-09-16 12:15:00,1258.15,62907.50,32.50,0.00,63.00,1.93,0.06,9.00,0.36,0.00,0.00,74.35,-62981.85,1,live_ltp',
    );
  });

  it('a sell nets turnover minus charges as a positive cash figure', () => {
    const sell: OrderRow = { ...filled, trade: { ...filled.trade!, side: 'SELL' }, charges: { ...filled.charges!, totalPaise: 8276 } };
    const row = lines(tradesCsv([sell]))[1]!;
    expect(row.endsWith(',82.76,62824.74,1,live_ltp')).toBe(true); // total charges, then 62907.50 − 82.76
  });
});

describe('positions.csv', () => {
  it('writes open and closed positions with blanks for what has not happened yet', () => {
    const open: Position = {
      id: 4, userId: 'u', instrumentId: 33, product: 'CNC', status: 'OPEN', quantity: 50, avgEntryPaise: 125_815, avgExitPaise: null, realisedPnlPaise: null,
      totalChargesPaise: 7435, netPnlPaise: null, plannedSlPaise: 123_000, plannedTargetPaise: 131_000, riskPerSharePaise: 2815, rMultiple: null, exitReason: null,
      openedAt: AT, closedAt: null, holdingPeriodSec: null, tradeStyle: null, isSeedData: false, stopsCheckedAt: null, slWidened: false,
    };
    const closed: Position = { ...open, id: 5, status: 'CLOSED', quantity: 0, avgExitPaise: 129_935, realisedPnlPaise: 206_000, netPnlPaise: 190_289, rMultiple: '0.9018', exitReason: 'MANUAL', closedAt: AT, holdingPeriodSec: 0, tradeStyle: 'INTRADAY' };
    const [header, a, b] = lines(positionsCsv([{ position: open, instrument }, { position: closed, instrument }]));
    expect(header).toBe(POSITIONS_HEADER.join(','));
    expect(a).toBe('4,RELIANCE,NSE,CNC,OPEN,2026-09-16 12:30:00,,50,1258.15,,,74.35,,1230.00,1310.00,28.15,,,,');
    expect(b).toBe('5,RELIANCE,NSE,CNC,CLOSED,2026-09-16 12:30:00,2026-09-16 12:30:00,0,1258.15,1299.35,2060.00,74.35,1902.89,1230.00,1310.00,28.15,0.9018,MANUAL,0,INTRADAY');
  });
});

describe('ledger.csv', () => {
  it('keeps the sign and the running balance', () => {
    const e = (id: number, type: string, amount: number, after: number, desc: string): LedgerEntry => ({
      id, userId: 'u', entryType: type, amountPaise: amount, balanceAfter: after, referenceType: type === 'DEPOSIT' ? 'fund_txn' : 'trade', referenceId: id, description: desc, isSeedData: false, createdAt: AT,
    });
    const [header, ...rows] = lines(ledgerCsv([e(3, 'CHARGE', -7435, 43_701_815, 'Charges on BUY 50 RELIANCE @ ₹1,258.15 (CNC)'), e(1, 'DEPOSIT', 50_000_000, 50_000_000, 'Opening')]));
    expect(header).toBe(LEDGER_HEADER.join(','));
    expect(rows[0]).toBe('3,2026-09-16 12:30:00,CHARGE,-74.35,437018.15,trade,3,"Charges on BUY 50 RELIANCE @ ₹1,258.15 (CNC)"');
    expect(rows[1]).toBe('1,2026-09-16 12:30:00,DEPOSIT,500000.00,500000.00,fund_txn,1,Opening');
  });
});

describe('journal.csv', () => {
  it('includes rejected attempts and joins mistakes with |', () => {
    const [header, a, b] = lines(journalCsv([filled, rejected]));
    expect(header).toBe(JOURNAL_HEADER.join(','));
    expect(a).toBe('7,2026-09-16 12:30:00,RELIANCE,NSE,BUY,CNC,50,FILLED,,1230.00,1310.00,"Breakout above 1250 resistance on volume, ""clean"" close",breakout,4,calm,anxious,early_exit|no_plan,Decide the exit first,2026-09-16 12:30:00');
    expect(b).toContain('8,2026-09-16 12:30:00,RELIANCE,NSE,BUY,CNC,50,REJECTED,Insufficient funds: ₹499.95 for the shares plus ₹0.02 in charges,1230.00,1310.00,');
    expect(b!.endsWith(',breakout,4,calm,,,,2026-09-16 12:30:00')).toBe(true);
  });
});
