#!/usr/bin/env node
// KYBReport MCP check (zero dependencies).
// Sends JSON-RPC "initialize" and "tools/list" to the Streamable HTTP endpoint
// and prints the tools KYBReport exposes. Free: no payment, no API key.
// Usage: node examples/mcp-check.mjs [--json]

const BASE_URL = (process.env.KYBREPORT_BASE_URL || "https://kybreport.com").replace(/\/+$/, "");
const MCP_URL = `${BASE_URL}/mcp`;
const showJson = process.argv.includes("--json");

async function rpc(message, sessionId) {
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "user-agent": "kybreport-examples/0.1.0",
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  const res = await fetch(MCP_URL, { method: "POST", headers, body: JSON.stringify(message) });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // Streamable HTTP servers may answer with SSE frames.
      const frame = text.split(/\r?\n/).find((l) => l.startsWith("data:"));
      if (frame) data = JSON.parse(frame.slice(5).trim());
    }
  }
  return { res, data, text };
}

async function main() {
  console.log(`POST ${MCP_URL}  (initialize)`);
  const init = await rpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "kybreport-examples", version: "0.1.0" },
    },
  });
  if (init.res.status !== 200 || !init.data?.result) {
    console.error(`initialize failed: HTTP ${init.res.status}\n${init.text.slice(0, 500)}`);
    process.exit(1);
  }
  const r = init.data.result;
  const sessionId = init.res.headers.get("mcp-session-id");
  console.log(`HTTP ${init.res.status} OK`);
  console.log(`  server           ${r.serverInfo?.name} (${r.serverInfo?.title ?? ""}) v${r.serverInfo?.version}`);
  console.log(`  protocolVersion  ${r.protocolVersion}`);
  console.log(`  capabilities     ${JSON.stringify(r.capabilities)}`);
  console.log(`  session id       ${sessionId ? "returned" : "none"}`);
  if (r.instructions) console.log(`  instructions     ${r.instructions}`);

  // Per the MCP lifecycle, confirm initialization before normal requests.
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId);

  console.log(`\nPOST ${MCP_URL}  (tools/list)`);
  const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, sessionId);
  const tools = list.data?.result?.tools;
  if (list.res.status !== 200 || !Array.isArray(tools)) {
    console.error(`tools/list failed: HTTP ${list.res.status}\n${list.text.slice(0, 500)}`);
    process.exit(1);
  }
  console.log(`HTTP ${list.res.status} OK, ${tools.length} tools\n`);
  for (const t of tools) {
    const price = t._meta?.["x402/price"];
    const priceText = price ? `${price.amount} ${price.currency} on ${price.network}` : "free";
    console.log(`- ${t.name}  [${priceText}]`);
    if (t.title) console.log(`    title:  ${t.title}`);
    console.log(`    input:  ${JSON.stringify(t.inputSchema?.required ?? [])} ${Object.keys(t.inputSchema?.properties ?? {}).join(", ")}`);
    console.log(`    about:  ${t.description}`);
  }

  const expected = ["diligence_preview", "diligence_quick", "diligence_report"];
  const names = tools.map((t) => t.name);
  const missing = expected.filter((n) => !names.includes(n));
  if (missing.length) {
    console.error(`\nMissing expected tools: ${missing.join(", ")}`);
    process.exit(1);
  }
  console.log(`\nAll expected tools present: ${expected.join(", ")}`);

  if (showJson) {
    console.log("\nFull tools/list result");
    console.log(JSON.stringify(list.data.result, null, 2));
  }
}

main().catch((err) => {
  console.error(`Error: ${err?.message || err}`);
  process.exit(1);
});
