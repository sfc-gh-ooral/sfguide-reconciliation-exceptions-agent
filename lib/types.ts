// Shapes shared by the Sample and Live data sources.
export type Source = 'live' | 'captured' | 'sample';

export interface Rules { amountTolerance: number; dateWindowBd: number; fuzzyThreshold: number }

export interface Overview {
  asOf: string;
  kpis: { items: number; matchedItems: number; matchRate: number; autoMatchedPairs: number; openBreaks: number; openValueUsd: number;
    breached: number; oldestDays: number };
  passes: { PASS: string; PAIRS: number }[];
  aging: { BUCKET: string; N: number; VALUE_USD: number }[];
  trend: { D: string; EXACT: number; TOLERANCE: number; FUZZY: number; OPENED: number }[];
  byType: { BREAK_TYPE: string; N: number; VALUE_USD: number }[];
  resolvedMonthly: { MONTH: string; AUTO: number; ANALYST: number }[];
  source?: Source;
}

export interface Matching {
  rules: Rules;
  passes: { PASS: string; PAIRS: number }[];
  unmatchedGl: number; unmatchedBank: number; openBreaks: number; positionBreaks: number;
  fuzzyExamples: { GL_CPTY: string; BANK_CPTY: string; SIM: number; EDIT: number; AMOUNT: number; CURRENCY: string }[];
  toleranceExamples: { CPTY: string; AMOUNT_DIFF: number; BD_GAP: number; CURRENCY: string }[];
  run?: { ms: number; result: string };
  source?: Source;
}

export interface QueueRow {
  BREAK_ID: string; RECON: string; ACCOUNT_ID: string; CURRENCY: string; COUNTERPARTY: string; AMOUNT_USD: number; OPENED_DATE: string;
  BREAK_TYPE: string; TEAM_ID: string; TEAM: string; SLA_BD: number; AGE_BD: number; AGE_DAYS: number; SLA_STATUS: string; REASSIGNMENTS: number;
}
export interface Queue { rows: QueueRow[]; teams: { TEAM_ID: string; NAME: string; SLA_BD: number; LEAD: string }[]; source?: Source }

export interface BreakEvent { EVENT_TS: string; ACTOR: string; ACTION: string; TEAM_ID: string; NOTE: string }
export interface BreakDetail {
  brk: QueueRow & { STATUS: string; GL_ENTRY_ID: string | null; BANK_LINE_ID: string | null; SECURITY_ID: string | null; TRADE_ID: string | null;
    RESOLUTION_CODE: string | null; RESOLUTION_NOTE: string | null };
  gl: { ENTRY_ID: string; VALUE_DATE: string; AMOUNT: number; CURRENCY: string; COUNTERPARTY: string; REFERENCE: string; DESCRIPTION: string } | null;
  bank: { LINE_ID: string; VALUE_DATE: string; AMOUNT: number; CURRENCY: string; COUNTERPARTY_TEXT: string; BANK_REF: string; NARRATIVE: string } | null;
  position: { SECURITY_ID: string; DESCRIPTION: string; LEDGER_QTY: number | null; CUSTODIAN_QTY: number | null; QTY_DIFF: number } | null;
  names: { SIM: number; EDIT: number; GL_NORM: string; BANK_NORM: string } | null;
  confirm: { FILE_NAME: string; FIELDS: Record<string, string | null> } | null;
  events: BreakEvent[];
  similar: { BREAK_ID: string; COUNTERPARTY: string; BREAK_TYPE: string; RESOLUTION_CODE: string; OPENED_DATE: string; CLOSED_DATE: string; AMOUNT_USD: number }[];
  rules: Rules;
  writeOffLimitUsd: number;
  source?: Source;
}

export interface Explanation {
  root_cause: string; suggested_fix: string; resolution_code: string; confidence: string;
  latencyMs: number; model: string; source: Source;
}
export interface ConfirmRead { FILE_NAME: string; FIELDS: Record<string, string | null>; latencyMs: number; source: Source }
export interface AiText { text: string; sql?: string; latencyMs: number; model: string; source: Source }
export interface TaskRun { state: string; result: string; ms: number; source: Source }

export type BreakAction =
  | { action: 'ACCEPT_FIX'; code: string; note: string }
  | { action: 'REASSIGN'; team: string; note: string }
  | { action: 'WRITE_OFF'; reason: string };

export const RESOLUTION_CODES = ['TIMING_CLEARED', 'FX_ROUNDING_WRITE_OFF', 'ALIAS_ADDED', 'BANK_TRACE_RESOLVED', 'GL_ENTRY_BOOKED',
  'GL_CORRECTED_TO_CONFIRM', 'CORPORATE_ACTION_BOOKED', 'ESCALATE_SINGLE_OWNER'] as const;
export const TEAM_IDS = ['CASH_OPS', 'SETTLEMENTS', 'FX_OPS', 'TREASURY'] as const;
export const RULE_CHOICES = { amountTolerance: [0.5, 1], dateWindowBd: [0, 1], fuzzyThreshold: [80, 90, 95] } as const;
export const DEFAULT_RULES: Rules = { amountTolerance: 0.5, dateWindowBd: 0, fuzzyThreshold: 90 };
export const rulesKey = (r: Rules) => `${r.amountTolerance.toFixed(2)}|${r.dateWindowBd}|${r.fuzzyThreshold}`;
