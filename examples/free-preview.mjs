#!/usr/bin/env node
// KYBReport free preview (no API key, no payment, zero dependencies).
// Usage: node examples/free-preview.mjs [target] [--json]
//   target   company name or domain (default: stripe.com)
//   --json   also print the full raw JSON response

const BASE_URL = (process.env.KYBREPORT_BASE_URL || "https://kybreport.com").replace(/\/+$/, "");

const args = process.argv.slice(2);
const showJson = args.includes("--json");
const target = args.find((a) => !a.startsWith("--")) || "stripe.com";

const url = `${BASE_URL}/api/v1/diligence/preview?target=${encodeURIComponent(target)}`;

function yn(v) {
  if (v === true) return "yes";
  if (v === false) return "no";
  return "n/a";
}

function line(label, value) {
  console.log(`  ${label.padEnd(22)} ${value}`);
}

async function main() {
  console.log(`GET ${url}`);
  let res;
  try {
    res = await fetch(url, { headers: { accept: "application/json", "user-agent": "kybreport-examples/0.1.0" } });
  } catch (err) {
    console.error(`Network error: ${err?.message || err}`);
    process.exit(1);
  }

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    console.error(`HTTP ${res.status}: response was not JSON\n${text.slice(0, 500)}`);
    process.exit(1);
  }

  if (res.status !== 200) {
    console.error(`Expected HTTP 200, got HTTP ${res.status}`);
    console.error(JSON.stringify(data, null, 2));
    process.exit(1);
  }

  const t = data.target || {};
  const p = data.preview || {};
  const risk = data.risk || {};

  console.log(`HTTP ${res.status} OK\n`);
  console.log(`KYBReport free preview: ${t.input ?? target}`);
  line("Report type", data.reportType ?? "n/a");
  line("Target kind", `${t.kind ?? "n/a"}${t.domain ? ` (domain: ${t.domain})` : ""}`);
  line("Generated (UTC)", data.generatedAt ?? "n/a");
  line(
    "Risk",
    risk.trustScore == null
      ? `${risk.level ?? "n/a"} (no trust score)`
      : `${risk.level} | trust ${risk.trustScore}/100 | risk ${risk.riskScore}/100`,
  );
  if (risk.basis) line("Score basis", risk.basis);

  if (Array.isArray(risk.breakdown) && risk.breakdown.length) {
    console.log("\nScore breakdown");
    for (const b of risk.breakdown) {
      console.log(`  - ${b.dimension}: ${b.points} / ${b.maxPoints}${b.note ? ` (${b.note})` : ""}`);
    }
  }

  const rdap = p.domainRegistration;
  const dns = p.dnsEmailSecurity;
  const web = p.website;
  console.log("\nPreview signals");
  if (!rdap && !dns && !web) {
    console.log("  (none: no domain was supplied, so domain, DNS and website checks were skipped)");
  }
  if (rdap) {
    line("RDAP registration", `${rdap.status} | registered ${rdap.registeredAt ?? "n/a"} | age ${rdap.ageYears ?? "n/a"} yrs | registrar ${rdap.registrar ?? "n/a"}`);
  }
  if (dns) {
    line("DNS / email", `${dns.status} | resolves ${yn(dns.resolves)} | MX ${dns.mxRecords ?? "n/a"} | SPF ${yn(dns.spf)} | DMARC ${yn(dns.dmarc)}${dns.dmarcPolicy ? ` (p=${dns.dmarcPolicy})` : ""}`);
  }
  if (web) {
    line("Website", `${web.status} | reachable ${yn(web.reachable)} | HTTPS ${yn(web.https)} | HTTP ${web.httpStatus ?? "n/a"} | HSTS ${yn(web.hsts)}`);
    if (web.title) line("Page title", web.title);
  }

  if (Array.isArray(data.highlights) && data.highlights.length) {
    console.log("\nHighlights");
    for (const h of data.highlights) {
      console.log(`  [${String(h.type || "").toUpperCase()}] ${h.title}`);
    }
  }

  if (data.locked) {
    console.log("\nLocked in the free preview");
    console.log(`  ${data.locked.message}`);
    for (const s of data.locked.sections || []) console.log(`  - ${s}`);
  }

  if (data.upgrade) {
    console.log("\nUpgrade");
    const u = data.upgrade;
    if (u.human) console.log(`  Human:  ${u.human.price} full report via Stripe (${u.human.checkout})`);
    if (u.agent?.quickScreen) console.log(`  Agent:  ${u.agent.quickScreen.price} (${u.agent.quickScreen.endpoint})`);
    if (u.agent?.fullReport) console.log(`  Agent:  ${u.agent.fullReport.price} (${u.agent.fullReport.endpoint})`);
    if (u.agent?.mcp) console.log(`  MCP:    ${BASE_URL}${u.agent.mcp}`);
  }

  console.log("\nKey JSON fields");
  console.log(
    JSON.stringify(
      {
        reportType: data.reportType,
        target: data.target,
        risk: { level: risk.level, trustScore: risk.trustScore, riskScore: risk.riskScore },
        preview: data.preview,
        elapsedMs: data.elapsedMs,
      },
      null,
      2,
    ),
  );

  if (showJson) {
    console.log("\nFull JSON response");
    console.log(JSON.stringify(data, null, 2));
  }
}

main();
