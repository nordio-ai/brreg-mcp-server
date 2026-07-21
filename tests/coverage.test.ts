import { describe, it, expect } from "vitest";
import { mapUnit } from "../src/tools/units.js";
import { mapRegnskap } from "../src/tools/financials.js";
import { mapRoles } from "../src/tools/roles.js";
import {
  EQUINOR_FULL,
  SUBUNIT_FULL,
  BANKRUPT_UNIT,
  UNDER_AVVIKLING_UNIT,
  TVANGSOPPLOST_UNIT,
} from "./fixtures/enheter.js";
import { EQUINOR_USD } from "./fixtures/regnskap.js";
import { AS_ROLES } from "./fixtures/roller.js";

/**
 * [fixture] Upstream-vs-exposed parity.
 *
 * get_units returned 12 of the ~40 fields /enheter publishes, and nothing failed — the gap was
 * invisible because no test compared the two. `epostadresse` was dropped by `mapUnit()` for
 * months WHILE this server's own instructions, description and `brreg://reference` all asserted
 * the register held no contact data (see the doc comment on `Unit.epostadresse` in
 * src/tools/units.ts). Task 1 fixed the known drops; this test is the guard that stops the NEXT
 * one from being invisible the same way — it fails CI, by name, the moment brreg publishes a
 * field `mapUnit()` doesn't carry through.
 *
 * KNOWN_UNMAPPED is an explicit, justified exclusion list, not a dumping ground. Every entry
 * needs a reason a reviewer can check independently of this file. A field with no good reason
 * gets mapped, not excluded.
 */
const KNOWN_UNMAPPED = new Set([
  // HAL navigation links. Never present in EQUINOR_FULL itself (stripHal() runs on the HTTP
  // path, before mapUnit ever sees the payload — see src/http.ts), but organisasjonsform._links
  // shows the shape brreg actually sends, and a top-level `_links` sibling is documented HAL
  // behavior on /enheter. Listed defensively so a raw (non-http-path) payload with it present
  // doesn't silently fail this test for the wrong reason.
  "_links",
  // brreg response/envelope metadata ("Enhet" | "Underenhet") — describes which endpoint
  // answered, not a fact about the company. `unit_type` already carries that distinction.
  "respons_klasse",
]);

/** Fields mapUnit() deliberately renames or derives — same upstream fact, different output key. */
const DERIVED: Record<string, string> = {
  naeringskode1: "naeringskode",
  harRegistrertAntallAnsatte: "antallAnsatte_reported",
};

describe("[fixture] every upstream field is mapped or explicitly excluded", () => {
  it("no field from a real /enheter payload is silently dropped", () => {
    const mapped = new Set(Object.keys(mapUnit(EQUINOR_FULL, "hovedenhet")));
    const dropped = Object.keys(EQUINOR_FULL).filter((k) => {
      if (KNOWN_UNMAPPED.has(k)) return false;
      if (DERIVED[k] && mapped.has(DERIVED[k])) return false;
      return !mapped.has(k);
    });
    expect(dropped, `unmapped upstream fields: ${dropped.join(", ")}`).toEqual([]);
  });
});

/**
 * [fixture] Task 3's own guard: the same defect class, on the OTHER endpoint.
 *
 * /underenheter is not /enheter with fewer fields — it has its own field set (oppstartsdato,
 * nedleggelsesdato, datoEierskifte, hjelpeenhetskode are real and Underenhet-exclusive or
 * Underenhet-discovered; see src/tools/units.ts doc comments), and nothing before this test
 * compared it against what mapUnit() actually carries through. Same shape as the /enheter guard
 * above, same rule: an excluded field needs a reason a reviewer can check independently, not a
 * shrug to get green.
 */
const KNOWN_UNMAPPED_SUBUNIT = new Set([
  // Same HAL/envelope reasoning as KNOWN_UNMAPPED above — not a fact about the subunit.
  "_links",
  "respons_klasse",
]);

describe("[fixture] every upstream field is mapped or explicitly excluded — subunits", () => {
  it("no field from a real /underenheter payload is silently dropped", () => {
    const mapped = new Set(Object.keys(mapUnit(SUBUNIT_FULL, "underenhet")));
    const dropped = Object.keys(SUBUNIT_FULL).filter((k) => {
      if (KNOWN_UNMAPPED_SUBUNIT.has(k)) return false;
      if (DERIVED[k] && mapped.has(DERIVED[k])) return false;
      return !mapped.has(k);
    });
    expect(dropped, `unmapped upstream fields: ${dropped.join(", ")}`).toEqual([]);
  });
});

/**
 * [fixture] The coverage guard's own blind spot, closed.
 *
 * KNOWN_UNMAPPED/KNOWN_UNMAPPED_SUBUNIT above only ever ran against HEALTHY units — EQUINOR_FULL
 * and SUBUNIT_FULL both have konkurs/underAvvikling/underTvangsavviklingEllerTvangsopplosning
 * present but false. Their companion DATE fields (konkursdato, underAvviklingDato,
 * tvangsopplostPgaManglendeRegnskapDato) only exist on brreg's side once the matching flag is
 * true — so a healthy-only fixture set can never see them "dropped"; the key is simply never in
 * the payload to compare against. Confirmed live 2026-07-21 (Frank): a bankrupt unit has
 * `konkurs`, `konkursdato`, `underAvvikling` that a healthy one lacks. Same reasoning as the
 * KNOWN_UNMAPPED guards above, run against three real distressed units instead of a healthy one.
 */
const KNOWN_UNMAPPED_DISTRESSED = new Set([
  "_links",
  "respons_klasse",
]);

describe("[fixture] every upstream field is mapped or explicitly excluded — distressed units", () => {
  it.each([
    ["bankrupt (konkurs)", BANKRUPT_UNIT],
    ["under voluntary liquidation (underAvvikling)", UNDER_AVVIKLING_UNIT],
    ["forcibly dissolved (tvangsopplost)", TVANGSOPPLOST_UNIT],
  ])("no field from a real %s payload is silently dropped", (_label, fixture) => {
    const mapped = new Set(Object.keys(mapUnit(fixture, "hovedenhet")));
    const dropped = Object.keys(fixture).filter((k) => {
      if (KNOWN_UNMAPPED_DISTRESSED.has(k)) return false;
      if (DERIVED[k] && mapped.has(DERIVED[k])) return false;
      return !mapped.has(k);
    });
    expect(dropped, `unmapped upstream fields: ${dropped.join(", ")}`).toEqual([]);
  });

  /**
   * The guard above only proves mapUnit() ASSIGNS a key for every distressed-state field — not that
   * a real value reaches it. mapUnit() assigns keys even when the source value is undefined, so
   * `Object.keys(mapped)` includes e.g. `konkursdato` whether or not the register actually sent one.
   * Concrete values here, live-verified 2026-07-21 (Frank): 926455249 (BANKRUPT_UNIT) →
   * konkursdato/fravalgRevisjonDato/fravalgRevisjonBeslutningsDato; 931744682 (TVANGSOPPLOST_UNIT) →
   * tvangsopplostPgaManglendeRegnskapDato. UNDER_AVVIKLING_UNIT's underAvviklingDato is asserted
   * against the fixture's own recorded value (captured live when the fixture was built — see its
   * doc comment in tests/fixtures/enheter.ts) rather than a second independently-supplied literal.
   */
  it("bankrupt unit: konkursdato and the audit-opt-out dates carry real values, not just keys", () => {
    const mapped = mapUnit(BANKRUPT_UNIT, "hovedenhet");
    expect(mapped.konkursdato).toBe("2026-02-27");
    expect(mapped.fravalgRevisjonDato).toBe("2021-01-26");
    expect(mapped.fravalgRevisjonBeslutningsDato).toBe("2021-01-15");
  });

  it("under voluntary liquidation: underAvviklingDato carries a real value, not just a key", () => {
    const mapped = mapUnit(UNDER_AVVIKLING_UNIT, "hovedenhet");
    expect(mapped.underAvviklingDato).toBe(UNDER_AVVIKLING_UNIT.underAvviklingDato);
    expect(mapped.underAvviklingDato).toBeTruthy();
  });

  it("forcibly dissolved: tvangsopplostPgaManglendeRegnskapDato carries a real value, not just a key", () => {
    const mapped = mapUnit(TVANGSOPPLOST_UNIT, "hovedenhet");
    expect(mapped.tvangsopplostPgaManglendeRegnskapDato).toBe("2026-06-04");
  });
});

/**
 * [fixture] Task 4's own guard: same defect class, on /regnskapsregisteret.
 *
 * /regnskap does NOT shadow /enheter's shallow shape: it is 13 top-level keys nesting three deep
 * to 33 leaf figures, and mapRegnskap()'s output field names rarely match the upstream path
 * (`sumOmloepsmidler` comes from `eiendeler.omloepsmidler.sumOmloepsmidler`). A plain
 * `Object.keys()` comparison, as used for /enheter above, would not even line up here — it would
 * compare 13 upstream keys against ~30 output fields and call every one of them "dropped". So this
 * guard flattens the raw payload to dotted leaf paths first, then checks each leaf is accounted
 * for by PATH_TO_FIELD (mapped, possibly under a different name) or KNOWN_UNMAPPED_FINANCIALS
 * (excluded, with a reason a reviewer can check independently — same bar as the /enheter guards).
 */
function leafPaths(obj: Record<string, unknown>, prefix = ""): string[] {
  const paths: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      paths.push(...leafPaths(v as Record<string, unknown>, path));
    } else {
      paths.push(path);
    }
  }
  return paths;
}

/** Every upstream leaf path mapRegnskap() reads, mapped to the output field it becomes. */
const PATH_TO_FIELD: Record<string, string> = {
  regnskapstype: "regnskapstype",
  valuta: "valuta",
  avviklingsregnskap: "avviklingsregnskap",
  oppstillingsplan: "oppstillingsplan",
  "regnskapsperiode.fraDato": "regnskapsperiodeFra",
  "regnskapsperiode.tilDato": "regnskapsperiodeTil",
  "virksomhet.organisasjonsform": "organisasjonsform",
  "virksomhet.morselskap": "morselskap",
  "revisjon.ikkeRevidertAarsregnskap": "ikkeRevidertAarsregnskap",
  "revisjon.fravalgRevisjon": "fravalgRevisjon",
  "regnkapsprinsipper.smaaForetak": "smaaForetak",
  "regnkapsprinsipper.regnskapsregler": "regnskapsregler",
  "resultatregnskapResultat.ordinaertResultatFoerSkattekostnad": "ordinaertResultatFoerSkattekostnad",
  "resultatregnskapResultat.aarsresultat": "aarsresultat",
  "resultatregnskapResultat.finansresultat.nettoFinans": "nettoFinans",
  "resultatregnskapResultat.finansresultat.finansinntekt.sumFinansinntekter": "sumFinansinntekter",
  "resultatregnskapResultat.finansresultat.finanskostnad.sumFinanskostnad": "sumFinanskostnad",
  "resultatregnskapResultat.driftsresultat.driftsresultat": "driftsresultat",
  "resultatregnskapResultat.driftsresultat.driftsinntekter.sumDriftsinntekter": "driftsinntekter",
  "resultatregnskapResultat.driftsresultat.driftskostnad.sumDriftskostnad": "sumDriftskostnad",
  "eiendeler.sumEiendeler": "sumEiendeler",
  "eiendeler.omloepsmidler.sumOmloepsmidler": "sumOmloepsmidler",
  "eiendeler.anleggsmidler.sumAnleggsmidler": "sumAnleggsmidler",
  "egenkapitalGjeld.sumEgenkapitalGjeld": "sumEgenkapitalGjeld",
  "egenkapitalGjeld.egenkapital.sumEgenkapital": "sumEgenkapital",
  "egenkapitalGjeld.egenkapital.opptjentEgenkapital.sumOpptjentEgenkapital": "sumOpptjentEgenkapital",
  "egenkapitalGjeld.egenkapital.innskuttEgenkapital.sumInnskuttEgenkaptial": "sumInnskuttEgenkapital",
  "egenkapitalGjeld.gjeldOversikt.sumGjeld": "sumGjeld",
  "egenkapitalGjeld.gjeldOversikt.kortsiktigGjeld.sumKortsiktigGjeld": "sumKortsiktigGjeld",
  "egenkapitalGjeld.gjeldOversikt.langsiktigGjeld.sumLangsiktigGjeld": "sumLangsiktigGjeld",
};

const KNOWN_UNMAPPED_FINANCIALS = new Set([
  // brreg's internal filing-record id. Not a fact about the company, and every caller already
  // has the orgnr they requested — same envelope reasoning as `_links` above.
  "id",
  // brreg's internal journal/registration number for the filing. Same reasoning as `id`.
  "journalnr",
  // Redundant with the orgnr the caller supplied as the request key.
  "virksomhet.organisasjonsnummer",
]);

describe("[fixture] every upstream leaf is mapped or explicitly excluded — financials", () => {
  it("no leaf from a real /regnskap payload is silently dropped", () => {
    const res = mapRegnskap(EQUINOR_USD[0]!, new Date("2026-07-21T00:00:00Z"));
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    const mapped = new Set(Object.keys(res.data));
    const leaves = leafPaths(EQUINOR_USD[0] as unknown as Record<string, unknown>);
    const dropped = leaves.filter((path) => {
      if (KNOWN_UNMAPPED_FINANCIALS.has(path)) return false;
      const field = PATH_TO_FIELD[path];
      return !field || !mapped.has(field);
    });
    expect(dropped, `unmapped upstream leaves: ${dropped.join(", ")}`).toEqual([]);
  });
});

/**
 * [fixture] /roller had no upstream-vs-exposed guard at all — this is exactly why `mellomnavn` sat
 * declared in RawRoles.person.navn and unmapped until this task. Same rule as every guard above: an
 * unmapped upstream field needs a reason a reviewer can check independently, not a shrug.
 *
 * /roller nests two levels deep per role entry (`person.navn`, `enhet`), each independently
 * allowlisted and independently renamed — shallow enough to diff per level rather than flattening
 * the whole tree to dotted paths the way the financials guard above does.
 *
 * Person fields are checked WITH include_persons:true, not excluded from the guard. They are
 * exposed data gated by a flag, not dropped data (see the DECISION note in src/tools/roles.ts) —
 * modelling that honestly means asking "when persons ARE requested, does every field brreg sends
 * survive the allowlist", not carving person fields out of the check. The include_persons:false
 * total blackout is proven separately, in tests/roles.test.ts.
 */
const KNOWN_UNMAPPED_ROLES = new Set([
  // `type.kode` becomes `code`; `type.beskrivelse` is superseded by `description`, which
  // ROLE_CODES overrides for known codes (see ROLE_CODES in src/tools/roles.ts) — description is
  // always populated, from one source or the other, so the raw field's information is never
  // dropped, just not always verbatim. Checked for truthiness below instead of exact matching.
  "type.beskrivelse",
  // `navn` is the object `fornavn`/`mellomnavn`/`etternavn` are flattened out of — the raw
  // container disappears, its three leaves don't.
  "person.navn",
]);

describe("[fixture] every upstream field is mapped or explicitly excluded — /roller", () => {
  const out = mapRoles(AS_ROLES, true);

  it("DAGL entry (a person, no mellomnavn): every raw leaf is mapped or excluded", () => {
    const group = AS_ROLES.rollegrupper[0]!;
    const entry = group.roller[0]! as any; // union across role shapes (person vs enhet) — test-only
    const role = out.roles.find((r) => r.code === "DAGL")!;

    const raw: Record<string, unknown> = {
      "type.kode": entry.type!.kode,
      "type.beskrivelse": entry.type!.beskrivelse,
      avregistrert: entry.avregistrert,
      rekkefolge: entry.rekkefolge,
      "person.navn": entry.person!.navn,
      "person.navn.fornavn": entry.person!.navn!.fornavn,
      "person.navn.etternavn": entry.person!.navn!.etternavn,
      "person.fodselsdato": entry.person!.fodselsdato,
      "person.erDoed": entry.person!.erDoed,
    };
    const dropped = Object.keys(raw).filter((path) => {
      if (KNOWN_UNMAPPED_ROLES.has(path)) return false;
      if (path === "type.kode") return role.code !== raw[path];
      if (path === "avregistrert") return role.avregistrert !== raw[path];
      if (path === "rekkefolge") return role.rekkefolge !== raw[path];
      if (path === "person.navn.fornavn") return role.person?.fornavn !== raw[path];
      if (path === "person.navn.etternavn") return role.person?.etternavn !== raw[path];
      if (path === "person.fodselsdato") return role.person?.fodselsdato !== raw[path];
      if (path === "person.erDoed") return role.person?.erDoed !== raw[path];
      return false;
    });
    expect(dropped, `unmapped upstream leaves: ${dropped.join(", ")}`).toEqual([]);
    expect(role.description, "description must be populated from ROLE_CODES or type.beskrivelse").toBeTruthy();

    // Group-level fields (not on the entry itself — from the enclosing rollegrupper).
    expect(role.group).toBe(group.type!.kode);
    expect(role.sistEndret).toBe(group.sistEndret);
  });

  it("LEDE entry (a person, WITH mellomnavn): mellomnavn survives the allowlist", () => {
    const group = AS_ROLES.rollegrupper[1]!;
    const entry = group.roller[0]! as any; // union across role shapes (person vs enhet) — test-only
    const role = out.roles.find((r) => r.code === "LEDE")!;
    expect(role.person?.mellomnavn, "mellomnavn dropped by mapRoles()").toBe(entry.person!.navn!.mellomnavn);
  });

  it("REVI entry (an organisation, not a person): every raw leaf is mapped or excluded", () => {
    const group = AS_ROLES.rollegrupper[2]!;
    const entry = group.roller[0]! as any; // union across role shapes (person vs enhet) — test-only
    const role = out.roles.find((r) => r.code === "REVI")!;

    const raw: Record<string, unknown> = {
      avregistrert: entry.avregistrert,
      rekkefolge: entry.rekkefolge,
      "enhet.organisasjonsnummer": entry.enhet!.organisasjonsnummer,
      "enhet.navn": entry.enhet!.navn,
    };
    const expectedNavn = Array.isArray(entry.enhet!.navn) ? entry.enhet!.navn.join(" ") : entry.enhet!.navn;

    expect(role.organisation, "enhet role should map to role.organisation").toBeDefined();
    // enhet.organisasjonsnummer renames to organisation.orgnr; enhet.navn stays organisation.navn.
    expect(role.organisation?.orgnr, "enhet.organisasjonsnummer dropped").toBe(
      raw["enhet.organisasjonsnummer"],
    );
    expect(role.organisation?.navn, "enhet.navn dropped").toBe(expectedNavn);
    expect(role.avregistrert).toBe(raw.avregistrert);
    expect(role.rekkefolge).toBe(raw.rekkefolge);
    // person must stay absent — REVI's subject is an organisation, not a person.
    expect(role.person).toBeUndefined();
  });
});
