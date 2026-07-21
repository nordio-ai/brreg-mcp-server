/**
 * The field registry — one declaration per diligence field, consumed by BOTH the runtime mapper
 * and brreg://reference. Two consumers, one source: a field cannot be mapped without a gloss,
 * and a gloss cannot drift from what the mapper actually emits.
 *
 * `states` is per-field and deliberately narrow. `withheld_by_register` requires an explicit
 * signal from brreg (only antallAnsatte has one, via harRegistrertAntallAnsatte);
 * `not_applicable` requires a derivable structural reason (only sisteInnsendteAarsregnskap, for
 * an ENK, which never files). Claiming either without evidence asserts a distinction the register
 * does not let us observe — a confident wrong answer.
 */
export type FieldState = "reported" | "absent_from_response" | "withheld_by_register" | "not_applicable";

export interface FieldEvidence {
  state: FieldState;
  /** Dotted path in the raw brreg payload this value came from. */
  source_path: string;
  /** ISO timestamp of the live read. There is no cache, so this is always the moment of the call. */
  observed_at: string;
  /** Statutory or documentary source for the gloss. */
  source_ref: string;
}

export interface FieldRegistryEntry {
  source_path: string;
  states: readonly FieldState[];
  gloss: string;
  source_ref: string;
}

const BRREG_DOCS = "https://data.brreg.no/enhetsregisteret/api/dokumentasjon";

export const FIELD_REGISTRY: Record<string, FieldRegistryEntry> = {
  stiftelsesdato: {
    source_path: "stiftelsesdato",
    states: ["reported", "absent_from_response"],
    gloss: "Date of incorporation",
    source_ref: BRREG_DOCS,
  },
  sisteInnsendteAarsregnskap: {
    source_path: "sisteInnsendteAarsregnskap",
    // not_applicable is derivable: an ENK never files (regnskapsloven § 1-2 scope).
    states: ["reported", "absent_from_response", "not_applicable"],
    gloss: "Accounting year of the most recent annual accounts brreg holds",
    source_ref: "regnskapsloven § 1-2",
  },
  registrertIForetaksregisteret: {
    source_path: "registrertIForetaksregisteret",
    states: ["reported", "absent_from_response"],
    gloss: "Registered in the Register of Business Enterprises",
    source_ref: BRREG_DOCS,
  },
  erIKonsern: {
    source_path: "erIKonsern",
    states: ["reported", "absent_from_response"],
    gloss: "Part of a corporate group",
    source_ref: BRREG_DOCS,
  },
  kapital: {
    source_path: "kapital",
    states: ["reported", "absent_from_response"],
    gloss: "Share capital: amount, share count, type, currency and effective date",
    source_ref: "aksjeloven § 3-1",
  },
  historiskeNavn: {
    source_path: "historiskeNavn",
    states: ["reported", "absent_from_response"],
    gloss: "Former registered names with their effective dates",
    source_ref: BRREG_DOCS,
  },
  antallAnsatte: {
    source_path: "antallAnsatte",
    // The ONLY field with a real withheld-signal: harRegistrertAntallAnsatte.
    states: ["reported", "absent_from_response", "withheld_by_register"],
    gloss: "Registered employee count; never rendered below 5 in the payload",
    source_ref: BRREG_DOCS,
  },
};

/**
 * Raw-payload shape this module needs to derive state. Deliberately loose (not `RawUnit` from
 * units.ts) so field-registry.ts has no import on units.ts — units.ts imports THIS module, and a
 * two-way import would be circular. Structurally compatible with the real brreg payload either way.
 *
 * Carries an index signature (for the dynamic `raw[entry.source_path]` lookup below) that `RawUnit`
 * itself does not declare, so the caller in units.ts casts through `unknown` at the boundary —
 * a narrow, contained cast for what is inherently dynamic field access driven by registry data.
 */
export type EvidenceSource = Record<string, unknown> & {
  organisasjonsform?: { kode?: string };
  harRegistrertAntallAnsatte?: boolean;
};

function stateFor(field: string, entry: FieldRegistryEntry, raw: EvidenceSource): FieldState {
  const present = raw[entry.source_path] !== undefined;
  if (present) return "reported";
  // ENKs never file accounts — absence is structural, not missing data.
  if (field === "sisteInnsendteAarsregnskap" && raw.organisasjonsform?.kode === "ENK") return "not_applicable";
  // The register says it holds a headcount and did not send it.
  if (field === "antallAnsatte" && raw.harRegistrertAntallAnsatte === true) return "withheld_by_register";
  return "absent_from_response";
}

/**
 * Builds the evidence sidecar for every registry field from one raw payload. `observedAt` is
 * passed in rather than computed here so a single `mapUnit()` call stamps every field with the
 * SAME timestamp — per-field timestamps would imply the fields were read at different moments,
 * which is false: there is one HTTP response, read once.
 */
export function buildFieldEvidence(raw: EvidenceSource, observedAt: string): Record<string, FieldEvidence> {
  const evidence: Record<string, FieldEvidence> = {};
  for (const [field, entry] of Object.entries(FIELD_REGISTRY)) {
    evidence[field] = {
      state: stateFor(field, entry, raw),
      source_path: entry.source_path,
      observed_at: observedAt,
      source_ref: entry.source_ref,
    };
  }
  return evidence;
}
