const root = document.querySelector(".hero");
if (root) {
  const slides = [...root.querySelectorAll(".hero-slide")];
  const dots = root.querySelector(".hero-dots");
  const pauseBtn = root.querySelector("[data-hero-pause]");
  let index = Math.max(0, slides.findIndex((slide) => slide.classList.contains("is-active")));
  let timer = 0;
  let paused = false;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function show(next) {
    index = (next + slides.length) % slides.length;
    slides.forEach((slide, i) => slide.classList.toggle("is-active", i === index));
    if (dots) {
      [...dots.children].forEach((dot, i) => dot.setAttribute("aria-current", i === index ? "true" : "false"));
    }
  }

  function stop() {
    window.clearInterval(timer);
    timer = 0;
  }

  function play() {
    stop();
    if (reduce || paused || slides.length < 2) return;
    timer = window.setInterval(() => show(index + 1), 6000);
  }

  if (dots) {
    [...dots.children].forEach((dot, i) => {
      dot.addEventListener("click", () => show(i));
    });
  }
  if (pauseBtn) {
    pauseBtn.addEventListener("click", () => {
      paused = !paused;
      pauseBtn.setAttribute("aria-pressed", paused ? "true" : "false");
      pauseBtn.textContent = paused ? "Запустить" : "Пауза";
      if (paused) stop();
      else play();
    });
  }
  root.addEventListener("mouseenter", stop);
  root.addEventListener("mouseleave", play);
  root.addEventListener("focusin", stop);
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget)) play();
  });
  play();
}

const mapBox = document.getElementById("map-box");
const mapShow = document.getElementById("map-show");
if (mapBox && mapShow) {
  let loaded = false;
  function loadMap() {
    if (loaded) return;
    loaded = true;
    const lat = mapBox.getAttribute("data-lat");
    const lng = mapBox.getAttribute("data-lng");
    const src = `https://yandex.ru/map-widget/v1/?ll=${encodeURIComponent(lng)}%2C${encodeURIComponent(lat)}&z=16&pt=${encodeURIComponent(`${lng},${lat},pm2gnm`)}&lang=ru_RU`;
    const frame = document.createElement("iframe");
    frame.title = "Кактус на карте: проспект Ленина, 18";
    frame.src = src;
    frame.loading = "lazy";
    mapBox.replaceChildren(frame);
  }
  mapShow.addEventListener("click", loadMap);
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        loadMap();
        observer.disconnect();
      }
    }, { rootMargin: "120px" });
    observer.observe(mapBox);
  }
}
