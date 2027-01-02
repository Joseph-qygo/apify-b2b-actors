# Global Product Recall & Supplier Compliance Monitor (US FDA + US CPSC + UK FSA)

Monitor official government product recalls, safety alerts, and supplier enforcement actions in **one unified JSON schema** — with **zero proxies**, **zero brittle browser scraping**, and built-in **incremental alerting (`onlyNewSinceLastRun`)** for n8n, Make.com, Slack, and AI agents.

## Supported Official Databases (5-in-1)

| Source Key | Government Agency | Coverage |
| :--- | :--- | :--- |
| `fda_food` | **US FDA** (openFDA) | Food recalls, undeclared allergens, contamination |
| `fda_drug` | **US FDA** (openFDA) | Pharmaceutical & OTC drug enforcement recalls |
| `fda_device` | **US FDA** (openFDA) | Medical device safety & Class I/II/III recalls |
| `cpsc` | **US CPSC** (SaferProducts) | Consumer goods, electronics, lithium batteries, toys, Amazon/retail recalls (includes UPCs, units affected & manufacturer country) |
| `uk_fsa` | **UK Food Standards Agency** | UK food withdrawals, allergy alerts & recalls |

---

## Built for Supply-Chain, E-Commerce & Compliance Automation

- **Supplier / Brand Watchlist**: Pass a list of your suppliers, manufacturers, or brands (`supplierWatchlist`). Matches are automatically flagged with `watchlistMatched: true` and `matchedSuppliers`.
- **Incremental Cron Mode (`onlyNewSinceLastRun: true`)**: Remembers emitted recall IDs in Key-Value Store `recall-monitor-seen`, so scheduled daily/weekly n8n or Make workflows emit and bill **only brand-new recalls**.
- **Ultra-low compute**: Runs purely on official JSON APIs in 128–256 MB memory.

---

## Example Input (Weekly Amazon / E-Commerce Compliance Watch)

```json
{
  "sources": ["cpsc", "fda_food", "fda_device", "uk_fsa"],
  "keywords": ["lithium", "charger", "battery", "toy"],
  "supplierWatchlist": ["Acme Electronics"],
  "daysBack": 30,
  "minSeverity": "high",
  "maxItemsPerSource": 50,
  "onlyNewSinceLastRun": true
}
```

## Unified Output Record Example

```json
{
  "id": "us-cpsc:11101",
  "source": "cpsc",
  "agency": "US CPSC",
  "jurisdiction": "US",
  "category": "Consumer Product",
  "recallNumber": "27137",
  "publishedDate": "2026-12-17",
  "severity": "High",
  "title": "American Play Recalls Children's Playground Equipment...",
  "company": "Vuly Play Group",
  "hazardReason": "Swing seats can detach, posing fall hazard.",
  "manufacturerCountries": ["Australia"],
  "upcs": [],
  "unitsAffected": "About 9,236",
  "url": "https://www.cpsc.gov/Recalls/...",
  "watchlistMatched": false,
  "matchedSuppliers": [],
  "fetchedAt": "2026-12-31T08:50:00.000Z"
}
```

## Pay-Per-Event Pricing

- `recall-record`: billed **once per newly emitted recall record** matching your filters (previously alerted recalls skipped in incremental mode are never charged again).

## Need Additional Agencies or a Custom Compliance Feed?

Need Health Canada, EU Safety Gate/RASFF, TGA, Slack/Teams escalation rules, or a private ERP/n8n compliance connector?
- Fixed-price custom Apify Actors & n8n integrations starting at **$350 USD** (2–4 day delivery).
- Reach out at **kilntonestudio@gmail.com** with your target agencies/schema.
