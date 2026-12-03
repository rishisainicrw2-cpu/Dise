// IMPORTANT: Replace this placeholder with the institute's WhatsApp number.
 // Use country code + number, without +, spaces or dashes. Example format: 91XXXXXXXXXX
const WHATSAPP_NUMBER = "919664161462";

const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");

menuToggle.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  menuToggle.textContent = isOpen ? "✕" : "☰";
});

mainNav.querySelectorAll("a").forEach(link => {
  link.addEventListener("click", () => {
    mainNav.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.textContent = "☰";
  });
});

document.getElementById("year").textContent = new Date().getFullYear();

document.getElementById("enquiryForm").addEventListener("submit", event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const name = String(form.get("name")).trim();
  const phone = String(form.get("phone")).trim();
  const studentClass = String(form.get("class"));
  const subject = String(form.get("subject"));

  if (WHATSAPP_NUMBER.includes("X")) {
    document.getElementById("formStatus").textContent =
      "Please add the institute's WhatsApp number in script.js before using this form.";
    return;
  }

  const message = [
    "Hello DISE Coaching Institute,",
    "I would like to enquire about admission.",
    `Name: ${name}`,
    `Mobile: ${phone}`,
    `Class: ${studentClass}`,
    `Subject: ${subject}`,
    "Please share the batch and fee details. Thank you."
  ].join("\n");

  const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank", "noopener,noreferrer");
});


// Scroll-triggered reveal animations. Content remains visible if the browser
// does not support IntersectionObserver or the visitor prefers reduced motion.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!reduceMotion && "IntersectionObserver" in window) {
  const revealTargets = document.querySelectorAll(
    ".section-heading, .value-card, .class-card, .subject-card, .contact-copy, .enquiry-form, .quick-strip > div"
  );
  revealTargets.forEach((element, index) => {
    element.classList.add("reveal");
    if (index % 4 === 1) element.classList.add("reveal-delay-1");
    if (index % 4 === 2) element.classList.add("reveal-delay-2");
    if (index % 4 === 3) element.classList.add("reveal-delay-3");
  });

  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.14, rootMargin: "0px 0px -35px 0px" });

  revealTargets.forEach(element => revealObserver.observe(element));
}
