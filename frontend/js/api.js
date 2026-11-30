export const MOCK = true;

const ENV_TOKEN = "";
const ORDERS_KEY = "kaktus-orders-v1";

let state = null;
let sessionToken = "";
const previews = new Map();

export function setAdminToken(token) {
  sessionToken = String(token || "");
}

export function clearAdminToken() {
  sessionToken = "";
}

export function isTestMode() {
  return MOCK && ENV_TOKEN === "";
}

export function resolveImage(url) {
  if (previews.has(url)) return previews.get(url);
  if (typeof url === "string" && (url.startsWith("/assets/") || url.startsWith("/uploads/"))) return url;
  return "";
}

export function constantTimeEqual(a, b) {
  const left = String(a);
  const right = String(b);
  const len = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < len; i += 1) {
    const ca = i < left.length ? left.charCodeAt(i) : 0;
    const cb = i < right.length ? right.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function assertNever(value) {
  throw new Error(`Неизвестный вариант: ${String(value)}`);
}

export function ekbParts(date = new Date()) {
  const shifted = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const pad = (n) => String(n).padStart(2, "0");
  return {
    year,
    month,
    day,
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    iso: `${year}-${pad(month)}-${pad(day)}`,
  };
}

export function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function isRealDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function slotStartMs(iso, hhmm) {
  const [year, month, day] = iso.split("-").map(Number);
  const [hours, minutes] = hhmm.split(":").map(Number);
  return Date.UTC(year, month - 1, day, hours - 5, minutes, 0, 0);
}

export function applyPricing(product, todayIso) {
  const next = { ...product };
  const enabled = product.discount_enabled === true;
  const type = product.discount_type;
  const startOk = !product.discount_start || product.discount_start <= todayIso;
  const endOk = !product.discount_end || product.discount_end >= todayIso;
  let active = false;
  let sale = Number(product.price);
  let label = "";
  if (enabled && startOk && endOk && (type === "percent" || type === "fixed")) {
    active = true;
    if (type === "percent") {
      sale = Math.round(Number(product.price) * (100 - Number(product.discount_value)) / 100);
      label = `−${product.discount_value}%`;
    } else if (type === "fixed") {
      sale = Number(product.price) - Number(product.discount_value);
      label = `−${product.discount_value} ₽`;
    } else {
      assertNever(type);
    }
  } else if (enabled && type && type !== "percent" && type !== "fixed") {
    assertNever(type);
  }
  sale = Math.max(0, Math.round(Number.isFinite(sale) ? sale : 0));
  next.sale_price = active ? sale : Number(product.price);
  next.discount_active = active;
  next.discount_label = active ? label : "";
  return next;
}

export function availabilityLine(product, delivery) {
  const branches = delivery.pickup || [];
  const ids = product.pickup_branches || [];
  const available = ids.length === 0 ? branches : branches.filter((branch) => ids.includes(branch.id));
  if (product.no_delivery) {
    const address = available.map((branch) => branch.address).filter(Boolean).join("; ") || "[…]";
    return `Без доставки — только самовывоз из студии: ${address}`;
  }
  const prices = (delivery.zones || []).map((zone) => zone.price).filter((price) => Number.isInteger(price));
  const minText = prices.length ? String(Math.min(...prices)) : "[…]";
  const freeText = Number.isInteger(delivery.free_from) ? String(delivery.free_from) : "[…]";
  const all = branches.length > 0 && available.length === branches.length;
  const where = all ? "всех студий" : `только студии ${available.map((branch) => branch.name).join(", ") || "[…]"}`;
  return `Доставка по Сургуту от ${minText} ₽, бесплатно от ${freeText} ₽. Самовывоз из ${where}`;
}

export function cartFacts(items, products, pickupList) {
  const rows = (items || []).map((item) => products.find((product) => product.id === item.product_id)).filter(Boolean);
  const pickupOnly = rows.some((product) => product.no_delivery);
  const studios = (pickupList || []).map((branch) => ({
    ...branch,
    ok: rows.length === 0 || rows.every((product) => {
      const list = product.pickup_branches || [];
      return list.length === 0 || list.includes(branch.id);
    }),
  }));
  return {
    rows,
    pickupOnly,
    studios,
    anyStudio: studios.some((studio) => studio.ok),
    missing: (items || []).length !== rows.length,
  };
}

export function checkWhen(dateIso, slotLabel, method, delivery, now = new Date()) {
  if (!dateIso) return { ok: false, field: "delivery_date", message: "Выберите дату" };
  if (!isRealDate(dateIso)) return { ok: false, field: "delivery_date", message: "Такой даты нет" };
  const today = ekbParts(now).iso;
  const last = addDays(today, Number(delivery.booking_days) - 1);
  if (dateIso < today || dateIso > last) {
    return { ok: false, field: "delivery_date", message: "Выберите дату в ближайшие 60 дней" };
  }
  if (!slotLabel) return { ok: false, field: "delivery_slot", message: "Выберите время" };
  const list = method === "pickup" ? delivery.pickup_slots : delivery.slots;
  const slot = (list || []).find((item) => item.label === slotLabel);
  if (!slot) return { ok: false, field: "delivery_slot", message: "Выберите время из списка" };
  const startMs = slotStartMs(dateIso, slot.start);
  if (startMs < now.getTime() + Number(delivery.lead_minutes) * 60 * 1000) {
    return { ok: false, field: "delivery_slot", message: "Это время уже недоступно: нужно не меньше 60 минут" };
  }
  return { ok: true, label: slot.label };
}

function digits(value) {
  return String(value || "").replace(/\D/g, "");
}

export function validateOrder(body, catalog, delivery, now = new Date()) {
  const fields = {};
  const products = (catalog.products || []).map((product) => applyPricing(product, ekbParts(now).iso));
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) fields.items = "Корзина пуста";
  items.forEach((item) => {
    const product = products.find((row) => row.id === item.product_id && !row.hidden);
    if (!product) fields.items = "В корзине есть недоступный товар";
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) fields.items = "Проверьте количество";
  });
  const method = body.delivery_method;
  if (method !== "delivery" && method !== "surprise" && method !== "pickup") {
    fields.delivery_method = "Выберите, как получить заказ";
  }
  const facts = cartFacts(items, products, delivery.pickup);
  if (facts.pickupOnly && method && method !== "pickup") {
    fields.delivery_method = "В корзине есть товар только для самовывоза";
  }
  if (method === "delivery") {
    const zone = (delivery.zones || []).find((item) => item.id === body.delivery_zone);
    if (!zone) fields.delivery_zone = "Выберите район доставки";
    if (!String(body.address || "").trim()) fields.address = "Укажите адрес доставки";
    if (body.recipient_self === false && digits(body.recipient_phone).length < 10) {
      fields.recipient_phone = "Укажите телефон получателя: не меньше 10 цифр";
    }
  } else if (method === "surprise") {
    const zone = (delivery.surprise_zones || []).find((item) => item.id === body.delivery_zone);
    if (!zone) fields.delivery_zone = "Выберите, куда везти сюрприз";
    if (digits(body.recipient_phone).length < 10) fields.recipient_phone = "Укажите телефон получателя: не меньше 10 цифр";
  } else if (method === "pickup") {
    const studio = facts.studios.find((item) => item.id === body.pickup_branch);
    if (!facts.anyStudio) fields.pickup_branch = "Товары из корзины есть в разных студиях. Выберите доставку или оформите отдельными заказами";
    else if (!studio || !studio.ok) fields.pickup_branch = "Выберите студию, где есть все товары";
  }
  if (method === "delivery" || method === "surprise" || method === "pickup") {
    const when = checkWhen(body.delivery_date, body.delivery_slot, method, delivery, now);
    if (!when.ok && !fields[when.field]) fields[when.field] = when.message;
  }
  if (digits(body.phone).length < 10) fields.phone = "Укажите телефон: не меньше 10 цифр";
  if (String(body.name || "").trim().length < 2) fields.name = "Имя — не короче 2 символов";
  const email = String(body.email || "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = "Проверьте почту: она нужна для чека";
  if (body.data_consent !== true) fields.data_consent = "Нужно согласие на обработку персональных данных";
  if (body.offer_accepted !== true) fields.offer_accepted = "Нужно принять оферту";
  const keys = Object.keys(fields);
  return { ok: keys.length === 0, fields, first: keys[0] || "" };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function readOrders(seed) {
  if (typeof sessionStorage === "undefined") return clone(seed);
  try {
    const raw = sessionStorage.getItem(ORDERS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (error) {
    /* seed below */
  }
  const fresh = clone(seed);
  sessionStorage.setItem(ORDERS_KEY, JSON.stringify(fresh));
  return fresh;
}

function writeOrders(orders) {
  state.orders = orders;
  if (typeof sessionStorage !== "undefined") sessionStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
}

async function load() {
  if (state) return state;
  const names = ["catalog.json", "delivery.json", "branches.json", "site.json", "orders.json"];
  const entries = await Promise.all(names.map(async (name) => {
    const response = await fetch(new URL(`mock/${name}`, document.baseURI));
    if (!response.ok) throw new Error(`Не прочитался ${name}`);
    return [name, await response.json()];
  }));
  const bag = Object.fromEntries(entries);
  state = {
    catalog: bag["catalog.json"],
    delivery: bag["delivery.json"],
    branches: bag["branches.json"],
    site: bag["site.json"],
    orders: readOrders(bag["orders.json"].orders || []),
    originalSite: clone(bag["site.json"]),
    media: (bag["catalog.json"].products || []).map((product) => ({
      url: product.image_url,
      name: product.title,
    })),
  };
  return state;
}

function priceCatalog(catalog) {
  const today = ekbParts().iso;
  return {
    categories: clone(catalog.categories).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "ru")),
    products: catalog.products.map((product) => applyPricing(product, today)),
  };
}

function publicSite(site) {
  return {
    hero_slides: clone(site.hero_slides || []),
    offers_image_url: site.offers_image_url || "",
    offers_image_alt: site.offers_image_alt || "",
  };
}

function bearer(headers) {
  const source = headers || {};
  const key = Object.keys(source).find((name) => name.toLowerCase() === "authorization");
  const value = key ? String(source[key]) : "";
  const match = /^Bearer\s+(.+)$/.exec(value);
  return match ? match[1] : "";
}

function tokenAccepted(presented) {
  if (ENV_TOKEN === "") {
    if (!isTestMode() || !sessionToken) return false;
    return constantTimeEqual(presented, sessionToken);
  }
  return constantTimeEqual(presented, ENV_TOKEN);
}

function fail(status, error, fields) {
  const err = new Error(error);
  err.status = status;
  err.fields = fields || null;
  return err;
}

function localImage(url) {
  return typeof url === "string" && (url.startsWith("/assets/") || url.startsWith("/uploads/") || previews.has(url));
}

function translit(value) {
  const map = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "j",
    к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
    х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  };
  const slug = String(value || "").toLowerCase().split("").map((char) => map[char] ?? char).join("")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "tovar";
}

function uniqueSlug(slug, products, currentId) {
  let next = slug;
  let n = 2;
  while (products.some((product) => product.slug === next && product.id !== currentId)) {
    next = `${slug}-${n}`;
    n += 1;
  }
  return next;
}

function charge(product) {
  const priced = applyPricing(product, ekbParts().iso);
  return priced.discount_active ? priced.sale_price : priced.price;
}

function deliveryPrice(method, zoneId, goods, delivery) {
  if (method === "pickup") return 0;
  const list = method === "surprise" ? delivery.surprise_zones : delivery.zones;
  const zone = (list || []).find((item) => item.id === zoneId);
  if (!zone || !Number.isInteger(zone.price)) return null;
  if (Number.isInteger(delivery.free_from) && goods >= delivery.free_from) return 0;
  return zone.price;
}

async function live(path, options) {
  const headers = { ...(options.headers || {}) };
  if (path.startsWith("/api/admin") && sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw fail(response.status, data.error || "Ошибка запроса", data.fields);
  return data;
}

async function mockHandle(path, options) {
  await load();
  const method = options.method || "GET";
  const url = new URL(path, "http://mock.local");
  const pathname = url.pathname.replace(/\/$/, "") || "/";
  const body = options.body ? (typeof options.body === "string" ? JSON.parse(options.body) : options.body) : {};
  const auth = bearer(options.headers);

  if (pathname === "/api/catalog" && method === "GET") return priceCatalog(state.catalog);
  if (pathname === "/api/delivery" && method === "GET") return clone(state.delivery);
  if (pathname === "/api/branches" && method === "GET") return clone(state.branches);
  if (pathname === "/api/site" && method === "GET") return publicSite(state.site);

  if (pathname === "/api/orders" && method === "POST") {
    const catalog = priceCatalog(state.catalog);
    const check = validateOrder(body, catalog, state.delivery);
    if (!check.ok) throw fail(400, "Проверьте поля", check.fields);
    const products = catalog.products;
    const items = body.items.map((item) => {
      const product = products.find((row) => row.id === item.product_id);
      const price = charge(product);
      return {
        product_id: product.id,
        title: product.title,
        quantity: item.quantity,
        price,
        image_url: product.image_url,
      };
    });
    const goods = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const fee = deliveryPrice(body.delivery_method, body.delivery_zone, goods, state.delivery);
    const numbers = state.orders.map((order) => Number(String(order.id).replace(/\D/g, ""))).filter((n) => Number.isInteger(n));
    const id = `K-${(numbers.length ? Math.max(...numbers) : 1000) + 1}`;
    const now = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const stamp = now.toISOString().replace("Z", "+05:00");
    const order = {
      id,
      created_at: stamp,
      payment_status: "pending",
      archived: false,
      name: String(body.name).trim(),
      phone: String(body.phone).trim(),
      email: String(body.email || "").trim(),
      address: body.delivery_method === "delivery" ? String(body.address || "").trim() : "",
      delivery_method: body.delivery_method,
      delivery_zone: body.delivery_method === "pickup" ? null : body.delivery_zone,
      delivery_price: fee,
      pickup_branch: body.delivery_method === "pickup" ? body.pickup_branch : null,
      recipient_self: body.delivery_method === "delivery" ? body.recipient_self !== false : false,
      recipient_phone: body.recipient_self !== false && body.delivery_method === "delivery"
        ? String(body.phone).trim()
        : String(body.recipient_phone || "").trim(),
      address_note: body.delivery_method === "surprise" ? String(body.address_note || body.address || "").trim() : "",
      delivery_date: body.delivery_date,
      delivery_slot: body.delivery_slot,
      comment: String(body.comment || "").trim(),
      items,
      goods_total: goods,
      total: fee === null ? null : goods + fee,
      data_consent: true,
      offer_accepted: true,
      consent_version: body.consent_version || "draft",
      privacy_version: body.privacy_version || "draft",
      offer_version: body.offer_version || "draft",
      consent_at: stamp,
    };
    writeOrders([order, ...state.orders]);
    return { success: true, order_id: id, test_mode: true };
  }

  if (pathname === "/api/admin/session" && method === "POST") {
    const token = String(body.token || "").trim();
    if (!token) throw fail(401, "Введите ключ");
    if (ENV_TOKEN === "" && !isTestMode()) throw fail(401, "Админ-API выключен");
    if (ENV_TOKEN !== "" && !constantTimeEqual(token, ENV_TOKEN)) throw fail(401, "Ключ не подошёл");
    sessionToken = token;
    return { ok: true, test_mode: isTestMode() };
  }

  if (pathname.startsWith("/api/admin")) {
    if (!tokenAccepted(auth)) throw fail(401, "Нужен ключ администратора");
  } else {
    throw fail(404, "Нет такого запроса");
  }

  if (pathname === "/api/admin/orders" && method === "GET") return { orders: clone(state.orders) };
  if (pathname === "/api/admin/site" && method === "GET") return clone(state.site);
  if (pathname === "/api/admin/media" && method === "GET") return { media: state.media.map((item) => ({ ...item, preview: resolveImage(item.url) })) };

  const archive = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/(archive|restore)$/);
  if (archive && method === "POST") {
    const order = state.orders.find((item) => item.id === decodeURIComponent(archive[1]));
    if (!order) throw fail(404, "Заказ не найден");
    order.archived = archive[2] === "archive";
    writeOrders(state.orders);
    return { ok: true };
  }

  if (pathname === "/api/admin/products" && method === "POST") {
    const saved = saveProduct(body, null);
    return { ok: true, product: applyPricing(saved, ekbParts().iso) };
  }
  const productPatch = pathname.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (productPatch && method === "PATCH") {
    const saved = saveProduct(body, decodeURIComponent(productPatch[1]));
    return { ok: true, product: applyPricing(saved, ekbParts().iso) };
  }
  const flags = pathname.match(/^\/api\/admin\/products\/([^/]+)\/flags$/);
  if (flags && method === "PATCH") {
    const product = state.catalog.products.find((item) => item.id === decodeURIComponent(flags[1]));
    if (!product) throw fail(404, "Товар не найден");
    ["hidden", "showcase", "featured", "no_delivery"].forEach((key) => {
      if (typeof body[key] === "boolean") product[key] = body[key];
    });
    if (Array.isArray(body.pickup_branches)) product.pickup_branches = body.pickup_branches.map(String);
    return { ok: true, product: applyPricing(product, ekbParts().iso) };
  }
  if (productPatch && method === "DELETE") {
    const id = decodeURIComponent(productPatch[1]);
    const before = state.catalog.products.length;
    state.catalog.products = state.catalog.products.filter((item) => item.id !== id);
    if (state.catalog.products.length === before) throw fail(404, "Товар не найден");
    return { ok: true };
  }

  if (pathname === "/api/admin/categories" && method === "POST") {
    return { ok: true, category: saveCategory(body, null) };
  }
  const categoryPatch = pathname.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (categoryPatch && method === "PATCH") return { ok: true, category: saveCategory(body, decodeURIComponent(categoryPatch[1])) };
  if (categoryPatch && method === "DELETE") {
    const id = decodeURIComponent(categoryPatch[1]);
    if (state.catalog.products.some((product) => product.category === id)) throw fail(400, "Удалить можно только пустую категорию");
    const before = state.catalog.categories.length;
    state.catalog.categories = state.catalog.categories.filter((item) => item.id !== id);
    if (state.catalog.categories.length === before) throw fail(404, "Категория не найдена");
    return { ok: true };
  }

  if (pathname === "/api/admin/site" && method === "PUT") {
    if (Array.isArray(body.hero_slides)) {
      body.hero_slides.forEach((slide) => {
        if (slide.image_url && !localImage(slide.image_url)) throw fail(400, "Адрес фото должен быть локальным");
        if (slide.mobile_image_url && !localImage(slide.mobile_image_url)) throw fail(400, "Адрес фото должен быть локальным");
      });
      state.site.hero_slides = body.hero_slides;
    }
    if ("offers_image_url" in body) {
      if (body.offers_image_url && !localImage(body.offers_image_url)) throw fail(400, "Адрес фото должен быть локальным");
      state.site.offers_image_url = body.offers_image_url || "";
    }
    if ("offers_image_alt" in body) state.site.offers_image_alt = String(body.offers_image_alt || "");
    return { ok: true, site: clone(state.site) };
  }
  if (pathname === "/api/admin/site/reset" && method === "POST") {
    state.site.hero_slides = clone(state.originalSite.hero_slides);
    state.site.offers_image_url = state.originalSite.offers_image_url;
    state.site.offers_image_alt = state.originalSite.offers_image_alt;
    return { ok: true, site: clone(state.site) };
  }
  if (pathname === "/api/admin/search" && method === "PUT") {
    state.site.search = {
      yandex: String(body.yandex || ""),
      google: String(body.google || ""),
    };
    return { ok: true, search: clone(state.site.search) };
  }
  if (pathname === "/api/admin/telegram" && method === "PUT") {
    const ids = String(body.ids || "").split(",").map((item) => item.trim()).filter(Boolean);
    if (ids.length > 10) throw fail(400, "Не больше 10 получателей");
    if (ids.some((id) => !/^\d+$/.test(id))) throw fail(400, "Telegram ID — только цифры, через запятую");
    state.site.telegram_ids = ids;
    return { ok: true, ids };
  }
  if (pathname === "/api/admin/telegram/test" && method === "POST") {
    const ids = state.site.telegram_ids || [];
    if (!ids.length) throw fail(400, "Сначала сохраните хотя бы один Telegram ID");
    return {
      ok: true,
      test_mode: true,
      results: ids.map((id) => ({
        id,
        ok: true,
        detail: "Тестовый режим: сообщение никуда не отправлялось",
      })),
    };
  }
  if (pathname === "/api/admin/media" && method === "POST") {
    const url = String(body.url || "");
    const preview = String(body.preview || "");
    if (!url.startsWith("/uploads/")) throw fail(400, "Адрес фото должен быть локальным");
    if (!preview.startsWith("data:image/")) throw fail(400, "Нет подготовленного фото");
    previews.set(url, preview);
    state.media.unshift({ url, name: body.name || "Загрузка" });
    return { ok: true, url, preview };
  }

  throw fail(404, "Нет такого запроса");
}

function saveProduct(body, id) {
  const title = String(body.title || "").trim();
  const price = Number(body.price);
  if (title.length < 2) throw fail(400, "Нужно название");
  if (!Number.isInteger(price) || price < 0) throw fail(400, "Цена — целое число рублей");
  if (!state.catalog.categories.some((category) => category.id === body.category)) throw fail(400, "Выберите категорию");
  const image = String(body.image_url || "");
  if (image && !localImage(image)) throw fail(400, "Адрес фото должен быть локальным");
  let product = id ? state.catalog.products.find((item) => item.id === id) : null;
  if (id && !product) throw fail(404, "Товар не найден");
  if (!product) {
    const nextId = `p-${Date.now()}`;
    product = {
      id: nextId,
      slug: uniqueSlug(translit(title), state.catalog.products, nextId),
      created_at: new Date().toISOString(),
      badge: null,
      image_thumb_url: image,
    };
    state.catalog.products.unshift(product);
  }
  product.title = title;
  product.category = body.category;
  product.price = price;
  product.description = String(body.description || "");
  product.image_url = image || "/assets/photos/placeholder.svg";
  product.image_thumb_url = product.image_url;
  product.image_alt = String(body.image_alt || "");
  product.seo_title = String(body.seo_title || "");
  product.seo_description = String(body.seo_description || "");
  product.hidden = body.hidden === true;
  product.showcase = body.showcase === true;
  product.featured = body.featured === true;
  product.no_delivery = body.no_delivery === true;
  product.pickup_branches = Array.isArray(body.pickup_branches) ? body.pickup_branches.map(String) : [];
  product.price_prefix = body.price_prefix === "от" ? "от" : "";
  product.flower_types = Array.isArray(body.flower_types) ? body.flower_types.map(String) : (product.flower_types || []);
  product.size = body.size || product.size || "M";
  product.is_new = body.is_new === true;
  product.discount_enabled = body.discount_enabled === true;
  product.discount_type = body.discount_type === "fixed" ? "fixed" : "percent";
  product.discount_value = Number.isInteger(Number(body.discount_value)) ? Number(body.discount_value) : 0;
  product.discount_start = body.discount_start || null;
  product.discount_end = body.discount_end || null;
  return product;
}

function saveCategory(body, id) {
  const name = String(body.name || "").trim();
  if (name.length < 2) throw fail(400, "Нужно название категории");
  const image = String(body.image_url || "");
  if (image && !localImage(image)) throw fail(400, "Адрес фото должен быть локальным");
  let category = id ? state.catalog.categories.find((item) => item.id === id) : null;
  if (id && !category) throw fail(404, "Категория не найдена");
  if (!category) {
    const nextId = translit(name);
    category = { id: uniqueSlug(nextId, state.catalog.categories.map((item) => ({ ...item, id: item.slug })), ""), slug: "" };
    category.slug = uniqueSlug(translit(name), state.catalog.categories, category.id);
    category.id = category.slug;
    state.catalog.categories.push(category);
  }
  category.name = name;
  category.description = String(body.description || "");
  category.position = Number.isInteger(Number(body.position)) ? Number(body.position) : 0;
  category.image_url = image;
  category.image_alt = String(body.image_alt || "");
  category.seo_h1 = String(body.seo_h1 || "");
  category.seo_title = String(body.seo_title || "");
  category.seo_description = String(body.seo_description || "");
  category.seo_text = String(body.seo_text || "");
  return clone(category);
}

export async function api(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const headers = { Accept: "application/json", ...(options.headers || {}) };
  if (options.body && !headers["Content-Type"] && !headers["content-type"]) headers["Content-Type"] = "application/json";
  if (path.startsWith("/api/admin") && sessionToken && !bearer(headers)) headers.Authorization = `Bearer ${sessionToken}`;
  const next = { ...options, method, headers };
  if (!MOCK) return live(path, next);
  return mockHandle(path, next);
}
