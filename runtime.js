// MarketDay browser runtime (Open Agentic Web MVP Profile 0.3 shape).
// Loads and validates the published manifest + network definition, runs the
// agent graph in this tab with bounded steps, gates writes and peer contact
// behind explicit visitor consent, and can optionally call a visitor-chosen
// OpenAI-compatible router (BYOK). With no key it runs deterministically
// from the catalog, so the site works on low data and for judges offline
// of any model provider.
import {
  CATALOG, money, parseRequest, addToBasket, basketTotal, planBasket,
  budgetVerdict, validateManifest, validateNetwork, peerManifestUrl,
  selectPeerNetwork, filterPrivateContext, createReceipt, findItem,
} from "./lib/core.mjs";

export const LIMITS = { maxSteps: 12, maxDepth: 4, timeoutMs: 15000 };

export async function loadSite(fetchFn = fetch) {
  const manifest = await (await fetchFn("./agent-manifest.json")).json();
  const manifestErrors = validateManifest(manifest);
  if (manifestErrors.length) throw new Error("manifest invalid: " + manifestErrors.join("; "));
  const entry = manifest.networks[0];
  const network = await (await fetchFn(entry.hocon)).json();
  const networkErrors = validateNetwork(network, entry.front_man);
  if (networkErrors.length) throw new Error("network invalid: " + networkErrors.join("; "));
  return { manifest, entry, network };
}

// Load a peer network only after consent, exact name match, no private
// context forwarded, peer inherits this site's router settings.
export async function loadPeer(reference, { fetchFn = fetch, privateContext = {} } = {}) {
  const { manifestPath, networkName, base } = peerManifestUrl(reference);
  const manifest = await (await fetchFn(manifestPath)).json();
  const errors = validateManifest(manifest);
  if (errors.length) throw new Error("peer manifest invalid: " + errors.join("; "));
  const entry = selectPeerNetwork(manifest, networkName);
  const definitionUrl = new URL(entry.hocon, new URL(base, location.href)).href;
  const network = await (await fetchFn(definitionUrl)).json();
  const netErrors = validateNetwork(network, entry.front_man);
  if (netErrors.length) throw new Error("peer network invalid: " + netErrors.join("; "));
  return {
    entry,
    network,
    forwardedContext: filterPrivateContext(privateContext, []),
  };
}

export function nutritionAnswer(network, text) {
  const item = findItem(text) || CATALOG.find((i) => text.toLowerCase().includes(i.name.split(" ")[0].toLowerCase()));
  if (!item) return "That food is not in my published notes, so I will not guess.";
  return `${item.name}: ${item.nutrition}`;
}

// One bounded run of the agent graph. `confirm` is the runtime-owned
// consent gate: it receives {kind, title, detail} and resolves true/false.
// Writes and peer contact never happen without it returning true.
export async function runNetwork({ text, basket, budget, confirm, fetchFn = fetch, privateContext = {} }) {
  const started = Date.now();
  const trace = [];
  const step = (agent, note) => {
    if (trace.length >= LIMITS.maxSteps) throw new Error("step budget exceeded");
    if (Date.now() - started > LIMITS.timeoutMs) throw new Error("run timed out");
    trace.push({ agent, note });
  };
  const parsed = parseRequest(text);
  const effectiveBudget = parsed.budget ?? budget ?? null;
  let nextBasket = basket.map((l) => ({ ...l }));
  const replies = [];
  let receipt = null;

  step("front_desk", `understood request${effectiveBudget ? `, budget ${money(effectiveBudget)}` : ""}`);

  if (parsed.wantsCheapest) {
    const plan = planBasket(effectiveBudget);
    step("basket_planner", `planned cheapest staple + protein + fresh: ${money(plan.total)}`);
    const detail = plan.lines.map((l) => `${l.qty} x ${CATALOG.find((i) => i.id === l.id).name}`).join(", ");
    const approved = await confirm({ kind: "write", title: "Add planned basket?", detail: `${detail}. Total ${money(plan.total)}.` });
    if (approved) {
      for (const line of plan.lines) nextBasket = addToBasket(nextBasket, line.id, line.qty);
      step("basket_planner", "visitor confirmed, basket updated");
      replies.push(`Planned basket added: ${detail}.`);
    } else {
      step("basket_planner", "visitor declined, basket unchanged");
      replies.push("No problem, basket left as it was.");
    }
  } else if (parsed.items.length) {
    const detail = parsed.items.map((l) => `${l.qty} x ${CATALOG.find((i) => i.id === l.id).name}`).join(", ");
    const addTotal = basketTotal(parsed.items);
    step("basket_planner", `priced request at ${money(addTotal)} from catalog`);
    const approved = await confirm({ kind: "write", title: "Add to basket?", detail: `${detail}. Adds ${money(addTotal)}.` });
    if (approved) {
      for (const line of parsed.items) nextBasket = addToBasket(nextBasket, line.id, line.qty);
      step("basket_planner", "visitor confirmed, basket updated");
      replies.push(`Added: ${detail}.`);
    } else {
      step("basket_planner", "visitor declined, basket unchanged");
      replies.push("No problem, nothing added.");
    }
  }

  const total = basketTotal(nextBasket);
  const verdict = budgetVerdict(total, effectiveBudget);
  step("budget_guard", verdict.message);
  if (nextBasket.length) replies.push(verdict.message);

  if (parsed.wantsNutrition) {
    const approved = await confirm({
      kind: "peer",
      title: "Contact nutrition peer?",
      detail: "MarketDay will load the nutrition network published at ./peer/ into this tab. No private context and no API key is sent to the peer.",
    });
    if (approved) {
      const peer = await loadPeer("./peer/nutrition", { fetchFn, privateContext });
      step("front_desk", `loaded peer network ${peer.entry.name} (front agent ${peer.entry.front_man}) after consent`);
      step(peer.entry.front_man, "answered from published food notes");
      replies.push(nutritionAnswer(peer.network, text));
      receipt = await createReceipt({
        site: "marketday",
        action: "peer-contact",
        detail: `loaded ./peer/nutrition with visitor consent; forwarded private fields: ${Object.keys(peer.forwardedContext).length}`,
        consent: true,
      });
      step("receipt_clerk", `issued consent receipt ${receipt.hash.slice(0, 12)}...`);
    } else {
      step("front_desk", "visitor declined peer contact, nothing fetched");
      replies.push("Peer not contacted. Your call stands.");
    }
  }

  if (parsed.wantsReceipt && !receipt) {
    receipt = await createReceipt({
      site: "marketday",
      action: "basket",
      detail: nextBasket.map((l) => `${l.qty} x ${l.id}`).join(", ") || "empty basket",
      consent: true,
    });
    step("receipt_clerk", `issued basket receipt ${receipt.hash.slice(0, 12)}...`);
    replies.push("Receipt issued below. Anyone can verify its hash.");
  }

  if (!replies.length) {
    replies.push(
      "Tell me what to add, for example: add two rice and one beans, budget 5000. Or ask for the cheapest basket, or a nutrition question."
    );
  }
  return { reply: replies.join(" "), basket: nextBasket, budget: effectiveBudget, trace, receipt };
}

// Optional BYOK: visitor-chosen OpenAI-compatible router. The key is used
// only in the Authorization header to that router, never in URLs, prompts
// to peers, receipts or storage beyond the tab session the visitor chose.
export async function askRouter({ baseUrl, model, apiKey, text, grounded }) {
  if (!apiKey) throw new Error("no key set: add one in BYOK settings or use local mode");
  const res = await fetch(baseUrl.replace(/\/$/, "") + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: "You explain a market basket result in two short, plain sentences. Use only the grounded facts given. Never invent prices." },
        { role: "user", content: `Visitor asked: ${text}\nGrounded result: ${grounded}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`router returned ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || grounded;
}
