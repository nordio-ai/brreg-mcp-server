/**
 * Unit fixtures — shapes recorded from live brreg 2026-07-14.
 * No persons: these are legal-person records. Names of COMPANIES are not personal data
 * (except ENK, whose name IS a person — so no ENK fixture appears here).
 */

/** A large ASA: full payload, headcount reported. */
export const ACTIVE_ASA = {
  organisasjonsnummer: "923609016",
  navn: "TESTOLJE ASA",
  organisasjonsform: { kode: "ASA", beskrivelse: "Allmennaksjeselskap" },
  antallAnsatte: 21467,
  naeringskode1: { kode: "06.100", beskrivelse: "Utvinning av råolje" },
  forretningsadresse: { kommunenummer: "1103", poststed: "STAVANGER" },
  registrertIMvaregisteret: true,
  konkurs: false,
  underAvvikling: false,
};

/** The 96% case: NO antallAnsatte key at all. Must map to null, never 0. */
export const ACTIVE_NO_HEADCOUNT = {
  organisasjonsnummer: "999999991",
  navn: "TESTSALONG AS",
  organisasjonsform: { kode: "AS" },
  // antallAnsatte deliberately absent — this is the norm, not the exception
  naeringskode1: { kode: "96.210", beskrivelse: "Frisering og barbering" },
  forretningsadresse: { kommunenummer: "0301", poststed: "OSLO" },
  registrertIMvaregisteret: true,
  konkurs: false,
};

/** A branch. Only reachable via /underenheter — /enheter 404s it. */
export const SUBUNIT = {
  organisasjonsnummer: "999999992",
  navn: "TESTSALONG AS AVD GRÜNERLØKKA",
  organisasjonsform: { kode: "BEDR" },
  overordnetEnhet: "999999991",
  naeringskode1: { kode: "96.210", beskrivelse: "Frisering og barbering" },
  beliggenhetsadresse: { kommunenummer: "0301", poststed: "OSLO" },
};

/**
 * `slettet` — HTTP 200 with a REDUCED payload + slettedato.
 * Note what is MISSING: antallAnsatte, naeringskode, adresse. A parser that asserts those
 * throws on a perfectly valid response; one that ignores slettedato calls this a live lead.
 */
export const DELETED_UNIT = {
  organisasjonsnummer: "999999993",
  navn: "NEDLAGT TESTFIRMA AS",
  organisasjonsform: { kode: "AS" },
  slettedato: "2023-06-30",
};

/**
 * Full live payload for Equinor ASA (923609016), captured 2026-07-20 via:
 *   curl -s https://data.brreg.no/enhetsregisteret/api/enheter/923609016
 * Not hand-written: a mapping test must assert against a shape the register actually sends, not
 * one we guessed at. This is the only fixture in this file that carries every attribute brreg
 * publishes on /enheter — used to prove full coverage, not to exercise a single trap like the
 * others above.
 */
export const EQUINOR_FULL = {
  organisasjonsnummer: "923609016",
  navn: "EQUINOR ASA",
  organisasjonsform: {
    kode: "ASA",
    beskrivelse: "Allmennaksjeselskap",
    _links: {
      self: {
        href: "https://data.brreg.no/enhetsregisteret/api/organisasjonsformer/ASA",
      },
    },
  },
  historiskeNavn: [
    {
      navn: "Den norske stats oljeselskap a.s",
      fraDato: "1995-03-12 16:23:00",
      tilDato: "2001-05-11 08:32:09",
    },
    {
      navn: "STATOIL ASA",
      fraDato: "2001-05-11 08:32:09",
      tilDato: "2007-10-01 06:44:33",
    },
    {
      navn: "STATOILHYDRO ASA",
      fraDato: "2007-10-01 06:44:33",
      tilDato: "2009-11-02 07:56:24",
    },
    {
      navn: "STATOIL ASA",
      fraDato: "2009-11-02 07:56:24",
      tilDato: "2018-05-16 07:05:45",
    },
  ],
  hjemmeside: "www.equinor.com",
  postadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "4035",
    poststed: "STAVANGER",
    adresse: ["Postboks 8500"],
    kommune: "STAVANGER",
    kommunenummer: "1103",
  },
  registreringsdatoEnhetsregisteret: "1995-03-12",
  registrertIMvaregisteret: true,
  frivilligMvaRegistrertBeskrivelser: ["Utleier av bygg eller anlegg"],
  naeringskode1: {
    kode: "06.100",
    beskrivelse: "Utvinning av råolje",
  },
  naeringskode2: {
    kode: "06.200",
    beskrivelse: "Utvinning av naturgass",
  },
  naeringskode3: {
    kode: "19.200",
    beskrivelse: "Produksjon av raffinerte petroleumsprodukter og fossile brenselsprodukter",
  },
  antallAnsatte: 21393,
  harRegistrertAntallAnsatte: true,
  registreringsdatoFrivilligMerverdiavgiftsregisteret: "2022-09-20",
  registreringsdatoMerverdiavgiftsregisteret: "1989-07-01",
  registreringsdatoMerverdiavgiftsregisteretEnhetsregisteret: "2022-09-20",
  registreringsdatoAntallAnsatteEnhetsregisteret: "2026-07-15",
  registreringsdatoAntallAnsatteNAVAaregisteret: "2026-07-10",
  telefon: "51 99 00 00",
  forretningsadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "4035",
    poststed: "STAVANGER",
    adresse: ["Forusbeen 50"],
    kommune: "STAVANGER",
    kommunenummer: "1103",
  },
  stiftelsesdato: "1972-09-18",
  institusjonellSektorkode: {
    kode: "1120",
    beskrivelse: "Statlig eide aksjeselskaper mv.",
  },
  registrertIForetaksregisteret: true,
  registrertIStiftelsesregisteret: false,
  registrertIFrivillighetsregisteret: false,
  sisteInnsendteAarsregnskap: "2024",
  konkurs: false,
  underAvvikling: false,
  underTvangsavviklingEllerTvangsopplosning: false,
  maalform: "Bokmål",
  vedtektsdato: "2026-05-12",
  vedtektsfestetFormaal: [
    "Å utvikle, produsere og markedsføre ulike former for energi, avledede",
    "produkter og tjenester, samt annen virksomhet. Virksomheten kan også",
    "drives gjennom deltakelse i eller i samarbeid med andre selskaper.",
  ],
  aktivitet: [
    "Selv, eller gjennom deltakelse i eller sammen med andre selskaper å",
    "utvikle, produsere og markedsføre ulike former for energi, avledede",
    "produkter og tjenester, samt annen virksomhet. Utleie av bygg og",
    "anlegg.",
  ],
  registreringsdatoForetaksregisteret: "1988-04-28",
  registrertIPartiregisteret: false,
  paategninger: [],
  erIKonsern: true,
  kapital: {
    belop: 5976872600,
    antallAksjer: 2390749040,
    type: "Aksjekapital",
    valuta: "NOK",
    innfortDato: "2026-07-02",
  },
  respons_klasse: "Enhet",
};

/**
 * Full live payload for a real subunit (990035601, "1 PLUSS 1 BO OG OMSORGSBASER AS" — a care-home
 * operator's branch, not a person), captured 2026-07-21 via:
 *   curl -s https://data.brreg.no/enhetsregisteret/api/underenheter/990035601
 * Chosen over the brief's own `size=1` sample (which returned only 12 of the ~21 fields
 * /underenheter can carry) by scanning ~4,100 live subunits for the richest single real record —
 * this one is the only one sampled carrying BOTH oppstartsdato and datoEierskifte together, which
 * this task needs to prove mapped. Like EQUINOR_FULL, this is used for coverage/parity, not a
 * single-trap assertion — SUBUNIT above still owns that job and is untouched.
 *
 * What it does NOT carry — nedleggelsesdato and hjelpeenhetskode — are still real, schema-verified
 * Underenhet fields (data.brreg.no/enhetsregisteret/api/dokumentasjon); no live subunit sampled
 * this session had either set (nedleggelsesdato because it's still operating; hjelpeenhetskode is
 * simply uncommon). Both are mapped in src/tools/units.ts and covered by their own tests in
 * units.test.ts using a synthetic override on this fixture — see the doc comments there for the
 * source of each override value.
 */
export const SUBUNIT_FULL = {
  organisasjonsnummer: "990035601",
  navn: "1 PLUSS 1 BO OG OMSORGSBASER AS",
  organisasjonsform: {
    kode: "BEDR",
    beskrivelse: "Underenhet til næringsdrivende og offentlig forvaltning",
    _links: {
      self: {
        href: "https://data.brreg.no/enhetsregisteret/api/organisasjonsformer/BEDR",
      },
    },
  },
  historiskeNavn: [
    {
      navn: "1 PLUSS 1 ETTERVERN AS",
      fraDato: "2006-07-05 20:18:31",
      tilDato: "2006-09-19 20:10:16",
    },
  ],
  hjemmeside: "1pluss1.no",
  postadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "1520",
    poststed: "MOSS",
    adresse: ["Postboks 2005"],
    kommune: "MOSS",
    kommunenummer: "3103",
  },
  registreringsdatoEnhetsregisteret: "2006-07-05",
  registrertIMvaregisteret: false,
  naeringskode1: {
    kode: "88.991",
    beskrivelse: "Barneverntjenester",
  },
  antallAnsatte: 5,
  harRegistrertAntallAnsatte: true,
  overordnetEnhet: "912595625",
  registreringsdatoAntallAnsatteEnhetsregisteret: "2025-12-11",
  registreringsdatoAntallAnsatteNAVAaregisteret: "2025-12-10",
  epostadresse: "post@1pluss1.no",
  telefon: "69 79 22 00",
  mobil: "97071930",
  oppstartsdato: "2006-01-01",
  datoEierskifte: "2014-01-01",
  beliggenhetsadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "1523",
    poststed: "MOSS",
    adresse: ["Ryggeveien 39"],
    kommune: "MOSS",
    kommunenummer: "3103",
  },
  respons_klasse: "Underenhet",
};

/**
 * Distressed-unit fixtures — the coverage guard's blind spot Frank flagged live (2026-07-21):
 * EQUINOR_FULL and every other fixture above is a HEALTHY unit, so `konkurs`/`underAvvikling`/
 * `underTvangsavviklingEllerTvangsopplosning` are all present but false — and their companion
 * DATE fields (konkursdato, underAvviklingDato, tvangsopplostPgaManglendeRegnskapDato) only exist
 * on brreg's side once the corresponding flag flips true. A field that is absent-when-healthy and
 * present-when-distressed never shows up as "dropped" against a healthy-only fixture set — the
 * coverage guard was structurally unable to see it, not just unlucky not to.
 *
 * All three below are real companies (AS/DA — not ENK, so names are not personal data, per the
 * convention set at the top of this file), captured live 2026-07-21:
 *   curl -s "https://data.brreg.no/enhetsregisteret/api/enheter?konkurs=true&size=1"
 *   curl -s https://data.brreg.no/enhetsregisteret/api/enheter/926455249   (the bankrupt one)
 *   curl -s https://data.brreg.no/enhetsregisteret/api/enheter/878684672   (underAvvikling)
 *   curl -s https://data.brreg.no/enhetsregisteret/api/enheter/931744682   (tvangsopplost)
 */

/** A real bankrupt AS. Surfaces konkursdato, and incidentally fravalgRevisjon{,Beslutnings}Dato. */
export const BANKRUPT_UNIT = {
  organisasjonsnummer: "926455249",
  navn: "123 HOLDING AS",
  organisasjonsform: { kode: "AS", beskrivelse: "Aksjeselskap" },
  historiskeNavn: [
    { navn: "PROSJEKT MONTASJE AS", fraDato: "2021-01-26 10:50:14", tilDato: "2022-03-03 13:14:17" },
  ],
  registreringsdatoEnhetsregisteret: "2021-01-26",
  registrertIMvaregisteret: false,
  naeringskode1: { kode: "46.830", beskrivelse: "Engroshandel med tømmer, trelast, byggevarer og sanitærutstyr" },
  harRegistrertAntallAnsatte: false,
  forretningsadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "4350",
    poststed: "KLEPPE",
    adresse: ["Jærvegen 537"],
    kommune: "KLEPP",
    kommunenummer: "1120",
  },
  stiftelsesdato: "2021-01-15",
  institusjonellSektorkode: { kode: "2100", beskrivelse: "Private aksjeselskaper mv." },
  registrertIForetaksregisteret: true,
  registrertIStiftelsesregisteret: false,
  registrertIFrivillighetsregisteret: false,
  sisteInnsendteAarsregnskap: "2024",
  konkurs: true,
  konkursdato: "2026-02-27",
  underAvvikling: false,
  underTvangsavviklingEllerTvangsopplosning: false,
  maalform: "Bokmål",
  vedtektsdato: "2022-02-10",
  vedtektsfestetFormaal: [
    "Å drive virksomhet innenfor utvikling og investering i andre selskaper",
    "og alt som står i forbindelse med de forannevnte virksomheter.",
  ],
  aktivitet: [
    "Å drive virksomhet innenfor utvikling og investering i andre selskaper",
    "og alt som står i forbindelse med de forannevnte virksomheter.",
  ],
  registreringsdatoForetaksregisteret: "2021-01-26",
  registrertIPartiregisteret: false,
  paategninger: [],
  fravalgRevisjonDato: "2021-01-26",
  fravalgRevisjonBeslutningsDato: "2021-01-15",
  erIKonsern: false,
  kapital: { belop: 30000, antallAksjer: 3000, type: "Aksjekapital", valuta: "NOK", innfortDato: "2021-01-26" },
  respons_klasse: "Enhet",
};

/** A real DA under voluntary liquidation (not bankruptcy). Surfaces underAvviklingDato. */
export const UNDER_AVVIKLING_UNIT = {
  organisasjonsnummer: "878684672",
  navn: "1000 & 1 DIGITALE EVENTYR DA",
  organisasjonsform: { kode: "DA", beskrivelse: "Ansvarlig selskap med delt ansvar" },
  historiskeNavn: [{ navn: "1000 & 1 DA", fraDato: "1997-07-09 18:31:12", tilDato: "1997-08-08 18:11:33" }],
  postadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "0552",
    poststed: "OSLO",
    adresse: ["c/o Rutgersson", "Schous Plass 6/2"],
    kommune: "OSLO",
    kommunenummer: "0301",
  },
  registreringsdatoEnhetsregisteret: "1997-07-09",
  registrertIMvaregisteret: false,
  naeringskode1: { kode: "82.990", beskrivelse: "Annen forretningsmessig tjenesteyting ikke nevnt annet sted" },
  harRegistrertAntallAnsatte: false,
  forretningsadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "0459",
    poststed: "OSLO",
    adresse: ["Sagveien 17"],
    kommune: "OSLO",
    kommunenummer: "0301",
  },
  stiftelsesdato: "1997-06-16",
  institusjonellSektorkode: { kode: "2300", beskrivelse: "Personlige foretak" },
  registrertIForetaksregisteret: true,
  registrertIStiftelsesregisteret: false,
  registrertIFrivillighetsregisteret: false,
  konkurs: false,
  underAvvikling: true,
  underAvviklingDato: "2026-07-15",
  underTvangsavviklingEllerTvangsopplosning: false,
  maalform: "Bokmål",
  vedtektsdato: "1997-07-30",
  vedtektsfestetFormaal: ["Konsept og manusutvukling, samt regi innen", "området interaktive medier."],
  aktivitet: ["Strategi og konseptutvikling, samt manus og regi innen området", "interaktive medier."],
  registreringsdatoForetaksregisteret: "1997-08-06",
  registrertIPartiregisteret: false,
  paategninger: [],
  erIKonsern: false,
  respons_klasse: "Enhet",
};

/** A real AS forcibly dissolved for missing accounts. Surfaces tvangsopplostPgaManglendeRegnskapDato. */
export const TVANGSOPPLOST_UNIT = {
  organisasjonsnummer: "931744682",
  navn: "1779 HOLDING AS",
  organisasjonsform: { kode: "AS", beskrivelse: "Aksjeselskap" },
  historiskeNavn: [],
  registreringsdatoEnhetsregisteret: "2023-07-20",
  registrertIMvaregisteret: false,
  naeringskode1: { kode: "00.000", beskrivelse: "Uoppgitt" },
  harRegistrertAntallAnsatte: false,
  forretningsadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "1779",
    poststed: "HALDEN",
    adresse: ["Hjortefaret 4"],
    kommune: "HALDEN",
    kommunenummer: "3101",
  },
  stiftelsesdato: "2023-06-06",
  institusjonellSektorkode: { kode: "2100", beskrivelse: "Private aksjeselskaper mv." },
  registrertIForetaksregisteret: true,
  registrertIStiftelsesregisteret: false,
  registrertIFrivillighetsregisteret: false,
  sisteInnsendteAarsregnskap: "2023",
  konkurs: false,
  underAvvikling: false,
  underTvangsavviklingEllerTvangsopplosning: true,
  tvangsopplostPgaManglendeRegnskapDato: "2026-06-04",
  maalform: "Bokmål",
  vedtektsdato: "2023-06-06",
  vedtektsfestetFormaal: [
    "Investere i selskaper og eiendom og alt annet som naturlig faller",
    "sammen med dette, herunder å delta i andre selskaper med lignende",
    "virksomhet, kjøp og salg av aksjer, eller på annen måte gjøre seg",
    "interessert i andre foretagende.",
  ],
  aktivitet: ["Holdingselskap."],
  registreringsdatoForetaksregisteret: "2023-07-20",
  registrertIPartiregisteret: false,
  paategninger: [],
  fravalgRevisjonDato: "2023-07-20",
  fravalgRevisjonBeslutningsDato: "2023-06-06",
  erIKonsern: false,
  kapital: { belop: 30000, antallAksjer: 30000, type: "Aksjekapital", valuta: "NOK", innfortDato: "2023-07-20" },
  respons_klasse: "Enhet",
};
