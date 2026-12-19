# MarketDay — an open agentic website

Plan a market basket inside a budget, with agents that run in your browser.
The front desk delegates to a basket planner, a budget guard and a receipt
clerk. Writes and peer contact happen only after you approve a consent card
that names exactly what will happen. Every approved peer contact and basket
can produce a SHA-256 consent receipt that anyone can verify.

Built for the **Open Agentic Web Challenge** (Cognizant, MIT NANDA, Mozilla
Otari, AWS). Demo stall with sample prices in naira; no real orders are
placed and no payment is taken.

## Why this exists

Small shops and market stalls are where most of the world actually buys
food, and their customers shop with a hard budget and expensive data.
MarketDay shows what an agentic website looks like for them: it loads fast
as plain static files, works with **no API key and no account**, never
changes your basket or contacts another site without asking, and proves
what it did with a receipt instead of asking you to trust it.

## How it conforms (Worldwide Agentic Web MVP Profile 0.3)

- **Published manifest** — `agent-manifest.json` names the network
  (`marketday`), its front agent (`front_desk`), the resolved network
  definition, router metadata, a closed peer policy and site actions.
- **Portable network definition** — `marketday.network.json` is a data-only
  Neuro SAN-shaped graph: four agents with descriptions, instructions,
  invocation schemas and delegation edges. No includes, no local paths.
- **Browser runtime** — `runtime.js` loads and validates the manifest and
  network in the tab, rejects duplicates, missing references and cycles,
  runs the graph with step and time limits, and shows a live agent trace.
- **Consent before contact** — basket writes and peer loading are gated by
  a runtime-owned consent card. Declining means nothing is fetched and
  nothing changes; the tests prove both paths.
- **Peer composition** — `links.json` binds the symbolic `nutrition`
  reference to `./peer/nutrition`. After consent, the runtime fetches
  `peer/agent-manifest.json`, selects the network by exact name (never a
  fallback), validates it, and runs it locally. The peer inherits this
  site's router settings and receives no private context: `sly_data` is
  deny-by-default and MarketDay allows no fields across.
- **Pluggable inference** — deterministic local mode by default, so judges
  and low-data visitors are never blocked by a provider. Optional
  bring-your-own-key panel for any OpenAI-compatible router (default
  Mozilla Otari): the key lives only in the tab session, is sent only to
  the chosen router, and can be deleted in one click.
- **Reusable building block** — consent receipts (`createReceipt` /
  `verifyReceipt` in `lib/core.mjs`) are a small zero-dependency component
  other agentic sites can copy to prove a visitor approved an action.

## Run it

Static files, zero dependencies. Any static host works, including GitHub
Pages from the repository root:

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

Try: `add two rice and one beans, budget 5000`, then
`is beans good for protein? ask the nutrition peer`, then
`give me a receipt for my basket`.

## Tests

```sh
npm test   # 11 tests, node:test, no installs
```

Covered: manifest and network conformance for both sites, validator
rejection of duplicates, missing front agent and cycles, request parsing,
exact basket maths and budget guard, cheapest-basket planning, peer
reference resolution and exact-name selection, private-context filtering,
receipt verification and tamper detection, and consent-gated writes and
peer contact end to end.

## Honest status

- The stall is a demo with sample prices; there is no checkout, payment or
  delivery. The basket and receipts are real and computed live.
- Local mode is deterministic catalog logic, not a language model. The
  optional BYOK path calls a real OpenAI-compatible router with the
  visitor's own key and grounds it in the local result; it is not required
  for any feature.
- The peer nutrition network ships in this repository under `peer/` as a
  second published agent site. The same loader works cross-origin where
  the peer host sends CORS headers, as GitHub Pages does for public files.
- No MCP facade: a static bundle cannot host one, and the manifest says so.

## License

MIT. Copy the receipt component and the runtime patterns freely.
