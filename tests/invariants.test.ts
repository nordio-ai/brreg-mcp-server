import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import { assertServerInvariants, buildTools } from "../src/server.js";
import { readOnlyExternal, writeIrreversible, type ToolDef } from "../src/kit.js";

/**
 * [fixture] The guards that came across in the fastmcp migration — driven, not assumed.
 *
 * `assertServerInvariants` used to live inside server-kit, which enforced it for every connector.
 * fastmcp has no equivalent: `addTool` registers whatever you hand it. So the guard was ported into
 * server.ts — and a ported guard nobody has seen fail is a guard nobody has tested. This repo has
 * shipped exactly that before: `check-no-pii.mjs` printed ✅ over a planted CEO name because its
 * pattern matched nothing in any file, ever, in the BLOCKING CI tier.
 *
 * Every case below plants the defect and asserts the throw.
 */

const ok = (over: Partial<ToolDef> = {}): ToolDef => ({
  name: "get_thing",
  title: "Get a thing",
  description: "d",
  inputSchema: {},
  annotations: readOnlyExternal,
  handler: () => ({ content: [{ type: "text", text: "" }] }),
  ...over,
});

describe("[fixture] assertServerInvariants actually fires", () => {
  it("passes the real four tools (precondition: a guard that rejects everything proves nothing)", () => {
    expect(() => assertServerInvariants({ name: "brreg-mcp", tools: buildTools() })).not.toThrow();
  });

  it("rejects a brand-leaking server name (§2b — the wire protocol is client-agnostic)", () => {
    expect(() => assertServerInvariants({ name: "nordio-brreg", tools: [ok()] })).toThrow(/brand-free/);
    // ...and the check is case-insensitive, as its /nordio/i claims.
    expect(() => assertServerInvariants({ name: "NORDIO-brreg", tools: [ok()] })).toThrow(/brand-free/);
  });

  it("rejects a tool that declares no safety class at all", () => {
    expect(() => assertServerInvariants({ name: "brreg-mcp", tools: [ok({ annotations: undefined })] })).toThrow(
      /must declare its safety class/,
    );
    expect(() => assertServerInvariants({ name: "brreg-mcp", tools: [ok({ annotations: {} })] })).toThrow(
      /must declare its safety class/,
    );
  });

  it("rejects a read verb that is not read-only", () => {
    expect(() =>
      assertServerInvariants({ name: "brreg-mcp", tools: [ok({ annotations: { readOnlyHint: false } })] }),
    ).toThrow(/read verb prefix.*not annotated readOnlyHint/s);
  });

  it("rejects a read verb marked destructive — a read cannot be destructive", () => {
    expect(() =>
      assertServerInvariants({
        name: "brreg-mcp",
        tools: [ok({ annotations: { readOnlyHint: true, destructiveHint: true } })],
      }),
    ).toThrow(/a read cannot be destructive/);
  });

  it("rejects an irreversible verb that is not marked destructive", () => {
    expect(() =>
      assertServerInvariants({ name: "brreg-mcp", tools: [ok({ name: "pay_invoice", annotations: readOnlyExternal })] }),
    ).toThrow(/irreversible\/money-moving verb prefix/);
    // The same tool, correctly annotated, passes — so the check keys on the annotation, not the name.
    expect(() =>
      assertServerInvariants({ name: "brreg-mcp", tools: [ok({ name: "pay_invoice", annotations: writeIrreversible })] }),
    ).not.toThrow();
  });
});

/**
 * Ask the REAL server, over a REAL stdio pipe, what it serves.
 *
 * This is the acceptance test for the fastmcp migration and it is deliberately not a unit test.
 * A typecheck proves the types line up; it does not prove fastmcp can turn a **zod 3** schema into
 * a JSON Schema on the wire. That conversion runs through fastmcp's own chain (xsschema →
 * zod-to-json-schema, chosen at runtime by sniffing `"_zod" in schema`), none of which TypeScript
 * can see. Re-implementing that chain in the test would test a replica of the wiring — the exact
 * mistake logged in this repo's history. So: spawn the process, speak the protocol, read the answer.
 *
 * It also pins the thing that has no type at all: **stdout must carry nothing but JSON-RPC** — see
 * the note in `rpc()`, which is where that is enforced and why.
 */
async function rpc(frames: unknown[]): Promise<{ stdout: string; messages: any[] }> {
  const child = spawn("node", ["--import", "tsx", "src/stdio.ts", "--mock"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, MOCK: "1" },
  });
  let stdout = "";
  child.stdout.on("data", (d) => (stdout += d));
  child.stderr.on("data", () => {}); // drained on purpose: logs belong here and are not the subject

  for (const f of frames) child.stdin.write(JSON.stringify(f) + "\n");

  await new Promise<void>((resolve) => {
    const done = () => resolve();
    // Give the server a beat to answer, then close the pipe and let it exit.
    setTimeout(() => {
      child.stdin.end();
      child.kill();
      done();
    }, 4000);
    child.on("exit", done);
  });

  const lines = stdout.split("\n").filter((l) => l.trim());

  /**
   * STDOUT PURITY, enforced HERE so no individual test can forget it.
   *
   * This assertion lives in the helper because the first draft put it in the tools/list case only —
   * where nothing logs — so it was vacuous: planting `process.stdout.write` in kit.ts's logger left
   * all nine cases green. The instrumentation logs `tool_call` at info on EVERY call, so it is the
   * tools/call case that can actually observe the breach. A per-line check in the shared helper
   * means every frame of every session is checked, and a log line (`{"ts":…,"level":"info"}` —
   * valid JSON, no `jsonrpc` field) fails on the `jsonrpc` assertion rather than sliding through
   * a `JSON.parse` that happily accepts it.
   */
  const messages = lines.map((l) => {
    let m: any;
    try {
      m = JSON.parse(l);
    } catch {
      throw new Error(`non-JSON byte stream on stdout — the JSON-RPC channel is corrupted: ${l.slice(0, 200)}`);
    }
    if (m.jsonrpc !== "2.0") {
      throw new Error(
        `non-JSON-RPC object on stdout (a log line?) — stdout is the protocol channel, logs go to ` +
          `stderr: ${l.slice(0, 200)}`,
      );
    }
    return m;
  });
  return { stdout, messages };
}

describe("[fixture] the server speaks MCP over stdio (mock socket, no network)", () => {
  it("initialize + tools/list returns exactly the four tools, strict-schema'd and read-only", async () => {
    const { stdout, messages } = await rpc([
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "vitest", version: "1" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]);

    // Every byte on stdout parsed as JSON-RPC above. If a log line had leaked, JSON.parse would
    // have thrown — assert the shape explicitly so the intent survives a refactor of this helper.
    expect(stdout).toContain('"brreg-mcp"');
    for (const m of messages) expect(m.jsonrpc).toBe("2.0");

    const init = messages.find((m) => m.id === 1);
    expect(init?.result?.serverInfo?.name).toBe("brreg-mcp");
    // The teaching layer must survive the migration — it is most of this connector's value.
    expect(init?.result?.instructions).toMatch(/ZERO TRAP/);

    const list = messages.find((m) => m.id === 2);
    const tools = list?.result?.tools ?? [];
    expect(tools.map((t: any) => t.name).sort()).toEqual([
      "get_financials",
      "get_roles",
      "get_units",
      "search_units",
    ]);

    for (const t of tools) {
      /**
       * Invariant #5 as ADVERTISED. Note carefully what this does and does not prove.
       *
       * It is NOT evidence that the server is strict. fastmcp pipes every schema through its own
       * `strictJsonSchema()`, which stamps `additionalProperties: false` on the emitted JSON Schema
       * whether or not the zod object is `.strict()` — measured: dropping `.strict()` in server.ts
       * leaves this assertion green while the server happily accepts (and silently strips) an
       * unknown key. This line only pins what the wire ADVERTISES; the case below is the one on the
       * behaviour axis, and it is the one that goes red when `.strict()` is removed.
       */
      expect(t.inputSchema.additionalProperties, `${t.name} schema is open`).toBe(false);
      expect(t.annotations?.readOnlyHint, `${t.name} lost its annotation`).toBe(true);
      expect(t.annotations?.title, `${t.name} lost its title`).toBeTruthy();
      expect(t.description.length).toBeGreaterThan(100);
    }

    // The zod 3 schema survived the crossing with its constraints intact — not just its key names.
    const units = tools.find((t: any) => t.name === "get_units");
    expect(units.inputSchema.properties.orgnrs.type).toBe("array");
    expect(units.inputSchema.properties.orgnrs.minItems).toBe(1);
    expect(units.inputSchema.properties.orgnrs.maxItems).toBe(200);
    expect(units.inputSchema.properties.orgnrs.description).toBeTruthy();
    expect(units.inputSchema.required).toContain("orgnrs");
  }, 20000);

  it("tools/call runs the real handler over the wire against the mock socket", async () => {
    const { messages } = await rpc([
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "vitest", version: "1" } },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_units", arguments: { orgnrs: ["918035443"] } },
      },
    ]);

    const call = messages.find((m) => m.id === 2);
    expect(call?.result?.isError).toBeFalsy();
    const body = JSON.parse(call.result.content[0].text);
    // MOCK HOLDING AS is the fixture's name — it proves the mock socket answered, not live brreg.
    expect(JSON.stringify(body)).toContain("MOCK");
    expect(body.items[0].status).toBe("ok");
  }, 20000);

  it("rejects an unknown argument — the strict schema is enforced, not merely advertised", async () => {
    const { messages } = await rpc([
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "vitest", version: "1" } },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_units", arguments: { orgnrs: ["918035443"], sneaky: "extra" } },
      },
    ]);

    const call = messages.find((m) => m.id === 2);
    // A surveyed server advertised `size` and silently ignored it. additionalProperties:false is
    // only worth declaring if the server actually refuses the extra key.
    const text = JSON.stringify(call);
    expect(text).toMatch(/sneaky|Unrecognized|unrecognized|invalid/i);
    expect(call?.result?.content?.[0]?.text ?? "").not.toContain("MOCK");
  }, 20000);
});
