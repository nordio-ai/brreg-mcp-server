/**
 * Fixtures recorded from live brreg responses on 2026-07-14, extended with a fuller live capture
 * on 2026-07-21 (Task 4) — same two companies, same values, now with every leaf brreg actually
 * sends rather than just the paths the old, narrower interface read.
 *
 * No persons appear here: a company's accounts are a legal person's data, not personal data.
 * (Role fixtures — which DO carry persons — use synthesised names. Real names must never enter
 * this repo: git is the least-erasable store there is, and a committed name defeats brreg's
 * 410 erasure request forever, on every clone and every CI runner.)
 */

/** Equinor 923609016 — a real filing, in USD. The call that disproved "valuta is always NOK". */
export const EQUINOR_USD = [
  {
    id: 5667197,
    journalnr: "2025428073",
    regnskapstype: "SELSKAP",
    virksomhet: { organisasjonsnummer: "923609016", organisasjonsform: "ASA", morselskap: true },
    regnskapsperiode: { fraDato: "2024-01-01", tilDato: "2024-12-31" },
    valuta: "USD",
    avviklingsregnskap: false,
    oppstillingsplan: "store",
    revisjon: { ikkeRevidertAarsregnskap: false, fravalgRevisjon: false },
    // Typo is brreg's own schema, not ours — copied verbatim (see src/tools/financials.ts).
    regnkapsprinsipper: { smaaForetak: false, regnskapsregler: "forenkletAnvendelseIFRS" },
    egenkapitalGjeld: {
      sumEgenkapitalGjeld: 109150000000.0,
      egenkapital: {
        sumEgenkapital: 41090000000.0,
        opptjentEgenkapital: { sumOpptjentEgenkapital: 40038000000.0 },
        // sumInnskuttEgenkaptial — brreg's own transposed-`ia` typo, copied verbatim.
        innskuttEgenkapital: { sumInnskuttEgenkaptial: 1052000000.0 },
      },
      gjeldOversikt: {
        sumGjeld: 68060000000.0,
        kortsiktigGjeld: { sumKortsiktigGjeld: 42024000000.0 },
        langsiktigGjeld: { sumLangsiktigGjeld: 26036000000.0 },
      },
    },
    eiendeler: {
      sumEiendeler: 109150000000.0,
      omloepsmidler: { sumOmloepsmidler: 45079000000.0 },
      anleggsmidler: { sumAnleggsmidler: 64071000000.0 },
    },
    resultatregnskapResultat: {
      ordinaertResultatFoerSkattekostnad: 8168000000.0,
      aarsresultat: 8141000000.0,
      finansresultat: {
        nettoFinans: -2179000000.0,
        finansinntekt: { sumFinansinntekter: 516000000.0 },
        finanskostnad: { sumFinanskostnad: 2695000000.0 },
      },
      driftsresultat: {
        driftsresultat: 10347000000.0,
        driftsinntekter: { sumDriftsinntekter: 72543000000.0 },
        driftskostnad: { sumDriftskostnad: 62196000000.0 },
      },
    },
  },
];

/**
 * DENTAL NORCO I AS 918035443 — the 6.9bn NOK criterion, recorded verbatim.
 *
 * Note `driftsinntekter: {}` — the key is ABSENT. brreg never returns "". The session's script
 * coerced absent → "" and `"" >= 3_000_000` evaluated false without raising, silently dropping
 * this company (and every other holding company) from a lead list. It has a driftsresultat and
 * a 6.9bn balance sheet; it simply has no operating-revenue line.
 *
 * `virksomhet.morselskap: true` — brreg's OWN parent-company flag. Task 3's `filed_no_revenue_line`
 * branch only *inferred* "this looks like a holding company"; this field is brreg saying so directly.
 */
export const HOLDING_NO_REVENUE_LINE = [
  {
    id: 6294389,
    journalnr: "2025726231",
    regnskapstype: "SELSKAP",
    virksomhet: { organisasjonsnummer: "918035443", organisasjonsform: "AS", morselskap: true },
    regnskapsperiode: { fraDato: "2024-01-01", tilDato: "2024-12-31" },
    valuta: "NOK",
    avviklingsregnskap: false,
    oppstillingsplan: "store",
    revisjon: { ikkeRevidertAarsregnskap: false, fravalgRevisjon: false },
    regnkapsprinsipper: { smaaForetak: false, regnskapsregler: "regnskapslovenAlminneligRegler" },
    egenkapitalGjeld: {
      sumEgenkapitalGjeld: 6934038000.0,
      egenkapital: {
        sumEgenkapital: 1510685000.0,
        opptjentEgenkapital: { sumOpptjentEgenkapital: -387104000.0 },
        innskuttEgenkapital: { sumInnskuttEgenkaptial: 1897789000.0 },
      },
      gjeldOversikt: {
        sumGjeld: 5423353000.0,
        kortsiktigGjeld: { sumKortsiktigGjeld: 3469275000.0 },
        langsiktigGjeld: { sumLangsiktigGjeld: 1954078000.0 },
      },
    },
    eiendeler: {
      sumEiendeler: 6934038000.0,
      omloepsmidler: { sumOmloepsmidler: 2794523000.0 },
      anleggsmidler: { sumAnleggsmidler: 4139515000.0 },
    },
    resultatregnskapResultat: {
      ordinaertResultatFoerSkattekostnad: -141793000.0,
      aarsresultat: -135734000.0,
      finansresultat: {
        nettoFinans: -116212000.0,
        finansinntekt: { sumFinansinntekter: 108457000.0 },
        finanskostnad: { sumFinanskostnad: 224669000.0 },
      },
      driftsresultat: {
        driftsresultat: -25581000.0,
        driftsinntekter: {}, // ← the trap, exactly as brreg returns it
        driftskostnad: { sumDriftskostnad: 25581000.0 },
      },
    },
  },
];

/** A filing with no `valuta` — must error rather than silently assume NOK. */
export const MISSING_VALUTA = [
  {
    id: 5600002,
    regnskapstype: "SELSKAP",
    regnskapsperiode: { fraDato: "2024-01-01", tilDato: "2024-12-31" },
    resultatregnskapResultat: {
      aarsresultat: 100000,
      driftsresultat: { driftsresultat: 100000, driftsinntekter: { sumDriftsinntekter: 5000000 } },
    },
    eiendeler: { sumEiendeler: 1000000 },
    egenkapitalGjeld: { egenkapital: { sumEgenkapital: 500000 } },
  },
];

/** A synthetic AS with ordinary revenue, in NOK. */
export const SMALL_AS_NOK = [
  {
    id: 5600003,
    regnskapstype: "SELSKAP",
    virksomhet: { organisasjonsnummer: "999999991", organisasjonsform: "AS" },
    regnskapsperiode: { fraDato: "2024-01-01", tilDato: "2024-12-31" },
    valuta: "NOK",
    resultatregnskapResultat: {
      aarsresultat: 171620,
      driftsresultat: {
        driftsresultat: 220342,
        driftsinntekter: { sumDriftsinntekter: 3879370 },
        driftskostnad: { sumDriftskostnad: 3659028 },
      },
    },
    eiendeler: { sumEiendeler: 1948201 },
    egenkapitalGjeld: { egenkapital: { sumEgenkapital: 1060371 } },
  },
];
