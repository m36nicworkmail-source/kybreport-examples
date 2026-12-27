# KYBReport examples

Counterparty due diligence on companies and domains, callable by AI agents with no API key and no subscription: pay per call in USDC on Base via [x402](https://www.x402.org/), or call it as an MCP server.

- Live service: https://kybreport.com
- Sample dossiers: https://kybreport.com/samples
- x402scan listing: https://www.x402scan.com/server/eb4649ec-d9ab-4522-863f-fa8050c9ce5c
- Official MCP Registry: `com.kybreport/diligence` (v0.1.0, remote `https://kybreport.com/mcp`)
- OpenAPI: https://kybreport.com/openapi.json · Agent notes: https://kybreport.com/llms.txt

## What it checks

Every finding in a paid report cites its source URL and UTC timestamp.

| # | Source | Used for |
|---|--------|----------|
| 1 | GLEIF LEI | Legal entity name, LEI, registration status |
| 2 | SEC EDGAR | US filer match (company name, CIK) |
| 3 | OFAC SDN, OFAC consolidated non-SDN, UK Sanctions List, EU consolidated list | Sanctions name screening (index of 32,015 listed entities/individuals, built 2026-12-27 16:53 MYT) |
| 4 | IANA RDAP | Domain registration date, age, registrar |
| 5 | DNS (SPF / DMARC / MX) | Domain resolution and email authentication |
| 6 | Certificate Transparency logs | Subdomain / certificate history |
| 7 | Live website probe | HTTPS reachability, HSTS, page title, policy/contact pages |

The free preview covers sources 4, 5 and 7 only. Sanctions screening, legal-entity checks and CT history are in the paid tiers.

## Pricing

| Tier | Price | How to pay | What you get |
|------|-------|------------|--------------|
| Free preview | $0 | none | `GET /api/v1/diligence/preview?target=...`: RDAP, DNS/SPF/DMARC, website reachability, preview risk tier |
| Quick screen | $0.50 USDC | x402 on Base (`eip155:8453`) or MCP `diligence_quick` | `POST /api/v1/diligence/quick`: preview signals + OFAC/UK/EU sanctions name screening + 0-100 risk score |
| Full report | $1.90 USDC | x402 on Base (`eip155:8453`) or MCP `diligence_report` | `POST /api/v1/diligence/report`: legal entity (GLEIF + SEC EDGAR), sanctions, RDAP/DNS/CT, website signals, cited risk summary |
| Human web dossier | $15.00 USD | Stripe Checkout on https://kybreport.com/pricing | Printable full report page |

## 5-second quickstart (curl)

```bash
# Free preview
curl "https://kybreport.com/api/v1/diligence/preview?target=stripe.com"

# Paid quick screen, unpaid call: returns HTTP 402 + PAYMENT-REQUIRED header
curl -i -X POST https://kybreport.com/api/v1/diligence/quick \
  -H 'content-type: application/json' \
  -d '{"target":"stripe.com"}'
```

## Node.js examples

Requires Node.js 18+. The preview, dry-run and MCP scripts have zero dependencies.

```bash
git clone <this-repo-url> kybreport-examples
cd kybreport-examples

npm run preview                 # free preview for stripe.com
node examples/free-preview.mjs Gazprombank

npm run dry-run                 # unpaid POST /quick, decodes the 402 payment requirements
npm run dry-run:report          # same for /report ($1.90)

npm run mcp-check               # MCP initialize + tools/list
```

### Paid x402 call (optional, spends real USDC)

```bash
npm install @x402/fetch @x402/evm viem
cp .env.example .env
# edit .env: set PAYER_PRIVATE_KEY to a dedicated low-balance Base test wallet
npm run paid:quick              # $0.50 USDC
npm run paid:report             # $1.90 USDC
```

Security: never use your main wallet key, never commit `.env`, and never share a private key or seed phrase.

How x402 works here (v2):

1. Call the paid endpoint without payment. You get HTTP 402 with a `PaymentRequired` object in the body and base64-encoded in the `PAYMENT-REQUIRED` header.
2. `accepts[0]` is scheme `exact`, network `eip155:8453` (Base), USDC asset `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, amount in atomic units (`500000` = $0.50, `1900000` = $1.90).
3. Retry the same request with the signed payment base64-encoded in the `PAYMENT-SIGNATURE` header. The settlement receipt comes back in `PAYMENT-RESPONSE`.

## Sample output: free preview for stripe.com

Real output of `node examples/free-preview.mjs stripe.com` (captured 2026-12-27 20:26 MYT). Scores and timestamps can change between runs.

```text
GET https://kybreport.com/api/v1/diligence/preview?target=stripe.com
HTTP 200 OK

KYBReport free preview: stripe.com
  Report type            free_preview
  Target kind            domain (domain: stripe.com)
  Generated (UTC)        2026-12-27T12:26:00Z
  Risk                   LOW | trust 93/100 | risk 7/100
  Score basis            Domain registration, DNS/email authentication and website reachability only

Score breakdown
  - Domain registration (RDAP): 23 / 25
  - DNS & email authentication: 15 / 15
  - Website & business signals: 18 / 20

Preview signals
  RDAP registration      ok | registered 1995-09-12T04:00:00Z | age 31.3 yrs | registrar SafeNames Ltd.
  DNS / email            ok | resolves yes | MX 5 | SPF yes | DMARC yes (p=reject)
  Website                ok | reachable yes | HTTPS yes | HTTP 200 | HSTS yes
  Page title             Stripe | Financial Infrastructure to Grow Your Revenue

Highlights
  [POSITIVE] Long-established domain
  [POSITIVE] SPF record published
  [POSITIVE] DMARC record published (p=reject)
  [POSITIVE] Valid HTTPS website
  [POSITIVE] Business/policy pages linked from homepage

Locked in the free preview
  Unlock the full report for legal-entity verification, sanctions screening, certificate transparency history and the full cited red-flag breakdown.
  - Legal entity verification: GLEIF LEI record and SEC EDGAR filings
  - Sanctions screening against OFAC SDN, OFAC Consolidated (non-SDN), UK Sanctions List and EU Consolidated List
  - Certificate Transparency subdomain history
  - Full itemized red-flag breakdown with source citations and UTC timestamps
  - Website technology stack and policy/contact page inventory

Upgrade
  Human:  $15.00 USD full report via Stripe (POST /api/stripe/checkout with JSON {"target": "<domain_or_company>"})
  Agent:  $0.50 USDC on Base (POST /api/v1/diligence/quick)
  Agent:  $1.90 USDC on Base (POST /api/v1/diligence/report)
  MCP:    https://kybreport.com/mcp

Key JSON fields
{
  "reportType": "free_preview",
  "target": {
    "input": "stripe.com",
    "kind": "domain",
    "domain": "stripe.com",
    "companyQuery": "stripe"
  },
  "risk": {
    "level": "LOW",
    "trustScore": 93,
    "riskScore": 7
  },
  "preview": {
    "domainRegistration": {
      "status": "ok",
      "registeredAt": "1995-09-12T04:00:00Z",
      "ageDays": 11429,
      "ageYears": 31.3,
      "registrar": "SafeNames Ltd.",
      "sourceUrl": "https://rdap.verisign.com/com/v1/domain/stripe.com",
      "retrievedAt": "2026-12-27T12:26:00Z"
    },
    "dnsEmailSecurity": {
      "status": "ok",
      "resolves": true,
      "mxRecords": 5,
      "spf": true,
      "dmarc": true,
      "dmarcPolicy": "reject",
      "sourceUrl": "https://cloudflare-dns.com/dns-query?name=stripe.com&type=A",
      "retrievedAt": "2026-12-27T12:26:00Z"
    },
    "website": {
      "status": "ok",
      "reachable": true,
      "https": true,
      "httpStatus": 200,
      "finalUrl": "https://stripe.com/",
      "title": "Stripe | Financial Infrastructure to Grow Your Revenue",
      "hsts": true,
      "sourceUrl": "https://stripe.com/",
      "retrievedAt": "2026-12-27T12:26:00Z"
    }
  },
  "elapsedMs": 61
}
```

Note on company-name targets: `node examples/free-preview.mjs Gazprombank` returns HTTP 200 with risk `UNKNOWN`, because the free preview only scores domain signals and sanctions screening is part of the paid tiers. The Gazprombank sanctions hit (HIGH risk, trust 15/100, exact name match on the UK Sanctions List) is shown in the full-report sample dossier at https://kybreport.com/samples.

## MCP setup (Cursor / Claude Desktop / Windsurf)

KYBReport is a remote Streamable HTTP MCP server. Paste this into your MCP config (`examples/mcp-client-config.json`):

```json
{
  "mcpServers": {
    "kybreport": {
      "type": "http",
      "url": "https://kybreport.com/mcp"
    }
  }
}
```

- Cursor: `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global).
- Claude Desktop: if your version only supports local stdio servers, bridge the remote endpoint with `mcp-remote`:

```json
{
  "mcpServers": {
    "kybreport": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://kybreport.com/mcp"]
    }
  }
}
```

Tools:

| Tool | Price | Description |
|------|-------|-------------|
| `diligence_preview` | free | Domain age (RDAP), DNS/SPF/DMARC, HTTPS reachability, preview risk tier |
| `diligence_quick` | $0.50 USDC on Base | Quick screen including OFAC/UK/EU sanctions name screening |
| `diligence_report` | $1.90 USDC on Base | Full due diligence report |

Paid MCP tools: an unpaid call returns `isError: true` with the `PaymentRequired` object. The client retries the same tool call with the signed payment at `params._meta["x402/payment"]`. Most MCP clients do not do this automatically yet, so for paid calls from code use the HTTP x402 client above.

## Disclaimer

Automated compilation of public data for informational purposes only. Not legal, compliance, financial or investment advice, and not a substitute for formal KYC/KYB. Sanctions results are name-based matches that need manual confirmation.

## License

MIT
