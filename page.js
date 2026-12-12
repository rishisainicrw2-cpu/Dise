// Shared behaviour for the generated SEO pages (mobile menu, year, Google Analytics if configured).
(() => {
  const t = document.getElementById("menuToggle"), n = document.getElementById("mainNav");
  if (t && n) t.addEventListener("click", () => { const o = n.classList.toggle("open"); t.setAttribute("aria-expanded", String(o)); });
  const y = document.getElementById("year"); if (y) y.textContent = new Date().getFullYear();
})();
