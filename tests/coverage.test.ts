import { describe, it, expect } from "vitest";
import { mapUnit } from "../src/tools/units.js";
import { EQUINOR_FULL, SUBUNIT_FULL } from "./fixtures/enheter.js";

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
