const dock = document.querySelector(".contact-dock");
const footer = document.querySelector(".site-footer");
if (dock && footer && "IntersectionObserver" in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      dock.classList.toggle("is-hidden", entry.isIntersecting && entry.intersectionRatio > 0.35);
    });
  }, { threshold: [0, 0.35, 0.6] });
  observer.observe(footer);
}
