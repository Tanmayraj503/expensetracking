import {
  BudgetSettings,
  Expense,
  ExpenseCategory,
  GoalAllocation,
  PaymentMethod,
  RecurrenceFrequency,
  RecurringRule,
  SavingsGoal,
} from '../types';
import { CATEGORIES, PAYMENT_METHODS } from '../data/sampleExpenses';
import { formatLocalDate, getTodayDateStr } from './formatters';

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface CsvColumnMapping {
  date: number;
  merchant: number;
  amount: number;
  debit: number;
  credit: number;
  category: number;
  paymentMethod: number;
  time: number;
  notes: number;
  tags: number;
}

export interface CsvImportOptions {
  negativeMeansExpense: boolean;
  skipCredits: boolean;
  skipDuplicates: boolean;
  defaultPaymentMethod: PaymentMethod;
}

export interface ParsedCsvRow {
  rowIndex: number;
  rawDate: string;
  rawMerchant: string;
  rawAmount: string;
  date: string;
  time: string;
  merchant: string;
  amount: number;
  category: ExpenseCategory;
  paymentMethod: PaymentMethod;
  notes?: string;
  tags?: string[];
  isDuplicate: boolean;
  status: 'valid' | 'credit-ignored' | 'invalid';
  reason?: string;
  selected: boolean;
}

export interface ParsedJsonBackup {
  version: string;
  exportDate?: string;
  expenses: Expense[];
  newExpenses: Expense[];
  duplicateExpensesCount: number;
  recurringRules: RecurringRule[];
  budgetSettings: Partial<BudgetSettings> | null;
  savingsGoalsCount: number;
  skippedInvalidCount: number;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export function normalizeMerchantKey(merchant: string): string {
  return merchant.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getExpenseDuplicateKey(date: string, merchant: string, amount: number): string {
  return `${date.trim()}|${normalizeMerchantKey(merchant)}|${Math.round(Math.abs(amount) * 100)}`;
}

/**
 * RFC-4180 aware CSV parser supporting quoted values, escaped quotes (""),
 * UTF-8 BOM, CRLF/LF newlines, and trailing blank lines.
 */
export function parseCsvText(raw: string): { headers: string[]; rows: string[][] } {
  const text = raw.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) {
        records.push(row);
      }
      row = [];
    } else if (ch === '\n') {
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) {
        records.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  // Final cell / row
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    records.push(row);
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0].map((h, idx) => h || `Column ${idx + 1}`);
  const rows = records.slice(1);
  return { headers, rows };
}

function findHeaderIndex(headers: string[], patterns: RegExp[], exclude = new Set<number>()): number {
  for (const pattern of patterns) {
    const idx = headers.findIndex((h, i) => !exclude.has(i) && pattern.test(h.trim()));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function detectCsvColumnMapping(headers: string[]): CsvColumnMapping {
  const used = new Set<number>();

  const date = findHeaderIndex(headers, [
    /^transaction\s*date$/i,
    /^posting\s*date$/i,
    /^trans\.?\s*date$/i,
    /^date$/i,
    /date/i,
  ], used);
  if (date !== -1) used.add(date);

  const debit = findHeaderIndex(headers, [
    /^debit(\s*amount)?$/i,
    /^withdrawal(\s*amount)?$/i,
    /^outflow$/i,
    /^charge$/i,
    /debit|withdrawal|outflow/i,
  ], used);
  if (debit !== -1) used.add(debit);

  const credit = findHeaderIndex(headers, [
    /^credit(\s*amount)?$/i,
    /^deposit(\s*amount)?$/i,
    /^inflow$/i,
    /credit\s*amount|deposit|inflow/i,
  ], used);
  if (credit !== -1) used.add(credit);

  const amount = findHeaderIndex(headers, [
    /^amount$/i,
    /^total(\s*amount)?$/i,
    /^price$/i,
    /^value$/i,
    /amount|usd|cost|total/i,
  ], used);
  if (amount !== -1) used.add(amount);

  const merchant = findHeaderIndex(headers, [
    /^merchant(\s*name)?$/i,
    /^payee$/i,
    /^description$/i,
    /^name$/i,
    /^vendor$/i,
    /merchant|payee|description|narration|memo|vendor|title/i,
  ], used);
  if (merchant !== -1) used.add(merchant);

  const category = findHeaderIndex(headers, [
    /^category$/i,
    /category|type/i,
  ], used);
  if (category !== -1) used.add(category);

  const paymentMethod = findHeaderIndex(headers, [
    /^payment\s*method$/i,
    /^account(\s*name)?$/i,
    /^card$/i,
    /payment|method|account|card/i,
  ], used);
  if (paymentMethod !== -1) used.add(paymentMethod);

  const time = findHeaderIndex(headers, [
    /^time$/i,
    /time/i,
  ], used);
  if (time !== -1) used.add(time);

  const notes = findHeaderIndex(headers, [
    /^notes?$/i,
    /^memo$/i,
    /^comments?$/i,
    /^details?$/i,
    /note|comment|detail/i,
  ], used);
  if (notes !== -1) used.add(notes);

  const tags = findHeaderIndex(headers, [
    /^tags?$/i,
    /^labels?$/i,
    /tag|label/i,
  ], used);
  if (tags !== -1) used.add(tags);

  return {
    date,
    merchant,
    amount,
    debit,
    credit,
    category,
    paymentMethod,
    time,
    notes,
    tags,
  };
}

export function parseFlexibleDate(raw: string): string | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatLocalDate(dt);
    }
    return null;
  }

  // MM/DD/YYYY or DD/MM/YYYY or M/D/YY
  const slashMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;

    let m = p1;
    let d = p2;
    if (p1 > 12 && p2 <= 12) {
      d = p1;
      m = p2;
    }
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatLocalDate(dt);
    }
    return null;
  }

  // "Oct 29, 2026" or "29 Oct 2026"
  const mdyText = cleaned.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdyText) {
    const m = MONTH_NAME_MAP[mdyText[1].toLowerCase()];
    const d = Number(mdyText[2]);
    const y = Number(mdyText[3]);
    if (m) {
      const dt = new Date(y, m - 1, d);
      if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
        return formatLocalDate(dt);
      }
    }
  }

  const dmyText = cleaned.match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/);
  if (dmyText) {
    const d = Number(dmyText[1]);
    const m = MONTH_NAME_MAP[dmyText[2].toLowerCase()];
    const y = Number(dmyText[3]);
    if (m) {
      const dt = new Date(y, m - 1, d);
      if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
        return formatLocalDate(dt);
      }
    }
  }

  return null;
}

export function parseFlexibleAmount(raw: string): number | null {
  let s = (raw || '').trim();
  if (!s) return null;

  let isNegative = false;
  if (/^\(.*\)$/.test(s)) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  }

  if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  } else if (s.endsWith('-')) {
    isNegative = true;
    s = s.slice(0, -1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  // Strip currency codes & symbols ($, €, £, ¥, ₹, CA$, AU$, USD, etc.)
  s = s.replace(/[A-Za-z$€£¥₹\s]/g, '');
  if (!s) return null;

  // Handle European decimal format (e.g. 1.234,56 or 42,50)
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot && lastComma !== -1) {
    if (s.length - lastComma - 1 === 2) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else {
    s = s.replace(/,/g, '');
  }

  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  return isNegative ? -Math.abs(num) : num;
}

function normalizeTime(raw: string): string {
  const cleaned = (raw || '').trim();
  if (/^([01]\d|2[0-3]):[0-5]\d/.test(cleaned)) {
    return cleaned.slice(0, 5);
  }
  const ampm = cleaned.match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = ampm[2];
    const isPm = ampm[3].toLowerCase() === 'pm';
    if (isPm && h < 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  return '12:00';
}

export function inferCategoryFromMerchant(merchant: string, notes?: string): ExpenseCategory {
  const text = `${merchant} ${notes || ''}`.toLowerCase();

  if (/(rent|mortgage|lease|apartment|loft|hoa|property\s*mgmt|landlord)/.test(text)) return 'Housing';
  if (/(trader\s*joe|whole\s*foods|safeway|kroger|costco|aldi|grocery|groceries|supermarket|market|publix|wegmans|sprouts|instacart)/.test(text)) return 'Groceries';
  if (/(coffee|starbucks|blue\s*bottle|cafe|restaurant|chipotle|sweetgreen|mcdonald|uber\s*eats|doordash|grubhub|dining|pizza|sushi|burger|bakery|bar\b|brewery|lunch|dinner|breakfast|dunkin|panera)/.test(text)) return 'Dining & Drinks';
  if (/(uber|lyft|shell|chevron|exxon|bp\b|fuel|gas\s*station|metro|transit|subway|parking|toll|dmv|auto|car\s*wash|geico|insurance)/.test(text)) return 'Transportation';
  if (/(electric|power|water|utility|utilities|pg&e|coned|comcast|xfinity|verizon|at&t|t-mobile|internet|fiber|broadband|sewer|trash)/.test(text)) return 'Utilities';
  if (/(netflix|spotify|hulu|disney|icloud|apple\.com\/bill|google\s*one|dropbox|notion|adobe|github|openai|subscription|patreon|membership|prime\s*video|nyt|wsj)/.test(text)) return 'Subscriptions';
  if (/(gym|fitness|equinox|planet\s*fitness|peloton|cvs|walgreens|pharmacy|clinic|dental|doctor|medical|health|hospital|therapy|vitamin)/.test(text)) return 'Health & Fitness';
  if (/(airline|delta|united|american\s*air|southwest|jetblue|airbnb|hotel|marriott|hilton|expedia|booking\.com|flight|airport|resort|luggage)/.test(text)) return 'Travel';
  if (/(amc|cinema|movie|theater|concert|ticketmaster|steam|playstation|xbox|nintendo|bowling|museum|entertainment|twitch|eventbrite)/.test(text)) return 'Entertainment';
  if (/(amazon|target|walmart|best\s*buy|apple\s*store|ikea|zara|nike|uniqlo|nordstrom|ebay|etsy|home\s*depot|lowes|shop|store|mall)/.test(text)) return 'Shopping';

  return 'Miscellaneous';
}

export function matchExplicitCategory(raw: string): ExpenseCategory | null {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  const exact = CATEGORIES.find((c) => c.toLowerCase() === cleaned);
  if (exact) return exact;

  if (cleaned.includes('food') || cleaned.includes('dining') || cleaned.includes('drink') || cleaned.includes('restaurant') || cleaned.includes('coffee')) return 'Dining & Drinks';
  if (cleaned.includes('grocer') || cleaned.includes('supermarket')) return 'Groceries';
  if (cleaned.includes('hous') || cleaned.includes('rent') || cleaned.includes('home')) return 'Housing';
  if (cleaned.includes('transp') || cleaned.includes('auto') || cleaned.includes('gas') || cleaned.includes('commute')) return 'Transportation';
  if (cleaned.includes('util') || cleaned.includes('bill') || cleaned.includes('telecom') || cleaned.includes('phone')) return 'Utilities';
  if (cleaned.includes('shop') || cleaned.includes('retail') || cleaned.includes('merch')) return 'Shopping';
  if (cleaned.includes('entertain') || cleaned.includes('fun') || cleaned.includes('media')) return 'Entertainment';
  if (cleaned.includes('health') || cleaned.includes('fit') || cleaned.includes('med') || cleaned.includes('wellness')) return 'Health & Fitness';
  if (cleaned.includes('travel') || cleaned.includes('flight') || cleaned.includes('hotel')) return 'Travel';
  if (cleaned.includes('subscr') || cleaned.includes('saas') || cleaned.includes('software')) return 'Subscriptions';
  return null;
}

export function inferPaymentMethod(raw: string | undefined, fallback: PaymentMethod = 'Credit Card'): PaymentMethod {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned) return fallback;
  const exact = PAYMENT_METHODS.find((pm) => pm.toLowerCase() === cleaned);
  if (exact) return exact;

  if (cleaned.includes('debit')) return 'Debit Card';
  if (cleaned.includes('cash') || cleaned.includes('atm')) return 'Cash';
  if (cleaned.includes('ach') || cleaned.includes('wire') || cleaned.includes('bank') || cleaned.includes('transfer') || cleaned.includes('checking')) return 'Bank Transfer';
  if (cleaned.includes('apple pay') || cleaned.includes('google pay') || cleaned.includes('paypal') || cleaned.includes('venmo') || cleaned.includes('wallet') || cleaned.includes('zelle')) return 'Digital Wallet';
  if (cleaned.includes('credit') || cleaned.includes('visa') || cleaned.includes('master') || cleaned.includes('amex') || cleaned.includes('discover')) return 'Credit Card';
  return fallback;
}

export function buildCsvPreviewRows(
  rows: string[][],
  mapping: CsvColumnMapping,
  existingExpenses: Expense[],
  options: CsvImportOptions
): ParsedCsvRow[] {
  const existingKeys = new Set<string>(
    existingExpenses.map((e) => getExpenseDuplicateKey(e.date, e.merchant, e.amount))
  );
  const seenInBatch = new Set<string>();

  return rows.map((cols, idx) => {
    const rawDate = mapping.date >= 0 ? cols[mapping.date] || '' : '';
    const rawMerchant = mapping.merchant >= 0 ? cols[mapping.merchant] || '' : '';
    const rawTime = mapping.time >= 0 ? cols[mapping.time] || '' : '';
    const rawCategory = mapping.category >= 0 ? cols[mapping.category] || '' : '';
    const rawPayment = mapping.paymentMethod >= 0 ? cols[mapping.paymentMethod] || '' : '';
    const rawNotes = mapping.notes >= 0 ? cols[mapping.notes] || '' : '';
    const rawTags = mapping.tags >= 0 ? cols[mapping.tags] || '' : '';

    const date = parseFlexibleDate(rawDate);
    const merchant = rawMerchant.replace(/\s+/g, ' ').trim().slice(0, 120);

    let signedAmount: number | null = null;
    let rawAmount = '';

    const hasSplitColumns = mapping.debit >= 0 || mapping.credit >= 0;
    if (mapping.amount >= 0) {
      rawAmount = cols[mapping.amount] || '';
      signedAmount = parseFlexibleAmount(rawAmount);
    } else if (hasSplitColumns) {
      const debitStr = mapping.debit >= 0 ? cols[mapping.debit] || '' : '';
      const creditStr = mapping.credit >= 0 ? cols[mapping.credit] || '' : '';
      const debitVal = parseFlexibleAmount(debitStr);
      const creditVal = parseFlexibleAmount(creditStr);

      if (debitVal !== null && Math.abs(debitVal) > 0) {
        rawAmount = debitStr;
        signedAmount = options.negativeMeansExpense ? -Math.abs(debitVal) : Math.abs(debitVal);
      } else if (creditVal !== null && Math.abs(creditVal) > 0) {
        rawAmount = creditStr;
        signedAmount = options.negativeMeansExpense ? Math.abs(creditVal) : -Math.abs(creditVal);
      }
    }

    const explicitCat = matchExplicitCategory(rawCategory);
    const category = explicitCat || inferCategoryFromMerchant(merchant, rawNotes);
    const paymentMethod = inferPaymentMethod(rawPayment, options.defaultPaymentMethod);
    const time = normalizeTime(rawTime);
    const tags = rawTags
      ? rawTags
          .split(/[;|,]/)
          .map((t) => t.trim().replace(/^#/, ''))
          .filter(Boolean)
          .slice(0, 8)
      : undefined;

    if (!date) {
      return {
        rowIndex: idx + 1,
        rawDate,
        rawMerchant,
        rawAmount,
        date: '',
        time,
        merchant: merchant || 'Unknown',
        amount: 0,
        category,
        paymentMethod,
        notes: rawNotes || undefined,
        tags,
        isDuplicate: false,
        status: 'invalid',
        reason: 'Missing or unrecognized date',
        selected: false,
      };
    }

    if (!merchant) {
      return {
        rowIndex: idx + 1,
        rawDate,
        rawMerchant,
        rawAmount,
        date,
        time,
        merchant: 'Unknown',
        amount: 0,
        category,
        paymentMethod,
        notes: rawNotes || undefined,
        tags,
        isDuplicate: false,
        status: 'invalid',
        reason: 'Missing merchant or description',
        selected: false,
      };
    }

    if (signedAmount === null || signedAmount === 0) {
      return {
        rowIndex: idx + 1,
        rawDate,
        rawMerchant,
        rawAmount,
        date,
        time,
        merchant,
        amount: 0,
        category,
        paymentMethod,
        notes: rawNotes || undefined,
        tags,
        isDuplicate: false,
        status: 'invalid',
        reason: 'Missing or zero amount',
        selected: false,
      };
    }

    // Check if positive number should be treated as credit/deposit in bank-export mode
    const looksLikeCredit =
      options.skipCredits &&
      ((hasSplitColumns && mapping.amount < 0 && options.negativeMeansExpense && signedAmount > 0) ||
        (mapping.amount >= 0 && options.negativeMeansExpense && signedAmount > 0));

    if (looksLikeCredit) {
      return {
        rowIndex: idx + 1,
        rawDate,
        rawMerchant,
        rawAmount,
        date,
        time,
        merchant,
        amount: Math.round(Math.abs(signedAmount) * 100) / 100,
        category,
        paymentMethod,
        notes: rawNotes || undefined,
        tags,
        isDuplicate: false,
        status: 'credit-ignored',
        reason: 'Deposit / credit skipped',
        selected: false,
      };
    }

    const amount = Math.round(Math.abs(signedAmount) * 100) / 100;
    const dupKey = getExpenseDuplicateKey(date, merchant, amount);
    const isDuplicate = existingKeys.has(dupKey) || seenInBatch.has(dupKey);
    seenInBatch.add(dupKey);

    return {
      rowIndex: idx + 1,
      rawDate,
      rawMerchant,
      rawAmount,
      date,
      time,
      merchant,
      amount,
      category,
      paymentMethod,
      notes: rawNotes.trim().slice(0, 300) || undefined,
      tags: tags && tags.length > 0 ? tags : undefined,
      isDuplicate,
      status: 'valid',
      reason: isDuplicate ? 'Matches existing entry' : undefined,
      selected: !(options.skipDuplicates && isDuplicate),
    };
  });
}

function isSafeImageDataUrl(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(val) &&
    val.length < 6_500_000
  );
}

function sanitizeExpenseRecord(raw: any, index: number): Expense | null {
  if (!raw || typeof raw !== 'object') return null;
  const amount = Number(raw.amount);
  const date = typeof raw.date === 'string' ? parseFlexibleDate(raw.date) : null;
  const merchant = typeof raw.merchant === 'string' ? raw.merchant.trim().slice(0, 120) : '';

  if (!Number.isFinite(amount) || amount <= 0 || !date || !merchant) {
    return null;
  }

  const category = CATEGORIES.includes(raw.category) ? raw.category : inferCategoryFromMerchant(merchant);
  const paymentMethod = PAYMENT_METHODS.includes(raw.paymentMethod)
    ? raw.paymentMethod
    : inferPaymentMethod(typeof raw.paymentMethod === 'string' ? raw.paymentMethod : undefined);
  const freq = raw.recurrenceFrequency;
  const validFreq: RecurrenceFrequency | undefined =
    freq === 'daily' || freq === 'weekly' || freq === 'monthly' ? freq : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 80)
        : `imp-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    amount: Math.round(amount * 100) / 100,
    date,
    time: normalizeTime(typeof raw.time === 'string' ? raw.time : '12:00'),
    category,
    merchant,
    paymentMethod,
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) || undefined : undefined,
    tags: Array.isArray(raw.tags)
      ? raw.tags
          .filter((t: unknown): t is string => typeof t === 'string')
          .map((t: string) => t.trim().replace(/^#/, ''))
          .filter(Boolean)
          .slice(0, 10)
      : undefined,
    isRecurring: Boolean(raw.isRecurring),
    recurrenceFrequency: validFreq,
    recurringRuleId: typeof raw.recurringRuleId === 'string' ? raw.recurringRuleId.slice(0, 80) : undefined,
    isAutoGenerated: Boolean(raw.isAutoGenerated),
    receiptImage: isSafeImageDataUrl(raw.receiptImage) ? raw.receiptImage : undefined,
  };
}

function sanitizeRecurringRule(raw: any, index: number): RecurringRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const amount = Number(raw.amount);
  const merchant = typeof raw.merchant === 'string' ? raw.merchant.trim().slice(0, 120) : '';
  const startDate = typeof raw.startDate === 'string' ? parseFlexibleDate(raw.startDate) : null;
  const freq = raw.frequency;
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !merchant ||
    !startDate ||
    (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly')
  ) {
    return null;
  }

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 80)
        : `rule-imp-${Date.now()}-${index}`,
    amount: Math.round(amount * 100) / 100,
    merchant,
    category: CATEGORIES.includes(raw.category) ? raw.category : inferCategoryFromMerchant(merchant),
    paymentMethod: PAYMENT_METHODS.includes(raw.paymentMethod) ? raw.paymentMethod : 'Credit Card',
    frequency: freq,
    startDate,
    endDate: typeof raw.endDate === 'string' ? parseFlexibleDate(raw.endDate) || undefined : undefined,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t: unknown): t is string => typeof t === 'string').slice(0, 10)
      : undefined,
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) || undefined : undefined,
    isActive: raw.isActive !== false,
    lastGeneratedDate:
      typeof raw.lastGeneratedDate === 'string'
        ? parseFlexibleDate(raw.lastGeneratedDate) || undefined
        : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : getTodayDateStr(),
  };
}

function sanitizeSavingsGoal(raw: any, index: number): SavingsGoal | null {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  const targetAmount = Number(raw.targetAmount);
  if (!name || !Number.isFinite(targetAmount) || targetAmount <= 0) return null;

  const currentAmount = Math.max(0, Number(raw.currentAmount) || 0);
  const allocations: GoalAllocation[] | undefined = Array.isArray(raw.allocations)
    ? raw.allocations
        .filter((a: any) => a && Number.isFinite(Number(a.amount)) && Number(a.amount) > 0)
        .map((a: any, aIdx: number) => ({
          id: typeof a.id === 'string' ? a.id.slice(0, 80) : `alloc-imp-${index}-${aIdx}`,
          amount: Math.round(Number(a.amount) * 100) / 100,
          date: (typeof a.date === 'string' && parseFlexibleDate(a.date)) || getTodayDateStr(),
          type: a.type === 'withdrawal' ? 'withdrawal' : 'deposit',
          note: typeof a.note === 'string' ? a.note.trim().slice(0, 200) || undefined : undefined,
        }))
    : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 80)
        : `goal-imp-${Date.now()}-${index}`,
    name,
    targetAmount: Math.round(targetAmount * 100) / 100,
    currentAmount: Math.round(currentAmount * 100) / 100,
    category: CATEGORIES.includes(raw.category) ? raw.category : 'Miscellaneous',
    targetDate:
      typeof raw.targetDate === 'string' ? parseFlexibleDate(raw.targetDate) || undefined : undefined,
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 300) || undefined : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 30) : undefined,
    tag: typeof raw.tag === 'string' ? raw.tag.trim().replace(/^#/, '').slice(0, 60) : undefined,
    monthlyContribution:
      raw.monthlyContribution !== undefined && Number.isFinite(Number(raw.monthlyContribution))
        ? Math.max(0, Number(raw.monthlyContribution))
        : undefined,
    linkedToBudget: typeof raw.linkedToBudget === 'boolean' ? raw.linkedToBudget : undefined,
    recurringRuleId: typeof raw.recurringRuleId === 'string' ? raw.recurringRuleId.slice(0, 80) : undefined,
    allocations,
  };
}

export function parseJsonBackup(raw: string, existingExpenses: Expense[]): ParsedJsonBackup {
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('This file is not valid JSON. Please choose a LedgerPulse backup file.');
  }

  if (!parsed || (typeof parsed !== 'object')) {
    throw new Error('Unsupported JSON structure. Expected a LedgerPulse backup object or expense array.');
  }

  const rawExpenses = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.expenses)
    ? parsed.expenses
    : null;

  if (!rawExpenses && !parsed.budgetSettings && !Array.isArray(parsed.recurringRules)) {
    throw new Error('No expenses, budget settings, or recurring rules were found in this JSON file.');
  }

  const existingKeys = new Set<string>(
    existingExpenses.map((e) => getExpenseDuplicateKey(e.date, e.merchant, e.amount))
  );

  const validExpenses: Expense[] = [];
  const newExpenses: Expense[] = [];
  let duplicateExpensesCount = 0;
  let skippedInvalidCount = 0;

  if (rawExpenses) {
    rawExpenses.forEach((item: any, idx: number) => {
      const sanitized = sanitizeExpenseRecord(item, idx);
      if (!sanitized) {
        skippedInvalidCount++;
        return;
      }
      validExpenses.push(sanitized);
      const key = getExpenseDuplicateKey(sanitized.date, sanitized.merchant, sanitized.amount);
      if (existingKeys.has(key)) {
        duplicateExpensesCount++;
      } else {
        existingKeys.add(key);
        newExpenses.push(sanitized);
      }
    });
  }

  const recurringRules: RecurringRule[] = Array.isArray(parsed.recurringRules)
    ? parsed.recurringRules
        .map((r: any, idx: number) => sanitizeRecurringRule(r, idx))
        .filter((r: RecurringRule | null): r is RecurringRule => r !== null)
    : [];

  let budgetSettings: Partial<BudgetSettings> | null = null;
  let savingsGoalsCount = 0;
  if (parsed.budgetSettings && typeof parsed.budgetSettings === 'object') {
    const rawBs = parsed.budgetSettings;
    const cleanedGoals = Array.isArray(rawBs.savingsGoals)
      ? rawBs.savingsGoals
          .map((g: any, idx: number) => sanitizeSavingsGoal(g, idx))
          .filter((g: SavingsGoal | null): g is SavingsGoal => g !== null)
      : undefined;
    savingsGoalsCount = cleanedGoals ? cleanedGoals.length : 0;

    const cleanedCategoryBudgets: Partial<Record<ExpenseCategory, number>> = {};
    if (rawBs.categoryBudgets && typeof rawBs.categoryBudgets === 'object') {
      CATEGORIES.forEach((cat) => {
        const val = Number(rawBs.categoryBudgets[cat]);
        if (Number.isFinite(val) && val >= 0) {
          cleanedCategoryBudgets[cat] = Math.round(val * 100) / 100;
        }
      });
    }

    budgetSettings = {
      ...(Number.isFinite(Number(rawBs.monthlyBudget)) && Number(rawBs.monthlyBudget) > 0
        ? { monthlyBudget: Math.round(Number(rawBs.monthlyBudget) * 100) / 100 }
        : {}),
      ...(Number.isFinite(Number(rawBs.dailyTarget)) && Number(rawBs.dailyTarget) > 0
        ? { dailyTarget: Math.round(Number(rawBs.dailyTarget) * 100) / 100 }
        : {}),
      ...(typeof rawBs.autoDailyTarget === 'boolean'
        ? { autoDailyTarget: rawBs.autoDailyTarget }
        : {}),
      ...(typeof rawBs.currency === 'string' && /^[A-Z]{3}$/.test(rawBs.currency.trim())
        ? { currency: rawBs.currency.trim() }
        : {}),
      ...(Object.keys(cleanedCategoryBudgets).length > 0
        ? { categoryBudgets: cleanedCategoryBudgets }
        : {}),
      ...(cleanedGoals ? { savingsGoals: cleanedGoals } : {}),
    };
  }

  return {
    version: typeof parsed.version === 'string' ? parsed.version : '1.0',
    exportDate: typeof parsed.exportDate === 'string' ? parsed.exportDate : undefined,
    expenses: validExpenses,
    newExpenses,
    duplicateExpensesCount,
    recurringRules,
    budgetSettings,
    savingsGoalsCount,
    skippedInvalidCount,
  };
}
