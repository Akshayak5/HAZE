/* HAZE chatbot — lightweight, rule-based FAQ + product-search assistant.
   No external AI API required; matches keywords and queries our own
   product endpoint for "do you have X" style questions. */

const CHAT_FAQ = [
  {
    keywords: ["shipping", "delivery", "deliver"],
    answer: "We ship pan-India in 3–5 business days. Free shipping on orders over ₹999.",
  },
  {
    keywords: ["return", "refund", "exchange"],
    answer: "Unused products in original packaging can be returned within 7 days of delivery for a full refund.",
  },
  {
    keywords: ["payment", "pay", "cod", "upi", "card"],
    answer: "We accept Cash on Delivery and UPI at checkout — choosing UPI shows a QR code you can scan with any UPI app to pay.",
  },
  {
    keywords: ["order status", "track", "tracking"],
    answer: "You can check your order status on the Cart page's order history, or ask an admin to look it up by your email.",
  },
  {
    keywords: ["category", "categories"],
    answer: "We currently stock Lipstick, Foundation, Skincare, Eyes, Fragrance, and Cosmetics — use the category chips on the homepage to browse.",
  },
  {
    keywords: ["contact", "support", "help", "human"],
    answer: "For anything I can't answer, reach our support team at support@haze.example — happy to help with anything else in the meantime!",
  },
];

const CHAT_SUGGESTIONS = ["Shipping info", "Return policy", "Payment options", "Find a lipstick"];

function chatFindFaq(text) {
  const lower = text.toLowerCase();
  return CHAT_FAQ.find((f) => f.keywords.some((k) => lower.includes(k)));
}

async function chatMaybeSearchProducts(text) {
  const lower = text.toLowerCase();
  const triggers = ["do you have", "looking for", "find", "search", "show me"];
  if (!triggers.some((t) => lower.includes(t)) && !lower.includes("lipstick") && !lower.includes("foundation") && !lower.includes("serum") && !lower.includes("perfume") && !lower.includes("eyeliner") && !lower.includes("toner")) {
    return null;
  }
  const term = lower
    .replace(/do you have|looking for|find|search|show me/g, "")
    .trim();
  if (!term) return null;
  try {
    const products = await Api.getProducts({ search: term });
    if (!products.length) return `I couldn't find anything matching "${term}" — try browsing by category instead.`;
    const list = products
      .slice(0, 3)
      .map((p) => `${p.Name} (${p.Brand}) — ${formatPrice(p.Price)}`)
      .join("\n");
    return `Here's what I found for "${term}":\n${list}`;
  } catch {
    return null;
  }
}

function chatAppendMessage(container, text, sender) {
  const el = document.createElement("div");
  el.className = `chat-msg ${sender}`;
  el.textContent = text;
  container.appendChild(el);
  container.scrollTop = container.scrollHeight;
}

async function chatRespond(container, text) {
  const searchAnswer = await chatMaybeSearchProducts(text);
  if (searchAnswer) {
    chatAppendMessage(container, searchAnswer, "bot");
    return;
  }
  const faq = chatFindFaq(text);
  chatAppendMessage(
    container,
    faq ? faq.answer : "I'm not sure about that one — try asking about shipping, returns, payments, or a specific product.",
    "bot"
  );
}

function initChatbot() {
  const toggle = document.createElement("button");
  toggle.className = "chat-toggle";
  toggle.setAttribute("aria-label", "Open chat");
  toggle.textContent = "💬";

  const panel = document.createElement("div");
  panel.className = "chat-panel";
  panel.innerHTML = `
    <div class="chat-header">HAZE Assistant</div>
    <div class="chat-messages" id="chat-messages"></div>
    <div class="chat-suggestions" id="chat-suggestions"></div>
    <div class="chat-input-row">
      <input type="text" id="chat-input" placeholder="Ask about shipping, returns, products…">
      <button id="chat-send">Send</button>
    </div>
  `;

  document.body.appendChild(toggle);
  document.body.appendChild(panel);

  const messages = panel.querySelector("#chat-messages");
  const suggestionsRow = panel.querySelector("#chat-suggestions");
  const input = panel.querySelector("#chat-input");

  CHAT_SUGGESTIONS.forEach((s) => {
    const btn = document.createElement("button");
    btn.textContent = s;
    btn.addEventListener("click", () => {
      chatAppendMessage(messages, s, "user");
      chatRespond(messages, s);
    });
    suggestionsRow.appendChild(btn);
  });

  let opened = false;
  toggle.addEventListener("click", () => {
    opened = !opened;
    panel.classList.toggle("open", opened);
    if (opened && !messages.hasChildNodes()) {
      chatAppendMessage(messages, "Hi! I'm the HAZE assistant. Ask me about shipping, returns, payments, or find a product.", "bot");
    }
  });

  function send() {
    const text = input.value.trim();
    if (!text) return;
    chatAppendMessage(messages, text, "user");
    input.value = "";
    chatRespond(messages, text);
  }
  panel.querySelector("#chat-send").addEventListener("click", send);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") send();
  });
}

document.addEventListener("DOMContentLoaded", initChatbot);
