import { describe, it, expect, vi } from "vitest";
import { fetchFinancials, mapRegnskap } from "../src/tools/financials.js";
import {
  EQUINOR_USD,
  HOLDING_NO_REVENUE_LINE,
  MISSING_VALUTA,
  SMALL_AS_NOK,
} from "./fixtures/regnskap.js";

const NOW = new Date("2026-07-14T00:00:00Z");

function spy(status: number, body: unknown) {
  return vi.fn(async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

describe("[fixture] get_financials — the discriminated union", () => {
  it("AS with accounts → filed, with every field surfaced", async () => {
    const res = await fetchFinancials("999999991", undefined, { fetchImpl: spy(200, SMALL_AS_NOK), now: NOW });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data).toMatchObject({
      status: "filed",
      aar: 2024,
      valuta: "NOK",
      regnskapstype: "SELSKAP",
      driftsinntekter: 3879370,
      driftsresultat: 220342,
      aarsresultat: 171620,
      sumEiendeler: 1948201,
      sumEgenkapital: 1060371,
    });
    expect(typeof res.data.stale_months).toBe("number");
  });

  /**
   * THE 6.9bn NOK CRITERION. Frozen.
   *
   * If this ever returns 0, "", or not_filed, the tool has re-created the exact bug it exists to
   * prevent: a filter deleting every holding company in the market.
   */
  it("holding company with driftsinntekter:{} → filed_no_revenue_line, revenue null — NEVER 0", async () => {
    const res = await fetchFinancials("918035443", undefined, {
      fetchImpl: spy(200, HOLDING_NO_REVENUE_LINE),
      now: NOW,
    });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;

    expect(res.data.status).toBe("filed_no_revenue_line");
    expect(res.data.driftsinntekter).toBeNull();
    expect(res.data.driftsinntekter).not.toBe(0);
    expect(res.data.driftsinntekter).not.toBe("");
    expect(res.data.status).not.toBe("not_filed");

    // The balance sheet is intact — this company is not empty, it just has no revenue LINE.
    expect(res.data.sumEiendeler).toBe(6934038000);
    expect(res.data.sumEgenkapital).toBe(1510685000);
    expect(res.data.reason).toMatch(/holding/i);
  });

  it("a `revenue >= 3M` filter would drop the holding company — null is falsy, so the reason must be readable", async () => {
    const res = await fetchFinancials("918035443", undefined, {
      fetchImpl: spy(200, HOLDING_NO_REVENUE_LINE),
      now: NOW,
    });
    if (res.status !== "ok") throw new Error("expected ok");
    // Reproduce the original bug's comparison against our output:
    const naive = (res.data.driftsinntekter as unknown as number) >= 3_000_000;
    expect(naive).toBe(false); // still falsy — we cannot fix arithmetic...
    // ...so the STATUS is what carries the signal. That is the whole design.
    expect(res.data.status).toBe("filed_no_revenue_line");
  });

  it("ENK → not_applicable, and NO http call is made", async () => {
    const fetchImpl = spy(200, SMALL_AS_NOK);
    const res = await fetchFinancials("999999992", undefined, {
      fetchImpl,
      lookupOrgForm: async () => "ENK",
      now: NOW,
    });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.status).toBe("not_applicable");
    expect(res.data.reason).toMatch(/ENK/);
    expect(fetchImpl).not.toHaveBeenCalled(); // 74.5% of a real pool never leaves the process
  });

  it("AS that never filed → not_filed, distinct from not_applicable", async () => {
    const res = await fetchFinancials("999999993", undefined, { fetchImpl: spy(404, {}), now: NOW });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.status).toBe("not_filed");
  });

  it("empty filing array → not_filed", async () => {
    const res = await fetchFinancials("999999994", undefined, { fetchImpl: spy(200, []), now: NOW });
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.status).toBe("not_filed");
  });
});

describe("[fixture] get_financials — currency is never assumed", () => {
  it("USD filing returns USD (the sample was NOK 409/409 — this is why we don't hardcode)", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.valuta).toBe("USD");
    expect(res.data.driftsinntekter).toBe(72543000000);
  });

  it("missing valuta → error, NOT an assumed NOK", () => {
    const res = mapRegnskap(MISSING_VALUTA[0]!, NOW);
    expect(res.status).toBe("error");
    if (res.status === "error") expect(res.message).toMatch(/valuta/i);
  });

  it("performs no FX conversion — an exchange rate has no place in a register client", () => {
    const usd = mapRegnskap(EQUINOR_USD[0]!, NOW);
    if (usd.status !== "ok") throw new Error("expected ok");
    // The raw USD figure, untouched.
    expect(usd.data.driftsinntekter).toBe(72543000000);
    expect(usd.data.valuta).toBe("USD");
  });
});

describe("[fixture] get_financials — staleness and scope", () => {
  it("surfaces aar and stale_months (42.8% of 'current' filings were ~18 months old)", () => {
    const res = mapRegnskap(SMALL_AS_NOK[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.aar).toBe(2024);
    expect(res.data.stale_months).toBeGreaterThan(12); // 2024-12-31 → 2026-07-14
  });

  it("exposes no trend/YoY field — regnskapsregisteret serves one year only", () => {
    const res = mapRegnskap(SMALL_AS_NOK[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    const keys = Object.keys(res.data);
    expect(keys).not.toContain("growth");
    expect(keys).not.toContain("trend");
    expect(keys).not.toContain("prev");
    expect(keys).not.toContain("yoy");
  });
});

describe("[fixture] full financial attribute coverage", () => {
  it("exposes the liability side and current/non-current splits, not just the totals", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, NOW);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.sumOmloepsmidler).toBe(45079000000);
    expect(res.data.sumAnleggsmidler).toBe(64071000000);
    expect(res.data.sumGjeld).toBe(68060000000);
    expect(res.data.sumKortsiktigGjeld).toBe(42024000000);
    expect(res.data.sumLangsiktigGjeld).toBe(26036000000);
    expect(res.data.sumEgenkapitalGjeld).toBe(109150000000);
  });

  it("exposes the finance result and its income/expense breakdown", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.nettoFinans).toBe(-2179000000);
    expect(res.data.sumFinansinntekter).toBe(516000000);
    expect(res.data.sumFinanskostnad).toBe(2695000000);
    expect(res.data.ordinaertResultatFoerSkattekostnad).toBe(8168000000);
    expect(res.data.sumDriftskostnad).toBe(62196000000);
  });

  it("exposes the accounting period as regnskapsperiode.fraDato/tilDato, not a flat field", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.regnskapsperiodeFra).toBe("2024-01-01");
    expect(res.data.regnskapsperiodeTil).toBe("2024-12-31");
  });

  it("exposes the audit flags and filing-format metadata", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.ikkeRevidertAarsregnskap).toBe(false);
    expect(res.data.fravalgRevisjon).toBe(false);
    expect(res.data.oppstillingsplan).toBe("store");
    expect(res.data.avviklingsregnskap).toBe(false);
    expect(res.data.organisasjonsform).toBe("ASA");
    expect(res.data.smaaForetak).toBe(false);
    expect(res.data.regnskapsregler).toBe("forenkletAnvendelseIFRS");
  });

  it("exposes the capital-structure split, reading brreg's own transposed-typo key verbatim", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.sumOpptjentEgenkapital).toBe(40038000000);
    expect(res.data.sumInnskuttEgenkapital).toBe(1052000000); // sourced from upstream sumInnskuttEgenkaptial
  });

  /**
   * THE CITATION, NOT THE INFERENCE. `filed_no_revenue_line` used to be the only signal that a
   * company "looks like" a holding company. `virksomhet.morselskap` is brreg SAYING SO.
   */
  it("morselskap is brreg's own parent-company flag, not an inference — surfaced for the holding case", () => {
    const res = mapRegnskap(HOLDING_NO_REVENUE_LINE[0]!, NOW);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.morselskap).toBe(true);
    expect(res.data.status).toBe("filed_no_revenue_line");
  });

  it("the holding company's fuller balance sheet is intact under the new fields too", () => {
    const res = mapRegnskap(HOLDING_NO_REVENUE_LINE[0]!, NOW);
    if (res.status !== "ok") throw new Error("expected ok");
    expect(res.data.sumGjeld).toBe(5423353000);
    expect(res.data.sumEgenkapitalGjeld).toBe(6934038000);
    expect(res.data.driftsinntekter).toBeNull(); // still the trap, still null, never 0
  });
});
