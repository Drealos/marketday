// MarketDay core: pure logic shared by the browser runtime and the tests.
// Zero dependencies. No network, no secrets, no storage in this module.

export const CATALOG = [
  { id: "rice-1kg", name: "Rice 1kg", price: 1800, unit: "bag", tags: ["staple", "grain"], nutrition: "Energy staple. Pair with beans or vegetables for a fuller meal." },
  { id: "beans-1kg", name: "Beans 1kg", price: 1600, unit: "bag", tags: ["staple", "protein"], nutrition: "Plant protein and fibre. Soak before cooking to save fuel." },
  { id: "tomatoes", name: "Tomatoes (small basket)", price: 1200, unit: "basket", tags: ["fresh", "vegetable"], nutrition: "Vitamin C and lycopene. Use within a few days." },
  { id: "peppers", name: "Peppers (small basket)", price: 1000, unit: "basket", tags: ["fresh", "vegetable"], nutrition: "Vitamin C and heat. A little goes a long way." },
  { id: "onions", name: "Onions (net)", price: 900, unit: "net", tags: ["fresh", "vegetable"], nutrition: "Base flavour for stews. Store dry and ventilated." },
  { id: "eggs-crate", name: "Eggs (crate of 30)", price: 4500, unit: "crate", tags: ["protein"], nutrition: "Complete protein. Check each egg before you pay." },
  { id: "palm-oil-1l", name: "Palm oil 1L", price: 2200, unit: "bottle", tags: ["staple", "oil"], nutrition: "Rich and filling. Small amounts carry a whole pot." },
  { id: "garri-1kg", name: "Garri 1kg", price: 1100, unit: "bag", tags: ["staple"], nutrition: "Fast energy, keeps well without a fridge." },
  { id: "plantain", name: "Plantain (bunch)", price: 1500, unit: "bunch", tags: ["fresh", "fruit"], nutrition: "Potassium and slow energy. Ripens fast in heat." },
  { id: "leafy-greens", name: "Leafy greens (bundle)", price: 500, unit: "bundle", tags: ["fresh", "vegetable"], nutrition: "Iron and folate. Cook the same day you buy." },
];

export const money = (n) => "₦" + Number(n).toLocaleString("en-NG");

export function findItem(query) {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return null;
  return (
    CATALOG.find((i) => i.id === q) ||
    CATALOG.find((i) => i.name.toLowerCase().includes(q)) ||
    CATALOG.find((i) => q.split(/\s+/).some((w) => w.length > 2 && i.name.toLowerCase().includes(w))) ||
    null
  );
}

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1 };

// Parse a plain request like "add two rice and one beans, budget 5000".
export function parseRequest(text) {
  const t = String(text || "").toLowerCase();
  const budgetMatch = t.match(/budget\s*(?:of\s*)?[₦n]?\s*([\d,]+)/) || t.match(/under\s*[₦n]?\s*([\d,]+)/);
  const budget = budgetMatch ? Number(budgetMatch[1].replace(/,/g, "")) : null;
  const wantsNutrition = /nutrition|healthy|protein|vitamin|good for/.test(t);
  const wantsReceipt = /receipt|proof|record/.test(t);
  const wantsCheapest = /cheapest|cheap|save money|lowest/.test(t);
  const items = [];
  for (const item of CATALOG) {
    const key = item.name.toLowerCase().replace(/\(.*?\)/g, "").trim().split(/\s+/)[0];
    const re = new RegExp(`(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)?\\s*(?:x\\s*)?${key}\\b`);
    const m = t.match(re);
    if (m && (t.includes("add") || t.includes("buy") || t.includes("want") || t.includes("get") || m[1])) {
      const qty = m[1] ? (NUM_WORDS[m[1]] ?? Number(m[1])) : 1;
      if (qty > 0 && qty <= 50) items.push({ id: item.id, qty });
    }
  }
  return { items, budget, wantsNutrition, wantsReceipt, wantsCheapest };
}

export function basketTotal(basket) {
  return basket.reduce((sum, line) => {
    const item = CATALOG.find((i) => i.id === line.id);
    return sum + (item ? item.price * line.qty : 0);
  }, 0);
}

export function addToBasket(basket, id, qty = 1) {
  const item = CATALOG.find((i) => i.id === id);
  if (!item) throw new Error(`unknown item: ${id}`);
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) throw new Error("quantity must be 1-50");
  const next = basket.map((l) => ({ ...l }));
  const line = next.find((l) => l.id === id);
  if (line) line.qty += qty;
  else next.push({ id, qty });
  return next;
}

// Cheapest way to cover staple + protein + fresh within a budget.
export function planBasket(budget) {
  const pick = (tag) =>
    CATALOG.filter((i) => i.tags.includes(tag)).sort((a, b) => a.price - b.price)[0];
  const chosen = [pick("staple"), pick("protein"), pick("fresh")].filter(Boolean);
  const unique = [...new Map(chosen.map((i) => [i.id, i])).values()];
  const lines = unique.map((i) => ({ id: i.id, qty: 1 }));
  const total = basketTotal(lines);
  return { lines, total, withinBudget: budget == null ? null : total <= budget };
}

export function budgetVerdict(total, budget) {
  if (budget == null) return { ok: true, message: `Basket total is ${money(total)}. No budget set.` };
  if (total <= budget)
    return { ok: true, message: `${money(total)} is within your ${money(budget)} budget, ${money(budget - total)} left.` };
  return { ok: false, message: `${money(total)} is ${money(total - budget)} over your ${money(budget)} budget.` };
}

// --- Open Agentic Web conformance helpers (MVP Profile 0.3 shape) ---

export function validateNetwork(network, frontMan) {
  const errors = [];
  if (!network || typeof network !== "object") return ["network is not an object"];
  if (!network.metadata?.description) errors.push("metadata.description missing");
  if (!Array.isArray(network.tools) || network.tools.length < 2)
    errors.push("network needs at least two agents in tools[]");
  const names = new Set();
  for (const agent of network.tools || []) {
    if (!agent.name) errors.push("agent without a name");
    else if (names.has(agent.name)) errors.push(`duplicate agent: ${agent.name}`);
    else names.add(agent.name);
    if (!agent.function?.description) errors.push(`agent ${agent.name} has no function.description`);
    if (!agent.instructions) errors.push(`agent ${agent.name} has no instructions`);
  }
  if (!frontMan || !names.has(frontMan)) errors.push(`front agent not found: ${frontMan}`);
  for (const agent of network.tools || []) {
    for (const ref of agent.tools || []) {
      if (typeof ref === "string" && !ref.startsWith("http") && !names.has(ref) && !ref.startsWith("website_"))
        errors.push(`agent ${agent.name} references unknown agent/tool: ${ref}`);
    }
  }
  // Cycle check over internal agent references.
  const graph = new Map();
  for (const a of network.tools || []) {
    const refs = (a.tools || []).filter((r) => typeof r === "string" && names.has(r));
    graph.set(a.name, [...(graph.get(a.name) || []), ...refs]);
  }
  const visiting = new Set();
  const done = new Set();
  const walk = (node) => {
    if (done.has(node)) return false;
    if (visiting.has(node)) return true;
    visiting.add(node);
    for (const next of graph.get(node) || []) if (walk(next)) return true;
    visiting.delete(node);
    done.add(node);
    return false;
  };
  for (const name of names) if (walk(name)) errors.push("agent graph contains a cycle");
  return errors;
}

export function validateManifest(manifest) {
  const errors = [];
  if (!manifest?.brand) errors.push("brand missing");
  if (!Array.isArray(manifest?.networks) || manifest.networks.length === 0)
    errors.push("networks[] missing");
  for (const n of manifest?.networks || []) {
    if (!n.name) errors.push("network entry without name");
    if (!n.front_man) errors.push(`network ${n.name} without front_man`);
    if (!n.hocon) errors.push(`network ${n.name} without hocon definition path`);
  }
  if (!manifest?.peer_policy?.mode) errors.push("peer_policy.mode missing");
  return errors;
}

// Resolve a peer reference like ./peer/nutrition to its manifest location.
export function peerManifestUrl(reference) {
  const clean = String(reference).replace(/\/$/, "");
  const base = clean.slice(0, clean.lastIndexOf("/") + 1);
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  return { manifestPath: base + "agent-manifest.json", networkName: name, base };
}

// Exact-name selection: never fall back to a different network.
export function selectPeerNetwork(manifest, wantedName) {
  const entry = (manifest?.networks || []).find((n) => n.name === wantedName);
  if (!entry) throw new Error(`peer manifest has no network named ${wantedName}`);
  return entry;
}

// Private context (sly_data) is deny-by-default across site boundaries.
export function filterPrivateContext(context, allowedFields = []) {
  const out = {};
  for (const field of allowedFields) {
    if (context && field in context) out[field] = context[field];
  }
  return out;
}

// --- Consent receipts: a small reusable building block for other sites ---

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createReceipt({ site, action, detail, consent }) {
  const body = {
    version: 1,
    site,
    action,
    detail,
    consent: consent === true,
    issuedAt: new Date().toISOString(),
  };
  const hash = await sha256Hex(JSON.stringify(body));
  return { ...body, hash };
}

export async function verifyReceipt(receipt) {
  if (!receipt?.hash) return false;
  const { hash, ...body } = receipt;
  return (await sha256Hex(JSON.stringify(body))) === hash;
}
