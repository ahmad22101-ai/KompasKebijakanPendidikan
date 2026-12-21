(function () {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var selector = ".page-section.active .surface-card, .page-section.active .feature-tile, #authGate .auth-card, #authGate .auth-feat";
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("motion-in");
      observer.unobserve(entry.target);
    });
  }, { root: null, rootMargin: "0px 0px -8% 0px", threshold: 0.08 });

  function arm() {
    if (document.body.classList.contains("no-animations")) return;
    document.querySelectorAll(selector).forEach(function (el) {
      if (el.classList.contains("motion-in") || el.classList.contains("motion-rise")) return;
      var top = el.getBoundingClientRect().top;
      if (top < window.innerHeight * 0.9 && top > -40) {
        el.classList.add("motion-in");
        return;
      }
      el.classList.add("motion-rise");
      observer.observe(el);
    });
  }

  function boot() {
    arm();
    var main = document.querySelector("main");
    if (main) {
      new MutationObserver(function () {
        requestAnimationFrame(arm);
      }).observe(main, { subtree: true, attributes: true, attributeFilter: ["class"] });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", arm);
})();
