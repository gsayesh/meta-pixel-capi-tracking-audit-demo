(function () {
  "use strict";
  const engine = window.PixelAudit, data = window.AUDIT_DATA, meta = data.meta;
  const world = { meta, orders: engine.unpack(data), tests: data.tests, funnel: data.funnel };
  const AS_FOUND = 1023, REPAIRED = 0;

  const kept = new Map();
  function audit(mask) {
    if (!kept.has(mask)) {
      for (const old of kept.keys()) if (kept.size > 12 && old !== AS_FOUND && old !== REPAIRED) kept.delete(old);
      kept.set(mask, engine.audit(world, mask));
    }
    return kept.get(mask);
  }

  function fill(node, props, children) {
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "on") for (const [type, handler] of Object.entries(value)) node.addEventListener(type, handler);
      else if (key === "vars") for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
      else node.setAttribute(key, value === true ? "" : value);
    }
    node.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }
  const build = (tag, props, ...children) => fill(document.createElement(tag), props, children);
  const draw = (tag, props, ...children) => fill(document.createElementNS("http://www.w3.org/2000/svg", tag), props, children);

  const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
  const cents = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const count = (n) => whole.format(n);
  const pounds = (pence) => (pence < 0 ? "−" : "") + "£" + whole.format(Math.abs(pence) / 100);
  const signed = (pence) => (pence > 0 ? "+" : "") + pounds(pence);
  const exact = (pence) => "£" + cents.format(pence / 100);
  const plural = (n, one, many) => `${count(n)} ${n === 1 ? one : many}`;

  const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const two = (n) => String(n).padStart(2, "0");
  const date = (t) => { const d = new Date(t * 1000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
  const clock = (t, seconds) => {
    const d = new Date(t * 1000);
    return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${seconds ? ":" + two(d.getUTCSeconds()) : ""}`;
  };
  const when = (t, seconds) => `${date(t)}, ${clock(t, seconds)}`;
  function span(seconds) {
    if (seconds < 120) return `${seconds} s`;
    if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
    if (seconds < 172800) return `${Math.round(seconds / 3600)} h`;
    return `${(seconds / 86400).toFixed(1)} days`;
  }

  const ICONS = { ok: "M3.2 8.6l3.1 3.1 6.5-7", no: "M4 4l8 8M12 4l-8 8", next: "M6 3.5L10.5 8 6 12.5", back: "M10 3.5L5.5 8 10 12.5" };
  const icon = (name) => draw("svg", { class: name, viewBox: "0 0 16 16", "aria-hidden": "true" }, draw("path", { d: ICONS[name] }));

  function choice(options, current, onChange, label) {
    const box = build("div", { class: "seg", role: "group", "aria-label": label });
    const set = (value) => { for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.value === String(value))); };
    for (const [value, name] of options) {
      box.append(build("button", { type: "button", "data-value": value, on: { click: () => { set(value); onChange(value); } } }, name));
    }
    set(current);
    box.select = set;
    return box;
  }

  window.UI = {
    engine, data, meta, world, audit, AS_FOUND, REPAIRED, build, draw, icon, choice, count, pounds, signed, exact, plural, date, clock, when, span,
    words: data.words,
  };
})();
