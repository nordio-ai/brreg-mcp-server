import { describe, it, expect } from "vitest";
import { mapRoles, looksLikeFnr, containsFnrShape, fetchRoles } from "../src/tools/roles.js";
import { AS_ROLES, ENK_ROLES, ROLES_WITH_SNEAKY_FNR, ROLES_WITH_FNR_IN_ORG_NAME } from "./fixtures/roller.js";

/** A fetchImpl that always answers with the given raw /roller payload, whatever URL is requested. */
const fetchImplFor = (raw: unknown): typeof fetch =>
  (async () =>
    new Response(JSON.stringify(raw), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;

describe("[fixture] get_roles — include_persons defaults false", () => {
  it("returns structure only, with ZERO person names", () => {
    const out = mapRoles(AS_ROLES, false);
    const json = JSON.stringify(out);

    expect(json).not.toContain("Ola");
    expect(json).not.toContain("Nordmann");
    expect(json).not.toContain("Kari");
    expect(out.roles.every((r) => r.person === undefined)).toBe(true);
    expect(out.summary.persons_included).toBe(false);
  });

  it("structure alone is enough to qualify a company — which is the point", () => {
    const out = mapRoles(AS_ROLES, false);
    expect(out.summary.has_daglig_leder).toBe(true);
    expect(out.summary.board_size).toBe(2);
    expect(out.summary.codes_present).toContain("LEDE");
    // ...all without a single name leaving the process.
    expect(JSON.stringify(out)).not.toMatch(/Nordmann|Testesen|Eksempel/);
  });

  it("names appear only on explicit opt-in", () => {
    const out = mapRoles(AS_ROLES, true);
    const dagl = out.roles.find((r) => r.code === "DAGL");
    expect(dagl?.person).toEqual({
      fornavn: "Ola",
      etternavn: "Nordmann",
      fodselsdato: "1970-01-01",
      erDoed: false,
    });
    expect(out.summary.persons_included).toBe(true);
  });
});

describe("[fixture] get_roles — the allowlist", () => {
  /**
   * DECISION (Frank, repo owner, 2026-07-21): "all data that api provides is accepted." fodselsdato
   * and erDoed are exposed alongside navn — but ONLY behind the same include_persons gate as the
   * name. There is no separate control for birth data; include_persons:false is a total blackout.
   */
  it("emits fodselsdato/erDoed ONLY with include_persons:true", () => {
    const off = JSON.stringify(mapRoles(AS_ROLES, false));
    expect(off).not.toContain("fodselsdato");
    expect(off).not.toContain("erDoed");
    expect(off).not.toContain("1970-01-01");
    expect(off).not.toContain("1965-05-05");

    const on = JSON.stringify(mapRoles(AS_ROLES, true));
    expect(on).toContain("fodselsdato");
    expect(on).toContain("erDoed");
    expect(on).toContain("1970-01-01");
  });

  /**
   * An allowlist beats a denylist: this fnr sits under `identifikator`, a key no denylist
   * would have thought to strip. Nothing reaches the output that isn't explicitly named.
   */
  it("drops an fnr hidden under an unexpected key (allowlist, not denylist)", () => {
    for (const include of [false, true]) {
      const json = JSON.stringify(mapRoles(ROLES_WITH_SNEAKY_FNR, include));
      expect(json).not.toContain("01017012343");
      expect(json).not.toContain("identifikator");
      expect(containsFnrShape(JSON.parse(json))).toBe(false);
    }
  });

  it("no fnr-shaped value at any depth of any output", () => {
    for (const fixture of [AS_ROLES, ENK_ROLES, ROLES_WITH_SNEAKY_FNR]) {
      for (const include of [false, true]) {
        expect(containsFnrShape(mapRoles(fixture, include))).toBe(false);
      }
    }
  });
});

describe("[fixture] fnr value-shape detection (mod-11, not a key name)", () => {
  // Synthetic, checksum-valid: DOB 01.01.1970, individual 123 → control digits 43.
  it("recognises a valid fnr by checksum", () => {
    expect(looksLikeFnr("01017012343")).toBe(true);
  });

  // The point of a checksum: 11 digits alone is not an fnr, so a length check would false-positive
  // on every phone number and invoice reference. These differ from the valid one by control digits only.
  it("rejects an 11-digit string with a bad checksum", () => {
    expect(looksLikeFnr("01017012345")).toBe(false);
    expect(looksLikeFnr("01017012346")).toBe(false);
    expect(looksLikeFnr("12345678901")).toBe(false);
  });

  it("ignores non-fnr shapes (a 9-digit orgnr is not an fnr)", () => {
    expect(looksLikeFnr("923609016")).toBe(false);
    expect(looksLikeFnr("")).toBe(false);
  });
});

describe("[fixture] get_roles — resolved per org form", () => {
  /** Reading only DAGL/LEDE made 10,105 of 13,028 companies (78%) look contactless. */
  it("ENK: resolves INNH — the owner, where there is no board", () => {
    const out = mapRoles(ENK_ROLES, false);
    expect(out.summary.has_innehaver).toBe(true);
    expect(out.summary.codes_present).toContain("INNH");
    expect(out.summary.board_size).toBe(0); // ENKs have no board — correct, not a gap
  });

  it("an INNH-only company is NOT contactless (the 78% bug)", () => {
    const out = mapRoles(ENK_ROLES, false);
    expect(out.summary.has_daglig_leder).toBe(false);
    // The naive read: "no DAGL, no LEDE → no contact". But:
    expect(out.roles.length).toBeGreaterThan(0);
    expect(out.summary.has_innehaver).toBe(true);
  });

  it("describes INNH so the agent knows what it is", () => {
    const out = mapRoles(ENK_ROLES, false);
    expect(out.roles[0]!.description).toMatch(/sole proprietor|owner/i);
  });
});

describe("[fixture] get_roles — a role's subject is not always a person", () => {
  it("REVI resolves as an organisation and does not crash the person parser", () => {
    const out = mapRoles(AS_ROLES, true);
    const revi = out.roles.find((r) => r.code === "REVI");
    expect(revi).toBeDefined();
    expect(revi!.organisation).toEqual({ orgnr: "999999990", navn: "TESTREVISJON AS" });
    expect(revi!.person).toBeUndefined();
  });
});

describe("[fixture] non-person role attributes", () => {
  it("exposes avregistrert so a resigned director is distinguishable from a current one", () => {
    const out = mapRoles(AS_ROLES, false);
    expect(out.roles[0]?.avregistrert).toBe(false);
  });

  it("exposes rekkefolge and the group's sistEndret", () => {
    const out = mapRoles(AS_ROLES, false);
    expect(out.roles[0]?.rekkefolge).toBe(0);
    expect(out.roles[0]?.sistEndret).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("returns fodselsdato and erDoed when include_persons is on", () => {
    const out = mapRoles(AS_ROLES, true);
    const person = out.roles[0]?.person;
    expect(person?.fodselsdato).toBe("1970-01-01");
    expect(person?.erDoed).toBe(false);
  });

  it("emits NO person data at all when include_persons is off", () => {
    const json = JSON.stringify(mapRoles(AS_ROLES, false));
    expect(json).not.toContain("fodselsdato");
    expect(json).not.toContain("erDoed");
    expect(json).not.toContain("Mockmann");
  });

  it("still refuses anything shaped like a fodselsnummer, even with persons on", () => {
    const json = JSON.stringify(mapRoles(ROLES_WITH_SNEAKY_FNR, true));
    expect(containsFnrShape(JSON.parse(json))).toBe(false);
  });
});

describe("[fixture] get_roles — mellomnavn (declared in RawRoles, never mapped)", () => {
  it("maps mellomnavn onto role.person when include_persons is on", () => {
    const out = mapRoles(AS_ROLES, true);
    const lede = out.roles.find((r) => r.code === "LEDE");
    expect(lede?.person?.mellomnavn).toBe("Berg");
  });

  it("mellomnavn is absent, not null, when there is none (Ola has no mellomnavn in the fixture)", () => {
    const out = mapRoles(AS_ROLES, true);
    const dagl = out.roles.find((r) => r.code === "DAGL");
    expect(dagl?.person?.mellomnavn).toBeUndefined();
  });

  it("mellomnavn is gated by include_persons like every other person field", () => {
    const json = JSON.stringify(mapRoles(AS_ROLES, false));
    expect(json).not.toContain("Berg");
  });
});

describe("[fixture] get_roles — the runtime fnr guard (fetchRoles, not just mapRoles)", () => {
  /**
   * mapRoles() being fnr-clean proves the mapper is safe; it does not prove the SERVED response is,
   * because nothing before this called containsFnrShape() on what fetchRoles actually returns. This
   * exercises the real call path: an fnr-shaped value inside a field the allowlist copies through
   * unconditionally (the REVI organisation's name) must never leave fetchRoles, whether persons are
   * requested or not.
   */
  it("refuses to ship a response containing an fnr-shaped value — include_persons:false", async () => {
    const res = await fetchRoles("999999990", false, { fetchImpl: fetchImplFor(ROLES_WITH_FNR_IN_ORG_NAME) });
    expect(res.status).toBe("error");
    if (res.status !== "error") return;
    expect(res.message).not.toContain("01017012343");
  });

  it("refuses to ship a response containing an fnr-shaped value — include_persons:true", async () => {
    const res = await fetchRoles("999999990", true, { fetchImpl: fetchImplFor(ROLES_WITH_FNR_IN_ORG_NAME) });
    expect(res.status).toBe("error");
    if (res.status !== "error") return;
    expect(res.message).not.toContain("01017012343");
  });

  it("a clean payload still ships normally through the same path (the guard doesn't false-positive)", async () => {
    const res = await fetchRoles("918035443", false, { fetchImpl: fetchImplFor(AS_ROLES) });
    expect(res.status).toBe("ok");
  });
});
