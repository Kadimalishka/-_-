import { api } from "./api.js?v=1";

const CART_KEY = "kaktus-cart";

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

export function rub(value) {
  if (!Number.isInteger(value)) return "[…]";
  return `${new Intl.NumberFormat("ru-RU").format(value)}\u00a0₽`;
}

export function readCart() {
  try {
    const data = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    if (!Array.isArray(data)) return [];
    return data
      .filter((row) => row && typeof row.product_id === "string" && Number.isInteger(row.quantity) && row.quantity > 0 && row.quantity <= 20)
      .map((row) => ({ product_id: row.product_id, quantity: row.quantity }));
  } catch (error) {
    return [];
  }
}

export function writeCart(items) {
  localStorage.setItem(CART_KEY, JSON.stringify(items.map((row) => ({
    product_id: row.product_id,
    quantity: row.quantity,
  }))));
  renderCartCount();
}

export function addToCart(productId, quantity = 1) {
  const items = readCart();
  const row = items.find((item) => item.product_id === productId);
  if (row) row.quantity = Math.min(20, row.quantity + quantity);
  else items.push({ product_id: productId, quantity: Math.min(20, quantity) });
  writeCart(items);
}

export function renderCartCount() {
  const count = readCart().reduce((sum, item) => sum + item.quantity, 0);
  document.querySelectorAll("[data-cart-count]").forEach((node) => {
    node.textContent = String(count);
  });
}

export function icon(name) {
  const paths = {
    flower: '<circle cx="12" cy="12" r="2.2"/><path d="M12 9.5c-2-3-6-2.2-6 .6 0 2 2 2.6 6 1.6 4 1 6 .4 6-1.6 0-2.8-4-3.6-6-.6Z"/><path d="M12 14.5c2 3 6 2.2 6-.6 0-2-2-2.6-6-1.6-4-1-6-.4-6 1.6 0 2.8 4 3.6 6 .6Z"/>',
    truck: '<path d="M3 7h11v8H3z"/><path d="M14 10h4l3 3v2h-7"/><circle cx="7" cy="17" r="1.6"/><circle cx="17" cy="17" r="1.6"/>',
    gift: '<rect x="4" y="10" width="16" height="9" rx="1.5"/><path d="M3 7h18v3H3z"/><path d="M12 7v12"/><path d="M12 7c-2 0-4-3-2.2-4.2C11.2 2 12 5 12 7c0-2 .8-5 2.2-4.2C16 4 14 7 12 7Z"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v5l3 2"/>',
    phone: '<path d="M8 4h3l1.5 3-2 1.2a11 11 0 0 0 5.3 5.3L17 12l3 1.5v3c0 .8-.7 1.6-1.6 1.4C10.8 17 7 13.2 6.1 5.6 5.9 4.7 6.7 4 7.5 4H8Z"/>',
    telegram: '<path d="M4 12 20 5l-3 14-5-4-3 3v-4l8-7"/>',
    whatsapp: '<path d="M6 18l1-3a7 7 0 1 1 2.6 2.4L6 18Z"/><path d="M9 10c.2 2 2 3.6 4 4"/>',
    max: '<path d="M5 16V8l7 5 7-5v8"/>',
    viber: '<path d="M8 18c4 0 8-3 8-8V7H9C7 7 6 9 6 11c0 2 .4 3.2 2 7Z"/>',
    cart: '<path d="M5 6h15l-1.6 8H8L6 6Z"/><path d="M6 6 5 3H2"/><circle cx="9" cy="18" r="1.4"/><circle cx="17" cy="18" r="1.4"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5 20 20"/>',
  };
  const body = paths[name] || paths.flower;
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

export async function loadShopData() {
  const [catalog, delivery, branches, site] = await Promise.all([
    api("/api/catalog"),
    api("/api/delivery"),
    api("/api/branches"),
    api("/api/site"),
  ]);
  return { catalog, delivery, branches, site };
}

function bootCart() {
  renderCartCount();
  document.querySelectorAll("[data-open-cart]").forEach((node) => {
    node.addEventListener("click", (event) => {
      const dialog = document.getElementById("cart");
      if (!dialog || typeof dialog.showModal !== "function") return;
      event.preventDefault();
      document.dispatchEvent(new CustomEvent("kaktus:cart"));
      if (!dialog.open) dialog.showModal();
    });
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootCart);
else bootCart();
window.addEventListener("storage", renderCartCount);
