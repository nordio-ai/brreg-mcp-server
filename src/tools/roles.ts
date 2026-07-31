import { z } from "zod";
import { readOnlyExternal, type ToolDef } from "@nordio/server-kit";
import { brregGet, buildUrl, fanOut, seg, type ItemResult, type Result } from "../http.js";
import { orgnr } from "../schemas.js";

/**
 * get_roles — the PII surface, and the one place this server can do irreversible harm.
 *
 * What brreg's OPEN, keyless endpoint actually returns per person (verified live 2026-07-14):
 *     { navn: {fornavn, etternavn}, fodselsdato, erDoed }
 * Name + date of birth. That is a quasi-identifier, not a name — and it is one unauthenticated
 * call away for every director in Norway.
 *
 * One default does the work:
 *   - `include_persons` defaults FALSE. A 13k-company scan runs on role STRUCTURE (is there a daglig
 *     leder? how big is the board?) at zero PII cost. Names — and now birth data — are fetched only
 *     for the handful of companies that qualify. Data minimisation as a schema default is the only
 *     form of it that survives contact with an agent.
 *
 * DECISION (Frank, repo owner, 2026-07-21): "all data that api provides is accepted." fodselsdato and
 * erDoed are exposed alongside navn, gated behind the SAME include_persons flag — not a separate
 * control. include_persons:false must remain a TOTAL blackout: no name, no birth date, no death flag.
 * The flag is the whole privacy control; if anything leaks past it, the control is gone.
 *
 * What never ships, regardless of include_persons: fødselsnummer (the actual national ID number).
 * brreg's /roller does not publish it — but looksLikeFnr()/containsFnrShape() below scan the MAPPED
 * output for it on every call, from fetchRoles(), because it is a materially stronger identifier
 * than a birth date and a denylist only catches the fields we already thought of. If the scan ever
 * trips, fetchRoles() fails that item closed (an error Result, reason "blocked_pii") instead of
 * shipping it — the allowlist is the primary defence, this is the tripwire for the day it's wrong.
 *
 * The filter is an ALLOWLIST — we name what may leave. A denylist ("strip fodselsnummer") fails the
 * day brreg adds a field, and it never protected against fodselsdato, which was there all along.
 */

/** Role codes, per org form. Reading only DAGL/LEDE made 78% of the register look contactless. */
export const ROLE_CODES = {
  DAGL: "Daglig leder",
  LEDE: "Styrets leder",
  NEST: "Nestleder",
  MEDL: "Styremedlem",
  /** Sole proprietor's owner. ENKs have NO board and NO daglig leder — this is the only contact. */
  INNH: "Innehaver (sole proprietor — the owner)",
  DTPR: "Deltaker med proratarisk ansvar (DA)",
  DTSO: "Deltaker med solidarisk ansvar (ANS)",
  REVI: "Revisor (an organisation, not a person)",
  REGN: "Regnskapsfører",
  FFØR: "Forretningsfører",
} as const;

export type RoleCode = keyof typeof ROLE_CODES;

export interface RolePerson {
  fornavn?: string;
  mellomnavn?: string;
  etternavn?: string;
  /** Gated behind include_persons, same as the name — see the DECISION note above. */
  fodselsdato?: string;
  /** Gated behind include_persons, same as the name — see the DECISION note above. */
  erDoed?: boolean;
}
export interface Role {
  code: string;
  description?: string;
  group?: string;
  /** Present only with include_persons:true — absent entirely, not null, when the flag is off. */
  person?: RolePerson;
  /** REVI/REGN are organisations — a role's subject is not always a natural person. */
  organisation?: { orgnr?: string; navn?: string };
  /** false = currently holds the role; true = registered then removed. Absent entirely until now. */
  avregistrert?: boolean;
  /** brreg's ordering within a role group — 0 is the principal holder. */
  rekkefolge?: number;
  /** Last change to the ROLE GROUP (not the individual role), from rollegrupper[].sistEndret. */
  sistEndret?: string;
}
export interface Roles {
  roles: Role[];
  /** Always present: the structure-only view that makes include_persons:false useful. */
  summary: {
    codes_present: string[];
    board_size: number;
    has_daglig_leder: boolean;
    /** ENK marker: the owner is the contact, there is no board. */
    has_innehaver: boolean;
    persons_included: boolean;
  };
}

/** Raw shape verified live (2026-07-14, re-verified 2026-07-21). `person` absent for organisation roles (REVI). */
interface RawRoles {
  rollegrupper?: Array<{
    type?: { kode?: string; beskrivelse?: string };
    /** Last change to this GROUP — re-electing the whole board bumps this, not each member's row. */
    sistEndret?: string;
    roller?: Array<{
      type?: { kode?: string; beskrivelse?: string };
      person?: {
        navn?: { fornavn?: string; mellomnavn?: string; etternavn?: string };
        fodselsdato?: string;
        erDoed?: boolean;
      };
      enhet?: { organisasjonsnummer?: string; navn?: string[] };
      /** false = currently holds the role; true = registered then removed. */
      avregistrert?: boolean;
      /** brreg's ordering within the group — 0 is the principal holder. */
      rekkefolge?: number;
    }>;
  }>;
}

/** Norwegian fødselsnummer: 11 digits with a mod-11 check. Value-shape, not key-name. */
export function looksLikeFnr(value: string): boolean {
  if (!/^\d{11}$/.test(value)) return false;
  const w1 = [3, 7, 6, 1, 8, 9, 4, 5, 2];
  const w2 = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const d = value.split("").map(Number);
  const k1 = 11 - (w1.reduce((s, w, i) => s + w * d[i]!, 0) % 11);
  const k2 = 11 - (w2.reduce((s, w, i) => s + w * d[i]!, 0) % 11);
  return (k1 === 11 ? 0 : k1) === d[9] && (k2 === 11 ? 0 : k2) === d[10];
}

/**
 * Recursive value-shape scan. Catches an fnr under any key, including one brreg invents tomorrow.
 * Only descends into strings, arrays, and objects — a numeric fnr would pass through unscanned.
 * No live field is numeric today (rekkefolge is a small int, not fnr-shaped), but a future numeric
 * field would silently bypass this guard; widen the type check here if one is ever added.
 */
export function containsFnrShape(value: unknown): boolean {
  if (typeof value === "string") return looksLikeFnr(value);
  if (Array.isArray(value)) return value.some(containsFnrShape);
  if (value && typeof value === "object") return Object.values(value).some(containsFnrShape);
  return false;
}

export function mapRoles(raw: RawRoles, includePersons: boolean): Roles {
  const roles: Role[] = [];

  for (const group of raw.rollegrupper ?? []) {
    for (const r of group.roller ?? []) {
      const code = r.type?.kode;
      if (!code) continue;

      const role: Role = {
        code,
        description: ROLE_CODES[code as RoleCode] ?? r.type?.beskrivelse,
        group: group.type?.kode,
        avregistrert: r.avregistrert,
        rekkefolge: r.rekkefolge,
        sistEndret: group.sistEndret,
      };

      // An organisation role (REVI/REGN). A person-shaped parser breaks here.
      if (r.enhet) {
        role.organisation = {
          orgnr: r.enhet.organisasjonsnummer,
          navn: Array.isArray(r.enhet.navn) ? r.enhet.navn.join(" ") : r.enhet.navn,
        };
      }

      // ALLOWLIST, gated as ONE unit behind includePersons — see the DECISION note at the top of
      // this file. When the flag is off, `role.person` is never assigned: no name, no fodselsdato,
      // no erDoed. fødselsnummer is not in this object at all — and fetchRoles() below runs
      // containsFnrShape() over this whole mapped result on every call, because brreg not
      // publishing it today is not a promise it never will.
      if (includePersons && r.person?.navn) {
        role.person = {
          fornavn: r.person.navn.fornavn,
          mellomnavn: r.person.navn.mellomnavn,
          etternavn: r.person.navn.etternavn,
          fodselsdato: r.person.fodselsdato,
          erDoed: r.person.erDoed,
        };
      }

      roles.push(role);
    }
  }

  const codes = roles.map((r) => r.code);
  return {
    roles,
    summary: {
      codes_present: [...new Set(codes)],
      board_size: roles.filter((r) => r.group === "STYR").length,
      has_daglig_leder: codes.includes("DAGL"),
      has_innehaver: codes.includes("INNH"),
      persons_included: includePersons,
    },
  };
}

export interface RolesDeps {
  fetchImpl?: typeof fetch;
}

export async function fetchRoles(
  ref: string,
  includePersons: boolean,
  deps: RolesDeps = {},
): Promise<Result<Roles>> {
  const res = await brregGet<RawRoles>(
    buildUrl(`/enhetsregisteret/api/enheter/${seg(ref)}/roller`),
    { fetchImpl: deps.fetchImpl },
  );
  if (res.status === "error") return res;
  const data = mapRoles(res.data, includePersons);

  // The runtime tripwire. The allowlist in mapRoles() is the primary defence — it only ever copies
  // named fields through — but this catches the case the allowlist can't: an allowlisted field
  // (a name, an org name) legitimately containing a value that happens to be fnr-shaped, whether
  // from upstream data corruption or a future brreg change. A legitimate value can't trip it:
  // looksLikeFnr() anchors ^\d{11}$, so it only matches a string that IS 11 digits end to end — a
  // substring never matches ("Firma 01017012343 AS" is not a hit). The only plausible carrier in
  // this mapped output is organisation.navn, and foretaksnavneloven § 2-1 REQUIRES a registered
  // foretaksnavn to contain at least three letters of the Norwegian alphabet, so an all-digit
  // company name is not lawfully registrable in the first place. Fails THIS ITEM closed rather than
  // stripping just the offending value: once the shape has been seen, nothing else in the payload
  // is more trustworthy, and fanOut() already makes one bad item never fail the whole call.
  if (containsFnrShape(data)) {
    return {
      status: "error",
      reason: "blocked_pii",
      message:
        "Refused: this response matched the fødselsnummer value-shape (11 digits, valid mod-11 " +
        "checksum). brreg's /roller endpoint is not known to publish this identifier — if this " +
        "fires, treat it as a data-quality signal worth investigating, not a false alarm to " +
        "suppress. The value itself is never included in this message.",
    };
  }

  return { status: "ok", data };
}

export function makeRolesTool(deps: RolesDeps = {}): ToolDef {
  return {
    name: "get_roles",
    title: "Get board and management roles",
    description:
      "Fetch registered roles (board, daglig leder, sole-proprietor owner, auditor) for one or many " +
      "Norwegian companies. Pass every orgnr in `orgnrs` — one call, not one per company.\n\n" +
      "By DEFAULT this returns role STRUCTURE only — which roles exist, board size, whether there is a " +
      "daglig leder — and NO personal names. That is enough to qualify a company (does it have a real " +
      "operator? is the board thin?). Set `include_persons: true` only for the few companies you have " +
      "already narrowed to, and only if you actually need the name.\n\n" +
      "Sole proprietorships (ENK) have NO board and NO daglig leder — the owner is the `INNH` role. " +
      "Looking only for DAGL/LEDE makes ~78% of Norwegian small businesses look contactless.\n\n" +
      "Auditors (REVI) are companies, not people, and come back under `organisation`. With " +
      "`include_persons: true`, each person also carries `fodselsdato` (date of birth) and `erDoed` " +
      "— brreg's open endpoint publishes both, so this server does too, gated behind the same flag " +
      "as the name. fødselsnummer (the national ID number) is never returned, under any setting.",
    inputSchema: {
      orgnrs: z.array(orgnr).min(1).max(200).describe("9-digit orgnrs. One call handles many."),
      include_persons: z
        .boolean()
        .default(false)
        .describe(
          "Include personal names and birth data (fodselsdato, erDoed). Defaults FALSE — structure " +
            "alone qualifies a company, and names/birth dates are personal data about real people. " +
            "Only set true for a narrowed shortlist.",
        ),
    },
    annotations: readOnlyExternal,
    async handler(
      { orgnrs, include_persons = false }: { orgnrs: string[]; include_persons?: boolean },
    ): Promise<{ content: { type: "text"; text: string }[] }> {
      const items: ItemResult<Roles>[] = await fanOut(orgnrs, (ref) =>
        fetchRoles(ref, include_persons, deps),
      );
      return { content: [{ type: "text", text: JSON.stringify({ items }, null, 2) }] };
    },
  };
}
