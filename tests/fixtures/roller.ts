/**
 * Role fixtures — SYNTHETIC PERSONS ONLY.
 *
 * The shape is recorded verbatim from live brreg (2026-07-14, re-verified 2026-07-21 for
 * avregistrert/rekkefolge/sistEndret); every name and birth date is invented.
 * A real person's name in this repo would be the least-erasable store in the system: git history
 * survives on every clone and every CI runner, and it defeats brreg's 410 erasure request forever.
 * A vector is reconstructible; a committed fixture is the plaintext.
 *
 * Note `fodselsdato` and `erDoed` ARE present here on purpose — the live API returns them, so the
 * fixtures must, or the allowlist test would be proving nothing.
 */

/** An AS: daglig leder + a board + an auditor (an ORGANISATION, not a person). */
export const AS_ROLES = {
  rollegrupper: [
    {
      type: { kode: "DAGL", beskrivelse: "Daglig leder" },
      sistEndret: "2020-11-02",
      roller: [
        {
          type: { kode: "DAGL", beskrivelse: "Daglig leder" },
          person: {
            navn: { fornavn: "Ola", etternavn: "Nordmann" },
            fodselsdato: "1970-01-01",
            erDoed: false,
          },
          avregistrert: false,
          rekkefolge: 0,
        },
      ],
    },
    {
      type: { kode: "STYR", beskrivelse: "Styre" },
      sistEndret: "2021-06-15",
      roller: [
        {
          type: { kode: "LEDE", beskrivelse: "Styrets leder" },
          person: {
            // mellomnavn present here on purpose (not on the DAGL entry above) — proves it maps
            // without disturbing the DAGL toEqual() assertions elsewhere in roles.test.ts.
            navn: { fornavn: "Kari", mellomnavn: "Berg", etternavn: "Testesen" },
            fodselsdato: "1965-05-05",
            erDoed: false,
          },
          avregistrert: false,
          rekkefolge: 0,
        },
        {
          type: { kode: "MEDL", beskrivelse: "Styremedlem" },
          person: {
            navn: { fornavn: "Per", etternavn: "Eksempel" },
            fodselsdato: "1980-09-09",
            erDoed: false,
          },
          avregistrert: false,
          rekkefolge: 1,
        },
      ],
    },
    {
      // REVI's subject is an enhet — a person-shaped parser breaks here.
      type: { kode: "REVI", beskrivelse: "Revisor" },
      sistEndret: "2019-03-01",
      roller: [
        {
          type: { kode: "REVI", beskrivelse: "Revisor" },
          enhet: { organisasjonsnummer: "999999990", navn: ["TESTREVISJON", "AS"] },
          avregistrert: false,
          rekkefolge: 0,
        },
      ],
    },
  ],
};

/**
 * An ENK. Verified live: a real Oslo ENK returns groups ['INNH','DAGL'].
 * ENKs have no board — INNH is the owner and often the only contact.
 * (Synthetic: a real ENK fixture is never acceptable — its name IS a natural person,
 * per foretaksnavneloven § 2-2.)
 */
export const ENK_ROLES = {
  rollegrupper: [
    {
      type: { kode: "INNH", beskrivelse: "Innehaver" },
      sistEndret: "2018-01-10",
      roller: [
        {
          type: { kode: "INNH", beskrivelse: "Innehaver" },
          person: {
            navn: { fornavn: "Nina", etternavn: "Prøve" },
            fodselsdato: "1975-03-03",
            erDoed: false,
          },
          avregistrert: false,
          rekkefolge: 0,
        },
      ],
    },
  ],
};

/**
 * A hypothetical payload carrying a valid-checksum fnr inside a field the allowlist DOES copy
 * through — `enhet.navn`, the auditor organisation's name — rather than under an unexpected key
 * like ROLES_WITH_SNEAKY_FNR below. mapRoles() sets `role.organisation` unconditionally, regardless
 * of includePersons, so this is the shape that exercises the runtime fnr guard (fetchRoles, not
 * just the mapper): the value would otherwise reach the output whether persons are on or off.
 */
export const ROLES_WITH_FNR_IN_ORG_NAME = {
  rollegrupper: [
    {
      type: { kode: "REVI", beskrivelse: "Revisor" },
      roller: [
        {
          type: { kode: "REVI", beskrivelse: "Revisor" },
          // Checksum-valid (same synthetic value as ROLES_WITH_SNEAKY_FNR): brreg would never
          // legitimately put an fnr in an org name, but the guard scans by shape, not by source.
          enhet: { organisasjonsnummer: "999999990", navn: ["01017012343"] },
        },
      ],
    },
  ],
};

/** A hypothetical payload carrying a valid-checksum fnr under an unexpected key. */
export const ROLES_WITH_SNEAKY_FNR = {
  rollegrupper: [
    {
      type: { kode: "DAGL" },
      roller: [
        {
          type: { kode: "DAGL" },
          person: {
            navn: { fornavn: "Ola", etternavn: "Nordmann" },
            fodselsdato: "1970-01-01",
            // Not a key we allowlist — and a denylist for "fodselsnummer" would miss it entirely.
            // Checksum-VALID (synthetic: DOB 01.01.1970, individual 123 → mod-11 digits 43), so the
            // value-shape detector is genuinely exercised rather than passing on a malformed string.
            identifikator: "01017012343",
          },
        },
      ],
    },
  ],
};
