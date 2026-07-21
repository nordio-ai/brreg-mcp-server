import type { ResourceDef, PromptDef } from "@nordio/server-kit";
import { RETIRED, NACE_SOURCE_URL, NACE_SOURCE_NAME, NACE_ENTRY_COUNT } from "./nace.js";
import { ROLE_CODES } from "./tools/roles.js";

/**
 * brreg://reference — the deep manual, loaded on demand.
 *
 * Every gloss below cites regnskapsloven or brreg's own documentation. That rule is not decoration:
 * regnskapsregisteret's OpenAPI documents 9 of 76 properties (12%), so an unsourced English gloss
 * for a Norwegian accounting term is confabulation wearing a URI. The specific error this prevents:
 * an English-defaulting model reads `Driftsinntekter` as "operating income" meaning PROFIT, when it
 * means REVENUE — a confidently wrong number in a due-diligence answer.
 */

const glossary = `
## Field glossary — Norwegian → English

Source: **regnskapsloven** (the Norwegian Accounting Act) §6-1 (resultatregnskap / income statement)
and §6-2 (balanse / balance sheet) — https://lovdata.no/dokument/NL/lov/1998-07-17-56
The statutory layout is what brreg's JSON mirrors, so these are the statute's own categories.

### Income statement (resultatregnskapResultat)

| Norwegian | English | Meaning | Source |
|---|---|---|---|
| \`sumDriftsinntekter\` | **Operating REVENUE** | Total turnover: salgsinntekt + annen driftsinntekt. **NOT profit.** | rskl. §6-1 (1)–(3) |
| \`sumDriftskostnad\` | Operating expenses | Total operating costs. | rskl. §6-1 (4)–(9) |
| \`driftsresultat\` | **Operating result** | Revenue − expenses. This IS a profit figure. | rskl. §6-1 (10) |
| \`sumFinansinntekter\` | Financial income | Interest/dividends/gains. **Where a holding company's income lives.** | rskl. §6-1 (11)–(14) |
| \`sumFinanskostnad\` | Financial expenses | Interest and financial losses. | rskl. §6-1 (15)–(17) |
| \`ordinaertResultatFoerSkattekostnad\` | Ordinary result before tax | Pre-tax profit. | rskl. §6-1 (18) |
| \`aarsresultat\` | **Net result for the year** | Bottom line, after tax. | rskl. §6-1 (21) |

⚠️ **The single most dangerous pair:** \`Driftsinntekter\` (revenue) vs \`Driftsresultat\` (profit).
They differ by one syllable and by the entire cost base. "Inntekt" is income-as-in-turnover;
"resultat" is income-as-in-profit. An English reader's instinct — "operating income = profit" —
is exactly backwards for \`driftsinntekter\`.

### Balance sheet (eiendeler / egenkapitalGjeld)

| Norwegian | English | Meaning | Source |
|---|---|---|---|
| \`sumEiendeler\` | Total assets | Everything the company owns. | rskl. §6-2 A/B |
| \`sumEgenkapital\` | Total equity | Assets − liabilities. **Negative equity is the real distress signal** (measured: 20% of a real sample; bankruptcy flags only 0.07%). | rskl. §6-2 C |
| \`sumGjeld\` | Total liabilities | Debt, short + long term. | rskl. §6-2 D |
| \`sumKortsiktigGjeld\` | Current liabilities | Due within a year. | rskl. §6-2 D III |
| \`sumLangsiktigGjeld\` | Long-term liabilities | Due beyond a year. | rskl. §6-2 D II |

### Filing metadata

| Field | Meaning |
|---|---|
| \`regnskapstype\` | \`SELSKAP\` = company accounts · \`KONSERN\` = consolidated group accounts. Do not mix the two when comparing. |
| \`valuta\` | Reporting currency. **Varies** — Equinor files in USD. Never compare across companies without checking it. |
| \`regnskapsperiode.tilDato\` | Financial year end. The \`aar\` we return is its year. |
| \`oppstillingsplan\` | \`store\`/\`smaa\` — large or small-company layout (rskl. §3-1). Small companies report fewer lines. |
`;

const registerFacts = `
## What this register does and does not contain

**Contact data: sparse, NOT absent.** brreg carries \`epostadresse\`, \`telefon\`, \`mobil\` and
\`hjemmeside\`. Measured live on Oslo samples: **epost ~27%, mobil ~23%, telefon ~12%, hjemmeside
~11%** — roughly **1 in 3** units has some contact route.

> An earlier version of this manual denied these fields outright, citing a measurement of **0%**.
> That 0% came from a lead-gen run's output CSVs, whose script never requested them. A script's field
> selection was reported as a property of the register, and this server repeated it as fact while
> *also* not returning the fields — so an agent asking for contact data was told, with a citation,
> that there was none to be had. It cost a third of a reachable list.

⚠️ For a sole proprietorship these are **a private individual's personal email and mobile**, at what
is often a home address. Treat them as personal data, not B2B contact details.

**\`antallAnsatte\`: withheld, not unknown.** The payload omits it for ~90% of units and **never shows
a value below 5** — but brreg *holds* a count for essentially every unit and exposes it through the
range filter. For Oslo hairdressers: **930** have 0 employees, **219 have 1–4** (never visible in the
payload), **134** have ≥5 — summing to exactly the 1,283 total.

> So the earlier conclusion — "headcount is unknown for 96%, therefore filtering on it filters on
> data availability" — was half right. Filtering on the *payload field* does exactly that. Filtering
> with \`employees_min\`/\`employees_max\` does not: it sees the hidden values. \`harRegistrertAntallAnsatte\`
> tells you when a hidden count exists.

**Org forms** (\`organisasjonsform\`), by share of a real Oslo discovered pool:
| Code | Meaning | Share | Files accounts? |
|---|---|---|---|
| \`ENK\` | Enkeltpersonforetak — sole proprietorship | ~74.5% | **No** (0 of 63 measured) |
| \`AS\` | Aksjeselskap — limited company | ~17.1% | Yes (~98.8%) |
| \`FLI\` | Forening/lag — association | ~7.1% | Rarely |
| \`DA\` / \`ANS\` | Partnerships | <1% | Sometimes (~25%) |
| \`ASA\` | Public limited company | rare | Yes |
| \`SÆR\` | Særskilt oppdelt enhet | rare | — |

Note \`SÆR\` contains a non-ASCII character: org-form codes are **not** \`[A-Z]\`-safe.

⚠️ **ENK names are people.** Foretaksnavneloven §2-2 requires a sole proprietorship's registered
name to contain the owner's surname (https://lovdata.no/dokument/NL/lov/1985-06-21-79/KAPITTEL_2).
So for ~74% of the register, \`navn\` is personal data and \`forretningsadresse\` is frequently a
home address. \`organisasjonsform === "ENK"\` is the marker.

**Three end-states, not two:**
| State | HTTP | Meaning |
|---|---|---|
| active | 200 | Normal. |
| slettet | **200** + \`slettedato\` | Dissolved. A *reduced* payload — fields like antallAnsatte are absent. |
| fjernet | **410** | Removed on legal grounds. brreg asks that caches remove it too. |
`;

const naceSection = (): string => {
  // Show the codes an agent is most likely to hit, not the whole table — it is queried by the
  // guard, not read by the model. (No count hardcoded here: this is the file that just removed
  // hardcoded numbers, and RETIRED.size is rendered from the table below anyway.)
  const notable = ["96.02", "86.90", "86.901", "86.902", "86.907", "86.909", "96.04"];
  const rows = notable
    .map((code) => {
      const r = RETIRED.get(code);
      if (!r) return null;
      return `| \`${code}\` | ${r.oldName} | ${r.successors.map((s, i) => `\`${s}\` (${r.newNames[i] ?? "?"})`).join(" · ")} |`;
    })
    .filter(Boolean)
    .join("\n");

  // If a regenerate drops one of these, the table silently shrinks rather than telling anyone —
  // the same silent-degradation this connector exists to name. Fail loudly instead.
  const missing = notable.filter((c) => !RETIRED.get(c));
  if (missing.length) {
    throw new Error(
      `brreg://reference: NACE codes missing from the generated table: ${missing.join(", ")}. ` +
        `Re-run bin/build-nace.mjs and update the notable list.`,
    );
  }

  return `
## NACE — the retired-code trap

**brreg serves SN2025.** The previous standard, SN2007, expired 2025-01-01 (superseded 2025-09-01).
A code from the old standard returns **\`totalElements: 0\` with HTTP 200** — no error, and
indistinguishable from "there are no such businesses" unless you know the code moved.

Prefix matching *hides* it: \`85.51\` resolves to \`85.510\` fine, so \`96.02\` looks like it should
work too. It doesn't — the whole \`96.0x\` branch became \`96.2x\`.

Source: **${NACE_SOURCE_NAME}**
${NACE_SOURCE_URL}
${RETIRED.size} renumbered codes, generated from ${NACE_ENTRY_COUNT} SSB correspondence entries.
*(Note the source is the SN2025↔SN2007 correspondence table, not SN2007 itself — SN2007 cannot
document its own supersession, and citing it was a real defect in an earlier version of this file.)*

Commonly hit:

| Retired (SN2007) | Was | Now (SN2025) |
|---|---|---|
${rows}

**\`search_units\` detects this automatically** — you do not need this table to avoid the trap. It
is here so you can see what a code *meant* before it moved, which matters when one old code split
across several new ones and you have to pick.

## The VAT filter is sector-dependent

\`registrertIMvaregisteret=true\` is an excellent proxy for a real trading business (VAT duty starts
at 50,000 NOK turnover) — **except** Norwegian health services are VAT-exempt (merverdiavgiftsloven
§3-2, https://lovdata.no/dokument/NL/lov/2009-06-19-58). Under NACE \`86.*\` the filter removes the
very businesses you are looking for:

| Sector (Oslo) | No filter | With MVA filter | Dropped | |
|---|---:|---:|---:|---|
| Helse \`86.210\` | 3,407 | **72** | **98%** | genuine clinics deleted |
| Helse \`86.*\` | 11,832 | 783 | 93% | |
| Skjønnhet \`96.2\` | 2,921 | 1,558 | **47%** | tolerable — but NOT free |

*(Measured live 2026-07-15. An earlier version of this table claimed 96.2 was "1,362 → 1,362,
unaffected" — that does not replicate: 47% of beauty/hairdressing units are dropped too. The filter
is far safer in 96.x than 86.x; it is not lossless anywhere.)*

**Use it for 96.x/93.x knowing it costs ~a third. Never use it for 86.x — health services are
VAT-exempt by law, so the filter selects against the businesses you want.**
`;
};

const rolesSection = (): string => {
  const rows = Object.entries(ROLE_CODES)
    .map(([code, desc]) => `| \`${code}\` | ${desc} |`)
    .join("\n");

  return `
## Role codes

Source: brreg roles dataset — https://www.brreg.no/en/use-of-data-from-the-bronnoysund-register-centre/datasets-and-api/roles-in-the-organisation/

Structure: \`rollegrupper[].type.kode\` (the group, e.g. \`STYR\` = Styre/board) → \`roller[].type.kode\`
(the role within it).

| Code | Meaning |
|---|---|
${rows}

⚠️ **Sole proprietorships have no board and no daglig leder.** The owner is \`INNH\`. Searching only
for \`DAGL\`/\`LEDE\` makes ~78% of Norwegian small businesses look contactless (measured: 10,105 of
13,028). ENK role coverage is 7% DAGL / **0%** LEDE; AS is 78% / 100%.

⚠️ **A role's subject is not always a person.** \`REVI\` (auditor) and \`REGN\` (accountant) are
companies — they arrive under \`organisation\`, not \`person\`.

**Not available:** fødselsnummer requires Maskinporten authentication and is out of scope here —
this server never returns it, under any setting.
\`fodselsdato\` and \`erDoed\` ARE returned, but only when \`include_persons: true\` — the same gate
that controls names. With \`include_persons: false\` (the default), person data is a total blackout:
no name, no birth date, no death flag.
`;
};

export const referenceResource: ResourceDef = {
  name: "brreg_reference",
  uri: "brreg://reference",
  title: "Brønnøysundregistrene field guide, NACE table and role codes",
  description:
    "Read this BEFORE interpreting any Norwegian financial figure, choosing a NACE code, or " +
    "concluding anything from a zero-result search. Contains: the Norwegian→English field glossary " +
    "with statutory sources (Driftsinntekter is REVENUE, not profit), the retired-NACE table with " +
    "current successors, the VAT-filter sector rule, org-form coverage, and role codes.",
  mimeType: "text/markdown",
  text: () =>
    [
      "# Brønnøysundregistrene — reference",
      "",
      "The register's failure mode is a **plausible wrong answer**, not an error: retired codes return",
      "0 silently, holding companies report no revenue line, and 96% of units have no headcount. This",
      "manual is the difference between reading the data and misreading it confidently.",
      glossary,
      registerFacts,
      naceSection(),
      rolesSection(),
      "",
      "---",
      "Data © Brønnøysundregistrene, [NLOD 2.0](https://data.norge.no/nlod/no/2.0). NLOD is a copyright",
      "licence and **explicitly excludes personal data** — it is not a legal basis for processing the",
      "names in this register. Not affiliated with Brønnøysundregistrene.",
    ].join("\n"),
};

export const dueDiligencePrompt: PromptDef = {
  name: "company_due_diligence",
  title: "Due diligence on a Norwegian company",
  description:
    "Pull the full picture for one Norwegian company — identity, roles, financials and branches — " +
    "and read it with the register's traps in mind.",
  args: { orgnr: "The company's 9-digit organisation number" },
  text: (args) =>
    [
      `Perform due diligence on Norwegian company ${args.orgnr ?? "<orgnr>"}.`,
      "",
      "Read brreg://reference first if you have not already — the figures are Norwegian and the",
      "field names are easy to misread.",
      "",
      "1. get_units — identity, org form, status. Note that a null antallAnsatte means unknown, not zero.",
      "2. get_roles — board and management STRUCTURE. Only request names if the task genuinely needs them.",
      "3. get_financials — annual accounts. Read `status` before the numbers:",
      "   - `filed_no_revenue_line` means a holding company, not a dormant one.",
      "   - `not_applicable` means an ENK, which never files — not a red flag.",
      "   - check `valuta` before stating any figure, and `stale_months` before calling it current.",
      "",
      "Then summarise: what the company is, who runs it, what the accounts say, and — explicitly —",
      "what the register does NOT tell you. Distinguish 'no data' from 'zero' every time.",
    ].join("\n"),
};
