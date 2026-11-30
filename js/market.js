import { api, availabilityLine, cartFacts, checkWhen, ekbParts, validateOrder } from "./api.js?v=1";
import { addToCart, esc, icon, loadShopData, readCart, rub, writeCart } from "./app.js?v=1";

let catalog = null;
let delivery = null;
let selectedDate = "";
let selectedSlot = "";
let view = null;

function fieldError(id, message) {
  const node = document.getElementById(id);
  if (!node) return;
  node.hidden = !message;
  node.textContent = message || "";
}

function clearErrors() {
  document.querySelectorAll(".field-error").forEach((node) => {
    node.hidden = true;
    node.textContent = "";
  });
}

function priceHtml(product) {
  const prefix = product.price_prefix ? `${esc(product.price_prefix)} ` : "";
  if (product.discount_active) {
    return `<span class="price">${prefix}${rub(product.sale_price)}</span> <s class="price-old">${rub(product.price)}</s>`;
  }
  return `<span class="price">${prefix}${rub(product.price)}</span>`;
}

function badgesHtml(product) {
  const badges = [];
  if (product.is_new) badges.push('<span class="badge badge-new">Новинка</span>');
  if (product.discount_active) badges.push(`<span class="badge">${esc(product.discount_label)}</span>`);
  if (product.showcase) badges.push('<span class="badge">Готов сейчас</span>');
  if (product.no_delivery) badges.push('<span class="badge">Только самовывоз</span>');
  return badges.length ? `<span class="badges">${badges.join("")}</span>` : "";
}

function unit(product) {
  return product.discount_active ? product.sale_price : product.price;
}

function visibleProducts() {
  return catalog.products.filter((product) => !product.hidden);
}

function currentFilters() {
  const form = document.getElementById("filters");
  if (!form) return null;
  const data = new FormData(form);
  return {
    categories: data.getAll("category"),
    flowers: data.getAll("flower"),
    sizes: data.getAll("size"),
    availability: data.getAll("availability"),
    min: data.get("min"),
    max: data.get("max"),
    q: String(data.get("q") || "").trim().toLowerCase(),
    sort: String(data.get("sort") || "featured"),
    offers: data.get("offers") === "1",
  };
}

function passes(product, filters) {
  if (!filters) return true;
  if (filters.offers && !product.featured) return false;
  if (filters.categories.length && !filters.categories.includes(product.category)) return false;
  if (filters.flowers.length && !filters.flowers.some((flower) => (product.flower_types || []).includes(flower))) return false;
  if (filters.sizes.length && !filters.sizes.includes(product.size)) return false;
  const value = unit(product);
  if (filters.min !== "" && filters.min != null && value < Number(filters.min)) return false;
  if (filters.max !== "" && filters.max != null && value > Number(filters.max)) return false;
  if (filters.q) {
    const hay = `${product.title} ${(product.flower_types || []).join(" ")}`.toLowerCase();
    if (!hay.includes(filters.q)) return false;
  }
  if (filters.availability.length) {
    const ok = filters.availability.some((key) => {
      if (key === "delivery") return !product.no_delivery;
      return (product.pickup_branches || []).length === 0 || product.pickup_branches.includes(key);
    });
    if (!ok) return false;
  }
  return true;
}

function sortProducts(list, sort) {
  const copy = [...list];
  copy.sort((a, b) => {
    if (sort === "price-asc") return unit(a) - unit(b);
    if (sort === "price-desc") return unit(b) - unit(a);
    if (sort === "new") return String(b.created_at).localeCompare(String(a.created_at));
    if (sort === "featured") {
      return Number(b.featured) - Number(a.featured) || String(b.created_at).localeCompare(String(a.created_at));
    }
    return 0;
  });
  return copy;
}

function renderGrid() {
  const grid = document.getElementById("catalog-grid");
  if (!grid || !catalog) return;
  const filters = currentFilters();
  const list = sortProducts(visibleProducts().filter((product) => passes(product, filters)), filters ? filters.sort : "featured");
  const count = document.getElementById("catalog-count");
  if (count) count.textContent = String(list.length);
  if (!list.length) {
    grid.innerHTML = '<p class="sample-note">Ничего не нашлось. Сбросьте фильтры или измените запрос.</p>';
    return;
  }
  grid.innerHTML = list.map((product) => `
    <article class="product-card">
      <a class="product-card" href="product.html?slug=${esc(product.slug)}" data-detail="${esc(product.id)}">
        <span class="product-card__media"><img src="${esc(product.image_url)}" alt="${esc(product.image_alt)}" width="800" height="1000"></span>
        ${badgesHtml(product)}
        <span class="product-card__title">${esc(product.title)}</span>
        <span>${priceHtml(product)}</span>
      </a>
    </article>`).join("");
  grid.querySelectorAll("[data-detail]").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      openDetail(link.getAttribute("data-detail"));
    });
  });
}

function openDetail(id) {
  const product = catalog.products.find((item) => item.id === id);
  const dialog = document.getElementById("detail");
  if (!product || !dialog) return;
  document.getElementById("detail-title").textContent = product.title;
  const image = document.getElementById("detail-image");
  image.src = product.image_url;
  image.alt = product.image_alt;
  document.getElementById("detail-price").innerHTML = priceHtml(product);
  document.getElementById("detail-desc").textContent = product.description;
  document.getElementById("detail-composition").textContent = (product.flower_types || []).length
    ? `Состав: ${(product.flower_types || []).join(", ")}`
    : "Состав: […]";
  document.getElementById("detail-stock").textContent = availabilityLine(product, delivery);
  document.getElementById("detail-link").href = `product.html?slug=${encodeURIComponent(product.slug)}`;
  const add = document.getElementById("detail-add");
  add.onclick = () => {
    addToCart(product.id, 1);
    add.textContent = "В корзине";
  };
  add.textContent = "В корзину";
  if (!dialog.open) dialog.showModal();
}

function method() {
  const picked = document.querySelector('input[name="delivery_method"]:checked');
  return picked ? picked.value : "delivery";
}

function facts() {
  return cartFacts(readCart(), catalog.products, delivery.pickup);
}

function syncFulfillment() {
  const info = facts();
  const deliveryRadio = document.getElementById("dm-delivery");
  const surpriseRadio = document.getElementById("dm-surprise");
  const pickupRadio = document.getElementById("dm-pickup");
  const note = document.getElementById("fulfillment-note");
  if (!deliveryRadio) return;
  deliveryRadio.disabled = info.pickupOnly;
  surpriseRadio.disabled = info.pickupOnly;
  if (info.pickupOnly && method() !== "pickup") pickupRadio.checked = true;
  const messages = [];
  if (info.pickupOnly) messages.push("В корзине есть товар только для самовывоза. Доставка и сюрприз недоступны.");
  if (readCart().length && !info.anyStudio) messages.push("Товары из корзины есть в разных студиях… выберите доставку или оформите отдельными заказами.");
  note.hidden = messages.length === 0;
  note.textContent = messages.join(" ");
  document.getElementById("block-delivery").hidden = method() !== "delivery";
  document.getElementById("block-surprise").hidden = method() !== "surprise";
  document.getElementById("block-pickup").hidden = method() !== "pickup";
  const self = document.getElementById("recipient-self");
  document.getElementById("recipient-phone-wrap").hidden = method() !== "surprise" && (method() !== "delivery" || self.checked);
  document.querySelectorAll("[data-studio]").forEach((input) => {
    const studio = info.studios.find((item) => item.id === input.value);
    input.disabled = !studio || !studio.ok;
    const mark = document.getElementById(`studio-note-${input.value}`);
    if (mark) mark.hidden = !input.disabled;
  });
  renderSlots();
  renderTotals();
}

function renderCart() {
  const box = document.getElementById("cart-items");
  if (!box || !catalog) return;
  const items = readCart();
  if (!items.length) {
    box.innerHTML = "<p>Корзина пуста.</p>";
  } else {
    box.innerHTML = items.map((item) => {
      const product = catalog.products.find((row) => row.id === item.product_id);
      if (!product || product.hidden) {
        return `<div class="cart-line"><p>Товар недоступен</p><button type="button" data-remove="${esc(item.product_id)}">Удалить</button></div>`;
      }
      return `<div class="cart-line">
        <img src="${esc(product.image_url)}" alt="${esc(product.image_alt)}" width="72" height="90">
        <div>
          <strong>${esc(product.title)}</strong>
          <div>${priceHtml(product)}</div>
          <div class="qty">
            <button type="button" data-dec="${esc(product.id)}" aria-label="Меньше">−</button>
            <span>${item.quantity}</span>
            <button type="button" data-inc="${esc(product.id)}" aria-label="Больше">+</button>
          </div>
        </div>
        <button type="button" class="icon-btn" data-remove="${esc(product.id)}" aria-label="Удалить">${icon("close")}</button>
      </div>`;
    }).join("");
  }
  box.querySelectorAll("[data-inc],[data-dec],[data-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      const itemsNow = readCart();
      const id = button.getAttribute("data-inc") || button.getAttribute("data-dec") || button.getAttribute("data-remove");
      const row = itemsNow.find((item) => item.product_id === id);
      if (!row) return;
      if (button.hasAttribute("data-remove")) {
        writeCart(itemsNow.filter((item) => item.product_id !== id));
      } else if (button.hasAttribute("data-inc")) {
        row.quantity = Math.min(20, row.quantity + 1);
        writeCart(itemsNow);
      } else {
        row.quantity -= 1;
        writeCart(row.quantity > 0 ? itemsNow : itemsNow.filter((item) => item.product_id !== id));
      }
      renderCart();
    });
  });
  syncFulfillment();
}

function goodsTotal() {
  return readCart().reduce((sum, item) => {
    const product = catalog.products.find((row) => row.id === item.product_id && !row.hidden);
    return product ? sum + unit(product) * item.quantity : sum;
  }, 0);
}

function renderTotals() {
  const node = document.getElementById("order-total");
  if (!node) return;
  const goods = goodsTotal();
  const how = method();
  let fee = "[…]";
  if (how === "pickup") fee = rub(0);
  node.innerHTML = `Товары: ${rub(goods)}. Доставка: ${fee}. ${how === "pickup" ? `К оплате в тестовом режиме: ${rub(goods)}.` : "Итог с доставкой: […] — цена района не подтверждена."}`;
}

function monthLabel(year, month) {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
}

function renderCalendar() {
  const root = document.getElementById("when-calendar");
  if (!root) return;
  const today = ekbParts().iso;
  const last = window.__kaktusLast;
  if (!view) {
    const parts = ekbParts();
    view = { year: parts.year, month: parts.month };
  }
  const firstIso = `${view.year}-${String(view.month).padStart(2, "0")}-01`;
  const firstWeek = (new Date(Date.UTC(view.year, view.month - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(view.year, view.month, 0)).getUTCDate();
  const cells = Array.from({ length: firstWeek }, () => "<span></span>");
  for (let day = 1; day <= days; day += 1) {
    const iso = `${view.year}-${String(view.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const inRange = iso >= today && iso <= last;
    cells.push(`<button type="button" data-date="${iso}" ${inRange ? "" : "disabled"} aria-pressed="${iso === selectedDate}">${day}</button>`);
  }
  root.innerHTML = `<div class="cal-nav"><button type="button" id="cal-prev" aria-label="Предыдущий месяц">←</button><strong>${esc(monthLabel(view.year, view.month))}</strong><button type="button" id="cal-next" aria-label="Следующий месяц">→</button></div><div class="calendar" role="grid"><span class="weekday">Пн</span><span class="weekday">Вт</span><span class="weekday">Ср</span><span class="weekday">Чт</span><span class="weekday">Пт</span><span class="weekday">Сб</span><span class="weekday">Вс</span>${cells.join("")}</div>`;
  root.querySelectorAll("[data-date]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedDate = button.getAttribute("data-date");
      selectedSlot = "";
      renderCalendar();
      renderSlots();
    });
  });
  document.getElementById("cal-prev").onclick = () => {
    view.month -= 1;
    if (view.month < 1) { view.month = 12; view.year -= 1; }
    renderCalendar();
  };
  document.getElementById("cal-next").onclick = () => {
    view.month += 1;
    if (view.month > 12) { view.month = 1; view.year += 1; }
    renderCalendar();
  };
}

function renderSlots() {
  const root = document.getElementById("when-slots");
  if (!root || !delivery) return;
  const list = method() === "pickup" ? delivery.pickup_slots : delivery.slots;
  root.innerHTML = list.map((slot) => {
    const state = selectedDate ? checkWhen(selectedDate, slot.label, method(), delivery) : { ok: false };
    const disabled = !selectedDate || !state.ok;
    return `<button type="button" data-slot="${esc(slot.label)}" ${disabled ? "disabled" : ""} aria-pressed="${slot.label === selectedSlot}">${esc(slot.label)}</button>`;
  }).join("");
  root.querySelectorAll("[data-slot]").forEach((button) => {
    button.addEventListener("click", () => {
      selectedSlot = button.getAttribute("data-slot");
      renderSlots();
    });
  });
}

function collect() {
  const how = method();
  const self = document.getElementById("recipient-self").checked;
  return {
    name: document.getElementById("order-name").value,
    phone: document.getElementById("order-phone").value,
    email: document.getElementById("order-email").value,
    address: how === "delivery" ? document.getElementById("delivery-address").value : "",
    address_note: how === "surprise" ? document.getElementById("surprise-note").value : "",
    delivery_method: how,
    delivery_zone: how === "surprise" ? document.getElementById("surprise-zone").value : (how === "delivery" ? document.getElementById("delivery-zone").value : null),
    pickup_branch: how === "pickup" ? (document.querySelector('input[name="pickup_branch"]:checked') || {}).value || "" : null,
    delivery_date: selectedDate,
    delivery_slot: selectedSlot,
    recipient_phone: document.getElementById("recipient-phone").value,
    recipient_self: how === "delivery" ? self : false,
    comment: document.getElementById("order-comment").value,
    items: readCart(),
    data_consent: document.getElementById("order-consent").checked,
    offer_accepted: document.getElementById("order-offer").checked,
    consent_version: "draft",
    privacy_version: "draft",
    offer_version: "draft",
  };
}

function showErrors(fields) {
  clearErrors();
  const map = {
    phone: "err-phone",
    email: "err-email",
    name: "err-name",
    address: "err-address",
    recipient_phone: "err-recipient",
    delivery_zone: method() === "surprise" ? "err-surprise-zone" : "err-zone",
    pickup_branch: "err-pickup",
    delivery_date: "err-date",
    delivery_slot: "err-slot",
    data_consent: "err-consent",
    offer_accepted: "err-offer",
    items: "err-items",
    delivery_method: "fulfillment-note",
  };
  const focusMap = {
    phone: "order-phone",
    email: "order-email",
    name: "order-name",
    address: "delivery-address",
    recipient_phone: "recipient-phone",
    delivery_zone: method() === "surprise" ? "surprise-zone" : "delivery-zone",
    pickup_branch: "pickup-list",
    delivery_date: "when-calendar",
    delivery_slot: "when-slots",
    data_consent: "order-consent",
    offer_accepted: "order-offer",
    items: "cart-items",
    delivery_method: "dm-delivery",
  };
  let first = null;
  Object.entries(fields || {}).forEach(([key, message]) => {
    const node = document.getElementById(map[key]);
    if (node) {
      node.hidden = false;
      node.textContent = message;
    }
    if (!first) first = document.getElementById(focusMap[key]);
  });
  const live = document.getElementById("order-live");
  const text = Object.values(fields || {}).join(". ");
  if (live) live.textContent = text;
  if (first && typeof first.focus === "function") first.focus();
}

function bindOrder() {
  const form = document.getElementById("order");
  if (!form || form.dataset.bound === "1") return;
  form.dataset.bound = "1";
  form.addEventListener("change", syncFulfillment);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = collect();
    const check = validateOrder(payload, catalog, delivery);
    if (!check.ok) {
      showErrors(check.fields);
      return;
    }
    try {
      const result = await api("/api/orders", { method: "POST", body: JSON.stringify(payload) });
      writeCart([]);
      renderCart();
      form.hidden = true;
      const success = document.getElementById("order-success");
      success.hidden = false;
      document.getElementById("order-success-id").textContent = result.order_id;
      document.getElementById("order-live").textContent = `Тестовый режим. Номер ${result.order_id}. Заказ не отправлен.`;
    } catch (error) {
      showErrors(error.fields || { items: error.message });
    }
  });
}

function injectDialogs() {
  if (!document.getElementById("cart")) {
    const wrap = document.createElement("div");
    wrap.innerHTML = `<dialog id="cart"><div class="dialog-body">
      <div class="dialog-head"><h2>Корзина</h2><button type="button" class="icon-btn" data-close aria-label="Закрыть">${icon("close")}</button></div>
      <div id="cart-items"></div>
      <p id="err-items" class="field-error" hidden></p>
      <form id="order" novalidate data-legal-version="draft">
        <fieldset>
          <legend>Как получить</legend>
          <label class="check"><input id="dm-delivery" type="radio" name="delivery_method" value="delivery" checked> Доставка</label>
          <label class="check"><input id="dm-surprise" type="radio" name="delivery_method" value="surprise"> Сюрприз</label>
          <label class="check"><input id="dm-pickup" type="radio" name="delivery_method" value="pickup"> Самовывоз</label>
          <p id="fulfillment-note" class="field-error" hidden></p>
        </fieldset>
        <div id="block-delivery">
          <label class="field">Район доставки<select id="delivery-zone"></select></label>
          <p id="err-zone" class="field-error" hidden></p>
          <p class="sample-note">Список районов — образец, не зоны студии. Цена района: […]. Порог бесплатной доставки: […] ₽.</p>
          <label class="field">Адрес доставки<input id="delivery-address" type="text" autocomplete="street-address"></label>
          <p id="err-address" class="field-error" hidden></p>
          <label class="check"><input id="recipient-self" type="checkbox" checked> Получу сам</label>
        </div>
        <div id="block-surprise" hidden>
          <p>Не знаете адрес? Оставьте телефон получателя — мы позвоним ему, уточним адрес и время, не раскрывая сюрприз.</p>
          <label class="field">Куда<select id="surprise-zone"></select></label>
          <p id="err-surprise-zone" class="field-error" hidden></p>
          <p class="sample-note">Сюрприз-зоны — образец. Цена: […].</p>
          <label class="field">Что знаете об адресе · необязательно<input id="surprise-note" type="text"></label>
        </div>
        <div id="recipient-phone-wrap" hidden>
          <label class="field">Телефон получателя<input id="recipient-phone" type="tel" autocomplete="tel"></label>
          <p id="err-recipient" class="field-error" hidden></p>
        </div>
        <div id="block-pickup" hidden>
          <div id="pickup-list" tabindex="-1"></div>
          <p id="err-pickup" class="field-error" hidden></p>
        </div>
        <fieldset>
          <legend>Когда доставить / забрать</legend>
          <p>Время · по Екатеринбургу (UTC+5)</p>
          <div id="when-calendar" tabindex="-1"></div>
          <p id="err-date" class="field-error" hidden></p>
          <div id="when-slots" class="slot-list"></div>
          <p id="err-slot" class="field-error" hidden></p>
        </fieldset>
        <label class="field">Телефон<input id="order-phone" type="tel" autocomplete="tel" required></label>
        <p id="err-phone" class="field-error" hidden></p>
        <label class="field">Почта для чека<input id="order-email" type="email" autocomplete="email"></label>
        <p id="err-email" class="field-error" hidden></p>
        <label class="field">Имя<input id="order-name" type="text" autocomplete="name"></label>
        <p id="err-name" class="field-error" hidden></p>
        <label class="field">Пожелания или текст открытки · необязательно<textarea id="order-comment"></textarea></label>
        <p class="hand">открытка</p>
        <p id="order-total" class="totals"></p>
        <label class="check"><input id="order-consent" type="checkbox"> Соглашаюсь на обработку персональных данных. <a href="consent.html">Текст согласия</a></label>
        <p id="err-consent" class="field-error" hidden></p>
        <label class="check"><input id="order-offer" type="checkbox"> Принимаю <a href="offer.html">оферту</a></label>
        <p id="err-offer" class="field-error" hidden></p>
        <p class="muted">Данные нужны только для заказа, без рассылок. <a href="privacy.html">Политика</a></p>
        <p id="order-live" class="live" aria-live="polite"></p>
        <button class="btn btn-primary" type="submit">Оформить заказ</button>
      </form>
      <div id="order-success" class="success-panel" hidden>
        <h2>Тестовый режим</h2>
        <p>Заказ сохранён только в этом браузере. В студию и на оплату он не ушёл.</p>
        <p>Номер: <strong id="order-success-id"></strong></p>
        <button type="button" class="btn btn-secondary" id="order-again">Новый тестовый заказ</button>
      </div>
    </div></dialog>
    <dialog id="detail"><div class="dialog-body">
      <div class="dialog-head"><h2 id="detail-title"></h2><button type="button" class="icon-btn" data-close aria-label="Закрыть">${icon("close")}</button></div>
      <div class="detail-grid">
        <img id="detail-image" alt="" width="800" height="1000">
        <div>
          <p id="detail-price"></p>
          <p id="detail-desc"></p>
          <p id="detail-composition"></p>
          <p id="detail-stock"></p>
          <button type="button" class="btn btn-primary" id="detail-add">В корзину</button>
          <a id="detail-link" href="product.html">Страница товара</a>
        </div>
      </div>
    </div></dialog>`;
    document.body.append(wrap);
    wrap.querySelectorAll("[data-close]").forEach((button) => {
      button.addEventListener("click", () => button.closest("dialog").close());
    });
  }
  document.getElementById("order-again").addEventListener("click", () => {
    document.getElementById("order-success").hidden = true;
    document.getElementById("order").hidden = false;
    document.getElementById("order").reset();
    document.getElementById("recipient-self").checked = true;
    document.getElementById("dm-delivery").checked = true;
    selectedDate = "";
    selectedSlot = "";
    clearErrors();
    renderCart();
    renderCalendar();
  });
}

function fillChoices() {
  const zone = document.getElementById("delivery-zone");
  const surprise = document.getElementById("surprise-zone");
  zone.innerHTML = `<option value="">Выберите район</option>` + delivery.zones.map((item) => `<option value="${esc(item.id)}">${esc(item.name)} — […]</option>`).join("");
  surprise.innerHTML = `<option value="">Выберите</option>` + delivery.surprise_zones.map((item) => `<option value="${esc(item.id)}">${esc(item.name)} — […]</option>`).join("");
  document.getElementById("pickup-list").innerHTML = delivery.pickup.map((studio) => `
    <label class="check"><input class="choice" data-studio type="radio" name="pickup_branch" value="${esc(studio.id)}">
      <span><strong>${esc(studio.name)}</strong><br>${esc(studio.address)} · ${esc(studio.hours)}<br><span id="studio-note-${esc(studio.id)}" hidden>Нет всех товаров корзины</span></span>
    </label>`).join("");
  const today = ekbParts();
  const lastDate = new Date(Date.UTC(today.year, today.month - 1, today.day + delivery.booking_days - 1));
  const pad = (n) => String(n).padStart(2, "0");
  window.__kaktusLast = `${lastDate.getUTCFullYear()}-${pad(lastDate.getUTCMonth() + 1)}-${pad(lastDate.getUTCDate())}`;
}

function fillFilters() {
  const form = document.getElementById("filters");
  if (!form) return;
  const params = new URLSearchParams(location.search);
  const flowers = [...new Set(visibleProducts().flatMap((product) => product.flower_types || []))].sort((a, b) => a.localeCompare(b, "ru"));
  const sizes = [...new Set(visibleProducts().map((product) => product.size))];
  const catBox = document.getElementById("filter-category");
  catBox.innerHTML = catalog.categories.map((category) => `<label><input type="checkbox" name="category" value="${esc(category.id)}" ${params.get("category") === category.id ? "checked" : ""}> ${esc(category.name)}</label>`).join("");
  document.getElementById("filter-flower").innerHTML = flowers.map((flower) => `<label><input type="checkbox" name="flower" value="${esc(flower)}"> ${esc(flower)}</label>`).join("");
  document.getElementById("filter-size").innerHTML = sizes.map((size) => `<label><input type="checkbox" name="size" value="${esc(size)}"> ${esc(size)}</label>`).join("");
  const studios = delivery.pickup.map((studio) => `<label><input type="checkbox" name="availability" value="${esc(studio.id)}"> Самовывоз из ${esc(studio.name)}</label>`).join("");
  document.getElementById("filter-where").innerHTML = `<label><input type="checkbox" name="availability" value="delivery"> Доставка</label>${studios}`;
  if (params.get("offers") === "1") document.getElementById("filter-offers").checked = true;
  form.addEventListener("input", renderGrid);
  form.addEventListener("reset", () => {
    window.setTimeout(renderGrid, 0);
  });
}

function showSeo() {
  const params = new URLSearchParams(location.search);
  const slug = params.get("slug");
  document.querySelectorAll("[data-seo]").forEach((node) => {
    const match = !slug || node.getAttribute("data-seo") === slug;
    node.hidden = Boolean(slug) && !match;
  });
  if (document.getElementById("seo-product") && slug) {
    const product = catalog.products.find((item) => item.slug === slug) || catalog.products[0];
    const root = document.querySelector(`[data-seo="${CSS.escape(product.slug)}"]`);
    if (root) root.hidden = false;
    const h1 = document.getElementById("seo-h1");
    if (h1) h1.textContent = product.title;
    document.title = product.seo_title || `${product.title} — Кактус, Сургут`;
    const stock = document.getElementById("seo-stock");
    if (stock) stock.textContent = availabilityLine(product, delivery);
    const price = document.getElementById("seo-price");
    if (price) price.innerHTML = priceHtml(product);
    const add = document.getElementById("seo-add");
    if (add) add.onclick = () => { addToCart(product.id, 1); add.textContent = "В корзине"; };
  }
  if (document.getElementById("seo-catalog") && slug) {
    const category = catalog.categories.find((item) => item.slug === slug);
    if (category) {
      document.getElementById("seo-h1").textContent = category.seo_h1 || category.name;
      document.title = category.seo_title || `${category.name} — Кактус, Сургут`;
      const text = document.getElementById("seo-text");
      if (text) {
        text.innerHTML = esc(category.seo_text || "").split("\n\n").map((part) => `<p>${part.replaceAll("\n", "<br>")}</p>`).join("");
      }
    }
  }
}

async function boot() {
  try {
    const data = await loadShopData();
    catalog = data.catalog;
    delivery = data.delivery;
  } catch (error) {
    const main = document.getElementById("main");
    if (main) main.insertAdjacentHTML("afterbegin", `<p class="field-error">${esc(error.message)}</p>`);
    return;
  }
  if (document.getElementById("catalog-grid") || document.getElementById("cart") || document.querySelector("[data-open-cart]") || document.getElementById("seo-product") || document.getElementById("seo-catalog")) {
    injectDialogs();
    fillChoices();
    bindOrder();
    fillFilters();
    renderGrid();
    renderCalendar();
    renderCart();
    document.addEventListener("kaktus:cart", renderCart);
    if (location.hash === "#cart") {
      const dialog = document.getElementById("cart");
      if (dialog && !dialog.open) dialog.showModal();
    }
    showSeo();
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
