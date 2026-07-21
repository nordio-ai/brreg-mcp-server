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
