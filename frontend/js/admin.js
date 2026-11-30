import { api, clearAdminToken, ekbParts, isTestMode, resolveImage, setAdminToken } from "./api.js?v=1";
import { esc, rub } from "./app.js?v=1";

let catalog = null;
let delivery = null;
let site = null;
let orders = [];
let editing = null;
let heroDraft = null;
let heroDirty = false;
let tab = "products";
let orderArchive = false;
let orderWhen = "all";
let productQuery = "";
let listFilter = "all";

function authHeaders() {
  return {};
}

async function call(path, options = {}) {
  return api(path, options);
}

function refreshRobots() {
  const on = location.hash === "#admin";
  document.body.classList.toggle("admin-on", on);
  let meta = document.querySelector('meta[name="robots"][data-admin="1"]');
  if (on && !meta) {
    meta = document.createElement("meta");
    meta.name = "robots";
    meta.dataset.admin = "1";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
  } else if (!on && meta) meta.remove();
}

async function preparePhoto(file) {
  const limit = 9.5 * 1024 * 1024;
  if (file.size > limit) {
    throw new Error("Фото больше 9,5 МБ не примется — отправьте через «Поделиться» в Файлы или сделайте скриншот");
  }
  const heic = /heic|heif/i.test(file.type) || /\.heic$/i.test(file.name) || /\.heif$/i.test(file.name);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (error) {
    if (heic) throw new Error("HEIC с iPhone браузер на этом этапе не открыл. На этапе 2 его примет сервер. Сейчас выберите JPG, PNG или WebP.");
    throw new Error("Не удалось прочитать фото. Выберите JPG, PNG или WebP.");
  }
  if (bitmap.width * bitmap.height > 80000000) {
    bitmap.close();
    throw new Error("Слишком большой кадр: больше 80 мегапикселей.");
  }
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const reencode = scale < 1 || file.size > 1500000 || !/jpe?g|png|webp/i.test(file.type);
  const type = !reencode && /png/i.test(file.type) ? "image/png" : (!reencode && /webp/i.test(file.type) ? "image/webp" : "image/jpeg");
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));
  const preview = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
  const url = `/uploads/mock-${Date.now()}.jpg`;
  await call("/api/admin/media", { method: "POST", body: JSON.stringify({ url, preview, name: file.name }) });
  return url;
}

function photoError(error, input) {
  const box = document.getElementById("photo-error");
  box.hidden = false;
  box.textContent = error.message;
  const retry = document.getElementById("photo-retry");
  retry.hidden = false;
  retry.onclick = () => input.click();
}

async function onFile(file, assign) {
  const box = document.getElementById("photo-error");
  const retry = document.getElementById("photo-retry");
  box.hidden = true;
  retry.hidden = true;
  try {
    const url = await preparePhoto(file);
    assign(url);
  } catch (error) {
    photoError(error, document.getElementById("admin-photo-file"));
  }
}

function autoSeo(title) {
  const name = title || "Товар";
  return {
    title: `${name} — Кактус, Сургут`,
    description: `${name}. Студия Кактус, Сургут, проспект Ленина, 18.`.slice(0, 180),
    alt: name,
  };
}

function productForm(product) {
  const categories = catalog.categories.map((category) => `<option value="${esc(category.id)}" ${product && product.category === category.id ? "selected" : ""}>${esc(category.name)}</option>`).join("");
  const branches = delivery.pickup.map((studio) => {
    const on = product && (product.pickup_branches || []).includes(studio.id);
    return `<label class="check"><input type="checkbox" name="branch" value="${esc(studio.id)}" ${on ? "checked" : ""}> ${esc(studio.name)}</label>`;
  }).join("");
  const auto = autoSeo(product ? product.title : "");
  return `<form id="product-form" class="split">
    <div>
      <label class="field">Название<input id="admin-title" value="${esc(product ? product.title : "")}" required></label>
      <label class="field">Категория<select id="admin-category">${categories}</select></label>
      <label class="field">Цена, ₽<input id="admin-price" type="number" min="0" step="1" value="${product ? product.price : ""}"></label>
      <label class="field">Описание<textarea id="admin-description">${esc(product ? product.description : "")}</textarea></label>
      <p>Фото</p>
      <img id="admin-photo-preview" alt="" width="160" height="200" src="${esc(product ? resolveImage(product.image_url) : "")}">
      <input id="admin-photo-url" type="hidden" value="${esc(product ? product.image_url : "")}">
      <label class="btn btn-quiet">Загрузить фото<input id="admin-photo-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden></label>
      <button type="button" class="btn btn-secondary" id="admin-photo-library">Выбрать из загруженных</button>
      <p id="photo-error" class="field-error" hidden></p>
      <button type="button" id="photo-retry" class="btn btn-quiet" hidden>Повторить загрузку</button>
      <div id="media-library" class="media-grid" hidden></div>
      <fieldset>
        <legend>Поиск Яндекс и Google · можно не заполнять</legend>
        <label class="field">Заголовок в поиске<input id="admin-seo-title" placeholder="${esc(auto.title)}" value="${esc(product ? product.seo_title : "")}"></label>
        <p class="auto-value" id="auto-title">Сейчас подставится: ${esc(auto.title)}</p>
        <label class="field">Описание в поиске<textarea id="admin-seo-description" placeholder="${esc(auto.description)}">${esc(product ? product.seo_description : "")}</textarea></label>
        <p class="auto-value" id="auto-description">Сейчас подставится: ${esc(auto.description)}</p>
        <label class="field">Подпись к фото<input id="admin-seo-alt" placeholder="${esc(auto.alt)}" value="${esc(product ? product.image_alt : "")}"></label>
        <p>Адрес страницы: product.html?slug=${esc(product ? product.slug : "novyj-tovar")}</p>
      </fieldset>
    </div>
    <div>
      <fieldset>
        <legend>Показ</legend>
        <label class="check"><input id="admin-visible" type="checkbox" ${!product || !product.hidden ? "checked" : ""}> Показывать в магазине</label>
        <label class="check"><input id="admin-showcase" type="checkbox" ${product && product.showcase ? "checked" : ""}> Готов прямо сейчас</label>
        <label class="check"><input id="admin-featured" type="checkbox" ${product && product.featured ? "checked" : ""}> В «Предложениях»</label>
        <label class="check"><input id="admin-new" type="checkbox" ${product && product.is_new ? "checked" : ""}> Новинка</label>
        <label class="check"><input id="admin-prefix" type="checkbox" ${product && product.price_prefix === "от" ? "checked" : ""}> Цена «от»</label>
      </fieldset>
      <fieldset>
        <legend>Наличие и доставка</legend>
        <p>Где товар есть</p>
        ${branches}
        <label class="check"><input id="admin-delivery" type="checkbox" ${!product || !product.no_delivery ? "checked" : ""}> Можно доставить</label>
      </fieldset>
      <fieldset>
        <legend>Скидка</legend>
        <label class="check"><input id="admin-discount-on" type="checkbox" ${product && product.discount_enabled ? "checked" : ""}> Включить</label>
        <label class="field">Тип<select id="admin-discount-type"><option value="percent" ${product && product.discount_type === "fixed" ? "" : "selected"}>процент</option><option value="fixed" ${product && product.discount_type === "fixed" ? "selected" : ""}>фиксированная сумма</option></select></label>
        <label class="field">Размер<input id="admin-discount-value" type="number" step="1" value="${product && product.discount_value != null ? product.discount_value : ""}"></label>
        <label class="field">Начало<input id="admin-discount-start" type="date" value="${esc(product && product.discount_start ? product.discount_start : "")}"></label>
        <label class="field">Окончание<input id="admin-discount-end" type="date" value="${esc(product && product.discount_end ? product.discount_end : "")}"></label>
      </fieldset>
      <button class="btn btn-primary" type="submit">Сохранить товар</button>
      <button class="btn btn-secondary" type="button" id="admin-new">Новый товар</button>
    </div>
  </form>`;
}

function bindProductForm() {
  const form = document.getElementById("product-form");
  const file = document.getElementById("admin-photo-file");
  const title = document.getElementById("admin-title");
  const paintAuto = () => {
    const auto = autoSeo(title.value.trim());
    document.getElementById("auto-title").textContent = `Сейчас подставится: ${auto.title}`;
    document.getElementById("auto-description").textContent = `Сейчас подставится: ${auto.description}`;
    document.getElementById("admin-seo-title").placeholder = auto.title;
    document.getElementById("admin-seo-description").placeholder = auto.description;
    document.getElementById("admin-seo-alt").placeholder = auto.alt;
  };
  title.addEventListener("input", paintAuto);
  file.addEventListener("change", async () => {
    const picked = file.files && file.files[0];
    if (!picked) return;
    await onFile(picked, (url) => {
      document.getElementById("admin-photo-url").value = url;
      document.getElementById("admin-photo-preview").src = resolveImage(url);
    });
    file.value = "";
  });
  document.getElementById("admin-photo-library").onclick = async () => {
    const data = await call("/api/admin/media");
    const box = document.getElementById("media-library");
    box.hidden = false;
    box.innerHTML = data.media.map((item) => `<button type="button" data-url="${esc(item.url)}"><img src="${esc(item.preview || resolveImage(item.url))}" alt="${esc(item.name)}"></button>`).join("");
    box.querySelectorAll("button").forEach((button) => {
      button.onclick = () => {
        const url = button.getAttribute("data-url");
        document.getElementById("admin-photo-url").value = url;
        document.getElementById("admin-photo-preview").src = resolveImage(url);
      };
    });
  };
  document.getElementById("admin-new").onclick = () => {
    editing = null;
    document.getElementById("product-slot").innerHTML = productForm(null);
    bindProductForm();
  };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const branches = [...form.querySelectorAll('input[name="branch"]:checked')].map((node) => node.value);
    const body = {
      title: title.value,
      category: document.getElementById("admin-category").value,
      price: Number(document.getElementById("admin-price").value),
      description: document.getElementById("admin-description").value,
      image_url: document.getElementById("admin-photo-url").value,
      image_alt: document.getElementById("admin-seo-alt").value,
      seo_title: document.getElementById("admin-seo-title").value,
      seo_description: document.getElementById("admin-seo-description").value,
      hidden: !document.getElementById("admin-visible").checked,
      showcase: document.getElementById("admin-showcase").checked,
      featured: document.getElementById("admin-featured").checked,
      is_new: document.getElementById("admin-new").checked,
      price_prefix: document.getElementById("admin-prefix").checked ? "от" : "",
      no_delivery: !document.getElementById("admin-delivery").checked,
      pickup_branches: branches,
      discount_enabled: document.getElementById("admin-discount-on").checked,
      discount_type: document.getElementById("admin-discount-type").value,
      discount_value: Number(document.getElementById("admin-discount-value").value),
      discount_start: document.getElementById("admin-discount-start").value || null,
      discount_end: document.getElementById("admin-discount-end").value || null,
      flower_types: editing ? editing.flower_types : [],
      size: editing ? editing.size : "M",
    };
    try {
      const path = editing ? `/api/admin/products/${encodeURIComponent(editing.id)}` : "/api/admin/products";
      const result = await call(path, { method: editing ? "PATCH" : "POST", body: JSON.stringify(body) });
      editing = result.product;
      await reload();
      document.getElementById("admin-status").textContent = "Товар сохранён в памяти страницы. После перезагрузки тестовые правки каталога сбросятся.";
    } catch (error) {
      document.getElementById("admin-status").textContent = error.message;
    }
  });
}

function filteredProducts() {
  return catalog.products.filter((product) => {
    if (productQuery && !product.title.toLowerCase().includes(productQuery.toLowerCase())) return false;
    if (listFilter === "hidden" && !product.hidden) return false;
    if (listFilter === "visible" && product.hidden) return false;
    if (listFilter === "showcase" && !product.showcase) return false;
    if (listFilter === "pickup" && !product.no_delivery) return false;
    if (listFilter.startsWith("cat:") && product.category !== listFilter.slice(4)) return false;
    if (listFilter.startsWith("studio:") && (product.pickup_branches || []).length && !product.pickup_branches.includes(listFilter.slice(7))) return false;
    return true;
  });
}

async function patchFlags(id, body) {
  await call(`/api/admin/products/${encodeURIComponent(id)}/flags`, { method: "PATCH", body: JSON.stringify(body) });
  await reload();
}

function renderProducts() {
  const ready = catalog.products.filter((product) => product.showcase).length;
  const pickup = catalog.products.filter((product) => product.no_delivery).length;
  const cats = catalog.categories.map((category) => `<button type="button" data-filter="cat:${esc(category.id)}">${esc(category.name)}</button>`).join("");
  const studios = delivery.pickup.map((studio) => `<button type="button" data-filter="studio:${esc(studio.id)}">${esc(studio.name)}</button>`).join("");
  document.getElementById("product-list").innerHTML = `
    <p>Товаров: ${catalog.products.length}. В магазине: ${catalog.products.filter((product) => !product.hidden).length}.</p>
    <div class="catalog-tools">
      <input id="product-search" type="search" placeholder="Поиск по названию" value="${esc(productQuery)}">
      ${studios}
      <button type="button" data-filter="visible">В магазине</button>
      <button type="button" data-filter="hidden">Скрытые</button>
      ${cats}
      <button type="button" data-filter="showcase">Готовы сейчас · ${ready}</button>
      <button type="button" data-filter="pickup">Только самовывоз · ${pickup}</button>
      <button type="button" data-filter="all">Сбросить фильтры</button>
    </div>
    ${filteredProducts().map((product) => `<article class="admin-row">
      <img src="${esc(resolveImage(product.image_url))}" alt="${esc(product.image_alt || product.title)}">
      <div><strong>${esc(product.title)}</strong><br>${rub(product.sale_price)} ${product.hidden ? "· скрыт" : ""}</div>
      <div>
        <label class="check"><input data-flag="visible" data-id="${esc(product.id)}" type="checkbox" ${product.hidden ? "" : "checked"}> В магазине</label>
        <label class="check"><input data-flag="showcase" data-id="${esc(product.id)}" type="checkbox" ${product.showcase ? "checked" : ""}> Готов сейчас</label>
        <label class="check"><input data-flag="delivery" data-id="${esc(product.id)}" type="checkbox" ${product.no_delivery ? "" : "checked"}> Можно доставить</label>
      </div>
      <div>
        <button type="button" data-edit="${esc(product.id)}">Изменить</button>
        <button type="button" data-delete="${esc(product.id)}">Удалить</button>
      </div>
    </article>`).join("")}`;
  const search = document.getElementById("product-search");
  search.addEventListener("input", () => { productQuery = search.value; renderProducts(); });
  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.onclick = () => { listFilter = button.getAttribute("data-filter"); renderProducts(); };
  });
  document.querySelectorAll("[data-flag]").forEach((input) => {
    input.addEventListener("change", () => {
      const id = input.getAttribute("data-id");
      const flag = input.getAttribute("data-flag");
      const body = {};
      if (flag === "visible") body.hidden = !input.checked;
      if (flag === "showcase") body.showcase = input.checked;
      if (flag === "delivery") body.no_delivery = !input.checked;
      patchFlags(id, body);
    });
  });
  document.querySelectorAll("[data-edit]").forEach((button) => {
    button.onclick = () => {
      editing = catalog.products.find((product) => product.id === button.getAttribute("data-edit"));
      document.getElementById("product-slot").innerHTML = productForm(editing);
      bindProductForm();
      document.getElementById("admin-title").focus();
    };
  });
  document.querySelectorAll("[data-delete]").forEach((button) => {
    button.onclick = async () => {
      const id = button.getAttribute("data-delete");
      const product = catalog.products.find((item) => item.id === id);
      if (!window.confirm(`Удалить «${product.title}» навсегда?`)) return;
      await call(`/api/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (editing && editing.id === id) editing = null;
      await reload();
    };
  });
}

function sameDay(iso, offset) {
  const today = ekbParts().iso;
  const target = offset === 0 ? today : new Date(Date.UTC(...today.split("-").map(Number).map((n, i) => i === 1 ? n - 1 : n).concat([0]))).toISOString();
  if (offset === 0) return iso === today;
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + offset));
  const pad = (n) => String(n).padStart(2, "0");
  return iso === `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function renderOrders() {
  const list = orders.filter((order) => order.archived === orderArchive);
  const todayCount = orders.filter((order) => !order.archived && sameDay(order.delivery_date, 0)).length;
  const tomorrowCount = orders.filter((order) => !order.archived && sameDay(order.delivery_date, 1)).length;
  const active = orders.filter((order) => !order.archived);
  let shown = list;
  if (!orderArchive && orderWhen === "today") shown = list.filter((order) => sameDay(order.delivery_date, 0));
  if (!orderArchive && orderWhen === "tomorrow") shown = list.filter((order) => sameDay(order.delivery_date, 1));
  shown = [...shown].sort((a, b) => String(a.delivery_slot).localeCompare(String(b.delivery_slot), "ru"));
  const pay = { pending: "Ожидает", succeeded: "Оплачено", canceled: "Отменён", mismatch: "Сумма не сошлась" };
  document.getElementById("order-list").innerHTML = `
    <div class="catalog-tools">
      <button type="button" data-when="all">Все · ${active.length}</button>
      <button type="button" data-when="today">Сегодня · ${todayCount}</button>
      <button type="button" data-when="tomorrow">Завтра · ${tomorrowCount}</button>
      <button type="button" id="orders-refresh">Обновить</button>
      <button type="button" id="orders-archive">${orderArchive ? "Показать активные" : "Показать убранные"}</button>
    </div>
    ${shown.map((order) => {
      const studio = delivery.pickup.find((item) => item.id === order.pickup_branch);
      let how = "";
      if (order.delivery_method === "delivery") how = `Доставка: ${esc(order.delivery_zone || "")}, цена ${order.delivery_price == null ? "[…]" : rub(order.delivery_price)}, ${esc(order.address)}. Получатель: ${order.recipient_self ? "сам заказчик" : esc(order.recipient_phone)}`;
      else if (order.delivery_method === "surprise") how = `Сюрприз. Позвонить получателю: ${esc(order.recipient_phone)}. Об адресе: ${esc(order.address_note || "[…]")}`;
      else how = `Самовывоз: ${esc(studio ? studio.name : order.pickup_branch)}`;
      return `<article class="order-card">
        <p><strong>${esc(order.id)}</strong> · ${esc(order.created_at)} · <span class="pay pay-${esc(order.payment_status)}">${pay[order.payment_status] || esc(order.payment_status)}</span></p>
        <p>${esc(order.name)} · ${esc(order.phone)} · ${esc(order.email)}</p>
        <p>${how}</p>
        <p>${esc(order.delivery_date)} · ${esc(order.delivery_slot)}</p>
        <p>${esc(order.comment || "")}</p>
        <div>${order.items.map((item) => `<figure><img src="${esc(resolveImage(item.image_url))}" alt=""><figcaption>${esc(item.title)} × ${item.quantity} · ${rub(item.price)}</figcaption></figure>`).join("")}</div>
        <p>Товары ${rub(order.goods_total)}. Итог ${order.total == null ? "[…]" : rub(order.total)}.</p>
        <p>Согласия: ${order.data_consent ? "да" : "нет"}, оферта: ${order.offer_accepted ? "да" : "нет"}, ${esc(order.consent_at || "")}, версии ${esc(order.consent_version)}/${esc(order.privacy_version)}/${esc(order.offer_version)}</p>
        ${order.payment_status === "succeeded" && !order.archived ? `<button type="button" data-archive="${esc(order.id)}">Оплачено — убрать</button>` : ""}
        ${order.archived ? `<button type="button" data-restore="${esc(order.id)}">Вернуть заказ</button>` : ""}
      </article>`;
    }).join("") || "<p>Таких заказов нет.</p>"}
    <fieldset>
      <legend>Уведомления в Telegram</legend>
      <p>Бот присылает каждый оплаченный заказ с фото букетов. Человек должен один раз открыть бота и нажать «Запустить». На этом этапе сообщение никуда не уходит.</p>
      <label class="field">Telegram ID получателей<input id="tg-ids" value="${esc((site.telegram_ids || []).join(", "))}" placeholder="12345, 67890"></label>
      <p class="muted">Только цифры, через запятую, не больше 10. Свой id можно узнать у @userinfobot.</p>
      <button type="button" class="btn btn-primary" id="tg-save">Сохранить получателей</button>
      <button type="button" class="btn btn-secondary" id="tg-test">Отправить тест</button>
      <div id="tg-result" aria-live="polite"></div>
    </fieldset>`;
  document.querySelectorAll("[data-when]").forEach((button) => { button.onclick = () => { orderWhen = button.getAttribute("data-when"); renderOrders(); }; });
  document.getElementById("orders-refresh").onclick = async () => { await reload(); };
  document.getElementById("orders-archive").onclick = () => { orderArchive = !orderArchive; renderOrders(); };
  document.querySelectorAll("[data-archive]").forEach((button) => { button.onclick = async () => { await call(`/api/admin/orders/${button.getAttribute("data-archive")}/archive`, { method: "POST" }); await reload(); }; });
  document.querySelectorAll("[data-restore]").forEach((button) => { button.onclick = async () => { await call(`/api/admin/orders/${button.getAttribute("data-restore")}/restore`, { method: "POST" }); await reload(); }; });
  document.getElementById("tg-save").onclick = async () => {
    try {
      await call("/api/admin/telegram", { method: "PUT", body: JSON.stringify({ ids: document.getElementById("tg-ids").value }) });
      await reload();
      document.getElementById("tg-result").textContent = "Получатели сохранены в памяти страницы.";
    } catch (error) {
      document.getElementById("tg-result").textContent = error.message;
    }
  };
  document.getElementById("tg-test").onclick = async () => {
    try {
      const result = await call("/api/admin/telegram/test", { method: "POST", body: "{}" });
      document.getElementById("tg-result").innerHTML = result.results.map((row) => `<p>${esc(row.id)}: ${esc(row.detail)}</p>`).join("");
    } catch (error) {
      document.getElementById("tg-result").textContent = error.message;
    }
  };
}

function renderCategories() {
  document.getElementById("category-slot").innerHTML = `
    <form id="category-form">
      <label class="field">Название<input id="cat-name" required></label>
      <label class="field">Описание<textarea id="cat-description"></textarea></label>
      <label class="field">Порядок (0 — первая)<input id="cat-position" type="number" step="1" value="0"></label>
      <input id="cat-image" type="hidden">
      <p id="cat-preview"></p>
      <label class="btn btn-quiet">Загрузить обложку<input id="cat-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,.heic" hidden></label>
      <button type="button" class="btn btn-secondary" id="cat-library">Выбрать из загруженных</button>
      <button type="button" class="btn btn-quiet" id="cat-clear">Убрать обложку</button>
      <fieldset>
        <legend>Поиск</legend>
        <label class="field">Заголовок на странице (H1)<input id="cat-h1"></label>
        <label class="field">Заголовок в поиске<input id="cat-seo-title"></label>
        <label class="field">Описание в поиске<textarea id="cat-seo-description"></textarea></label>
        <label class="field">Текст о коллекции<textarea id="cat-seo-text"></textarea></label>
        <p class="muted">Пустая строка — новый абзац.</p>
        <label class="field">Подпись к обложке<input id="cat-alt"></label>
      </fieldset>
      <button class="btn btn-primary" type="submit">Сохранить категорию</button>
    </form>
    <div id="category-list"></div>`;
  const form = document.getElementById("category-form");
  let editingId = null;
  const fill = (category) => {
    editingId = category ? category.id : null;
    document.getElementById("cat-name").value = category ? category.name : "";
    document.getElementById("cat-description").value = category ? category.description : "";
    document.getElementById("cat-position").value = category ? category.position : 0;
    document.getElementById("cat-image").value = category ? category.image_url || "" : "";
    document.getElementById("cat-h1").value = category ? category.seo_h1 || "" : "";
    document.getElementById("cat-seo-title").value = category ? category.seo_title || "" : "";
    document.getElementById("cat-seo-description").value = category ? category.seo_description || "" : "";
    document.getElementById("cat-seo-text").value = category ? category.seo_text || "" : "";
    document.getElementById("cat-alt").value = category ? category.image_alt || "" : "";
    const src = category && category.image_url ? resolveImage(category.image_url) : "/assets/photos/placeholder.svg";
    document.getElementById("cat-preview").innerHTML = `<img src="${esc(src)}" alt="${esc(category ? category.image_alt : "Иллюстрация без обложки")}" width="120" height="120">`;
  };
  document.getElementById("cat-file").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const url = await preparePhoto(file);
      document.getElementById("cat-image").value = url;
      document.getElementById("cat-preview").innerHTML = `<img src="${esc(resolveImage(url))}" alt="" width="120" height="120">`;
    } catch (error) {
      document.getElementById("admin-status").textContent = error.message;
    }
  };
  document.getElementById("cat-clear").onclick = () => {
    document.getElementById("cat-image").value = "";
    document.getElementById("cat-preview").innerHTML = `<img src="/assets/photos/placeholder.svg" alt="Иллюстрация без обложки" width="120" height="120">`;
  };
  document.getElementById("cat-library").onclick = async () => {
    const data = await call("/api/admin/media");
    const buttons = data.media.map((item) => `<button type="button" data-url="${esc(item.url)}"><img src="${esc(item.preview || resolveImage(item.url))}" alt=""></button>`).join("");
    document.getElementById("category-list").insertAdjacentHTML("afterbegin", `<div class="media-grid">${buttons}</div>`);
    document.querySelectorAll("#category-list [data-url]").forEach((button) => {
      button.onclick = () => {
        document.getElementById("cat-image").value = button.getAttribute("data-url");
        document.getElementById("cat-preview").innerHTML = `<img src="${esc(resolveImage(button.getAttribute("data-url")))}" alt="" width="120">`;
      };
    });
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const body = {
      name: document.getElementById("cat-name").value,
      description: document.getElementById("cat-description").value,
      position: Number(document.getElementById("cat-position").value),
      image_url: document.getElementById("cat-image").value,
      image_alt: document.getElementById("cat-alt").value,
      seo_h1: document.getElementById("cat-h1").value,
      seo_title: document.getElementById("cat-seo-title").value,
      seo_description: document.getElementById("cat-seo-description").value,
      seo_text: document.getElementById("cat-seo-text").value,
    };
    try {
      const path = editingId ? `/api/admin/categories/${encodeURIComponent(editingId)}` : "/api/admin/categories";
      await call(path, { method: editingId ? "PATCH" : "POST", body: JSON.stringify(body) });
      editingId = null;
      await reload();
    } catch (error) {
      document.getElementById("admin-status").textContent = error.message;
    }
  };
  document.getElementById("category-list").innerHTML += catalog.categories.map((category) => `
    <article class="admin-row">
      <img src="${esc(category.image_url ? resolveImage(category.image_url) : "/assets/photos/placeholder.svg")}" alt="${esc(category.image_alt || category.name)}">
      <div><strong>${esc(category.name)}</strong><br>порядок ${category.position}</div>
      <div>
        <button type="button" data-cat="${esc(category.id)}">Изменить</button>
        <button type="button" data-cat-del="${esc(category.id)}">Удалить</button>
      </div>
    </article>`).join("");
  document.querySelectorAll("[data-cat]").forEach((button) => {
    button.onclick = () => fill(catalog.categories.find((category) => category.id === button.getAttribute("data-cat")));
  });
  document.querySelectorAll("[data-cat-del]").forEach((button) => {
    button.onclick = async () => {
      try {
        await call(`/api/admin/categories/${encodeURIComponent(button.getAttribute("data-cat-del"))}`, { method: "DELETE" });
        await reload();
      } catch (error) {
        document.getElementById("admin-status").textContent = error.message;
      }
    };
  });
}

function renderHero() {
  if (!heroDraft) heroDraft = JSON.parse(JSON.stringify(site.hero_slides || []));
  const slides = heroDraft.map((slide, index) => `
    <fieldset>
      <legend>Слайд ${index + 1}</legend>
      <img src="${esc(resolveImage(slide.image_url))}" alt="${esc(slide.alt || "")}" width="160">
      <label class="field">Фото<input data-hero="image_url" data-index="${index}" value="${esc(slide.image_url || "")}"></label>
      <label class="field">Фото для телефона<input data-hero="mobile_image_url" data-index="${index}" value="${esc(slide.mobile_image_url || "")}"></label>
      <label class="field">Alt<input data-hero="alt" data-index="${index}" value="${esc(slide.alt || "")}"></label>
      <label class="btn btn-quiet">Загрузить<input type="file" data-hero-file="${index}" data-hero-target="image_url" accept="image/jpeg,image/png,image/webp,image/heic,.heic" hidden></label>
      <label class="btn btn-quiet">Загрузить мобильное<input type="file" data-hero-file="${index}" data-hero-target="mobile_image_url" accept="image/jpeg,image/png,image/webp,image/heic,.heic" hidden></label>
      <button type="button" data-move="${index}" data-dir="-1">Выше</button>
      <button type="button" data-move="${index}" data-dir="1">Ниже</button>
      <button type="button" data-remove-slide="${index}">Удалить</button>
    </fieldset>`).join("");
  document.getElementById("hero-slot").innerHTML = `
    <p class="dirty" id="hero-dirty" ${heroDirty ? "" : "hidden"}>Есть несохранённые правки</p>
    ${slides}
    <button type="button" id="hero-add">Добавить слайд</button>
    <button type="button" id="hero-reset">Вернуть стандартные</button>
    <fieldset>
      <legend>Плитка «Предложения»</legend>
      <img src="${esc(resolveImage(site.offers_image_url))}" alt="${esc(site.offers_image_alt || "")}" width="120">
      <label class="btn btn-quiet">Загрузить<input id="offers-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,.heic" hidden></label>
      <button type="button" id="offers-clear">Убрать</button>
    </fieldset>
    <button type="button" class="btn btn-primary" id="hero-save">Сохранить главную</button>`;
  const mark = () => { heroDirty = true; document.getElementById("hero-dirty").hidden = false; };
  document.querySelectorAll("[data-hero]").forEach((input) => {
    input.addEventListener("input", () => {
      heroDraft[Number(input.dataset.index)][input.dataset.hero] = input.value;
      mark();
    });
  });
  document.querySelectorAll("[data-hero-file]").forEach((input) => {
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const url = await preparePhoto(file);
        heroDraft[Number(input.dataset.heroFile)][input.dataset.heroTarget] = url;
        mark();
        renderHero();
      } catch (error) {
        document.getElementById("admin-status").textContent = error.message;
      }
    });
  });
  document.querySelectorAll("[data-move]").forEach((button) => {
    button.onclick = () => {
      const index = Number(button.dataset.move);
      const dir = Number(button.dataset.dir);
      const next = index + dir;
      if (next < 0 || next >= heroDraft.length) return;
      const [item] = heroDraft.splice(index, 1);
      heroDraft.splice(next, 0, item);
      mark();
      renderHero();
    };
  });
  document.querySelectorAll("[data-remove-slide]").forEach((button) => {
    button.onclick = () => { heroDraft.splice(Number(button.dataset.removeSlide), 1); mark(); renderHero(); };
  });
  document.getElementById("hero-add").onclick = () => {
    heroDraft.push({ image_url: "/assets/photos/studio.svg", mobile_image_url: "/assets/photos/studio.svg", alt: "" });
    mark();
    renderHero();
  };
  document.getElementById("hero-reset").onclick = async () => {
    const result = await call("/api/admin/site/reset", { method: "POST", body: "{}" });
    site.hero_slides = result.site.hero_slides;
    heroDraft = JSON.parse(JSON.stringify(site.hero_slides));
    heroDirty = false;
    renderHero();
  };
  document.getElementById("offers-clear").onclick = () => { site.offers_image_url = ""; mark(); renderHero(); };
  document.getElementById("offers-file").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      site.offers_image_url = await preparePhoto(file);
      mark();
      renderHero();
    } catch (error) {
      document.getElementById("admin-status").textContent = error.message;
    }
  };
  document.getElementById("hero-save").onclick = async () => {
    const result = await call("/api/admin/site", { method: "PUT", body: JSON.stringify({ hero_slides: heroDraft, offers_image_url: site.offers_image_url, offers_image_alt: site.offers_image_alt }) });
    site = result.site;
    heroDraft = JSON.parse(JSON.stringify(site.hero_slides));
    heroDirty = false;
    document.getElementById("admin-status").textContent = "Главная сохранена в памяти страницы.";
    renderHero();
  };
}

function renderSearch() {
  document.getElementById("search-slot").innerHTML = `
    <form id="search-form">
      <label class="field">Яндекс Вебмастер<textarea id="search-yandex" placeholder="метатег или имя HTML-файла">${esc(site.search ? site.search.yandex : "")}</textarea></label>
      <label class="field">Google Search Console<textarea id="search-google">${esc(site.search ? site.search.google : "")}</textarea></label>
      <button class="btn btn-primary" type="submit">Сохранить коды</button>
    </form>
    <p>Адрес карты сайта, когда заработает сервер: <code>/sitemap.xml</code></p>
    <ol>
      <li>Откройте Яндекс Вебмастер и Google Search Console.</li>
      <li>Вставьте сюда строку подтверждения целиком: метатег или имя HTML-файла.</li>
      <li>На этапе 2 сервер сам вынет код и отдаст файл.</li>
      <li>В Вебмастере укажите sitemap.xml и дождитесь обхода.</li>
    </ol>`;
  document.getElementById("search-form").onsubmit = async (event) => {
    event.preventDefault();
    const result = await call("/api/admin/search", {
      method: "PUT",
      body: JSON.stringify({
        yandex: document.getElementById("search-yandex").value,
        google: document.getElementById("search-google").value,
      }),
    });
    site.search = result.search;
    document.getElementById("admin-status").textContent = "Коды сохранены в памяти страницы. Наружу они не отправлялись.";
  };
}

function renderTab() {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    const on = button.getAttribute("data-tab") === tab;
    button.setAttribute("aria-selected", on ? "true" : "false");
    button.tabIndex = on ? 0 : -1;
  });
  ["products", "orders", "categories", "hero", "search"].forEach((name) => {
    const panel = document.getElementById(`panel-${name}`);
    if (panel) panel.hidden = name !== tab;
  });
  if (tab === "products") {
    document.getElementById("product-slot").innerHTML = productForm(editing);
    bindProductForm();
    renderProducts();
  } else if (tab === "orders") renderOrders();
  else if (tab === "categories") renderCategories();
  else if (tab === "hero") renderHero();
  else if (tab === "search") renderSearch();
}

async function reload() {
  catalog = await call("/api/catalog");
  delivery = await call("/api/delivery");
  site = await call("/api/admin/site");
  orders = (await call("/api/admin/orders")).orders;
  renderTab();
}

function shell() {
  const root = document.getElementById("admin-root");
  if (!root || root.dataset.ready === "1") return;
  root.dataset.ready = "1";
  root.innerHTML = `
    <h1>Админка</h1>
    <p class="admin-test" id="admin-mode">${isTestMode() ? "Тестовый режим. Подойдёт любой непустой ключ. После перезагрузки страницы его нужно ввести снова." : ""}</p>
    <form id="admin-login">
      <label class="field">Ключ администратора<input id="admin-key" type="password" autocomplete="current-password"></label>
      <button class="btn btn-primary" type="submit">Войти</button>
      <p id="admin-login-error" class="field-error" hidden></p>
    </form>
    <div id="admin-app" hidden>
      <button type="button" id="admin-logout" class="btn btn-quiet">Выйти</button>
      <p id="admin-status" aria-live="polite"></p>
      <details class="admin-help">
        <summary>Как пользоваться админкой</summary>
        <p>Чтобы добавить товар, откройте «Товары», заполните название, категорию и цену целым числом и нажмите «Сохранить товар». «Новый товар» очищает форму.</p>
        <p>Скрыть товар — снять «Показывать в магазине». Он останется в списке. «Удалить» стирает его совсем и спрашивает подтверждение.</p>
        <p>«Готов прямо сейчас» ставит букет в блок на главной: он уже собран. «В предложениях» показывает его в подборке.</p>
        <p>Заказы можно отфильтровать на сегодня и завтра по времени Екатеринбурга. «Оплачено — убрать» прячет заказ в архив, не удаляя. «Вернуть заказ» достаёт его обратно.</p>
        <p>Категорию с товарами удалить нельзя. Порядок 0 — первая. Без обложки показывается иллюстрация.</p>
        <p>В «Фото главной» слайды баннера идут по порядку, у каждого своё фото для телефона. Несохранённые правки помечены. «Вернуть стандартные» отдаёт исходные кадры.</p>
        <p>В «Поиске» вставьте строку подтверждения целиком. Сервер на следующем этапе сам вынет код. Если что-то не так, обновите вкладку: тестовые правки каталога живут, пока открыта страница, заказы — до закрытия вкладки.</p>
      </details>
      <div class="admin-tabs" role="tablist">
        <button type="button" role="tab" data-tab="products" aria-selected="true">Товары</button>
        <button type="button" role="tab" data-tab="orders">Заказы</button>
        <button type="button" role="tab" data-tab="categories">Категории</button>
        <button type="button" role="tab" data-tab="hero">Фото главной</button>
        <button type="button" role="tab" data-tab="search">Поиск</button>
      </div>
      <div id="panel-products" role="tabpanel"><div id="product-slot"></div><div id="product-list"></div></div>
      <div id="panel-orders" role="tabpanel" hidden><div id="order-list"></div></div>
      <div id="panel-categories" role="tabpanel" hidden><div id="category-slot"></div></div>
      <div id="panel-hero" role="tabpanel" hidden><div id="hero-slot"></div></div>
      <div id="panel-search" role="tabpanel" hidden><div id="search-slot"></div></div>
    </div>`;
  document.getElementById("admin-login").addEventListener("submit", async (event) => {
    event.preventDefault();
    const token = document.getElementById("admin-key").value;
    const error = document.getElementById("admin-login-error");
    try {
      await call("/api/admin/session", { method: "POST", body: JSON.stringify({ token }) });
      setAdminToken(token.trim());
      error.hidden = true;
      document.getElementById("admin-login").hidden = true;
      document.getElementById("admin-app").hidden = false;
      await reload();
    } catch (err) {
      error.hidden = false;
      error.textContent = err.message;
    }
  });
  document.getElementById("admin-logout").onclick = () => {
    clearAdminToken();
    document.getElementById("admin-app").hidden = true;
    document.getElementById("admin-login").hidden = false;
    document.getElementById("admin-key").value = "";
  };
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.onclick = () => { tab = button.getAttribute("data-tab"); renderTab(); };
  });
}

function boot() {
  refreshRobots();
  window.addEventListener("hashchange", refreshRobots);
  if (!document.getElementById("admin-root")) return;
  shell();
  if (location.hash === "#admin") {
    const key = document.getElementById("admin-key");
    if (key) key.focus();
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
