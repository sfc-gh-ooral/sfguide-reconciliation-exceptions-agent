// Live-mode queries against RECON_AGENT (created by sql/setup.sql). Server only.
// Every value from the browser is passed as a bind variable or checked against a fixed list.
import { checkAction } from '@/lib/rules';
import { COMPLETE_MODEL, DATABASE as DB, query } from '@/lib/snowflake';
import { type AiText, type BreakAction, type BreakDetail, type ConfirmRead, type Explanation, type Matching, type Overview, type Queue,
  type QueueRow, RESOLUTION_CODES, type Rules, type TaskRun } from '@/lib/types';

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export async function getOverview(): Promise<Overview> {
  const [k] = await query<Record<string, unknown>>(`
    WITH items AS (SELECT (SELECT COUNT(*) FROM ${DB}.RAW.GL_ENTRIES) + (SELECT COUNT(*) FROM ${DB}.RAW.BANK_STATEMENT_LINES) AS N)
    SELECT (SELECT AS_OF_DATE::STRING FROM ${DB}.RAW.CONFIG) AS AS_OF, items.N AS ITEMS,
      (SELECT COUNT(*) * 2 FROM ${DB}.RECON.MATCHES) AS MATCHED_ITEMS,
      (SELECT COUNT_IF(PASS <> 'EXACT') FROM ${DB}.RECON.MATCHES) AS AUTO_PAIRS,
      (SELECT COUNT(*) FROM ${DB}.APP.BREAK_QUEUE) AS OPEN_BREAKS,
      (SELECT COALESCE(SUM(AMOUNT_USD), 0) FROM ${DB}.APP.BREAK_QUEUE) AS OPEN_VALUE,
      (SELECT COUNT_IF(SLA_STATUS = 'Breached') FROM ${DB}.APP.BREAK_QUEUE) AS BREACHED,
      (SELECT COALESCE(MAX(AGE_DAYS), 0) FROM ${DB}.APP.BREAK_QUEUE) AS OLDEST
    FROM items`);
  const [passes, aging, trend, byType, resolvedMonthly] = await Promise.all([
    query<{ PASS: string; PAIRS: number }>(`SELECT PASS, COUNT(*) AS PAIRS FROM ${DB}.RECON.MATCHES GROUP BY PASS ORDER BY DECODE(PASS, 'EXACT', 1, 'TOLERANCE', 2, 3)`),
    query<{ BUCKET: string; N: number; VALUE_USD: number }>(`
      SELECT b.BUCKET, COUNT(q.BREAK_ID) AS N, COALESCE(SUM(q.AMOUNT_USD), 0) AS VALUE_USD
      FROM (SELECT column1 AS BUCKET, column2 AS LO, column3 AS HI, column4 AS ORD FROM VALUES ('0-2 days', 0, 2, 1), ('3-5 days', 3, 5, 2), ('6-10 days', 6, 10, 3),
            ('11-30 days', 11, 30, 4), ('Over 30 days', 31, 100000, 5)) b
      LEFT JOIN ${DB}.APP.BREAK_QUEUE q ON q.AGE_DAYS BETWEEN b.LO AND b.HI
      GROUP BY b.BUCKET, b.ORD ORDER BY b.ORD`),
    query<{ D: string; EXACT: number; TOLERANCE: number; FUZZY: number; OPENED: number }>(`
      SELECT c.BUSINESS_DATE::STRING AS D, COUNT_IF(m.PASS = 'EXACT') AS EXACT, COUNT_IF(m.PASS = 'TOLERANCE') AS TOLERANCE, COUNT_IF(m.PASS = 'FUZZY') AS FUZZY,
             ANY_VALUE(COALESCE(o.N, 0)) AS OPENED
      FROM ${DB}.RAW.CALENDAR c CROSS JOIN ${DB}.RAW.CONFIG cf
      LEFT JOIN ${DB}.RECON.MATCHES m ON m.VALUE_DATE = c.BUSINESS_DATE
      LEFT JOIN (SELECT OPENED_DATE, COUNT(*) AS N FROM ${DB}.APP.BREAK_QUEUE GROUP BY 1) o ON o.OPENED_DATE = c.BUSINESS_DATE
      WHERE c.BUSINESS_DATE BETWEEN cf.WINDOW_START AND cf.AS_OF_DATE
      GROUP BY c.BUSINESS_DATE ORDER BY c.BUSINESS_DATE`),
    query<{ BREAK_TYPE: string; N: number; VALUE_USD: number }>(`SELECT BREAK_TYPE, COUNT(*) AS N, SUM(AMOUNT_USD) AS VALUE_USD FROM ${DB}.APP.BREAK_QUEUE GROUP BY 1 ORDER BY 2 DESC, 1`),
    query<{ MONTH: string; AUTO: number; ANALYST: number }>(`
      SELECT TO_CHAR(DATE_TRUNC('MONTH', CLOSED_DATE), 'YYYY-MM') AS MONTH, COUNT_IF(RESOLVED_BY = 'Auto') AS AUTO, COUNT_IF(RESOLVED_BY <> 'Auto') AS ANALYST
      FROM ${DB}.APP.RESOLVED_BREAKS WHERE CLOSED_DATE < '2026-10-01' GROUP BY 1 ORDER BY 1`),
  ]);
  const items = num(k.ITEMS), matchedItems = num(k.MATCHED_ITEMS);
  return {
    asOf: String(k.AS_OF),
    kpis: { items, matchedItems, matchRate: items ? matchedItems / items : 0, autoMatchedPairs: num(k.AUTO_PAIRS), openBreaks: num(k.OPEN_BREAKS),
      openValueUsd: num(k.OPEN_VALUE), breached: num(k.BREACHED), oldestDays: num(k.OLDEST) },
    passes, aging, trend, byType, resolvedMonthly, source: 'live',
  };
}

async function currentRules(): Promise<Rules> {
  const [r] = await query<{ T: number; W: number; F: number }>(`SELECT AMOUNT_TOLERANCE AS T, DATE_WINDOW_BD AS W, FUZZY_THRESHOLD AS F FROM ${DB}.RECON.MATCH_RULES WHERE CURRENCY = 'USD'`);
  return { amountTolerance: num(r.T), dateWindowBd: num(r.W), fuzzyThreshold: num(r.F) };
}

export async function getMatching(): Promise<Matching> {
  const [rules, passes, [u], fuzzyExamples, toleranceExamples] = await Promise.all([
    currentRules(),
    query<{ PASS: string; PAIRS: number }>(`SELECT p.PASS, COUNT(m.ENTRY_ID) AS PAIRS FROM (SELECT column1 AS PASS, column2 AS ORD FROM VALUES ('EXACT', 1), ('TOLERANCE', 2), ('FUZZY', 3)) p
      LEFT JOIN ${DB}.RECON.MATCHES m ON m.PASS = p.PASS GROUP BY p.PASS, p.ORD ORDER BY p.ORD`),
    query<Record<string, unknown>>(`SELECT COUNT_IF(SIDE = 'GL') AS GL, COUNT_IF(SIDE = 'BANK') AS BANK,
      (SELECT COUNT(*) FROM ${DB}.APP.BREAK_QUEUE) AS OPEN_BREAKS, (SELECT COUNT_IF(NOT MATCHED) FROM ${DB}.RECON.POSITION_RECON) AS POS
      FROM ${DB}.RECON.OPEN_ITEMS`),
    query<Matching['fuzzyExamples'][number]>(`SELECT g.COUNTERPARTY AS GL_CPTY, b.COUNTERPARTY_TEXT AS BANK_CPTY, f.NAME_SIMILARITY AS SIM,
        EDITDISTANCE(${DB}.RAW.NORM_NAME(g.COUNTERPARTY), ${DB}.RAW.NORM_NAME(b.COUNTERPARTY_TEXT)) AS EDIT, g.AMOUNT, g.CURRENCY
      FROM ${DB}.RECON.P3_FUZZY f JOIN ${DB}.RAW.GL_ENTRIES g USING (ENTRY_ID) JOIN ${DB}.RAW.BANK_STATEMENT_LINES b USING (LINE_ID)
      ORDER BY f.NAME_SIMILARITY, f.ENTRY_ID LIMIT 8`),
    query<Matching['toleranceExamples'][number]>(`SELECT g.COUNTERPARTY AS CPTY, t.AMOUNT_DIFF, t.BD_GAP, g.CURRENCY
      FROM ${DB}.RECON.P2_TOLERANCE t JOIN ${DB}.RAW.GL_ENTRIES g USING (ENTRY_ID) ORDER BY t.BD_GAP DESC, t.AMOUNT_DIFF DESC, t.ENTRY_ID LIMIT 6`),
  ]);
  return { rules, passes, unmatchedGl: num(u.GL), unmatchedBank: num(u.BANK), openBreaks: num(u.OPEN_BREAKS), positionBreaks: num(u.POS),
    fuzzyExamples, toleranceExamples, source: 'live' };
}

/** Saves the tolerances for every currency, refreshes the matching Dynamic Tables and syncs breaks. */
export async function rerunMatching(r: Rules): Promise<Matching> {
  const t0 = Date.now();
  await query(`UPDATE ${DB}.RECON.MATCH_RULES SET AMOUNT_TOLERANCE = ?, DATE_WINDOW_BD = ?, FUZZY_THRESHOLD = ?, UPDATED_AT = SYSDATE()`,
    [r.amountTolerance, r.dateWindowBd, r.fuzzyThreshold]);
  const [res] = await query<{ R: string }>(`CALL ${DB}.RECON.RUN_DAILY_RECON()`);
  const out = await getMatching();
  return { ...out, run: { ms: Date.now() - t0, result: String(Object.values(res ?? {})[0] ?? '') } };
}

const QUEUE_COLS = `BREAK_ID, RECON, ACCOUNT_ID, CURRENCY, COUNTERPARTY, AMOUNT_USD, OPENED_DATE::STRING AS OPENED_DATE, BREAK_TYPE, TEAM_ID, TEAM, SLA_BD,
  AGE_BD, AGE_DAYS, SLA_STATUS, REASSIGNMENTS`;

export async function getQueue(): Promise<Queue> {
  const [rows, teams] = await Promise.all([
    query<QueueRow>(`SELECT ${QUEUE_COLS} FROM ${DB}.APP.BREAK_QUEUE ORDER BY AGE_DAYS DESC, AMOUNT_USD DESC, BREAK_ID`),
    query<Queue['teams'][number]>(`SELECT TEAM_ID, NAME, SLA_BD, LEAD FROM ${DB}.RAW.TEAMS ORDER BY TEAM_ID`),
  ]);
  return { rows, teams, source: 'live' };
}

export async function getBreak(id: string): Promise<BreakDetail> {
  const [b] = await query<BreakDetail['brk']>(`
    SELECT b.BREAK_ID, b.RECON, b.ACCOUNT_ID, b.CURRENCY, b.COUNTERPARTY, b.AMOUNT_USD, b.OPENED_DATE::STRING AS OPENED_DATE, b.BREAK_TYPE, b.TEAM_ID,
      t.NAME AS TEAM, t.SLA_BD, ca.BD_IX - co.BD_IX AS AGE_BD, DATEDIFF('day', b.OPENED_DATE, c.AS_OF_DATE) AS AGE_DAYS,
      CASE WHEN b.STATUS <> 'OPEN' THEN 'Closed' WHEN ca.BD_IX - co.BD_IX > t.SLA_BD THEN 'Breached' WHEN ca.BD_IX - co.BD_IX = t.SLA_BD THEN 'Due today' ELSE 'Within SLA' END AS SLA_STATUS,
      COALESCE(e.N, 0) AS REASSIGNMENTS,
      b.STATUS, b.GL_ENTRY_ID, b.BANK_LINE_ID, b.SECURITY_ID, b.TRADE_ID, b.RESOLUTION_CODE, b.RESOLUTION_NOTE
    FROM ${DB}.APP.BREAKS b CROSS JOIN ${DB}.RAW.CONFIG c
    LEFT JOIN ${DB}.RAW.TEAMS t ON t.TEAM_ID = b.TEAM_ID
    LEFT JOIN ${DB}.RAW.CALENDAR co ON co.BUSINESS_DATE = b.OPENED_DATE
    LEFT JOIN ${DB}.RAW.CALENDAR ca ON ca.BUSINESS_DATE = c.AS_OF_DATE
    LEFT JOIN (SELECT BREAK_ID, COUNT(*) AS N FROM ${DB}.APP.BREAK_EVENTS WHERE ACTION = 'REASSIGNED' GROUP BY 1) e ON e.BREAK_ID = b.BREAK_ID
    WHERE b.BREAK_ID = ?`, [id]);
  if (!b) throw new Error(`Break ${id} was not found.`);
  const [gl, bank, position, confirm, events, similar, rules, [cfg]] = await Promise.all([
    b.GL_ENTRY_ID ? query<NonNullable<BreakDetail['gl']>>(`SELECT ENTRY_ID, VALUE_DATE::STRING AS VALUE_DATE, AMOUNT, CURRENCY, COUNTERPARTY, REFERENCE, DESCRIPTION
      FROM ${DB}.RAW.GL_ENTRIES WHERE ENTRY_ID = ?`, [b.GL_ENTRY_ID]) : Promise.resolve([]),
    b.BANK_LINE_ID ? query<NonNullable<BreakDetail['bank']>>(`SELECT LINE_ID, VALUE_DATE::STRING AS VALUE_DATE, AMOUNT, CURRENCY, COUNTERPARTY_TEXT, BANK_REF, NARRATIVE
      FROM ${DB}.RAW.BANK_STATEMENT_LINES WHERE LINE_ID = ?`, [b.BANK_LINE_ID]) : Promise.resolve([]),
    b.SECURITY_ID ? query<NonNullable<BreakDetail['position']>>(`SELECT SECURITY_ID, DESCRIPTION, LEDGER_QTY, CUSTODIAN_QTY, QTY_DIFF FROM ${DB}.RECON.POSITION_RECON WHERE SECURITY_ID = ?`, [b.SECURITY_ID]) : Promise.resolve([]),
    b.TRADE_ID ? query<{ FILE_NAME: string; FIELDS: string }>(`SELECT FILE_NAME, FIELDS::STRING AS FIELDS FROM ${DB}.RECON.CONFIRM_FIELDS WHERE TRADE_ID = ?`, [b.TRADE_ID]) : Promise.resolve([]),
    query<BreakDetail['events'][number]>(`SELECT TO_CHAR(EVENT_TS, 'YYYY-MM-DD HH24:MI') AS EVENT_TS, ACTOR, ACTION, TEAM_ID, NOTE FROM ${DB}.APP.BREAK_EVENTS WHERE BREAK_ID = ? ORDER BY EVENT_TS, ACTION`, [id]),
    query<BreakDetail['similar'][number]>(`SELECT BREAK_ID, COUNTERPARTY, BREAK_TYPE, RESOLUTION_CODE, OPENED_DATE::STRING AS OPENED_DATE, CLOSED_DATE::STRING AS CLOSED_DATE, AMOUNT_USD
      FROM ${DB}.APP.RESOLVED_BREAKS WHERE BREAK_ID <> ? AND (COUNTERPARTY = ? OR BREAK_TYPE = ?)
      ORDER BY IFF(COUNTERPARTY = ?, 0, 1), CLOSED_DATE DESC, BREAK_ID LIMIT 5`, [id, b.COUNTERPARTY, b.BREAK_TYPE ?? '', b.COUNTERPARTY]),
    currentRules(),
    query<{ L: number }>(`SELECT WRITE_OFF_LIMIT_USD AS L FROM ${DB}.RAW.CONFIG`),
  ]);
  let names: BreakDetail['names'] = null;
  if (gl[0] && bank[0]) {
    const [n] = await query<NonNullable<BreakDetail['names']>>(`SELECT JAROWINKLER_SIMILARITY(${DB}.RAW.NORM_NAME(?), ${DB}.RAW.NORM_NAME(?)) AS SIM,
      EDITDISTANCE(${DB}.RAW.NORM_NAME(?), ${DB}.RAW.NORM_NAME(?)) AS EDIT, ${DB}.RAW.NORM_NAME(?) AS GL_NORM, ${DB}.RAW.NORM_NAME(?) AS BANK_NORM`,
      [gl[0].COUNTERPARTY, bank[0].COUNTERPARTY_TEXT, gl[0].COUNTERPARTY, bank[0].COUNTERPARTY_TEXT, gl[0].COUNTERPARTY, bank[0].COUNTERPARTY_TEXT]);
    names = n;
  }
  return { brk: b, gl: gl[0] ?? null, bank: bank[0] ?? null, position: position[0] ?? null,
    confirm: confirm[0] ? { FILE_NAME: confirm[0].FILE_NAME, FIELDS: JSON.parse(confirm[0].FIELDS) } : null,
    names, events, similar, rules, writeOffLimitUsd: num(cfg?.L), source: 'live' };
}

/** AI root cause and suggested fix: AI_COMPLETE over a fact pack built from both sides, the confirm, history and the audit trail. */
export async function explainBreak(id: string): Promise<Explanation> {
  const d = await getBreak(id);
  const t0 = Date.now();
  const facts = factPack(d);
  const prompt = `You are a reconciliation analyst at a bank operations team. Using only the facts below, explain the most likely root cause of this break in two or three sentences, then suggest one concrete fix an analyst can approve.
Choose resolution_code from exactly this list: ${RESOLUTION_CODES.join(', ')}.
Use ESCALATE_SINGLE_OWNER when the break has moved between teams several times without progress. Use ALIAS_ADDED when the only problem is a different spelling of the counterparty.
Confidence is High, Medium or Low. Copy amounts and dates exactly as given. Do not name any real bank, broker or company. Do not claim the break is resolved; a person must approve the fix.

FACTS
${facts}`;
  const [r] = await query<{ R: string }>(`SELECT AI_COMPLETE(model => ?, prompt => ?, response_format => {'type': 'json', 'schema': {'type': 'object', 'properties': {
      'root_cause': {'type': 'string'}, 'suggested_fix': {'type': 'string'}, 'resolution_code': {'type': 'string'}, 'confidence': {'type': 'string'}},
      'required': ['root_cause', 'suggested_fix', 'resolution_code', 'confidence']}})::STRING AS R`, [COMPLETE_MODEL, prompt]);
  let j = JSON.parse(r.R);
  if (typeof j === 'string') j = JSON.parse(j);
  return { ...j, latencyMs: Date.now() - t0, model: `AI_COMPLETE (${COMPLETE_MODEL})`, source: 'live' };
}

function factPack(d: BreakDetail): string {
  const b = d.brk, L: string[] = [];
  L.push(`Break ${b.BREAK_ID}: ${b.RECON} reconciliation, account ${b.ACCOUNT_ID}, type (AI_CLASSIFY) "${b.BREAK_TYPE}", owner ${b.TEAM}, open ${b.AGE_DAYS} calendar days (${b.AGE_BD} business days, SLA ${b.SLA_BD} business days: ${b.SLA_STATUS}). Statement date 2026-11-02.`);
  L.push(d.gl ? `Ledger entry ${d.gl.ENTRY_ID}: ${d.gl.AMOUNT.toFixed(2)} ${d.gl.CURRENCY}, value date ${d.gl.VALUE_DATE}, counterparty "${d.gl.COUNTERPARTY}", reference ${d.gl.REFERENCE}, "${d.gl.DESCRIPTION}".` : (d.position ? '' : 'Ledger entry: none found.'));
  L.push(d.bank ? `Bank statement line ${d.bank.LINE_ID}: ${d.bank.AMOUNT.toFixed(2)} ${d.bank.CURRENCY}, value date ${d.bank.VALUE_DATE}, counterparty text "${d.bank.COUNTERPARTY_TEXT}", narrative "${d.bank.NARRATIVE}".` : (d.position ? '' : 'Bank statement line: none found.'));
  if (d.gl && d.bank) L.push(`Amount difference ${Math.abs(d.gl.AMOUNT - d.bank.AMOUNT).toFixed(2)} ${d.gl.CURRENCY}. Counterparty name similarity (JAROWINKLER_SIMILARITY, normalized) ${d.names?.SIM} of 100, edit distance ${d.names?.EDIT}.`);
  if (d.position) L.push(`Position in ${d.position.SECURITY_ID} (${d.position.DESCRIPTION}): ledger quantity ${d.position.LEDGER_QTY ?? 'none'}, custodian quantity ${d.position.CUSTODIAN_QTY ?? 'none'}.`);
  if (d.confirm) L.push(`Trade confirmation PDF ${d.confirm.FILE_NAME} (fields read by AI_EXTRACT): ${Object.entries(d.confirm.FIELDS).map(([k, v]) => `${k} ${v}`).join('; ')}.`);
  L.push(`Matching rules: amount tolerance ${d.rules.amountTolerance.toFixed(2)}, date window ${d.rules.dateWindowBd} business days, fuzzy name threshold ${d.rules.fuzzyThreshold}. Write-off limit ${d.writeOffLimitUsd} USD.`);
  if (d.similar.length) L.push(`Similar resolved breaks: ${d.similar.map((s) => `${s.BREAK_ID} ${s.COUNTERPARTY} "${s.BREAK_TYPE}" resolved ${s.RESOLUTION_CODE} (${s.OPENED_DATE} to ${s.CLOSED_DATE})`).join('; ')}.`);
  if (d.events.length) L.push(`Audit trail: ${d.events.map((e) => `${e.EVENT_TS.slice(0, 10)} ${e.ACTION} to ${e.TEAM_ID}: ${e.NOTE}`).join(' | ')}.`);
  return L.filter(Boolean).join('\n');
}

/** Re-reads one confirm PDF with AI_EXTRACT and returns the stored fields. */
export async function rereadConfirm(id: string): Promise<ConfirmRead> {
  const [b] = await query<{ TRADE_ID: string | null }>(`SELECT TRADE_ID FROM ${DB}.APP.BREAKS WHERE BREAK_ID = ?`, [id]);
  if (!b?.TRADE_ID) throw new Error('This break has no trade confirmation.');
  const file = `${b.TRADE_ID}.pdf`;
  const t0 = Date.now();
  await query(`CALL ${DB}.RECON.EXTRACT_CONFIRMS(?)`, [file]);
  const [c] = await query<{ FILE_NAME: string; FIELDS: string }>(`SELECT FILE_NAME, FIELDS::STRING AS FIELDS FROM ${DB}.RECON.CONFIRM_FIELDS WHERE FILE_NAME = ?`, [file]);
  if (!c) throw new Error(`AI_EXTRACT returned nothing for ${file}.`);
  return { FILE_NAME: c.FILE_NAME, FIELDS: JSON.parse(c.FIELDS), latencyMs: Date.now() - t0, source: 'live' };
}

/** Applies an analyst decision. Nothing is resolved without this human action. */
export async function actOnBreak(id: string, a: BreakAction): Promise<void> {
  const d = await getBreak(id);
  const err = checkAction(a, d);
  if (err) throw new Error(err);
  const ev = (action: string, team: string, note: string) =>
    query(`INSERT INTO ${DB}.APP.BREAK_EVENTS SELECT ?, ${DB}.RAW.BIZ_NOW(), 'Analyst', ?, ?, ?`, [id, action, team, note]);
  if (a.action === 'ACCEPT_FIX') {
    await query(`UPDATE ${DB}.APP.BREAKS SET STATUS = 'RESOLVED', RESOLUTION_CODE = ?, RESOLUTION_NOTE = ?, CLOSED_DATE = (SELECT AS_OF_DATE FROM ${DB}.RAW.CONFIG), UPDATED_AT = SYSDATE() WHERE BREAK_ID = ?`,
      [a.code, a.note.slice(0, 1000), id]);
    if (a.code === 'ALIAS_ADDED' && d.gl && d.bank)
      await query(`INSERT INTO ${DB}.RECON.COUNTERPARTY_ALIASES (ALIAS_NORM, CANONICAL_NORM, ADDED_BY) SELECT ${DB}.RAW.NORM_NAME(?), ${DB}.RAW.NORM_NAME(?), 'Analyst'
        WHERE NOT EXISTS (SELECT 1 FROM ${DB}.RECON.COUNTERPARTY_ALIASES WHERE ALIAS_NORM = ${DB}.RAW.NORM_NAME(?))`, [d.bank.COUNTERPARTY_TEXT, d.gl.COUNTERPARTY, d.bank.COUNTERPARTY_TEXT]);
    await ev('FIX_ACCEPTED', d.brk.TEAM_ID, `${a.code}${a.note ? `: ${a.note.slice(0, 500)}` : ''}`);
  } else if (a.action === 'REASSIGN') {
    await query(`UPDATE ${DB}.APP.BREAKS SET TEAM_ID = ?, UPDATED_AT = SYSDATE() WHERE BREAK_ID = ?`, [a.team, id]);
    await ev('REASSIGNED', a.team, a.note.slice(0, 500));
  } else {
    await query(`UPDATE ${DB}.APP.BREAKS SET STATUS = 'WRITTEN_OFF', RESOLUTION_CODE = 'WRITE_OFF', RESOLUTION_NOTE = ?, CLOSED_DATE = (SELECT AS_OF_DATE FROM ${DB}.RAW.CONFIG), UPDATED_AT = SYSDATE() WHERE BREAK_ID = ?`,
      [a.reason.slice(0, 1000), id]);
    await ev('WRITTEN_OFF', d.brk.TEAM_ID, a.reason.slice(0, 500));
  }
}

/** Runs the daily recon task once (EXECUTE TASK) and waits for it to finish. */
export async function runDailyTask(): Promise<TaskRun> {
  const t0 = Date.now();
  await query(`EXECUTE TASK ${DB}.RECON.DAILY_RECON_TASK`);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const [h] = await query<{ STATE: string; RV: string | null; ERR: string | null }>(`SELECT STATE, RETURN_VALUE AS RV, ERROR_MESSAGE AS ERR
      FROM TABLE(${DB}.INFORMATION_SCHEMA.TASK_HISTORY(TASK_NAME => 'DAILY_RECON_TASK', SCHEDULED_TIME_RANGE_START => DATEADD('minute', -10, CURRENT_TIMESTAMP())))
      WHERE SCHEDULED_TIME >= DATEADD('second', -30, TO_TIMESTAMP_LTZ(?::NUMBER / 1000)) ORDER BY SCHEDULED_TIME DESC LIMIT 1`, [t0]);
    if (h && ['SUCCEEDED', 'FAILED', 'CANCELLED', 'SKIPPED'].includes(h.STATE)) {
      if (h.STATE !== 'SUCCEEDED') throw new Error(`Task ${h.STATE.toLowerCase()}: ${h.ERR ?? ''}`);
      return { state: h.STATE, result: h.RV ?? 'Run complete', ms: Date.now() - t0, source: 'live' };
    }
  }
  throw new Error('The task did not finish within 3 minutes.');
}

/** Ask: sends the question to the Cortex Agent over BREAKS_SV and returns its final answer. */
export async function askAgent(question: string): Promise<AiText> {
  const payload = JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text: question }] }] });
  const t0 = Date.now();
  const rows = await query<{ C: string }>(
    `SELECT TRY_PARSE_JSON(SNOWFLAKE.CORTEX.DATA_AGENT_RUN('${DB}.APP.RECON_AGENT', ?, TRUE)):content::STRING AS C`, [payload]);
  type Block = { type: string; text?: string; table?: { result_set?: { data: string[][]; resultSetMetaData: { rowType: { name: string }[] } } };
    tool_result?: { content?: { json?: { sql?: string } }[] } };
  const blocks: Block[] = JSON.parse(rows[0]?.C ?? '[]');
  // The answer is the text and tables after the agent's last tool call; earlier text is planning.
  const lastTool = blocks.reduce((m, b, i) => (b.type === 'tool_use' || b.type === 'tool_result' ? i : m), -1);
  const parts: string[] = [];
  for (const b of blocks.slice(lastTool + 1)) {
    if (b.type === 'text' && b.text) parts.push(b.text.trim());
    if (b.type === 'table' && b.table?.result_set) {
      const cols = b.table.result_set.resultSetMetaData.rowType.map((c) => c.name);
      parts.push([`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...b.table.result_set.data.slice(0, 20).map((r) => `| ${r.join(' | ')} |`)].join('\n'));
    }
  }
  const sql = blocks.flatMap((b) => b.tool_result?.content ?? []).map((c) => c.json?.sql).filter(Boolean).pop();
  const text = parts.filter(Boolean).join('\n\n');
  if (!text) throw new Error('The Cortex Agent returned no text. Check that sql/setup.sql ran.');
  return { text, sql, latencyMs: Date.now() - t0, model: 'Cortex Agent (orchestration: auto)', source: 'live' };
}
