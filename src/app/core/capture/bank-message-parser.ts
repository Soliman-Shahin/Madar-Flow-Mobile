import { NewCapture } from './capture.types';

/** What a bank message says, before the person reviews it. */
export interface ParsedPayment {
  /** Normalised sender id, e.g. 'CIB'. */
  sender: string;
  amount: number;
  currency: string;
  type: 'income' | 'outcome';
  /** 'atm' = cash taken out of the bank, which is a move to cash rather than spending. */
  kind: 'purchase' | 'transfer' | 'atm' | 'card_payment';
  occurredAt: string;
  /** Last digits of the account or card the message names. */
  last4?: string;
  /** Merchant, or who sent the money. */
  title?: string;
  reference?: string;
  /** True when only the generic reader understood it: no bank rule vouched for the sender. */
  generic?: boolean;
  /** Account balance after the payment (not set for credit cards, whose message quotes a limit). */
  balance?: number;
  /** What a credit card still has after the payment, in the card's own currency. */
  available?: number;
}

const CURRENCY: Record<string, string> = { 'جم': 'EGP', EGP: 'EGP', USD: 'USD' };
const NUM = '([\\d][\\d.,]*)';

function num(s: string): number {
  return Number(s.replace(/,/g, '').replace(/\.$/, ''));
}
const cur = (s: string) => CURRENCY[s.toUpperCase()] ?? s.toUpperCase();

function date(y: string, mo: string, d: string, h: string, mi: string, shortYear: boolean): string {
  const year = shortYear ? 2000 + Number(y) : Number(y);
  return new Date(year, Number(mo) - 1, Number(d), Number(h), Number(mi)).toISOString();
}

type Rule = { re: RegExp; build: (m: RegExpMatchArray) => Omit<ParsedPayment, 'sender'> };

const RULES: Record<string, Rule[]> = {
  CIB: [
    {
      // instant purchase from the account
      re: new RegExp(`شراء لحظي من حسابك المنتهي بـ \\*+(\\d+) بمبلغ ${NUM} (جم) من (.+?) برقم مرجعي (\\w+) بتاريخ (\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2})(?: الرصيد المتاح ${NUM})?`),
      build: (m) => ({ kind: 'purchase', type: 'outcome', last4: m[1], amount: num(m[2]), currency: cur(m[3]), title: m[4], reference: m[5], occurredAt: date(m[6], m[7], m[8], m[9], m[10], false), balance: m[11] ? num(m[11]) : undefined }),
    },
    {
      // instant transfer out
      re: new RegExp(`تحويل لحظي بمبلغ ${NUM} (جم) من حسابك المنتهي بـ \\*+(\\d+) برقم مرجعي (\\w+) بتاريخ (\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2})`),
      build: (m) => ({ kind: 'transfer', type: 'outcome', amount: num(m[1]), currency: cur(m[2]), last4: m[3], reference: m[4], occurredAt: date(m[5], m[6], m[7], m[8], m[9], false) }),
    },
    {
      // instant transfer in
      re: new RegExp(`تحويل لحظي بمبلغ ${NUM} (جم) إلى حسابك المنتهي بـ \\*+(\\d+) من (.+?) برقم مرجعي (\\w+) بتاريخ (\\d{4})-(\\d{2})-(\\d{2}) (\\d{2}):(\\d{2})`),
      build: (m) => ({ kind: 'transfer', type: 'income', amount: num(m[1]), currency: cur(m[2]), last4: m[3], title: m[4], reference: m[5], occurredAt: date(m[6], m[7], m[8], m[9], m[10], false) }),
    },
    {
      // debit card purchase / ATM withdrawal
      re: new RegExp(`تم (خصم|سحب) مبلغ ([A-Z]{3}) ${NUM}\\s+من بطاقة الخصم المباشر المنتهية بـ \\*+(\\d+) (?:عند|من) (.+?) في (\\d{2})/(\\d{2})/(\\d{2}) (\\d{2}):(\\d{2}) ، الرصيد المتاح ([A-Z]{3}) ${NUM}`),
      build: (m) => ({ kind: m[1] === 'سحب' ? 'atm' : 'purchase', type: 'outcome', currency: cur(m[2]), amount: num(m[3]), last4: m[4], title: m[1] === 'سحب' ? undefined : m[5], occurredAt: date(m[8], m[7], m[6], m[9], m[10], true), balance: num(m[12]) }),
    },
    {
      // credit card charge (English)
      re: new RegExp(`credit card(?: ending with)?\\s*#(\\d+) was charged for ([A-Z]{3}) ${NUM} at (.+?) on (\\d{2})/(\\d{2})/(\\d{2})\\s+at (\\d{2}):(\\d{2})(?:\\.?\\s*(?:Card a|A)vailable limit is\\s+(?:[A-Z]{3}\\s+)?${NUM})?`),
      build: (m) => ({ kind: 'purchase', type: 'outcome', last4: m[1], currency: cur(m[2]), amount: num(m[3]), title: m[4], occurredAt: date(m[7], m[6], m[5], m[8], m[9], true), available: m[10] ? num(m[10]) : undefined }),
    },
  ],
  'FAISAL BANK': [
    {
      // card withdrawal (spaces missing in the original)
      re: new RegExp(`تمت عملية سحب بمبلغ\\s*${NUM}\\s*([A-Z]{3})\\s*بطاقة\\s*(\\d+)\\*+\\s*في\\s*(\\d{2})/(\\d{2})/(\\d{2})-(\\d{2}):(\\d{2})\\s*رصيدك الحالي\\s*${NUM}`),
      build: (m) => ({ kind: 'atm', type: 'outcome', amount: num(m[1]), currency: cur(m[2]), last4: m[3], occurredAt: date(m[6], m[5], m[4], m[7], m[8], true), balance: num(m[9]) }),
    },
    {
      // IPN transfer out
      re: new RegExp(`تم تحويل IPN من حسابكم رقم (\\d+) بمبلغ\\s*${NUM}\\s*(جم) رقم مرجعي (\\d+) في\\s*(\\d{2})/(\\d{2})/(\\d{2})-(\\d{2}):(\\d{2})`),
      build: (m) => ({ kind: 'transfer', type: 'outcome', last4: m[1], amount: num(m[2]), currency: cur(m[3]), reference: m[4], occurredAt: date(m[7], m[6], m[5], m[8], m[9], true) }),
    },
  ],
};

/** Sender ids the parser understands (what the phone shows as the SMS sender). */
export const KNOWN_SENDERS = Object.keys(RULES);

/** Reads one bank message. Returns null for anything it does not recognise, so unknown messages are never guessed at. */
export function parseBankMessage(sender: string, text: string): ParsedPayment | null {
  const id = sender.trim().toUpperCase();
  const rules = RULES[id];
  if (!rules) return null;
  const clean = text
    .replace(/\s+/g, ' ')
    .replace(/(\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2})/g, '$3-$2-$1 $4')
    .trim();
  for (const rule of rules) {
    const m = clean.match(rule.re);
    if (!m) continue;
    const p = rule.build(m);
    if (!Number.isFinite(p.amount) || p.amount <= 0 || Number.isNaN(Date.parse(p.occurredAt))) return null;
    return { sender: id, ...p };
  }
  return null;
}

/** Turns a parsed message into an inbox item. ATM withdrawals are kept (the cash moves), the title says so. */
export function toNewCapture(p: ParsedPayment, accountId?: string | null): NewCapture {
  return {
    origin: 'sms',
    amount: p.amount,
    currency: p.currency,
    type: p.type,
    title: p.title,
    occurredAt: p.occurredAt,
    accountId: accountId ?? null,
    sender: p.sender + (p.last4 ? ` ${p.last4}` : ''),
    reference: p.reference,
    last4: p.last4,
    kind: p.kind,
    balance: p.balance,
    available: p.available,
  };
}
