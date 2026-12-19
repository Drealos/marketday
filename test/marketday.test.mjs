import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseRequest, addToBasket, basketTotal, planBasket, budgetVerdict,
  validateManifest, validateNetwork, peerManifestUrl, selectPeerNetwork,
  filterPrivateContext, createReceipt, verifyReceipt,
} from "../lib/core.mjs";
import { runNetwork } from "../runtime.js";

const readJson = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));

test("published manifest and network conform to MVP profile shape", async () => {
  const manifest = await readJson("../agent-manifest.json");
  assert.deepEqual(validateManifest(manifest), []);
  const entry = manifest.networks[0];
  assert.equal(entry.name, "marketday");
  assert.equal(entry.front_man, "front_desk");
  const network = await readJson("../" + entry.hocon.replace("./", ""));
  assert.deepEqual(validateNetwork(network, entry.front_man), []);
  assert.ok(network.tools.length >= 2);
});

test("peer manifest and network conform, exact-name selection only", async () => {
  const manifest = await readJson("../peer/agent-manifest.json");
  assert.deepEqual(validateManifest(manifest), []);
  const entry = selectPeerNetwork(manifest, "nutrition");
  const network = await readJson("../peer/nutrition.network.json");
  assert.deepEqual(validateNetwork(network, entry.front_man), []);
  assert.throws(() => selectPeerNetwork(manifest, "marketday"), /no network named/);
});

test("validator rejects duplicates, missing front agent and cycles", () => {
  const bad = {
    metadata: { description: "x" },
    tools: [
      { name: "a", function: { description: "a" }, instructions: "i", tools: ["b"] },
      { name: "b", function: { description: "b" }, instructions: "i", tools: ["a"] },
      { name: "a", function: { description: "dup" }, instructions: "i", tools: [] },
    ],
  };
  const errors = validateNetwork(bad, "missing_front");
  assert.ok(errors.some((e) => e.includes("duplicate")));
  assert.ok(errors.some((e) => e.includes("front agent")));
  assert.ok(errors.some((e) => e.includes("cycle")));
});

test("request parsing reads items, quantities and budget", () => {
  const parsed = parseRequest("add two rice and one beans, budget 5000");
  assert.equal(parsed.budget, 5000);
  assert.deepEqual(parsed.items.sort((a, b) => a.id.localeCompare(b.id)), [
    { id: "beans-1kg", qty: 1 },
    { id: "rice-1kg", qty: 2 },
  ]);
});

test("basket maths and budget guard are exact", () => {
  let basket = addToBasket([], "rice-1kg", 2);
  basket = addToBasket(basket, "beans-1kg", 1);
  assert.equal(basketTotal(basket), 5200);
  assert.equal(budgetVerdict(5200, 5000).ok, false);
  assert.match(budgetVerdict(5200, 5000).message, /200 over/);
  assert.equal(budgetVerdict(4500, 5000).ok, true);
  assert.throws(() => addToBasket([], "nope", 1), /unknown item/);
});

test("cheapest plan covers staple, protein and fresh within budget", () => {
  const plan = planBasket(4000);
  assert.equal(plan.lines.length, 3);
  assert.ok(plan.total <= 4000, `total ${plan.total}`);
  assert.equal(plan.withinBudget, true);
});

test("peer reference resolves to manifest plus exact network name", () => {
  const { manifestPath, networkName } = peerManifestUrl("./peer/nutrition");
  assert.equal(manifestPath, "./peer/agent-manifest.json");
  assert.equal(networkName, "nutrition");
});

test("private context is deny-by-default across the peer boundary", () => {
  const ctx = { apiKey: "secret", budget: 5000, name: "Sam" };
  assert.deepEqual(filterPrivateContext(ctx, []), {});
  assert.deepEqual(filterPrivateContext(ctx, ["budget"]), { budget: 5000 });
});

test("consent receipts verify and detect tampering", async () => {
  const receipt = await createReceipt({ site: "marketday", action: "basket", detail: "2 x rice-1kg", consent: true });
  assert.equal(await verifyReceipt(receipt), true);
  assert.equal(await verifyReceipt({ ...receipt, detail: "99 x eggs-crate" }), false);
});

test("run: write happens only after visitor confirmation", async () => {
  const declined = await runNetwork({
    text: "add two rice, budget 5000", basket: [], budget: null,
    confirm: async () => false,
  });
  assert.equal(declined.basket.length, 0);
  const approved = await runNetwork({
    text: "add two rice, budget 5000", basket: [], budget: null,
    confirm: async () => true,
  });
  assert.equal(basketTotal(approved.basket), 3600);
  assert.match(approved.reply, /within your/);
  assert.ok(approved.trace.some((t) => t.agent === "budget_guard"));
});

test("run: peer contact is consent-gated and issues a receipt", async () => {
  let fetches = 0;
  const fetchFn = async (url) => {
    fetches++;
    const path = String(url).includes("agent-manifest")
      ? "../peer/agent-manifest.json"
      : "../peer/nutrition.network.json";
    return { json: async () => readJson(path) };
  };
  globalThis.location = { href: "http://localhost/" };
  const declined = await runNetwork({
    text: "is beans good for protein? ask the nutrition peer",
    basket: [], budget: null, confirm: async () => false, fetchFn,
    privateContext: { apiKey: "must-not-cross" },
  });
  assert.equal(fetches, 0);
  assert.match(declined.reply, /Peer not contacted/);

  const approved = await runNetwork({
    text: "is beans good for protein? ask the nutrition peer",
    basket: [], budget: null, confirm: async () => true, fetchFn,
    privateContext: { apiKey: "must-not-cross" },
  });
  assert.ok(fetches >= 2);
  assert.match(approved.reply, /Beans 1kg/);
  assert.ok(approved.receipt);
  assert.equal(await verifyReceipt(approved.receipt), true);
  assert.ok(!JSON.stringify(approved.receipt).includes("must-not-cross"));
});
