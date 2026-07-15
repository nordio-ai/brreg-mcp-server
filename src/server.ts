import { FastMCP } from "fastmcp";
import { z } from "zod";
import { createLogger, type ToolContext, type ToolDef } from "./kit.js";
import { instructions } from "./instructions.js";
import { referenceResource, dueDiligencePrompt } from "./reference.js";
import { makeUnitsTool, fetchUnit } from "./tools/units.js";
import { makeSearchTool } from "./tools/search.js";
import { makeRolesTool } from "./tools/roles.js";
import { makeFinancialsTool } from "./tools/financials.js";
import { mockFetch } from "./mock.js";

// A local stdio MCP over brreg's open register (Pattern C), packaged as a .mcpb.
// No auth, no secrets, no state: brreg is public and keyless, the only outbound host is
// data.brreg.no, and nothing is cached — so there is no §12 token surface and no stale-serve path.
/**
 * The org-form lookup get_financials branches on.
 *
 * EXPORTED so tests drive the real thing. The previous wiring test built the server, asserted
 * `expect(server).toBeDefined()`, then hand-rolled a copy of this function and tested the copy —
 * under a comment reading "No stub. This is server.ts's own wiring." It was a stub, and the copy
 * omitted the memo Map that was the only new logic, so the defect it was written to cover walked
 * straight in. If the wiring cannot be reached from a test, that is the finding.
 */
export function makeLookupOrgForm(fetchImpl?: typeof fetch) {
  return async (ref: string): Promise<string | undefined> => {
    const res = await fetchUnit(ref, { fetchImpl });
    return res.status === "ok" ? res.data.organisasjonsform : undefined;
  };
}

/**
 * The four tools, built once — the seam every surface shares (§7a).
 *
 * Still a plain array of plain `ToolDef`s, and still the single list. It is exported so a test can
 * read the schemas and handlers WITHOUT booting a transport: `tests/contract.test.ts` pins the
 * param lists and `tests/wiring.test.ts` proves each declared param reaches the wire. fastmcp
 * registers tools imperatively (`server.addTool(...)`, one call each — there is no `tools:` array
 * on its constructor), so `buildServer` loops over this array and adapts each entry at the
 * boundary below. The array stays the source of truth rather than becoming a second copy of one.
 *
 * (§7a once counted four surfaces — MCP, CLI, skill, eval — and this seam is what kept them from
 * drifting. Three are gone: `src/cli.ts` and `skills/` were removed with the fastmcp migration, and
 * `eval/brreg-cli.mjs` moved to the knowledge-base as the frozen record of arm C. The MCP server is
 * now the only surface, so there is no second surface left to drift from. The seam is kept anyway,
 * for the other half of its value: it is what makes the tools inspectable as data by a test.)
 */
export function buildTools(opts: { mock?: boolean } = {}): ToolDef[] {
  // --mock swaps the SOCKET, not the code path: every tool, guard and mapper runs unchanged.
  const fetchImpl = opts.mock ? mockFetch : undefined;
  const lookupOrgForm = makeLookupOrgForm(fetchImpl);
  return [
    makeUnitsTool({ fetchImpl }),
    makeSearchTool({ fetchImpl }),
    makeRolesTool({ fetchImpl }),
    makeFinancialsTool({ fetchImpl, lookupOrgForm }),
  ];
}

/**
 * Verb prefixes that encode the annotation *and* the liability boundary (guidelines §2b).
 * Reads must be read-only; irreversible/money-moving writes must be destructive. Reversible-write
 * prefixes (`create_`, `draft_`, `stage_`, …) are intentionally NOT constrained here.
 */
const READ_PREFIXES = ["get_", "list_", "search_", "read_"];
const IRREVERSIBLE_PREFIXES = ["post_", "book_", "send_", "pay_", "delete_"];

/**
 * "Impossible to build a wrong server" invariants — a build error beats a scorecard footnote.
 * Throws a clear Error naming the offending tool/field. Called before any tool is registered.
 *
 * Ported from server-kit, which enforced this for every connector it hosted. fastmcp has no
 * equivalent — it registers whatever you hand it — so dropping the dependency would have dropped
 * the guard silently along with it. A guard that leaves with the framework that happened to host
 * it is a guard nobody decided to remove. EXPORTED so it can be driven directly:
 * `tests/invariants.test.ts` plants each violation and proves the throw still fires.
 */
export function assertServerInvariants(opts: { name: string; tools: ToolDef[] }): void {
  // §2b hard rule: the server name is client-agnostic — no brand leaks into the wire protocol.
  if (/nordio/i.test(opts.name)) {
    throw new Error(
      `buildServer: server name "${opts.name}" must be brand-free (matches /nordio/i). ` +
        `Servers are client-agnostic — name it after the domain it serves (e.g. "brreg-mcp").`,
    );
  }
  for (const tool of opts.tools) {
    const a = tool.annotations;
    const isReadOnly = a?.readOnlyHint === true;
    const isDestructive = a?.destructiveHint === true;
    // Invariant 1: every tool must explicitly DECLARE its safety class. At least one of
    // readOnlyHint / destructiveHint must be defined (true OR false) — a reversible write
    // (writeCreate) declares both false, which is a deliberate, valid posture. What's forbidden
    // is shipping a tool with no safety declaration at all (client/agent can't reason about it).
    if (a?.readOnlyHint === undefined && a?.destructiveHint === undefined) {
      throw new Error(
        `buildServer: tool "${tool.name}" must declare its safety class — set readOnlyHint ` +
          `and/or destructiveHint in annotations. Use the typed vocabulary from kit.ts ` +
          `(readOnlyLocal/readOnlyExternal/writeCreate/writeUpdate/writeDelete/writeIrreversible).`,
      );
    }
    // Invariant 2: verb prefix must agree with the annotation (guidelines §2b).
    if (READ_PREFIXES.some((p) => tool.name.startsWith(p))) {
      if (!isReadOnly) {
        throw new Error(
          `buildServer: tool "${tool.name}" has a read verb prefix ` +
            `(${READ_PREFIXES.join("|")}) but is not annotated readOnlyHint===true.`,
        );
      }
      if (isDestructive) {
        throw new Error(
          `buildServer: tool "${tool.name}" has a read verb prefix ` +
            `(${READ_PREFIXES.join("|")}) but is annotated destructiveHint===true — a read cannot be destructive.`,
        );
      }
    }
    if (IRREVERSIBLE_PREFIXES.some((p) => tool.name.startsWith(p)) && !isDestructive) {
      throw new Error(
        `buildServer: tool "${tool.name}" has an irreversible/money-moving verb prefix ` +
          `(${IRREVERSIBLE_PREFIXES.join("|")}) but is not annotated destructiveHint===true. ` +
          `Use writeIrreversible (or writeUpdate/writeDelete).`,
      );
    }
  }
}

export function buildServer(opts: { mock?: boolean } = {}) {
  const name = "brreg-mcp";
  // --mock swaps the SOCKET, not the code path: every tool, guard and mapper runs unchanged.
  const tools = buildTools(opts);
  assertServerInvariants({ name, tools });

  const log = createLogger({ server: name });

  // get_financials branches on org form BEFORE calling regnskapsregisteret. Note this COSTS one
  // extra call per non-ENK rather than saving any (see financials.ts) — it buys correctness
  // (not_applicable ≠ not_filed) and lawfulness, not speed.
  //
  // NO MEMOIZATION HERE, deliberately.
  //
  // A `Map<orgnr, Promise<orgForm>>` briefly lived here, commented "request-scoped… it is NOT a
  // cache". Both halves were false: buildServer runs once per process (stdio.ts), nothing deleted
  // entries, so it was a permanent unbounded memo table — in the repo whose safety argument is
  // "nothing is cached, so there is no stale-serve path". Proven breach: resolve an ENK → brreg
  // 410s it → the next get_financials made ZERO upstream requests and served the memo. The erasure
  // request was never observed. It also memoized `undefined` on a transient failure, permanently
  // flipping that ENK into the branch we must not take for lawfulness.
  //
  // It bought nothing anyway: fanOut already dedupes refs within a call (http.ts, `[...new Set]`),
  // which was the stated motivation. The only thing it added was reuse ACROSS calls — precisely the
  // thing this connector promises not to do.
  const server = new FastMCP({
    name,
    version: "0.1.0",
    instructions,
    // fastmcp defaults its logger to `options.logger || console`, and console.log/info/debug write
    // to STDOUT — which on stdio IS the JSON-RPC channel. Hand it the stderr logger instead.
    //
    // Honest scope: this is PRECAUTIONARY, and its removal is not test-covered. Measured on 4.4.0,
    // no reachable path in a normal stdio session actually reaches fastmcp's own logger — its
    // stdout-bound lines are the roots/ping debug paths, and ping defaults OFF for stdio — so
    // swapping this for `console` today changes nothing observable, and tests/invariants.test.ts
    // stays green when you do. It is here because that is fastmcp's choice to change, not ours,
    // and because the alternative is a stdout write we would only discover from a corrupted client.
    // What IS covered is our own instrumentation below, which logs on every tool call: that path is
    // reachable, and the stdio test goes red if it ever writes to stdout.
    logger: log,
  });

  for (const tool of tools) {
    server.addTool({
      name: tool.name,
      description: tool.description,
      /**
       * Invariant #5 (strict schemas). `.strict()` IS LOAD-BEARING — do not "simplify" it away.
       *
       * fastmcp runs every schema through its own `strictJsonSchema()`, so the JSON Schema on the
       * wire says `additionalProperties: false` **whether or not** this object is strict. That makes
       * the advertised schema a liar by default: measured on 4.4.0, dropping `.strict()` here still
       * advertises `additionalProperties: false` while zod silently STRIPS the unknown key and runs
       * the handler anyway. Only `.strict()` makes the validation match the advertisement.
       *
       * That is this connector's signature failure mode — a server that advertises a constraint and
       * ignores it (the surveyed server that took `size` and returned 44 for a request of 2) — so it
       * is pinned on the behaviour axis: tests/invariants.test.ts sends an unknown argument over a
       * real stdio pipe and requires the call to be refused.
       */
      parameters: z.object(tool.inputSchema ?? {}).strict(),
      // fastmcp has no top-level `title` on a tool — the MCP annotation `title` is the only display
      // name it forwards. server-kit set both; this sets the one that exists.
      annotations: { title: tool.title, ...tool.annotations },
      async execute(args: unknown) {
        const ctx: ToolContext = {
          mock: !!opts.mock,
          log: log.child({ tool: tool.name }),
        };
        // Instrumentation (ported from server-kit): every call logged once here, zero per-tool
        // boilerplate. fastmcp does not log tool calls at all, so without this an operator watching
        // stderr sees nothing. Args pass through the logger.
        const started = Date.now();
        try {
          const result = await tool.handler(args, ctx);
          ctx.log.info("tool_call", { args, duration_ms: Date.now() - started, ok: !result.isError });
          return result;
        } catch (err) {
          const message = (err as Error).message;
          ctx.log.error("tool_error", { args, duration_ms: Date.now() - started, message });
          // fastmcp would catch a throw itself and return `Tool '<name>' execution failed: …`, but
          // it would not log it. Catching here keeps both the log line and server-kit's wording.
          return {
            content: [{ type: "text" as const, text: `Error running ${tool.name}: ${message}` }],
            isError: true,
          };
        }
      },
    });
  }

  for (const p of [dueDiligencePrompt]) {
    server.addPrompt({
      name: p.name,
      description: p.description,
      // server-kit took `Record<name, description>` and made every arg an optional string. fastmcp
      // takes an array of {name, description, required} — same optionality, expressed positionally.
      // `p.text` already tolerates a missing value (`args.orgnr ?? "<orgnr>"`).
      arguments: Object.entries(p.args ?? {}).map(([argName, description]) => ({
        name: argName,
        description,
        required: false,
      })),
      load: async (args: Record<string, string | undefined>) => p.text(args),
    });
  }

  for (const r of [referenceResource]) {
    server.addResource({
      name: r.name,
      uri: r.uri,
      description: r.description,
      mimeType: r.mimeType ?? "text/markdown",
      load: async () => ({ text: typeof r.text === "function" ? r.text() : r.text }),
    });
  }

  return server;
}
