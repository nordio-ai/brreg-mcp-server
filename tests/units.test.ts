import { describe, it, expect, vi } from "vitest";
import { fetchUnit, mapUnit } from "../src/tools/units.js";
import { ACTIVE_ASA, ACTIVE_NO_HEADCOUNT, SUBUNIT, SUBUNIT_FULL, DELETED_UNIT, EQUINOR_FULL } from "./fixtures/enheter.js";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Routes /enheter vs /underenheter so the fallback is genuinely exercised. */
function router(map: Record<string, [number, unknown]>) {
  return vi.fn(async (url: URL | RequestInfo) => {
    const u = String(url);
    for (const [frag, [status, body]] of Object.entries(map)) {
      if (u.includes(frag)) return json(status, body);
    }
    return json(404, {});
  });
}

describe("[fixture] get_units — resolution without an agent guess", () => {
  it("main unit → unit_type hovedenhet, no _links", async () => {
    const res = await fetchUnit("923609016", {
      fetchImpl: router({ "/enheter/": [200, ACTIVE_ASA] }),
    });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.unit_type).toBe("hovedenhet");
    expect(typeof res.data.navn).toBe("string");          // type, never value
    expect(typeof res.data.organisasjonsform).toBe("string");
    expect(JSON.stringify(res.data)).not.toContain("_links");
  });

  /** The reason there is no unit_type param: an orgnr doesn't reveal its register. */
  it("subunit: 404 on /enheter → falls back to /underenheter, returns unit_type as a FIELD", async () => {
    const fetchImpl = router({ "/underenheter/": [200, SUBUNIT], "/enheter/": [404, {}] });
    const res = await fetchUnit("999999992", { fetchImpl });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.unit_type).toBe("underenhet");
    expect(res.data.overordnetEnhet).toBe("999999991");
    // 3, not 2: /enheter 404, /underenheter 200, then a live lookup of the PARENT
    // (999999991) to learn its organisasjonsform — a subunit's own form is never "ENK", so
    // is_natural_person needs the parent's. Here the mock's catch-all "/enheter/" answers that
    // lookup with 404 too, which is fine: the parent-lookup failure path does not throw or fail
    // the whole subunit lookup — it fails the person-shape GATE closed instead (see
    // "subunit with a failing parent lookup suppresses the street line" below, which proves it
    // with a fixture that actually has an address; SUBUNIT here has none, so gating is moot).
    // See the "subunit of an ENK" test below for the case where the parent lookup succeeds.
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("subunit of an ENK: the parent lookup supplies is_natural_person and gates the street address", async () => {
    // SUBUNIT (not SUBUNIT_FULL) has no street line at all, so gating it would pass trivially
    // whether or not the fix works. Use SUBUNIT_FULL, which has a real one — Ryggeveien 39.
    const fetchImpl = router({
      "/enheter/912595625": [200, { organisasjonsform: { kode: "ENK" } }],
      "/underenheter/": [200, SUBUNIT_FULL],
      "/enheter/": [404, {}],
    });
    const res = await fetchUnit("990035601", { fetchImpl });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.is_natural_person).toBe(true);
    expect(res.data.beliggenhetsadresse?.adresse).toBeUndefined(); // street line suppressed
    expect(res.data.beliggenhetsadresse?.kommunenummer).toBe("3103"); // coarse location stays
    expect(fetchImpl).toHaveBeenCalledTimes(3); // /enheter 404, /underenheter 200, parent 200
  });

  /**
   * The Critical finding this test exists to close: a FAILING parent lookup used to fail the
   * gate OPEN (mapOpts kept the original opts, no parentOrganisasjonsform, natural=false, street
   * line shipped) — indistinguishable from the parent confirming "not ENK". SUBUNIT (used above)
   * has no address, so it could never have caught this: it only proves the code doesn't throw.
   * SUBUNIT_FULL has a real street line (Ryggeveien 39) so this test actually bites.
   */
  it("subunit with a failing parent lookup suppresses the street line (fails closed, not open)", async () => {
    const fetchImpl = router({
      // 404, not 500: a genuine "no such parent" answer (or a 410 removal) — 5xx would also
      // fail closed, but it retries first (see retryable() in src/http.ts) and would make the
      // call-count assertion below flaky. 404/410 are answers, never retried.
      "/enheter/912595625": [404, {}],
      "/underenheter/": [200, SUBUNIT_FULL],
      "/enheter/": [404, {}],
    });
    const res = await fetchUnit("990035601", { fetchImpl });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.beliggenhetsadresse?.adresse).toBeUndefined(); // street line suppressed
    // coarse fields must survive the gate — only the street line is stripped
    expect(res.data.beliggenhetsadresse?.kommunenummer).toBe("3103");
    expect(res.data.beliggenhetsadresse?.postnummer).toBe("1523");
    expect(res.data.beliggenhetsadresse?.poststed).toBe("MOSS");
    expect(fetchImpl).toHaveBeenCalledTimes(3); // /enheter 404, /underenheter 200, parent 500
  });

  it("subunit of a company: the parent lookup confirms is_natural_person stays false and the address stays visible", async () => {
    const fetchImpl = router({
      "/enheter/912595625": [200, { organisasjonsform: { kode: "AS" } }],
      "/underenheter/": [200, SUBUNIT_FULL],
      "/enheter/": [404, {}],
    });
    const res = await fetchUnit("990035601", { fetchImpl });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.data.is_natural_person).toBe(false);
    expect(res.data.beliggenhetsadresse?.adresse).toEqual(["Ryggeveien 39"]);
  });

  it("a genuinely unknown orgnr → not_found after both registers", async () => {
    const res = await fetchUnit("999999999", { fetchImpl: router({}) });
    expect(res.status).toBe("error");
    if (res.status === "error") expect(res.reason).toBe("not_found");
  });

  /** A 410 is an ANSWER, not a miss — it must not trigger the subunit fallback. */
  it("410 does not fall back to /underenheter", async () => {
    const fetchImpl = router({ "/enheter/": [410, {}], "/underenheter/": [200, SUBUNIT] });
    const res = await fetchUnit("999999994", { fetchImpl });
    expect(res.status).toBe("error");
    if (res.status === "error") expect(res.reason).toBe("gone");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("[fixture] get_units — the register's three states", () => {
  it("slettet: HTTP 200 + reduced payload → deleted, with slettedato, and does NOT throw", async () => {
    const res = await fetchUnit("999999993", { fetchImpl: router({ "/enheter/": [200, DELETED_UNIT] }) });
    expect(res.status).toBe("error");
    if (res.status !== "error") return;
    expect(res.reason).toBe("deleted");
    expect(res.message).toContain("2023-06-30");
  });

  it("deleted, gone and not_found are three distinct reasons", async () => {
    const del = await fetchUnit("1", { fetchImpl: router({ "/enheter/": [200, DELETED_UNIT] }) });
    const gone = await fetchUnit("2", { fetchImpl: router({ "/enheter/": [410, {}] }) });
    const miss = await fetchUnit("3", { fetchImpl: router({}) });
    const reasons = [del, gone, miss].map((r) => (r.status === "error" ? r.reason : "ok"));
    expect(reasons).toEqual(["deleted", "gone", "not_found"]);
    expect(new Set(reasons).size).toBe(3);
  });

  it("a dissolved company is never reported as a live lead", async () => {
    const res = await fetchUnit("999999993", { fetchImpl: router({ "/enheter/": [200, DELETED_UNIT] }) });
    expect(res.status).not.toBe("ok");
  });
});

describe("[fixture] get_units — antallAnsatte: absent is not zero", () => {
  /** 96% of the register. The min non-empty value is 5 — no company reports 1-4. */
  it("absent headcount → null and reported:false, NEVER 0", () => {
    const u = mapUnit(ACTIVE_NO_HEADCOUNT, "hovedenhet");
    expect(u.antallAnsatte).toBeNull();
    expect(u.antallAnsatte).not.toBe(0);
    expect(u.antallAnsatte_reported).toBe(false);
  });

  it("a reported headcount is preserved with reported:true", () => {
    const u = mapUnit(ACTIVE_ASA, "hovedenhet");
    expect(u.antallAnsatte).toBe(21467);
    expect(u.antallAnsatte_reported).toBe(true);
  });

  it("a real 0 would be distinguishable from absent", () => {
    const u = mapUnit({ ...ACTIVE_NO_HEADCOUNT, antallAnsatte: 0 }, "hovedenhet");
    expect(u.antallAnsatte).toBe(0);
    expect(u.antallAnsatte_reported).toBe(true); // reported zero ≠ never reported
  });
});

describe("[fixture] full attribute coverage", () => {
  it("exposes stiftelsesdato, which lead qualification needs", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.stiftelsesdato).toBe("1972-09-18");
  });

  it("exposes sisteInnsendteAarsregnskap — the register's own filing-recency answer", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.sisteInnsendteAarsregnskap).toBe("2024");
  });

  it("exposes secondary NACE codes, not just naeringskode1", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.naeringskode2?.kode).toBe("06.200");
    expect(u.naeringskode3?.kode).toBe("19.200");
  });

  it("returns both addresses as objects, not two flattened fields", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.forretningsadresse?.kommunenummer).toBe("1103");
    expect(u.forretningsadresse?.adresse).toEqual(["Forusbeen 50"]);
    expect(u.postadresse?.poststed).toBeDefined(); // Equinor HAS a postadresse — this is the field behind the kommunenummer leak
  });

  it("kommunenummer/poststed remain at top level — existing consumers must not break", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.kommunenummer).toBe("1103");
    expect(u.poststed).toBe("STAVANGER");
  });

  it("never emits person identifiers at any depth", () => {
    const json = JSON.stringify(mapUnit(EQUINOR_FULL, "hovedenhet"));
    expect(json).not.toContain("fodselsdato");
    expect(json).not.toContain("erDoed");
  });
});

describe("[fixture] ENK street-address gate", () => {
  const ENK = { ...EQUINOR_FULL, organisasjonsform: { kode: "ENK" } };

  it("suppresses street lines for a natural person by default", () => {
    const u = mapUnit(ENK, "hovedenhet");
    expect(u.is_natural_person).toBe(true);
    expect(u.forretningsadresse?.adresse).toBeUndefined();
    // coarse location is NOT personal-data-shaped and stays
    expect(u.forretningsadresse?.kommunenummer).toBe("1103");
    expect(u.poststed).toBe("STAVANGER");
  });

  it("returns street lines for a natural person when explicitly asked", () => {
    const u = mapUnit(ENK, "hovedenhet", { includeAddresses: true });
    expect(u.forretningsadresse?.adresse).toEqual(["Forusbeen 50"]);
  });

  it("never suppresses street lines for a company — a registered office is not a home", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.is_natural_person).toBe(false);
    expect(u.forretningsadresse?.adresse).toEqual(["Forusbeen 50"]);
  });
});

describe("[fixture] subunit-only attributes", () => {
  it("exposes oppstartsdato and datoEierskifte from a real /underenheter payload", () => {
    const u = mapUnit(SUBUNIT_FULL, "underenhet");
    expect(u.oppstartsdato).toBe("2006-01-01");
    expect(u.datoEierskifte).toBe("2014-01-01");
    expect(u.unit_type).toBe("underenhet");
  });

  // No live subunit sampled this session had nedleggelsesdato set (most are still operating), so
  // this exercises it via an override rather than a second captured payload — same pattern
  // field-evidence.test.ts already uses to reach rare states. "2024-01-04" is brreg's own example
  // value for this field in the live openapi schema, not invented here.
  it("exposes nedleggelsesdato when the register sets it", () => {
    const u = mapUnit({ ...SUBUNIT_FULL, nedleggelsesdato: "2024-01-04" }, "underenhet");
    expect(u.nedleggelsesdato).toBe("2024-01-04");
  });

  // hjelpeenhetskode is real (schema-confirmed, on both /enheter and /underenheter) but absent
  // from SUBUNIT_FULL. This value is not invented: captured live 2026-07-21 from a second real
  // subunit, 973861883 (EQUINOR ASA AVD CCB SOTRA).
  it("exposes hjelpeenhetskode as an object, not a bare code", () => {
    const withCode = {
      ...SUBUNIT_FULL,
      hjelpeenhetskode: { kode: "52.220", beskrivelse: "Andre tjenester tilknyttet sjøtransport" },
    };
    const u = mapUnit(withCode, "underenhet");
    expect(u.hjelpeenhetskode?.kode).toBe("52.220");
    expect(u.hjelpeenhetskode?.beskrivelse).toBe("Andre tjenester tilknyttet sjøtransport");
  });
});

describe("[fixture] ENK street-address gate — subunits", () => {
  it("suppresses street lines for a subunit when the PARENT is a natural person", () => {
    const u = mapUnit(SUBUNIT_FULL, "underenhet", { parentOrganisasjonsform: "ENK" });
    expect(u.is_natural_person).toBe(true);
    expect(u.beliggenhetsadresse?.adresse).toBeUndefined();
    expect(u.beliggenhetsadresse?.kommunenummer).toBe("3103"); // coarse location stays
  });

  it("returns street lines for a subunit of an ENK when explicitly asked", () => {
    const u = mapUnit(SUBUNIT_FULL, "underenhet", { parentOrganisasjonsform: "ENK", includeAddresses: true });
    expect(u.beliggenhetsadresse?.adresse).toEqual(["Ryggeveien 39"]);
  });

  it("never suppresses street lines for a subunit of a company", () => {
    const u = mapUnit(SUBUNIT_FULL, "underenhet", { parentOrganisasjonsform: "AS" });
    expect(u.is_natural_person).toBe(false);
    expect(u.beliggenhetsadresse?.adresse).toEqual(["Ryggeveien 39"]);
  });

  // A subunit's own organisasjonsform is never "ENK" (verified live: only AAFY/BEDR exist on
  // /organisasjonsformer/underenheter). Calling mapUnit() directly, without the parent signal
  // fetchUnit() supplies, cannot know the parent is an ENK — this is the documented fail-OPEN
  // limitation, not a silent bug. fetchUnit's own tests prove the live path closes it.
  it("without parentOrganisasjonsform, a subunit's own payload can never signal is_natural_person", () => {
    const u = mapUnit(SUBUNIT_FULL, "underenhet");
    expect(u.is_natural_person).toBe(false);
  });
});
