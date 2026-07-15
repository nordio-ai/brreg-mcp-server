import type { ZodRawShape } from "zod";

/**
 * The tool/resource/prompt vocabulary this server is written in.
 *
 * WHY THIS FILE EXISTS. These types used to come from the house server-kit package, which was
 * dropped in favour of `fastmcp` (npm). fastmcp supplies a *transport and a registrar* — not a
 * vocabulary, and the four tools, `buildTools()` and every test are written against this one. So
 * the vocabulary stays here, owned by the connector, and `server.ts` adapts it to fastmcp at the
 * registration boundary. That keeps the seam (§7a) where it was: a `ToolDef[]` is a plain array of
 * plain objects, inspectable by a test without booting a server, which is exactly how
 * `tests/contract.test.ts` and `tests/wiring.test.ts` reach the schemas.
 *
 * It is deliberately types-plus-constants — no framework. Nothing here is a re-implementation of
 * fastmcp; the parts fastmcp genuinely does (JSON-RPC, stdio framing, schema→JSON Schema,
 * validation, error mapping) are fastmcp's and are not duplicated.
 */

/** Context handed to every handler. `mock` is the socket state, not a code path — see server.ts. */
export interface ToolContext {
  /** true when running with fixture data (no live backing calls) */
  mock: boolean;
  log: Logger;
}

export interface ToolResult {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolDef<Args = any> {
  name: string;
  /**
   * Reaches the wire as `annotations.title` ONLY — fastmcp has no top-level `title` on a tool, so
   * the MCP spec's own `tool.title` is not emitted. Verified on the wire, not assumed. Unlike the
   * resource/prompt case this loses nothing an agent can see: `annotations.title` is the spec's
   * display-name slot and clients read it.
   */
  title: string;
  /** Written for an agent: what it does, when to use it, formats. NOT a persona. */
  description: string;
  /**
   * A ZodRawShape — `{ orgnrs: z.array(...) }`, NOT `z.object({...})`.
   *
   * It stays a raw shape because the shape is what the tests read: `Object.keys(t.inputSchema)` is
   * how the contract and wiring suites pin the param list and assert every param is described.
   * Wrapping it in `z.object().strict()` is a one-line adaptation done once, in server.ts, at the
   * point of registration — see the note on strictness there.
   */
  inputSchema?: ZodRawShape;
  /** Prefer the typed vocabulary below (readOnlyExternal, writeIrreversible, …). */
  annotations?: ToolAnnotations;
  handler: (args: Args, ctx: ToolContext) => Promise<ToolResult> | ToolResult;
}

export interface PromptDef {
  name: string;
  /**
   * ⚠️ DOES NOT REACH THE WIRE. fastmcp's `Prompt` type has no `title` field, so `prompts/list`
   * returns name/description/arguments only — measured on 4.4.0, not inferred. server-kit forwarded
   * it via the MCP SDK's `registerPrompt`, so this is a real regression from the migration, not a
   * choice. Kept because it is the human-readable name of the workflow and the connector should not
   * lose it in its own source; a client sees `description` instead.
   *
   * This repo's rule is "a declared param that changes nothing observable should be deleted" — the
   * `statement_type` defect. Deleting it here means editing `reference.ts`, which the migration
   * deliberately did not touch beyond its imports. Flagged for a follow-up decision: drop the field,
   * or upstream a `title` to fastmcp.
   */
  title: string;
  /** What the workflow does and when a user would run it. */
  description: string;
  /** Optional string arguments: name → description. */
  args?: Record<string, string>;
  /** Build the prompt text from the provided args. */
  text: (args: Record<string, string | undefined>) => string;
}

export interface ResourceDef {
  name: string;
  /** e.g. "brreg://reference" — a stable, memorable URI the agent can request. */
  uri: string;
  /** ⚠️ DOES NOT REACH THE WIRE — fastmcp's `Resource` type has no `title`. See PromptDef.title. */
  title: string;
  /** Agent-facing: what's in it and when to read it (e.g. "before reading any figure"). */
  description: string;
  mimeType?: string;
  /** The manual itself — field maps, correct/incorrect examples. */
  text: string | (() => string);
}

/**
 * Typed annotation vocabulary: the semantics are reasoned once, every tool gets a one-liner.
 * Spread and override if a tool is a true edge case: `annotations: { ...writeUpdate, idempotentHint: false }`.
 *
 * This connector is read-only end to end (brreg has no write surface), so only `readOnlyExternal`
 * is used today. The write vocabulary is kept because `assertServerInvariants` in server.ts names
 * these constants in its error messages — a guard that tells you to "use writeIrreversible" while
 * no such export exists is a guard that has stopped being followable.
 */
/** Reads state the server already holds (config, cache) — no external call. */
export const readOnlyLocal: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
/** Reads from the backing system. */
export const readOnlyExternal: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };
/** Creates a new record; re-running creates another (not idempotent, not destructive). */
export const writeCreate: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};
/** Overwrites existing state; same input → same result. */
export const writeUpdate: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true,
};
/** Removes a record; repeatable (already-gone = same end state). */
export const writeDelete: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true,
};
/** Cannot be undone (booked entry, sent payment). Gate behind approval (§12). */
export const writeIrreversible: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface Logger {
  debug(msg: string, data?: unknown): void;
  info(msg: string, data?: unknown): void;
  warn(msg: string, data?: unknown): void;
  error(msg: string, data?: unknown): void;
  log(...args: unknown[]): void;
  child(bindings: Record<string, unknown>): Logger;
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * A structured logger that writes to STDERR — every level, without exception.
 *
 * THIS IS NOT A STYLE CHOICE. On the stdio transport, **stdout IS the JSON-RPC channel**: one stray
 * byte on it corrupts a frame and the client drops the session. `console` (fastmcp's default logger,
 * `options.logger || console`) puts `log`/`info`/`debug` on stdout, so handing fastmcp the default
 * would put log lines inside the protocol stream. server.ts therefore passes this logger explicitly.
 * CI's smoke step greps stdout for the handshake, which is a check on the same axis: junk on stdout
 * shows up there as a failed handshake.
 *
 * Deliberately NOT fastmcp's per-request `context.log`: that one calls `sendLoggingMessage()`, which
 * emits MCP logging *notifications* to the client rather than writing to stderr. That is a different
 * thing with a different audience (and it depends on the client having negotiated the logging
 * capability). Operator diagnostics belong on stderr.
 */
export function createLogger(bindings: Record<string, unknown> = {}): Logger {
  const min = LEVELS[(process.env.LOG_LEVEL as LogLevel) in LEVELS ? (process.env.LOG_LEVEL as LogLevel) : "info"];

  const emit = (level: LogLevel, msg: string, data?: unknown) => {
    if (LEVELS[level] < min) return;
    const line = { ts: new Date().toISOString(), level, msg, ...bindings, ...(data ? { data } : {}) };
    // stderr. Always. See the note above.
    process.stderr.write(JSON.stringify(line) + "\n");
  };

  return {
    debug: (m, d) => emit("debug", m, d),
    info: (m, d) => emit("info", m, d),
    warn: (m, d) => emit("warn", m, d),
    error: (m, d) => emit("error", m, d),
    // fastmcp's Logger interface requires `log`; route it to stderr like everything else.
    log: (...args: unknown[]) => emit("info", args.map((a) => String(a)).join(" ")),
    child: (extra) => createLogger({ ...bindings, ...extra }),
  };
}
