import { CATALOG, money, basketTotal, verifyReceipt } from "./lib/core.mjs";
import { loadSite, runNetwork, askRouter } from "./runtime.js";

const $ = (id) => document.getElementById(id);
let basket = [];
let lastReceipt = null;

function say(who, text, cls) {
  const div = document.createElement("div");
  div.className = "msg " + cls;
  const label = document.createElement("span");
  label.className = "who";
  label.textContent = who;
  div.append(label, document.createTextNode(text));
  $("chat").append(div);
  div.scrollIntoView({ block: "nearest" });
}

function renderBasket() {
  const list = $("basket");
  list.innerHTML = "";
  if (!basket.length) {
    list.innerHTML = '<li class="muted">Empty. Ask the agents to add something.</li>';
  }
  for (const line of basket) {
    const item = CATALOG.find((i) => i.id === line.id);
    const li = document.createElement("li");
    li.textContent = `${line.qty} x ${item.name} — ${money(item.price * line.qty)}`;
    list.append(li);
  }
  $("basket-total").textContent = money(basketTotal(basket));
}

function renderTrace(trace) {
  const ol = $("trace");
  ol.innerHTML = "";
  for (const t of trace) {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = t.agent;
    li.append(b, document.createTextNode(" — " + t.note));
    ol.append(li);
  }
}

// Runtime-owned consent gate: the model/agents propose, the visitor decides.
function confirm({ title, detail }) {
  return new Promise((resolve) => {
    const dialog = $("consent");
    $("consent-title").textContent = title;
    $("consent-detail").textContent = detail;
    const done = (value) => {
      dialog.close();
      $("consent-yes").onclick = null;
      $("consent-no").onclick = null;
      resolve(value);
    };
    $("consent-yes").onclick = () => done(true);
    $("consent-no").onclick = () => done(false);
    dialog.showModal();
  });
}

async function ask(text) {
  if (!text.trim()) return;
  say("You", text, "you");
  const budget = Number($("budget").value) || null;
  try {
    const result = await runNetwork({ text, basket, budget, confirm });
    basket = result.basket;
    if (result.budget) $("budget").value = result.budget;
    renderBasket();
    renderTrace(result.trace);
    let reply = result.reply;
    const key = sessionStorage.getItem("marketday-byok-key");
    if (key) {
      try {
        reply = await askRouter({
          baseUrl: $("byok-url").value,
          model: $("byok-model").value,
          apiKey: key,
          text,
          grounded: result.reply,
        });
      } catch (err) {
        reply = result.reply + ` (Router polish failed: ${err.message}. Local answer shown.)`;
      }
    }
    say("MarketDay agents", reply, "agents");
    if (result.receipt) {
      lastReceipt = result.receipt;
      $("receipt").textContent = JSON.stringify(result.receipt, null, 2);
      $("receipt-box").hidden = false;
      $("verify-result").textContent = "";
    }
  } catch (err) {
    say("MarketDay agents", "That run stopped safely: " + err.message, "agents");
  }
}

$("ask-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("ask").value;
  $("ask").value = "";
  ask(text);
});
document.querySelectorAll("[data-ask]").forEach((btn) =>
  btn.addEventListener("click", () => ask(btn.dataset.ask))
);
$("verify-receipt").addEventListener("click", async () => {
  $("verify-result").textContent = (await verifyReceipt(lastReceipt))
    ? "Hash verified. Receipt is untampered."
    : "Hash does not match.";
});
$("byok-save").addEventListener("click", () => {
  const key = $("byok-key").value.trim();
  if (!key) return;
  sessionStorage.setItem("marketday-byok-key", key);
  $("byok-key").value = "";
  $("byok-note").textContent = "Key held for this tab session only. It goes only to your chosen router.";
});
$("byok-clear").addEventListener("click", () => {
  sessionStorage.removeItem("marketday-byok-key");
  $("byok-note").textContent = "Key deleted. Local deterministic mode is on.";
});

for (const item of CATALOG) {
  const li = document.createElement("li");
  li.textContent = `${item.name} — ${money(item.price)} / ${item.unit}`;
  $("catalog").append(li);
}
renderBasket();
say("MarketDay agents", "Welcome. Try: add two rice and one beans, budget 5000.", "agents");

loadSite()
  .then(({ manifest, entry, network }) => {
    $("site-status").textContent =
      `Published network "${entry.name}" loaded and validated in your browser: ` +
      `${network.tools.length} agents, front agent ${entry.front_man}, peer policy ${manifest.peer_policy.mode}.`;
  })
  .catch((err) => {
    $("site-status").textContent = "Network failed validation: " + err.message;
  });
