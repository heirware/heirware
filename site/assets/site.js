// heirware.org: optional motion. The page is complete without this file.
(() => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("motion");

  // run fn once for each element, the first time it scrolls into view
  const once = (els, fn, threshold) => {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        fn(e.target);
      }
    }, { threshold });
    els.forEach((el) => io.observe(el));
  };

  // sections rise into view; children of [data-stagger] one after another
  document.querySelectorAll("[data-stagger]").forEach((group) =>
    [...group.children].forEach((child, i) => child.style.setProperty("--i", i)));
  once(document.querySelectorAll("[data-reveal]"), (el) => el.classList.add("in"), 0.15);

  // the results count up
  const counters = document.querySelectorAll("[data-count]");
  counters.forEach((el) => {
    el.dataset.final = el.textContent;
    el.textContent = el.dataset.fmt.replace("{n}", "0");
  });
  once(counters, (el) => {
    const end = Number(el.dataset.count), start = performance.now(), duration = 900;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      el.textContent = el.dataset.fmt.replace("{n}", Math.round(end * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
      else el.textContent = el.dataset.final;
    };
    requestAnimationFrame(tick);
    setTimeout(() => (el.textContent = el.dataset.final), duration + 300); // never stuck at 0 if frames are throttled
  }, 0.6);

  // terminals print line by line
  const terms = document.querySelectorAll("pre[data-type]");
  terms.forEach((pre) => pre.classList.add("typing"));
  once(terms, (pre) => {
    const lines = pre.querySelectorAll(".ln");
    lines.forEach((line, i) => setTimeout(() => line.classList.add("on"), 110 * i));
    setTimeout(() => pre.classList.add("done"), 110 * lines.length);
  }, 0.35);
})();
