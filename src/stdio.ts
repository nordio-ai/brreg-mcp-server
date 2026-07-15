#!/usr/bin/env node
import { buildServer } from "./server.js";

// stdout IS the JSON-RPC channel — every log line goes to stderr. That is not automatic here:
// fastmcp's default logger is `console`, whose log/info/debug write to STDOUT, so buildServer hands
// it an explicit stderr logger instead (see kit.ts). Nothing in this process may write to stdout
// except MCP itself.
const mock = process.argv.includes("--mock") || process.env.MOCK === "1";
await buildServer({ mock }).start({ transportType: "stdio" });
