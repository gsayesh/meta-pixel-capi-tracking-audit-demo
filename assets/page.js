(function () {
  "use strict";
  const { data, meta, audit, AS_FOUND, REPAIRED, build, icon, choice, count, pounds, exact, when } = window.UI;
  const { Charts, Evidence, Lab } = window;
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const goTo = (node) => node.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });


  function summary(mask) {
    const result = audit(mask), s = result.summary;
    const credit = result.results.reduce((sum, r) => sum + (r.creditCause ? r.order.total : 0), 0);
    Charts.bridge($("hero-bridge"), result);
    $("hero-verb").textContent = mask === AS_FOUND ? "saw" : "sees";
    $("hero-seen").textContent = pounds(s.revenue_counted);
    $("hero-under").replaceChildren(...(mask === AS_FOUND
      ? ["Not in this sum: ", build("b", null, `${pounds(credit)} of sales`), " that no ad gets credit for, because customer data was ",
        link("hash", "scrambled wrongly"), " or ", link("match", "not sent"), ", and ",
        build("b", null, `${count(data.leaks)} email addresses`), " ", link("pii", "sent openly"), "."]
      : ["In the simulation the repaired setup reports every order it may report. "
        + `The ${count(s.declined)} orders of customers who declined tracking stay out.`]));
    const missing = s.orders_missing + s.declined;
    const tiles = {
      right: [count(s.orders_right), `of ${count(s.orders)}: once, with the right amount`],
      counted: [count(s.purchases_counted), s.orders_missing || s.extra_purchases
        ? `${count(missing)} orders missing (${count(s.declined)} declined tracking), ${count(s.extra_purchases)} counted too often`
        : `${count(s.declined)} orders left out on purpose: the customers declined tracking`],
      roas: [s.roas_shown.toFixed(2), `real: ${s.roas.toFixed(2)}${s.roas_shown < 1 && s.roas > 1 ? ". The ads look like a loss." : ""}`],
      merged: [count(s.pairs_merged), `of ${count(s.pairs)} sales reported by both sides`],
      strength: [String(s.strength), "of 100. Our measure, not Meta's Event Match Quality."],
    };
    for (const tile of $("hero-strip").children) tiles[tile.dataset.key].forEach((t, i) => { tile.children[i + 1].textContent = t; });
    for (const b of $("hero-switch").children) b.setAttribute("aria-pressed", String(Number(b.dataset.mask) === mask));
  }
  const link = (fault, text) => build("a", { href: `#finding-${fault}` }, text);
  $("hero-switch").addEventListener("click", (event) => { const b = event.target.closest("button"); if (b) summary(Number(b.dataset.mask)); });


  let dayMode = "count";
  function dayChart() {
    const figure = $("days-chart");
    if (!figure.firstChild) {
      const modes = choice([["count", "Purchases"], ["revenue", "Revenue"]], dayMode, (m) => { dayMode = m; dayChart(); }, "What the columns show");
      figure.append(build("div", { class: "chart-head" }, Charts.legend(Charts.DAY_KEYS), modes), build("div", { class: "plot" }),
        build("ol", { class: "marks" }, Charts.MARKS.map((m) => build("li", null, build("b", null, m.short), " ", m.name))),
        Charts.dayTable(audit(AS_FOUND)));
    }
    Charts.days(figure, audit(AS_FOUND), { mode: dayMode, marks: true });
  }
  function beforeAfter() {
    const most = Math.max(...audit(AS_FOUND).days.map((d) => Math.max(d.revenue, d.revenue_counted)));
    for (const [id, mask, title] of [["before-chart", AS_FOUND, "As found"], ["after-chart", REPAIRED, "Repaired"]]) {
      const figure = $(id), s = audit(mask).summary;
      if (!figure.firstChild) {
        const keys = [["k-real", "in the shop"], ["k-seen", "known to the platform"], ...(mask ? [["k-again", "counted too often"]] : [])];
        figure.append(build("figcaption", null, build("b", null, title), ` ${pounds(s.revenue_counted)} of ${pounds(s.revenue)}`),
          build("div", { class: "plot" }), Charts.legend(keys));
      }
      Charts.days(figure, audit(mask), { mode: "revenue", height: 230, max: most, label: `Revenue per day, ${title.toLowerCase()}` });
    }
  }


  function proof(box) {
    if (!box.firstChild) box.append(...Evidence.PROOFS[box.dataset.evidence](box.dataset.examples.split(" ")));
    for (const node of box.children) if (node.whenVisible) node.whenVisible();
  }
  for (const finding of document.querySelectorAll(".finding")) {
    const box = finding.querySelector(".evidence");
    if (finding.open) proof(box);
    finding.addEventListener("toggle", () => { if (finding.open) proof(box); });
  }
  function openFinding(hash) {
    const finding = hash.startsWith("#finding-") && $(hash.slice(1));
    if (finding) { finding.open = true; goTo(finding); }
    return Boolean(finding);
  }


  const inspector = (() => {
    const root = $("inspector"), PAGE = innerWidth < 641 ? 5 : 9;
    const FILTERS = [
      ["all", "All orders", () => true], ["missing", "Missing", (r) => r.status === "missing"],
      ["twice", "Counted too often", (r) => r.extras.length > 0], ["amount", "Wrong amount", (r) => r.gap !== 0],
      ["credit", "No ad gets the credit", (r) => r.creditCause !== ""],
      ["right", "Right", (r) => r.status === "reported" && !r.gap && !r.extras.length],
      ["declined", "Declined tracking", (r) => r.status === "declined"]];
    let setup = "found", own = AS_FOUND, mask = AS_FOUND, filter = "twice", page = 0, chosen = null;

    const setups = choice([["found", "As found"], ["repaired", "Repaired"], ["own", "Your switches"]], setup, (v) => { use(v); refresh(); },
      "Which setup the orders went through");
    const chips = build("div", { class: "chips", role: "group", "aria-label": "Filter the orders" }), list = build("ol", { class: "orders" });
    const pager = build("div", { class: "pager" }), detail = build("article", { class: "detail" });
    root.append(build("div", { class: "ins-top" }, setups, chips),
      build("div", { class: "ins-body" }, build("div", { class: "ins-list" }, list, pager), detail));

    function use(name) { setup = name; mask = { found: AS_FOUND, repaired: REPAIRED, own }[name]; }
    const matches = (key) => audit(mask).results.filter(FILTERS.find((f) => f[0] === key)[2]);
    const pick = (key) => { filter = key; chosen = null; refresh(); };

    function refresh(keepPage) {
      const found = matches(filter), held = root.contains(document.activeElement) ? document.activeElement.dataset.spot : null;
      if (!found.length && filter !== "all") { filter = "all"; return refresh(); }
      if (!keepPage) page = Math.max(0, Math.floor(found.findIndex((r) => r.order.index === chosen) / PAGE));
      const pages = Math.ceil(found.length / PAGE);
      page = Math.min(page, pages - 1);
      if (chosen === null || !found.some((r) => r.order.index === chosen)) chosen = found[page * PAGE].order.index;
      chips.replaceChildren(...FILTERS.map(([key, name]) => {
        const n = matches(key).length;
        const props = { type: "button", "data-spot": key, "aria-pressed": String(key === filter), disabled: n === 0, on: { click: () => pick(key) } };
        return build("button", props, name, " ", build("span", null, count(n)));
      }));
      const on = chips.querySelector("[aria-pressed='true']");
      chips.scrollLeft = on.offsetLeft - chips.offsetLeft - 18;
      const choose = (r) => { chosen = r.order.index; refresh(true); if (innerWidth < 900) goTo(detail); };
      list.replaceChildren(...found.slice(page * PAGE, (page + 1) * PAGE).map((r) => {
        const current = r.order.index === chosen ? "true" : null;
        return build("li", null, build("button", { type: "button", "data-spot": r.order.id, "aria-current": current, on: { click: () => choose(r) } },
          build("i", { class: `state ${Evidence.story(r, mask)[0]}`, "aria-hidden": "true" }), build("b", null, r.order.id),
          build("span", null, when(r.order.at)), build("span", { class: "sum" }, exact(r.order.total))));
      }));
      const turn = (to, name, glyph) => build("button", { type: "button", "data-spot": glyph, "aria-label": name, disabled: to < 0 || to >= pages,
        on: { click: () => { page = to; refresh(true); } } }, icon(glyph));
      const range = `${count(page * PAGE + 1)}–${count(Math.min(found.length, (page + 1) * PAGE))} of ${count(found.length)}`;
      pager.replaceChildren(turn(page - 1, "Previous orders", "back"), build("span", null, range), turn(page + 1, "Next orders", "next"));
      show(audit(mask).results[chosen]);
      if (held) {
        const spot = (name) => root.querySelector(`[data-spot="${name}"]:enabled`);
        (spot(held) || spot(held === "next" ? "back" : "next") || spot(filter)).focus({ preventScroll: true });
      }
    }

    function show(r) {
      const o = r.order, [tone, head, why] = Evidence.story(r, mask);
      const facts = [["Sold", when(o.at)], ["Amount", exact(o.total)], ["Paid by", Evidence.paidOn(o)], ["Browser", meta.browsers[o.browser].name],
        ["Came from", meta.sources[o.source]]];
      const goods = o.lines.map(([i, n]) => `${n > 1 ? `${n} × ` : ""}${meta.products[i]}`).join(", ");
      const events = r.events.length ? Evidence.compare(r)
        : build("p", { class: "nothing" }, "No event in the browser log. No event in the server log.");
      const sent = r.events.length
        ? build("details", { class: "raw" }, build("summary", null, "Show the events as they were sent"), raw(r)) : null;
      detail.replaceChildren(...[build("header", null, build("h3", null, `Order ${o.id}`), build("p", { class: "goods" }, goods)),
        build("p", { class: `verdict ${tone}` }, build("b", null, head), " ", why),
        build("dl", { class: "facts" }, facts.map(([k, v]) => build("div", null, build("dt", null, k), build("dd", null, v)))),
        events, sent].filter(Boolean));
    }

    function raw(r) {
      const o = r.order, sent = (e) => (typeof e.value === "string" ? `"${e.value}"` : String(e.value));
      const url = (e) => `https://${meta.shopHost}/thank-you?order=${o.id}${e.leaky ? "&email=•••••%40•••••" : ""}`;
      const hash = (state, i) => (state === "typed" ? o.hashes[i] : o.hashes[i + 1]) + "…";
      const person = { fn: "(hash)", ln: "(hash)", ct: "(hash)", zp: "(hash)", country: "(hash)", external_id: "(hash)" };
      const pixel = (e) => {
        const user = [e.email && `em: "${hash(e.email, 0)}"`, e.phone && `ph: "${hash(e.phone, 2)}"`].filter(Boolean);
        return `fbq("init", "${meta.pixelId}", { ${user.join(", ")} });\nfbq("track", "Purchase", {\n`
          + `  value: ${sent(e)}, currency: "${e.currency}", order_id: "${o.id}"\n}, { eventID: "${e.id}" });\n\n// page: ${url(e)}`;
      };
      const request = (e) => JSON.stringify({
        ...(e.test ? { test_event_code: meta.testCode } : {}),
        data: [{
          event_name: "Purchase", event_time: e.at, event_id: e.id, action_source: "website", event_source_url: url(e),
          user_data: {
            client_ip_address: "192.0.2.…", client_user_agent: "Mozilla/5.0 …", ...(e.email ? { em: hash(e.email, 0) } : {}),
            ...(e.phone ? { ph: hash(e.phone, 2) } : {}), ...(e.person ? person : {}), ...(e.fbp ? { fbp: o.fbp } : {}),
            ...(e.fbc ? { fbc: `fb.1.${(o.at - o.clickAge) * 1000}.${o.click}` } : {}),
          },
          custom_data: { value: e.value, currency: e.currency, order_id: o.id },
        }],
      }, null, 2);
      return build("div", { class: "rawbox" }, r.events.map((e) => {
        const name = e.side === "browser" ? `Browser pixel${e.load ? `, load ${e.load + 1}` : ""}` : "Conversions API request";
        return build("div", null, build("h4", null, name), build("pre", null, build("code", null, e.side === "browser" ? pixel(e) : request(e))));
      }));
    }

    return {
      open(id, from) {
        const r = Evidence.resultOf(id, Number(from));
        const kind = r.extras.length ? "twice" : r.status === "missing" ? "missing" : r.gap ? "amount" : r.creditCause ? "credit" : "all";
        use(Number(from) === AS_FOUND ? "found" : "repaired"); filter = kind; chosen = r.order.index;
        page = Math.floor(matches(kind).findIndex((x) => x.order.index === chosen) / PAGE);
        setups.select(setup);
        refresh(true);
      },
      follow(next) { own = next; if (setup === "own") { use("own"); refresh(true); } },
    };
  })();


  (function hashing() {
    const root = $("hash-demo"), people = build("div", { class: "people", role: "group", "aria-label": "Invented customers" });
    const out = build("div", { class: "hashes", role: "status" });
    root.append(people, out);
    const clean = {
      email: (t) => t.trim().toLowerCase(),
      phone: (t) => t.replace("(0)", "").replace(/\D/g, "").replace(/^00/, "").replace(/^0/, meta.dialCode),
    };
    const visible = (t) => [...t].map((c) => (c === " " ? build("span", { class: "gap", title: "space" }, "·") : c));
    async function sha256(t) {
      const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    }
    const line = (label, value, hash, tone) => build("div", { class: "h-line" }, build("span", { class: "h-label" }, label),
      build("span", { class: "h-text" }, value), build("code", { class: tone }, hash.match(/.{8}/g).map((g) => build("span", null, g))));
    async function pick(person, button) {
      for (const b of people.children) b.setAttribute("aria-pressed", String(b === button));
      const blocks = await Promise.all([["Email", "email"], ["Phone", "phone"]].map(async ([name, field]) => {
        const typed = person[field], cleaned = clean[field](typed), [a, b] = await Promise.all([sha256(typed), sha256(cleaned)]), same = a === b;
        const result = same ? "Same hash: the platform can match this customer." : "Different hash: the platform finds nobody.";
        return build("section", null, build("h3", null, name), line("As typed", visible(typed), a, same ? "good" : "bad"),
          line("Cleaned", cleaned, b, "good"), build("p", { class: `h-result ${same ? "good" : "bad"}` }, icon(same ? "ok" : "no"), result));
      }));
      out.replaceChildren(...blocks);
    }
    if (!(window.crypto && crypto.subtle)) {
      out.append(build("p", null, "This browser offers SHA-256 only over a secure connection (https)."));
      return;
    }
    data.people.forEach((p) => people.append(build("button", { type: "button", on: { click: (event) => pick(p, event.currentTarget) } },
      build("b", null, p.name), build("span", null, p.note))));
    pick(data.people[0], people.firstChild);
  })();


  summary(AS_FOUND);
  dayChart();
  beforeAfter();
  inspector.open(document.querySelector("[data-evidence='dedup']").dataset.examples.split(" ")[0], AS_FOUND);
  const lab = Lab.lab($("lab"), (mask) => inspector.follow(mask));

  const menu = document.querySelector(".menu");
  document.addEventListener("pointerdown", (event) => { if (!menu.contains(event.target)) menu.open = false; });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.open) { menu.open = false; menu.firstElementChild.focus(); }
  });

  document.addEventListener("click", (event) => {
    const a = event.target.closest("a[href^='#']");
    if (!a) return;
    const href = a.getAttribute("href");
    menu.open = false;
    if (a.dataset.order) {
      event.preventDefault(); inspector.open(a.dataset.order, a.dataset.mask); goTo($("orders")); history.pushState(null, "", "#orders");
    } else if (href.startsWith("#finding-")) {
      event.preventDefault(); openFinding(href); history.pushState(null, "", href);
    }
  });
  addEventListener("popstate", () => openFinding(location.hash));
  openFinding(location.hash);

  let width = innerWidth, waiting;
  addEventListener("resize", () => {
    if (innerWidth === width) return;
    width = innerWidth;
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      dayChart(); beforeAfter(); lab.redraw();
      document.querySelectorAll(".finding[open] .evidence").forEach(proof);
    }, 120);
  });
  document.documentElement.classList.add("ready");
})();
