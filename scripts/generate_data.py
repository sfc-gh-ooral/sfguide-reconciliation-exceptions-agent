"""Seeded, deterministic generator for the Reconciliation and Exceptions Agent example.

Writes synthetic tables to data/csv/ and one trade confirmation PDF per securities settlement to
data/confirms/. sql/setup.sql loads both from the public repository. Every bank, counterparty,
security, trade and amount is invented. Run: python3 scripts/generate_data.py (needs reportlab).
The planted stories are described in data/README.md.
"""
import csv
import random
from datetime import date, timedelta
from pathlib import Path

from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parent.parent
CSV_DIR, PDF_DIR = ROOT / "data/csv", ROOT / "data/confirms"
for d_ in (CSV_DIR, PDF_DIR):
    d_.mkdir(parents=True, exist_ok=True)
for old in PDF_DIR.glob("*.pdf"):
    old.unlink()

rng = random.Random(20261102)
AS_OF = date(2026, 11, 2)          # statement / business date (Monday)
WINDOW_START = date(2026, 10, 1)    # matching window
FIRM = "Corriden Bank"

ACCOUNTS = [  # cash accounts, with daily GL volume
    ("OPS-USD-01", "USD operating account", "USD", 58),
    ("SET-EUR-02", "EUR settlement account", "EUR", 26),
    ("SET-GBP-03", "GBP settlement account", "GBP", 16),
]
FX_TO_USD = {"USD": 1.0, "EUR": 1.0842, "GBP": 1.2716}

# Coined counterparty names (checked not to be real firms).
CPTYS = [
    "Aldervane Partners LLC", "Brisketon Freight Inc", "Caddoway Health Group", "Delmarra Foods Co",
    "Embervale Energy LLC", "Fennimore Logistics Ltd", "Gorsedge Capital LP", "Hollinsby Retail Inc",
    "Istrawell Insurance Co", "Jessaline Systems Inc", "Korvantis Media LLC", "Lindqvane Pharma Ltd",
    "Marrowfield Utilities", "Nethercote Builders Inc", "Orlavine Textiles Ltd", "Pellingham Advisors LLC",
    "Quarrystone Metals Inc", "Rathmoor Shipping Ltd", "Silvercairn Funds LP", "Thistlebrook Dairy Co",
    "Ulvercombe Telecom Inc", "Vantrella Motors Ltd", "Wexborough Water Co", "Yarrowdale Farms LLC",
    "Zelterhorn Chemicals Ltd", "Ambrevor Hotels Inc", "Belcastine Mining Ltd", "Corvenhall Software Inc",
    "Duskmere Aviation Ltd", "Elsworthy Paper Co", "Farranby Leasing LLC", "Glenhallow Brewing Co",
]
STORY_NAME = "Brennick Ridge Capital LLC"            # story 1
STORY_VARIANTS = ["BRENNICK RIDGE CAP", "Brenick Ridge Capital", "BRNCK RDG CAPITAL MGT"]
TIMING_CPTY = "Harrowgate Clearing Ltd"              # story 2
FX_CPTY = "Quillmere Asset Partners"                 # story 3
CONFIRM_CPTY = "Calderwick Securities Ltd"           # story 4 (and the other confirms)
AGING_CPTY = "Ferrisford Holdings Inc"               # story 5
BROKERS = [CONFIRM_CPTY, "Tavistrand Brokerage LLC", "Ormsley Markets Ltd", "Penhallow Securities Inc"]
SECURITIES = [  # (security id, description) all invented
    ("SEC-10021", "Aldervane Partners 4.25% 2031 note"), ("SEC-10034", "Marrowfield Utilities common"),
    ("SEC-10047", "Silvercairn Global Equity fund"), ("SEC-10058", "Vantrella Motors 3.80% 2029 bond"),
    ("SEC-10063", "Corvenhall Software common"), ("SEC-10071", "Belcastine Mining 5.10% 2033 note"),
    ("SEC-10082", "Wexborough Water common"), ("SEC-10095", "Glenhallow Brewing preferred"),
]

TEAMS = [  # team id, name, SLA in business days, lead (synthetic)
    ("CASH_OPS", "Cash Operations", 3, "Dana Whitlock"),
    ("SETTLEMENTS", "Securities Settlements", 5, "Ravi Anand"),
    ("FX_OPS", "FX Operations", 3, "Elise Carrow"),
    ("TREASURY", "Treasury", 5, "Marcus Ibe"),
]
RULES = [  # currency, amount tolerance (account currency), date window (business days), fuzzy threshold (0-100)
    ("USD", 0.50, 0, 90), ("EUR", 0.50, 0, 90), ("GBP", 0.50, 0, 90),
]


def business_days(start, end):
    d, out = start, []
    while d <= end:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


CAL = business_days(date(2026, 6, 1), date(2026, 11, 13))
DAYS = [d for d in CAL if WINDOW_START <= d <= AS_OF]
BD_IX = {d: i for i, d in enumerate(CAL)}
next_bd = lambda d, n=1: CAL[BD_IX[d] + n]


def amount():
    return round(min(2_500_000, rng.lognormvariate(9.2, 1.35)), 2)


gl, bank = [], []
seq = {"gl": 0, "bl": 0}


def add_gl(acct, ccy, d, amt, cpty, ref, desc, trade_id=""):
    seq["gl"] += 1
    gid = f"GL{seq['gl']:06d}"
    gl.append(dict(ENTRY_ID=gid, ACCOUNT_ID=acct, VALUE_DATE=d, POSTING_DATE=d, AMOUNT=f"{amt:.2f}", CURRENCY=ccy,
                   COUNTERPARTY=cpty, REFERENCE=ref, DESCRIPTION=desc, TRADE_ID=trade_id))
    return gid


def add_bank(acct, ccy, d, amt, cpty_text, narrative):
    seq["bl"] += 1
    bid = f"BL{seq['bl']:06d}"
    bank.append(dict(LINE_ID=bid, ACCOUNT_ID=acct, VALUE_DATE=d, AMOUNT=f"{amt:.2f}", CURRENCY=ccy,
                     COUNTERPARTY_TEXT=cpty_text, BANK_REF=f"FT{rng.randrange(10**9, 10**10)}", NARRATIVE=narrative))
    return bid


def variant(name):
    """A bank-side spelling of a counterparty that fails exact matching but passes fuzzy matching."""
    base = name.replace(" LLC", "").replace(" Inc", "").replace(" Ltd", "").replace(" Co", "").replace(" LP", "")
    return rng.choice([base.upper(), base.upper() + " " + name.split()[-1].upper(), base.replace("a", "e", 1)])


DESCS = ["Supplier payment", "Client receipt", "Fee settlement", "Interest payment", "Invoice settlement", "Collateral transfer"]
confirms = []
trade_seq = 7004300

# ---- Background flow: most items match exactly; a few need tolerance or fuzzy passes; a few are true breaks.
for d in DAYS:
    for acct, _, ccy, n in ACCOUNTS:
        for _ in range(n):
            amt = amount() * rng.choice([1, 1, -1])
            cpty = rng.choice(CPTYS)
            desc = rng.choice(DESCS)
            ref = f"INV-{rng.randrange(100000, 999999)}"
            trade_id = ""
            if ccy != "USD" and rng.random() < 0.05:   # securities settlement with a confirm PDF
                trade_seq += 1
                trade_id = f"T{trade_seq}"
                cpty, desc, ref = rng.choice(BROKERS), "Securities settlement", trade_id
            add_gl(acct, ccy, d, amt, cpty, ref, desc, trade_id)
            r = rng.random()
            if trade_id:
                confirms.append((trade_id, d, cpty, amt, ccy, amt))
                add_bank(acct, ccy, d, amt, cpty, f"{desc} {ref}")
            elif r < 0.9630:
                add_bank(acct, ccy, d, amt, cpty, f"{desc} {ref}")
            elif r < 0.9785:   # bank charge rounding inside tolerance
                add_bank(acct, ccy, d, round(amt - rng.choice([0.01, 0.02, 0.05, 0.10, 0.25, 0.35]), 2), cpty, f"{desc} {ref}")
            elif r < 0.9885:   # counterparty spelled differently on the statement
                add_bank(acct, ccy, d, amt, variant(cpty), f"{desc} {ref}")
            elif r < 0.9945:   # never reached the bank: ledger-only break
                pass
            else:              # amount differs beyond tolerance
                add_bank(acct, ccy, d, round(amt + rng.choice([-1, 1]) * rng.uniform(5, 900), 2), cpty, f"{desc} {ref}")
        if rng.random() < 0.30:  # unbooked bank fee or receipt: bank-only break
            add_bank(acct, ccy, d, round(-rng.uniform(15, 450), 2), "BANK CHARGES", "Account maintenance charge")

# ---- Story 1: one counterparty, three spellings on the statement.
for i, d in enumerate([date(2026, 10, 6), date(2026, 10, 9), date(2026, 10, 14), date(2026, 10, 16), date(2026, 10, 20),
                       date(2026, 10, 22), date(2026, 10, 7), date(2026, 10, 13), date(2026, 10, 19)]):
    amt = [412500.00, 87250.00, 156000.00, 230400.00, 64800.00, 98125.00, 305000.00, 142750.00, 76300.00][i]
    add_gl("OPS-USD-01", "USD", d, amt, STORY_NAME, f"SUB-{88100 + i}", "Fund subscription receipt")
    add_bank("OPS-USD-01", "USD", d, amt, STORY_VARIANTS[i // 3], f"SUBSCRIPTION SUB-{88100 + i}")

# ---- Story 2: month-end sweep booked on the last business day, valued by the bank the next business day.
for acct, ccy, amt in [("OPS-USD-01", "USD", -1_250_000.00), ("SET-EUR-02", "EUR", -480_000.00)]:
    add_gl(acct, ccy, date(2026, 10, 30), amt, TIMING_CPTY, "SWEEP-OCT", "Month-end clearing sweep")
    add_bank(acct, ccy, next_bd(date(2026, 10, 30)), amt, TIMING_CPTY, "CLEARING SWEEP OCT")

# ---- Story 3: FX conversion rounding 0.62 USD, just outside the 0.50 tolerance.
add_gl("OPS-USD-01", "USD", date(2026, 10, 21), 48215.37, FX_CPTY, "FXC-55120", "EUR receipt converted to USD")
add_bank("OPS-USD-01", "USD", date(2026, 10, 21), 48214.75, FX_CPTY, "FX CONVERSION FXC-55120")

# ---- Story 4: the confirm shows a net settlement amount different from the ledger.
gross, comm = 1_248_600.00, 1_750.00
add_gl("SET-EUR-02", "EUR", date(2026, 10, 23), gross, CONFIRM_CPTY, "T7004418", "Securities settlement", "T7004418")
add_bank("SET-EUR-02", "EUR", date(2026, 10, 23), gross - comm, CONFIRM_CPTY, "Securities settlement T7004418")
confirms.append(("T7004418", date(2026, 10, 23), CONFIRM_CPTY, gross - comm, "EUR", gross))

# ---- Story 5: an unidentified receipt that keeps bouncing between two teams.
add_bank("OPS-USD-01", "USD", date(2026, 9, 21), 18400.00, AGING_CPTY, "INCOMING WIRE REF FERR-0921")
AGING_LINE = bank[-1]["LINE_ID"]

# ---- Custodian positions vs ledger positions (custody account CUS-001), two planted breaks.
positions_gl, positions_cust = [], []
for sec, descr in SECURITIES:
    qty = rng.randrange(20, 900) * 100
    positions_gl.append(dict(ACCOUNT_ID="CUS-001", SECURITY_ID=sec, DESCRIPTION=descr, QUANTITY=qty, AS_OF_DATE=AS_OF))
    cq = qty
    if sec == "SEC-10063":
        cq = qty * 2        # 2-for-1 split the custodian applied and the ledger has not booked
    positions_cust.append(dict(ACCOUNT_ID="CUS-001", SECURITY_ID=sec, DESCRIPTION=descr, QUANTITY=cq, AS_OF_DATE=AS_OF))
positions_cust.append(dict(ACCOUNT_ID="CUS-001", SECURITY_ID="SEC-10104", DESCRIPTION="Thistlebrook Dairy 4.60% 2030 note",
                           QUANTITY=25000, AS_OF_DATE=AS_OF))  # held at the custodian, missing in the ledger

# ---- Break history (June to September): resolved breaks with resolution codes.
CODES = {  # break type -> (team, resolution code, share)
    "Timing difference": ("CASH_OPS", "TIMING_CLEARED", 0.30),
    "FX or rounding difference": ("FX_OPS", "FX_ROUNDING_WRITE_OFF", 0.18),
    "Counterparty name mismatch": ("CASH_OPS", "ALIAS_ADDED", 0.14),
    "Missing bank entry": ("CASH_OPS", "BANK_TRACE_RESOLVED", 0.12),
    "Missing ledger entry": ("TREASURY", "GL_ENTRY_BOOKED", 0.12),
    "Settlement amount disagrees with confirm": ("SETTLEMENTS", "GL_CORRECTED_TO_CONFIRM", 0.08),
    "Quantity mismatch": ("SETTLEMENTS", "CORPORATE_ACTION_BOOKED", 0.06),
}
history = []
hdays = [d for d in CAL if date(2026, 6, 1) <= d <= date(2026, 9, 30)]
for i in range(380):
    t = rng.choices(list(CODES), weights=[v[2] for v in CODES.values()])[0]
    team, code, _ = CODES[t]
    opened = rng.choice(hdays)
    age = max(1, int(rng.expovariate(1 / 3.5)))
    closed = CAL[min(BD_IX[opened] + age, len(CAL) - 1)]
    cp = rng.choice(CPTYS)
    amt = round(rng.lognormvariate(8.3, 1.5), 2)
    history.append(dict(BREAK_ID=f"BH{i + 1:05d}", RECON="Positions" if t == "Quantity mismatch" else "Cash",
                        ACCOUNT_ID="CUS-001" if t == "Quantity mismatch" else rng.choice(ACCOUNTS)[0],
                        COUNTERPARTY=cp, AMOUNT_USD=amt, BREAK_TYPE=t, TEAM_ID=team, OPENED_DATE=opened, CLOSED_DATE=closed,
                        RESOLUTION_CODE=code, RESOLVED_BY="Auto" if t == "Timing difference" and rng.random() < 0.55 else "Analyst"))
# The recurring month-end sweep breaks (story 2) and earlier FX rounding (story 3) and alias fixes (story 1).
for n, (o, c) in enumerate([(date(2026, 6, 30), date(2026, 7, 1)), (date(2026, 7, 31), date(2026, 8, 3)), (date(2026, 8, 31), date(2026, 9, 1)), (date(2026, 9, 30), date(2026, 10, 1))]):
    history.append(dict(BREAK_ID=f"BH9{n + 1:04d}", RECON="Cash", ACCOUNT_ID="OPS-USD-01", COUNTERPARTY=TIMING_CPTY, AMOUNT_USD=1250000.00,
                        BREAK_TYPE="Timing difference", TEAM_ID="CASH_OPS", OPENED_DATE=o, CLOSED_DATE=c,
                        RESOLUTION_CODE="TIMING_CLEARED", RESOLVED_BY="Analyst"))
for n, (o, a) in enumerate([(date(2026, 8, 18), 0.71), (date(2026, 9, 15), 0.58)]):
    history.append(dict(BREAK_ID=f"BH91{n + 1:03d}", RECON="Cash", ACCOUNT_ID="OPS-USD-01", COUNTERPARTY=FX_CPTY, AMOUNT_USD=a,
                        BREAK_TYPE="FX or rounding difference", TEAM_ID="FX_OPS", OPENED_DATE=o, CLOSED_DATE=next_bd(o),
                        RESOLUTION_CODE="FX_ROUNDING_WRITE_OFF", RESOLVED_BY="Analyst"))
history.append(dict(BREAK_ID="BH92001", RECON="Cash", ACCOUNT_ID="OPS-USD-01", COUNTERPARTY=STORY_NAME, AMOUNT_USD=118000.00,
                    BREAK_TYPE="Counterparty name mismatch", TEAM_ID="CASH_OPS", OPENED_DATE=date(2026, 9, 8), CLOSED_DATE=date(2026, 9, 10),
                    RESOLUTION_CODE="ALIAS_ADDED", RESOLVED_BY="Analyst"))

# Story 5 audit trail: six reassignments between Cash Operations and Securities Settlements.
events = []
team_seq = ["CASH_OPS", "SETTLEMENTS", "CASH_OPS", "SETTLEMENTS", "CASH_OPS", "SETTLEMENTS"]
notes = ["Opened: incoming wire with no matching ledger entry",
         "Looks like a trade-related receipt; sending to Settlements",
         "No trade found for this reference; back to Cash Operations",
         "Remitter is not a client we settle for; returning to Settlements",
         "Settlements has no open trades with this remitter; returning to Cash Operations",
         "Not a settlement item; reassigned to Settlements for review"]
d = date(2026, 9, 21)
for i, (t, note) in enumerate(zip(team_seq, notes)):
    events.append(dict(LINE_ID=AGING_LINE, EVENT_DATE=d, ACTOR=["Recon run", "Dana Whitlock", "Ravi Anand", "Dana Whitlock", "Ravi Anand", "Dana Whitlock"][i],
                       ACTION="OPENED" if i == 0 else "REASSIGNED", TEAM_ID=t, NOTE=note))
    d = CAL[BD_IX[d] + [4, 5, 4, 5, 3][i]] if i < 5 else d

# ---- Confirm PDFs (one per securities settlement).
def confirm_pdf(trade_id, d, cpty, net, ccy, ledger):
    sec, descr = SECURITIES[int(trade_id[1:]) % len(SECURITIES)]
    price = round(rng.uniform(40, 140), 4)
    comm = round(abs(ledger) - abs(net), 2) if trade_id == "T7004418" else round(abs(net) * 0.0004, 2)
    gross_amt = abs(net) + comm
    qty = int(gross_amt / price)
    side = "Sale" if net > 0 else "Purchase"
    c = canvas.Canvas(str(PDF_DIR / f"{trade_id}.pdf"), pagesize=LETTER, invariant=1)
    w, h = LETTER
    c.setFont("Helvetica-Bold", 15); c.drawString(54, h - 64, cpty)
    c.setFont("Helvetica", 9); c.drawString(54, h - 80, "Trade confirmation (synthetic example document)")
    c.setFont("Helvetica-Bold", 11); c.drawString(54, h - 118, f"Confirmation of {side.lower()} for {FIRM}")
    rows = [("Trade ID", trade_id), ("Trade date", str(CAL[BD_IX[d] - 2])), ("Settlement date", str(d)),
            ("Counterparty", cpty), ("Security", f"{sec} {descr}"), ("Side", side), ("Quantity", f"{qty:,}"),
            ("Price", f"{price:,.4f}"), ("Gross amount", f"{gross_amt:,.2f} {ccy}"), ("Commission", f"{comm:,.2f} {ccy}"),
            ("Net settlement amount", f"{abs(net):,.2f} {ccy}"), ("Settlement account", "Corriden Bank SET account (synthetic)")]
    y = h - 150
    c.setFont("Helvetica", 10)
    for k, v in rows:
        c.drawString(54, y, k); c.drawString(230, y, v); y -= 20
    c.setFont("Helvetica", 8)
    c.drawString(54, 60, "Please notify us within one business day of any discrepancy. Synthetic data for a Snowflake example.")
    c.save()


for args in confirms:
    confirm_pdf(*args)


def write(name, rows, cols=None):
    cols = cols or list(rows[0])
    with open(CSV_DIR / f"{name}.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({k: (v.isoformat() if isinstance(v, date) else v) for k, v in r.items()})


write("accounts", [dict(ACCOUNT_ID=a, NAME=n, CURRENCY=c, KIND="Cash") for a, n, c, _ in ACCOUNTS]
      + [dict(ACCOUNT_ID="CUS-001", NAME="Custody account", CURRENCY="USD", KIND="Custody")])
write("calendar", [dict(BUSINESS_DATE=d, BD_IX=i) for i, d in enumerate(CAL)])
write("gl_entries", gl)
write("bank_statement_lines", bank)
write("gl_positions", positions_gl)
write("custodian_positions", positions_cust)
write("match_rules", [dict(CURRENCY=c, AMOUNT_TOLERANCE=a, DATE_WINDOW_BD=w, FUZZY_THRESHOLD=t) for c, a, w, t in RULES])
write("teams", [dict(TEAM_ID=t, NAME=n, SLA_BD=s, LEAD=l) for t, n, s, l in TEAMS])
write("break_history", history)
write("break_event_seed", events)
write("fx_rates", [dict(CURRENCY=k, USD_RATE=v) for k, v in FX_TO_USD.items()])
print(f"gl={len(gl)} bank={len(bank)} confirms={len(confirms)} history={len(history)} aging_line={AGING_LINE}")
