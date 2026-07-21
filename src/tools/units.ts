import { z } from "zod";
import { readOnlyExternal, type ToolDef } from "@nordio/server-kit";
import { brregGet, buildUrl, fanOut, seg, type ItemResult, type Result } from "../http.js";
import { orgnr, isNaturalPerson } from "../schemas.js";
import { buildFieldEvidence, type FieldEvidence, type EvidenceSource } from "../field-registry.js";

/**
 * get_units — lookup by orgnr.
 *
 * Deliberately takes NO `unit_type` parameter. An orgnr does not reveal which register it lives
 * in, so asking the agent to pick would force it to guess a fact it cannot know — and a wrong
 * guess returns a 404 that isn't true. Finding the parent register is a READ, and reads belong
 * tool-side (§4). We try /enheter, fall back to /underenheter on 404, and return `unit_type` as
 * a FIELD. One extra request, only in the subunit case, and no wrong-answer path at all. A
 * resolved subunit costs a SECOND extra request too — to its parent, purely to learn the
 * parent's organisasjonsform, because a subunit's own is never "ENK" and is_natural_person would
 * otherwise be silently wrong for every subunit of a sole proprietorship. See MapUnitOpts.
 *
 * The register has THREE states, not two:
 *   active  → 200, full payload
 *   slettet → 200, REDUCED payload + slettedato   ← dissolved. Lands in the `ok` branch.
 *   fjernet → 410                                  ← removed on legal grounds.
 * A parser that asserts `antallAnsatte` throws on a valid slettet response; one that ignores
 * slettedato reports a dissolved company as a live lead.
 */

export type UnitType = "hovedenhet" | "underenhet";

/** brreg returns the same address shape for forretnings-, belliggenhets- and postadresse. */
export interface Address {
  adresse?: string[];
  postnummer?: string;
  poststed?: string;
  kommunenummer?: string;
  kommune?: string;
  landkode?: string;
  land?: string;
}

/** A NACE code with its official description. naeringskode1 is primary; 2 and 3 are real and were dropped. */
export interface NaceCode {
  kode?: string;
  beskrivelse?: string;
}

/** Share capital. Carries its own valuta — do not compare `belop` across companies without it. */
export interface Kapital {
  belop?: number;
  antallAksjer?: number;
  type?: string;
  valuta?: string;
  innfortDato?: string;
}

/**
 * One prior registered name with its validity window. The brief for this task described
 * `historiskeNavn` as `string[]` — live data (verified against EQUINOR_FULL, captured 2026-07-20)
 * shows it is an array of these objects, not bare strings. Typed against the real payload.
 */
export interface HistoriskNavn {
  navn?: string;
  fraDato?: string;
  tilDato?: string;
}

export interface Unit {
  organisasjonsnummer: string;
  navn?: string;
  organisasjonsform?: string;
  unit_type: UnitType;
  /**
   * True for ENK. Foretaksnavneloven §2-2 REQUIRES a sole proprietorship's registered name to
   * contain the owner's surname — so for ~74% of the register `navn` IS a natural person and
   * `forretningsadresse` is frequently a home address.
   *
   * We cannot withhold the name (it is the company's name, and it is what was asked for), so the
   * honest control is to SAY SO. get_roles gates names behind include_persons; this is the
   * equivalent signal for the tools that cannot gate.
   */
  is_natural_person: boolean;
  /** null when brreg never published a headcount — NEVER 0. See antallAnsatte_reported. */
  antallAnsatte?: number | null;
  /**
   * Whether the REGISTER holds a headcount — brreg's own `harRegistrertAntallAnsatte`, not an
   * inference from the field being absent.
   *
   * The distinction matters and an earlier version got it wrong. `antallAnsatte` is absent from the
   * payload for ~90% of units, and the payload never shows a value below 5 — from which this server
   * concluded "the count is unknown for 96% of units". **It is not unknown. It is withheld.**
   * brreg exposes it through the range filter instead: for Oslo hairdressers, 930 have 0 employees,
   * **219 have 1–4** (never shown in the payload), and 134 have ≥5 — summing to exactly the 1,283
   * total. The register knows every count.
   *
   * So `antallAnsatte: null` + `antallAnsatte_reported: true` means "brreg has a number and is not
   * showing it here — use search_units with employees_min/employees_max to filter on it".
   */
  antallAnsatte_reported: boolean;
  naeringskode?: string;
  naeringskode_beskrivelse?: string;
  kommunenummer?: string;
  poststed?: string;
  registrertIMvaregisteret?: boolean;
  konkurs?: boolean;
  /**
   * Only present once `konkurs` is true — the date bankruptcy proceedings opened. Absent on a
   * healthy unit, which is why no fixture before this one ever exercised it (verified live
   * 2026-07-21 against a real bankrupt AS via `?konkurs=true` — every healthy fixture in this repo
   * has `konkurs: false` and simply never carries the key).
   */
  konkursdato?: string;
  underAvvikling?: boolean;
  /** Only present once `underAvvikling` is true. Same absent-on-healthy pattern as konkursdato. */
  underAvviklingDato?: string;
  /**
   * CONTACT DATA. brreg holds it, and an earlier version of this server told agents it did not.
   *
   * The claim "brreg holds no email and no phone — those fields do not exist" was in this tool's
   * description, in `instructions`, in `brreg://reference` and in the README. It came from an
   * analysis of a lead-gen run's output CSVs, which showed 0% — because that run's script never
   * REQUESTED these fields. A script's field selection was encoded as a fact about the register.
   * Measured live on 300 Oslo units: epost 26.7%, mobil 22.7%, telefon 12.3%, hjemmeside 11.0%.
   * mapUnit did not even map them, so the most valuable fields for the actual use case were
   * silently dropped while the agent was told they did not exist.
   */
  epostadresse?: string;
  telefon?: string;
  mobil?: string;
  hjemmeside?: string;
  /** Present only for a dissolved unit. Its presence IS the deleted signal. */
  slettedato?: string;
  overordnetEnhet?: string;

  /**
   * Subunit lifecycle — present on /underenheter only; a hovedenhet carries none of these.
   * Verified against the live Underenhet schema (data.brreg.no/enhetsregisteret/api/dokumentasjon)
   * and a real payload captured 2026-07-21 (990035601: oppstartsdato + datoEierskifte both
   * present). nedleggelsesdato is real (schema-confirmed) but rare in the wild — no live sample
   * this session had it set, since most subunits are still operating.
   */
  oppstartsdato?: string;
  nedleggelsesdato?: string;
  /** Date the subunit changed owner. Distinct from oppstartsdato — a subunit can outlive several owners. */
  datoEierskifte?: string;

  /**
   * Full address objects. `kommunenummer`/`poststed` above are kept as flattened conveniences
   * because existing consumers read them — this adds reach without breaking the contract.
   *
   * postadresse is why the kommunenummer filter leaks: brreg matches an address that is not
   * necessarily forretningsadresse, which is how GOLDILOCKS BIDCO AS (Bergen) answered an Oslo
   * query. Exposing both lets a caller see the discrepancy instead of inheriting it.
   */
  forretningsadresse?: Address;
  beliggenhetsadresse?: Address;
  postadresse?: Address;

  /** Secondary/tertiary industry. The eval found 88.101 as a second code for home nursing — invisible while only naeringskode1 was mapped. */
  naeringskode2?: NaceCode;
  naeringskode3?: NaceCode;
  /**
   * Auxiliary-unit code (e.g. a warehouse or a head-office administration function that isn't the
   * unit's main economic activity). Same shape as a NACE code. Present on BOTH /enheter and
   * /underenheter in the live schema — not subunit-exclusive — but discovered while auditing
   * Underenhet for this task; verified live 2026-07-21 on subunit 973861883 (kode 52.220).
   */
  hjelpeenhetskode?: NaceCode;

  /** Founding date. Core lead-qualification signal; absent from output until now. */
  stiftelsesdato?: string;
  registreringsdatoEnhetsregisteret?: string;
  registreringsdatoForetaksregisteret?: string;

  /**
   * The year of the most recent annual accounts brreg holds — the register's OWN answer to the
   * question get_financials computes as `stale_months`. Cheaper and more authoritative than
   * inferring recency from a fetched statement.
   */
  sisteInnsendteAarsregnskap?: string;

  registrertIForetaksregisteret?: boolean;
  registrertIStiftelsesregisteret?: boolean;
  registrertIFrivillighetsregisteret?: boolean;
  registrertIPartiregisteret?: boolean;
  frivilligMvaRegistrertBeskrivelser?: string[];
  registreringsdatoMerverdiavgiftsregisteret?: string;
  /**
   * Distinct from `registreringsdatoMerverdiavgiftsregisteret` — a real, separate date on the
   * live payload (verified against EQUINOR_FULL, captured 2026-07-20: 1989-07-01 vs
   * 2022-09-20), not a duplicate. Found by tests/coverage.test.ts, which exists exactly to catch
   * a field like this before it goes silently missing the way epostadresse did.
   */
  registreringsdatoMerverdiavgiftsregisteretEnhetsregisteret?: string;
  registreringsdatoFrivilligMerverdiavgiftsregisteret?: string;
  registreringsdatoAntallAnsatteEnhetsregisteret?: string;
  registreringsdatoAntallAnsatteNAVAaregisteret?: string;

  institusjonellSektorkode?: NaceCode;
  /** Group membership — bears directly on the filed_no_revenue_line holding-company branch. */
  erIKonsern?: boolean;
  /**
   * Share capital. **An OBJECT, not a number** — {belop, antallAksjer, type, valuta, innfortDato}.
   * Typing this as `number` and mapping it with a `typeof === "number"` guard emits null for every
   * company in the register and fails nothing: a silent total data loss that looks like "no company
   * reports capital". Verified live 2026-07-20 on 923609016: belop 5976872600, valuta NOK.
   * Note it carries its OWN valuta — never compare belop across companies without reading it.
   */
  kapital?: Kapital;
  maalform?: string;
  vedtektsdato?: string;
  vedtektsfestetFormaal?: string[];
  aktivitet?: string[];
  historiskeNavn?: HistoriskNavn[];
  underTvangsavviklingEllerTvangsopplosning?: boolean;
  /**
   * One of several reason-specific dates brreg exposes for a forced dissolution; this is the
   * "missing annual accounts" ground. Only present once underTvangsavviklingEllerTvangsopplosning
   * is true — verified live 2026-07-21 against a real unit via `?underTvangsavviklingEllerTvangsopplosning=true`.
   * Other reason-codes (missing auditor, missing board) may exist on brreg's side but were not
   * observed in this session; add them the same way if/when a live sample surfaces one.
   */
  tvangsopplostPgaManglendeRegnskapDato?: string;
  paategninger?: unknown[];
  /** The date the unit opted out of statutory audit — small-AS territory, not distress-specific. */
  fravalgRevisjonDato?: string;
  /** The board/owner decision date behind fravalgRevisjonDato — distinct date, same opt-out. */
  fravalgRevisjonBeslutningsDato?: string;

  /**
   * Per-field evidence sidecar for the fields in FIELD_REGISTRY — lets a diligence consumer tell
   * `false` from `0` from missing from withheld, instead of collapsing all four into `undefined`.
   * Built once per mapUnit() call from the SAME raw payload and the SAME observed_at; see
   * field-registry.ts for why the state set is per-field, not global.
   */
  field_evidence?: Record<string, FieldEvidence>;
}

interface RawUnit {
  organisasjonsnummer?: string;
  navn?: string;
  organisasjonsform?: { kode?: string };
  antallAnsatte?: number;
  naeringskode1?: { kode?: string; beskrivelse?: string };
  forretningsadresse?: Address;
  beliggenhetsadresse?: Address;
  registrertIMvaregisteret?: boolean;
  konkurs?: boolean;
  konkursdato?: string;
  underAvvikling?: boolean;
  underAvviklingDato?: string;
  epostadresse?: string;
  telefon?: string;
  mobil?: string;
  hjemmeside?: string;
  harRegistrertAntallAnsatte?: boolean;
  slettedato?: string;
  overordnetEnhet?: string;
  oppstartsdato?: string;
  nedleggelsesdato?: string;
  datoEierskifte?: string;

  postadresse?: Address;
  naeringskode2?: NaceCode;
  naeringskode3?: NaceCode;
  hjelpeenhetskode?: NaceCode;
  stiftelsesdato?: string;
  registreringsdatoEnhetsregisteret?: string;
  registreringsdatoForetaksregisteret?: string;
  sisteInnsendteAarsregnskap?: string;
  registrertIForetaksregisteret?: boolean;
  registrertIStiftelsesregisteret?: boolean;
  registrertIFrivillighetsregisteret?: boolean;
  registrertIPartiregisteret?: boolean;
  frivilligMvaRegistrertBeskrivelser?: string[];
  registreringsdatoMerverdiavgiftsregisteret?: string;
  registreringsdatoMerverdiavgiftsregisteretEnhetsregisteret?: string;
  registreringsdatoFrivilligMerverdiavgiftsregisteret?: string;
  registreringsdatoAntallAnsatteEnhetsregisteret?: string;
  registreringsdatoAntallAnsatteNAVAaregisteret?: string;
  institusjonellSektorkode?: NaceCode;
  erIKonsern?: boolean;
  kapital?: Kapital;
  maalform?: string;
  vedtektsdato?: string;
  vedtektsfestetFormaal?: string[];
  aktivitet?: string[];
  historiskeNavn?: HistoriskNavn[];
  underTvangsavviklingEllerTvangsopplosning?: boolean;
  tvangsopplostPgaManglendeRegnskapDato?: string;
  paategninger?: unknown[];
  fravalgRevisjonDato?: string;
  fravalgRevisjonBeslutningsDato?: string;
}

/**
 * An ENK's registered address is frequently the owner's home: foretaksnavneloven § 2-2 requires the
 * name to contain the owner's surname, so name + street line together identify a natural person at
 * their residence. ~74% of the register is ENK, so emitting street lines by default would put home
 * addresses into every bulk scan. A company's registered office is not a home and is never gated.
 * Frank's decision 2026-07-21: gate on is_natural_person only, unlockable with includeAddresses.
 *
 * Strips ONLY the street `adresse` lines. `kommunenummer`, `postnummer`, `poststed`, `kommune`,
 * `landkode` and `land` are coarse location, not personal-data-shaped, and always stay.
 */
const gateAddress = (a: Address | undefined, natural: boolean, include: boolean): Address | undefined =>
  !a || !natural || include ? a : { ...a, adresse: undefined };

export interface MapUnitOpts {
  /** Unlock street-level address lines for a natural person (ENK). Defaults false. */
  includeAddresses?: boolean;
  /**
   * The PARENT enhet's organisasjonsform.kode, when mapping an underenhet AND the parent lookup
   * CONFIRMED a value. A subunit's OWN organisasjonsform is never "ENK" —
   * /enhetsregisteret/api/organisasjonsformer/underenheter lists exactly two codes, AAFY and
   * BEDR (verified live) — so is_natural_person is undecidable from a subunit payload alone. A
   * sole proprietorship's subunit is exactly as person-shaped as its parent: verified live
   * 2026-07-21, ENK 934551435 ("----ADVOKATFIRMAET CATO MYHRE") has subunit 934551524 with a
   * real street address (Grimelundshaugen 33) and organisasjonsform BEDR — nothing in the
   * subunit's own payload would have gated it. fetchUnit supplies this from one extra live
   * lookup on the subunit path.
   *
   * Left undefined with `parentLookupFailed` also undefined (i.e. a caller of mapUnit() directly,
   * with no parent signal at all) is the documented, unchanged fail-OPEN limitation for direct
   * callers — see units.test.ts "without parentOrganisasjonsform...". Left undefined WITH
   * `parentLookupFailed: true` is a different, third state — see below.
   */
  parentOrganisasjonsform?: string;
  /**
   * Set by fetchUnit when it ATTEMPTED the parent lookup (this is a subunit) but could not turn
   * it into a confirmed organisasjonsform — network error, non-200 status, or a 200 with the
   * field missing. This is NOT the same as "no parent signal was ever sought": it is a positive
   * record that the signal was sought and came back inconclusive.
   *
   * FAILS CLOSED: gated the same as a confirmed natural person. A transient brreg outage, or the
   * parent legitimately returning 404/410, must not be indistinguishable from "confirmed not an
   * ENK" — that would silently ship exactly the home addresses this gate exists to suppress
   * (Critical finding, 2026-07-21). Only an explicit `includeAddresses: true` from the caller
   * unlocks the street line for an unknown-shaped subunit, same as for a confirmed one.
   */
  parentLookupFailed?: boolean;
}

/** Tri-state read on whether a unit is person-shaped (ENK). Never collapsed to a boolean before
 * the gate decides — "unknown" needs to be visibly handled, not silently equal to either
 * confirmed state. See MapUnitOpts.parentLookupFailed for why "unknown" exists at all. */
export type PersonShape = "natural" | "not_natural" | "unknown";

function resolvePersonShape(ownOrganisasjonsform: string | undefined, opts: MapUnitOpts): PersonShape {
  if (isNaturalPerson(ownOrganisasjonsform)) return "natural";
  if (opts.parentOrganisasjonsform !== undefined) {
    return isNaturalPerson(opts.parentOrganisasjonsform) ? "natural" : "not_natural";
  }
  if (opts.parentLookupFailed) return "unknown";
  return "not_natural";
}

export function mapUnit(raw: RawUnit, unitType: UnitType, opts: MapUnitOpts = {}): Unit {
  const addr = raw.forretningsadresse ?? raw.beliggenhetsadresse;
  const shape = resolvePersonShape(raw.organisasjonsform?.kode, opts);
  // FAIL CLOSED: "unknown" takes the same path as "natural". An unresolved parent lookup is not
  // evidence the subunit's parent isn't an ENK — it is an absence of evidence, and for a control
  // whose entire purpose is not exposing a home address, absence of evidence must not read as
  // evidence of absence. Only `includeAddresses: true` (an explicit caller opt-in) unlocks it.
  const natural = shape !== "not_natural";
  const includeAddresses = opts.includeAddresses ?? false;
  // Captured ONCE per call, not per field — per-field timestamps would imply the fields were
  // read at different moments, when in fact there is one HTTP response, read once.
  const observedAt = new Date().toISOString();

  return {
    organisasjonsnummer: raw.organisasjonsnummer ?? "",
    navn: raw.navn,
    organisasjonsform: raw.organisasjonsform?.kode,
    unit_type: unitType,
    is_natural_person: natural,
    // absent → null, never 0. Same rule as sumDriftsinntekter; same reason.
    antallAnsatte: typeof raw.antallAnsatte === "number" ? raw.antallAnsatte : null,
    // brreg's own flag — NOT `antallAnsatte !== undefined`. The register can hold a count it does
    // not put in the payload (every 1–4 value is like this).
    antallAnsatte_reported: raw.harRegistrertAntallAnsatte ?? typeof raw.antallAnsatte === "number",
    naeringskode: raw.naeringskode1?.kode,
    naeringskode_beskrivelse: raw.naeringskode1?.beskrivelse,
    kommunenummer: addr?.kommunenummer,
    poststed: addr?.poststed,
    registrertIMvaregisteret: raw.registrertIMvaregisteret,
    konkurs: raw.konkurs,
    konkursdato: raw.konkursdato,
    underAvvikling: raw.underAvvikling,
    underAvviklingDato: raw.underAvviklingDato,
    epostadresse: raw.epostadresse,
    telefon: raw.telefon,
    mobil: raw.mobil,
    hjemmeside: raw.hjemmeside,
    slettedato: raw.slettedato,
    overordnetEnhet: raw.overordnetEnhet,
    oppstartsdato: raw.oppstartsdato,
    nedleggelsesdato: raw.nedleggelsesdato,
    datoEierskifte: raw.datoEierskifte,

    forretningsadresse: gateAddress(raw.forretningsadresse, natural, includeAddresses),
    beliggenhetsadresse: gateAddress(raw.beliggenhetsadresse, natural, includeAddresses),
    postadresse: gateAddress(raw.postadresse, natural, includeAddresses),
    naeringskode2: raw.naeringskode2,
    naeringskode3: raw.naeringskode3,
    hjelpeenhetskode: raw.hjelpeenhetskode,
    stiftelsesdato: raw.stiftelsesdato,
    registreringsdatoEnhetsregisteret: raw.registreringsdatoEnhetsregisteret,
    registreringsdatoForetaksregisteret: raw.registreringsdatoForetaksregisteret,
    sisteInnsendteAarsregnskap: raw.sisteInnsendteAarsregnskap,
    registrertIForetaksregisteret: raw.registrertIForetaksregisteret,
    registrertIStiftelsesregisteret: raw.registrertIStiftelsesregisteret,
    registrertIFrivillighetsregisteret: raw.registrertIFrivillighetsregisteret,
    registrertIPartiregisteret: raw.registrertIPartiregisteret,
    frivilligMvaRegistrertBeskrivelser: raw.frivilligMvaRegistrertBeskrivelser,
    registreringsdatoMerverdiavgiftsregisteret: raw.registreringsdatoMerverdiavgiftsregisteret,
    registreringsdatoMerverdiavgiftsregisteretEnhetsregisteret: raw.registreringsdatoMerverdiavgiftsregisteretEnhetsregisteret,
    registreringsdatoFrivilligMerverdiavgiftsregisteret: raw.registreringsdatoFrivilligMerverdiavgiftsregisteret,
    registreringsdatoAntallAnsatteEnhetsregisteret: raw.registreringsdatoAntallAnsatteEnhetsregisteret,
    registreringsdatoAntallAnsatteNAVAaregisteret: raw.registreringsdatoAntallAnsatteNAVAaregisteret,
    institusjonellSektorkode: raw.institusjonellSektorkode,
    erIKonsern: raw.erIKonsern,
    kapital: raw.kapital,
    maalform: raw.maalform,
    vedtektsdato: raw.vedtektsdato,
    vedtektsfestetFormaal: raw.vedtektsfestetFormaal,
    aktivitet: raw.aktivitet,
    historiskeNavn: raw.historiskeNavn,
    underTvangsavviklingEllerTvangsopplosning: raw.underTvangsavviklingEllerTvangsopplosning,
    tvangsopplostPgaManglendeRegnskapDato: raw.tvangsopplostPgaManglendeRegnskapDato,
    paategninger: raw.paategninger,
    fravalgRevisjonDato: raw.fravalgRevisjonDato,
    fravalgRevisjonBeslutningsDato: raw.fravalgRevisjonBeslutningsDato,
    // RawUnit has no index signature (it's a fixed, named shape); buildFieldEvidence needs one
    // for its dynamic `raw[source_path]` lookup. The cast is narrow and boundary-only — see
    // EvidenceSource's doc comment in field-registry.ts.
    field_evidence: buildFieldEvidence(raw as unknown as EvidenceSource, observedAt),
  };
}

export interface UnitsDeps {
  fetchImpl?: typeof fetch;
}

export async function fetchUnit(ref: string, deps: UnitsDeps = {}, opts: MapUnitOpts = {}): Promise<Result<Unit>> {
  const tryOne = async (path: string, unitType: UnitType): Promise<Result<Unit>> => {
    const res = await brregGet<RawUnit>(buildUrl(path), { fetchImpl: deps.fetchImpl });
    if (res.status === "error") return res;

    // slettet: HTTP 200 with a REDUCED payload. It is not an error and not a live company.
    if (res.data.slettedato) {
      return {
        status: "error",
        reason: "deleted",
        message: `Unit was dissolved (slettet) on ${res.data.slettedato}. It is not an active company.`,
      };
    }

    let mapOpts = opts;
    if (unitType === "underenhet" && res.data.overordnetEnhet) {
      // A subunit's own organisasjonsform is never "ENK" (only AAFY/BEDR exist), so
      // is_natural_person cannot be decided from this payload alone — see MapUnitOpts.
      // One extra live GET, only on this branch, to ask the parent. Not fatal if it fails: we
      // proceed without failing the whole subunit lookup over a secondary read (a network blip
      // on the parent must not break the child) — but "proceed" now means proceed with the
      // person-shape gate CLOSED, not proceed as if the parent had confirmed non-ENK. See
      // MapUnitOpts.parentLookupFailed for why: a 404/410/error/missing-field on the parent GET
      // is not proof the parent isn't an ENK, and treating it as proof was the Critical finding
      // this branch exists to fix.
      const parent = await brregGet<{ organisasjonsform?: { kode?: string } }>(
        buildUrl(`/enhetsregisteret/api/enheter/${seg(res.data.overordnetEnhet)}`),
        { fetchImpl: deps.fetchImpl },
      );
      const parentOrgForm = parent.status === "ok" ? parent.data.organisasjonsform?.kode : undefined;
      mapOpts =
        parentOrgForm !== undefined
          ? { ...opts, parentOrganisasjonsform: parentOrgForm }
          : { ...opts, parentLookupFailed: true };
    }

    return { status: "ok", data: mapUnit(res.data, unitType, mapOpts) };
  };

  const main = await tryOne(`/enhetsregisteret/api/enheter/${seg(ref)}`, "hovedenhet");
  // Only a genuine 404 justifies the fallback — never a 410 (which is an answer) or an error.
  if (main.status === "error" && main.reason === "not_found") {
    return tryOne(`/enhetsregisteret/api/underenheter/${seg(ref)}`, "underenhet");
  }
  return main;
}

export function makeUnitsTool(deps: UnitsDeps = {}): ToolDef {
  return {
    name: "get_units",
    title: "Look up Norwegian companies by organisation number",
    description:
      "Look up one or many Norwegian units (companies or branches) by 9-digit orgnr. Pass every orgnr " +
      "in `orgnrs` — one call, not one per company.\n\n" +
      "You do NOT need to know whether an orgnr is a main unit or a branch: the server resolves it and " +
      "tells you in `unit_type`.\n\n" +
      "Read these two fields carefully:\n" +
      "  • `antallAnsatte` is null for ~90% of units — but that does NOT mean unknown. brreg holds a " +
      "count for essentially every unit and simply withholds small ones from this payload: no value " +
      "below 5 is ever shown. `antallAnsatte_reported: true` with a null value means the register HAS " +
      "a number it is not showing you. To filter on headcount, use search_units employees_min/" +
      "employees_max — the range filter sees the hidden values.\n" +
      "  • A dissolved company returns an error with reason `deleted` plus its slettedato; one removed " +
      "for legal reasons returns reason `gone`. Neither is the same as `not_found`.\n\n" +
      "brreg DOES carry contact data, for a minority of units: `epostadresse` (~27%), `mobil` (~23%), " +
      "`telefon` (~12%), `hjemmeside` (~11%) on an Oslo sample. Coverage is thinner for sole " +
      "proprietorships.\n\n" +
      "`is_natural_person: true` means the unit is a sole proprietorship (ENK) and its NAME IS A " +
      "PERSON'S NAME — Norwegian law requires it to contain the owner's surname, and the address is " +
      "often their home. ~74% of the register. By default the street line of that address is " +
      "withheld too (coarse location — kommune/poststed — still comes through); set " +
      "`include_addresses: true` only once you have a real reason to see it.",
    inputSchema: {
      orgnrs: z.array(orgnr).min(1).max(200).describe("9-digit orgnrs. One call handles many."),
      include_addresses: z
        .boolean()
        .default(false)
        .describe(
          "Include street-level address lines for sole proprietorships (ENK). Defaults FALSE — an " +
            "ENK's registered address is frequently the owner's home, so this is off unless you " +
            "actually need it. Never affects companies: a registered office is not a home and is " +
            "always returned in full.",
        ),
    },
    annotations: readOnlyExternal,
    async handler(
      { orgnrs, include_addresses = false }: { orgnrs: string[]; include_addresses?: boolean },
    ): Promise<{ content: { type: "text"; text: string }[] }> {
      const items: ItemResult<Unit>[] = await fanOut(orgnrs, (ref) =>
        fetchUnit(ref, deps, { includeAddresses: include_addresses }),
      );
      return { content: [{ type: "text", text: JSON.stringify({ items }, null, 2) }] };
    },
  };
}
