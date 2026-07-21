import { describe, it, expect } from "vitest";
import { mapUnit } from "../src/tools/units.js";
import { FIELD_REGISTRY } from "../src/field-registry.js";
import { EQUINOR_FULL } from "./fixtures/enheter.js";

describe("[fixture] field evidence", () => {
  it("a reported false is distinct from an absent field", () => {
    const raw = { ...EQUINOR_FULL, registrertIForetaksregisteret: false };
    const u = mapUnit(raw, "hovedenhet");
    expect(u.registrertIForetaksregisteret).toBe(false);
    expect(u.field_evidence?.registrertIForetaksregisteret?.state).toBe("reported");

    const { registrertIForetaksregisteret, ...without } = EQUINOR_FULL as Record<string, unknown>;
    const u2 = mapUnit(without as never, "hovedenhet");
    expect(u2.field_evidence?.registrertIForetaksregisteret?.state).toBe("absent_from_response");
  });

  it("erIKonsern false is distinct from an absent group-membership field", () => {
    const u = mapUnit({ ...EQUINOR_FULL, erIKonsern: false }, "hovedenhet");
    expect(u.erIKonsern).toBe(false);
    expect(u.field_evidence?.erIKonsern?.state).toBe("reported");
  });

  it("kapital 0 is distinct from missing capital, and keeps amount+currency+date together", () => {
    const zero = { ...EQUINOR_FULL, kapital: { belop: 0, valuta: "NOK", innfortDato: "2020-01-01" } };
    const u = mapUnit(zero, "hovedenhet");
    expect(u.kapital?.belop).toBe(0);
    expect(u.kapital?.valuta).toBe("NOK");
    expect(u.kapital?.innfortDato).toBe("2020-01-01");
    expect(u.field_evidence?.kapital?.state).toBe("reported");
  });

  it("sisteInnsendteAarsregnskap is the filed year, never a stale/not-stale verdict", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.sisteInnsendteAarsregnskap).toBe("2024");
    expect(u.field_evidence?.sisteInnsendteAarsregnskap?.observed_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(JSON.stringify(u)).not.toMatch(/stale|fresh|outdated/i);
  });

  it("is not_applicable for an ENK, which never files accounts", () => {
    const enk = { ...EQUINOR_FULL, organisasjonsform: { kode: "ENK" }, sisteInnsendteAarsregnskap: undefined };
    const u = mapUnit(enk, "hovedenhet");
    expect(u.field_evidence?.sisteInnsendteAarsregnskap?.state).toBe("not_applicable");
  });

  it("secondary NACE codes keep code, description and order; none are invented", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.naeringskode2?.kode).toBe("06.200");
    expect(u.naeringskode2?.beskrivelse).toBeTruthy();
    expect(u.naeringskode3?.kode).toBe("19.200");

    const only1 = { ...EQUINOR_FULL, naeringskode2: undefined, naeringskode3: undefined };
    const u2 = mapUnit(only1, "hovedenhet");
    expect(u2.naeringskode2).toBeUndefined();
    expect(u2.naeringskode3).toBeUndefined();
  });

  it("historical names keep their dates and never overwrite navn", () => {
    const u = mapUnit(EQUINOR_FULL, "hovedenhet");
    expect(u.navn).toBe(EQUINOR_FULL.navn);
    for (const h of u.historiskeNavn ?? []) expect(h.fraDato ?? h.tilDato).toBeTruthy();
  });

  it("no field emits a state outside its registry-declared set, and every declared state is reachable", () => {
    // EQUINOR_FULL alone only ever exercises "reported" — every field is present. A conformance
    // test that can't fail on the states it exists to guard is not a guard, so this runs across a
    // set of fixtures that between them exercise every FieldState, each derived from EQUINOR_FULL
    // by omitting or overriding specific fields (narrow trap fixtures, not payload-shape assertions).
    const observed: Record<string, Set<string>> = {};
    const record = (raw: unknown) => {
      const u = mapUnit(raw as never, "hovedenhet");
      for (const [field, ev] of Object.entries(u.field_evidence ?? {})) {
        // Property 1: no field emits a state outside its registry-declared set.
        expect(FIELD_REGISTRY[field]?.states, `${field} missing from registry`).toBeDefined();
        expect(FIELD_REGISTRY[field]!.states, `${field} emitted "${ev.state}", not in its declared states`).toContain(
          ev.state,
        );
        (observed[field] ??= new Set()).add(ev.state);
      }
    };

    // 1. all-present — exercises "reported" for every registry field.
    record(EQUINOR_FULL);

    // 2. ENK with no filed accounts — exercises "not_applicable" for sisteInnsendteAarsregnskap
    //    (regnskapsloven § 1-2: an ENK never files).
    record({ ...EQUINOR_FULL, organisasjonsform: { kode: "ENK" }, sisteInnsendteAarsregnskap: undefined });

    // 3. register holds a headcount but doesn't send it — exercises "withheld_by_register" for
    //    antallAnsatte (brreg's own harRegistrertAntallAnsatte signal, not payload absence).
    record({ ...EQUINOR_FULL, antallAnsatte: undefined, harRegistrertAntallAnsatte: true });

    // 4. sparse unit: every registry field absent, not ENK, register makes no headcount claim —
    //    exercises "absent_from_response" for every field.
    const {
      stiftelsesdato,
      sisteInnsendteAarsregnskap,
      registrertIForetaksregisteret,
      erIKonsern,
      kapital,
      historiskeNavn,
      antallAnsatte,
      harRegistrertAntallAnsatte,
      ...sparse
    } = EQUINOR_FULL as Record<string, unknown>;
    record({ ...sparse, organisasjonsform: { kode: "AS" } });

    // Property 2: every state a field DECLARES must be reachable by at least one fixture above.
    // A declared-but-unreachable state is either a dead declaration to remove or an underivable
    // claim — the exact defect class this registry exists to refuse. Fail loudly, naming them.
    const unreachable: string[] = [];
    for (const [field, entry] of Object.entries(FIELD_REGISTRY)) {
      for (const state of entry.states) {
        if (!observed[field]?.has(state)) unreachable.push(`${field}:${state}`);
      }
    }
    expect(unreachable, `declared states never observed in any fixture: ${unreachable.join(", ")}`).toEqual([]);
  });

  it("every registry entry carries a source gloss — a mapped field cannot ship without one", () => {
    for (const [field, entry] of Object.entries(FIELD_REGISTRY)) {
      expect(entry.gloss, `${field} has no gloss`).toBeTruthy();
      expect(entry.source_ref, `${field} has no source_ref`).toBeTruthy();
    }
  });
});
