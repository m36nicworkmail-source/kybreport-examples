#!/usr/bin/env node
// KYBReport x402 client.
//
// Dry run (default when PAYER_PRIVATE_KEY is not set, or with --dry-run):
//   calls the paid endpoint WITHOUT payment, expects HTTP 402, and decodes the
//   x402 v2 payment requirements from the PAYMENT-REQUIRED header and the body.
//   Nothing is signed and nothing is spent.
//
// Paid mode (PAYER_PRIVATE_KEY is set and --dry-run is not passed):
//   uses @x402/fetch + @x402/evm + viem to sign a USDC payment on Base and retry.
//   THIS SPENDS REAL USDC: $0.50 (quick) or $1.90 (report).
//
// Usage:
//   node examples/x402-client.mjs [--dry-run] [--tier=quick|report] [target]

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

// Minimal .env loader (does not override variables already set in the environment).
function loadDotEnv() {
  const file = resolve(process.cwd(), ".env");
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = raw.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let value = m[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadDotEnv();

const BASE_URL = (process.env.KYBREPORT_BASE_URL || "https://kybreport.com").replace(/\/+$/, "");
const USDC_DECIMALS = 6;

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: node examples/x402-client.mjs [--dry-run] [--tier=quick|report] [target]");
  process.exit(0);
}
const tierArg = args.find((a) => a.startsWith("--tier="));
const tier = tierArg ? tierArg.slice("--tier=".length) : "quick";
if (tier !== "quick" && tier !== "report") {
  console.error(`--tier must be "quick" or "report" (got "${tier}")`);
  process.exit(1);
}
const target = args.find((a) => !a.startsWith("--")) || "stripe.com";
const endpoint = `${BASE_URL}/api/v1/diligence/${tier}`;

const rawKey = (process.env.PAYER_PRIVATE_KEY || "").trim();
const keyIsPlaceholder = !rawKey || rawKey.includes("YOUR_");
const forceDryRun = args.includes("--dry-run");
const paidMode = !forceDryRun && !keyIsPlaceholder;

function formatUsdc(atomic) {
  try {
    const n = BigInt(atomic);
    const base = 10n ** BigInt(USDC_DECIMALS);
    const whole = n / base;
    const frac = (n % base).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "").padEnd(2, "0");
    return `${whole}.${frac} USDC`;
  } catch {
    return "n/a";
  }
}

function decodeB64Json(value) {
  return JSON.parse(Buffer.from(value, "base64").toString("utf8"));
}

function printRequirements(pr, source) {
  console.log(`\nDecoded payment requirements (${source})`);
  console.log(`  x402Version   ${pr.x402Version}`);
  console.log(`  error         ${pr.error}`);
  console.log(`  resource      ${pr.resource?.url}`);
  if (pr.resource?.description) console.log(`  description   ${pr.resource.description}`);
  for (const [i, a] of (pr.accepts || []).entries()) {
    console.log(`  accepts[${i}]`);
    console.log(`    scheme      ${a.scheme}`);
    console.log(`    network     ${a.network}${a.network === "eip155:8453" ? " (Base mainnet)" : ""}`);
    console.log(`    asset       ${a.asset}${a.extra?.name ? ` (${a.extra.name})` : ""}`);
    console.log(`    amount      ${a.amount} atomic = ${formatUsdc(a.amount)}`);
    console.log(`    payTo       ${a.payTo}`);
    console.log(`    maxTimeout  ${a.maxTimeoutSeconds}s`);
    if (a.extra) console.log(`    extra       ${JSON.stringify(a.extra)}`);
  }
}

async function dryRun() {
  console.log("Mode: dry run (no payment signed, nothing spent)");
  console.log(`POST ${endpoint}`);
  console.log(`Body: ${JSON.stringify({ target })}`);

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "user-agent": "kybreport-examples/0.1.0" },
    body: JSON.stringify({ target }),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    console.error(`HTTP ${res.status}: response was not JSON\n${text.slice(0, 500)}`);
    process.exit(1);
  }

  console.log(`HTTP ${res.status} ${res.statusText}`.trim());
  if (res.status !== 402) {
    console.error("Expected HTTP 402 Payment Required for an unpaid call.");
    console.error(JSON.stringify(body, null, 2));
    process.exit(1);
  }

  const header = res.headers.get("payment-required");
  let headerPr = null;
  if (header) {
    try {
      headerPr = decodeB64Json(header);
    } catch (err) {
      console.error(`Could not decode PAYMENT-REQUIRED header: ${err?.message || err}`);
      process.exit(1);
    }
  } else {
    console.error("PAYMENT-REQUIRED header missing from the 402 response.");
    process.exit(1);
  }

  printRequirements(headerPr, "PAYMENT-REQUIRED header");

  const bodyAccepts = JSON.stringify(body.accepts ?? null);
  const headerAccepts = JSON.stringify(headerPr.accepts ?? null);
  console.log(`\nBody accepts[] matches header accepts[]: ${bodyAccepts === headerAccepts ? "yes" : "NO"}`);
  if (bodyAccepts !== headerAccepts) {
    printRequirements(body, "response body");
    process.exit(1);
  }

  const a = headerPr.accepts?.[0] || {};
  console.log("\nSummary");
  console.log(`  tier      ${tier}`);
  console.log(`  target    ${target}`);
  console.log(`  network   ${a.network}`);
  console.log(`  payTo     ${a.payTo}`);
  console.log(`  amount    ${a.amount} (${formatUsdc(a.amount)})`);
  console.log(`  asset     ${a.asset}`);
  console.log("\nTo pay: sign the \"exact\" requirement and retry the same POST with header PAYMENT-SIGNATURE: <base64 payload>.");
  console.log("Set PAYER_PRIVATE_KEY (dedicated low-balance test wallet) to let this script do that automatically.");
}

async function paid() {
  if (!/^0x[0-9a-fA-F]{64}$/.test(rawKey)) {
    console.error("PAYER_PRIVATE_KEY is set but is not a 0x-prefixed 32-byte hex private key.");
    process.exit(1);
  }

  let x402fetch, x402evm, viemAccounts;
  try {
    x402fetch = await import("@x402/fetch");
    x402evm = await import("@x402/evm");
    viemAccounts = await import("viem/accounts");
  } catch (err) {
    console.error("Paid mode needs the optional x402 client packages. Install them with:");
    console.error("  npm install @x402/fetch @x402/evm viem");
    console.error(`(${err?.message || err})`);
    process.exit(1);
  }

  const { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } = x402fetch;
  const { ExactEvmScheme } = x402evm;
  const { privateKeyToAccount } = viemAccounts;

  const account = privateKeyToAccount(rawKey);
  const client = new x402Client().register("eip155:8453", new ExactEvmScheme(account));
  const fetchWithPayment = wrapFetchWithPayment(fetch, client);

  console.log("Mode: PAID (this signs and settles a real USDC payment on Base mainnet)");
  console.log(`Payer address: ${account.address}`);
  console.log(`POST ${endpoint}`);
  console.log(`Body: ${JSON.stringify({ target })}`);

  const res = await fetchWithPayment(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ target }),
  });
  const text = await res.text();
  console.log(`HTTP ${res.status} ${res.statusText}`.trim());

  const receiptHeader = res.headers.get("payment-response") || res.headers.get("x-payment-response");
  if (receiptHeader) {
    try {
      const receipt = decodePaymentResponseHeader(receiptHeader);
      console.log("\nSettlement receipt (PAYMENT-RESPONSE)");
      console.log(JSON.stringify(receipt, null, 2));
    } catch {
      console.log("\nPAYMENT-RESPONSE header present but could not be decoded.");
    }
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    console.log(text.slice(0, 2000));
    process.exit(res.ok ? 0 : 1);
  }

  if (!res.ok) {
    console.error(JSON.stringify(data, null, 2));
    process.exit(1);
  }

  console.log("\nResult");
  console.log(`  reportType  ${data.reportType}`);
  console.log(`  target      ${data.target?.input}`);
  if (data.risk) console.log(`  risk        ${data.risk.level} | trust ${data.risk.trustScore}/100`);
  if (data.payment) console.log(`  payment     ${JSON.stringify(data.payment)}`);
  console.log("\nFull JSON response");
  console.log(JSON.stringify(data, null, 2));
}

(paidMode ? paid() : dryRun()).catch((err) => {
  console.error(`Error: ${err?.message || err}`);
  process.exit(1);
});
