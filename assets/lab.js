(function () {
  "use strict";
  const { engine, audit, AS_FOUND, REPAIRED, build, icon, count, pounds, plural, words, data } = window.UI;
  const { KEYS, maskOf } = engine;
  const RANKED = [...document.querySelectorAll(".finding")].map((f) => f.id.replace("finding-", ""));
  const without = (...fixed) => maskOf(KEYS.filter((k) => !fixed.includes(k)));

  const PRESETS = [
    [AS_FOUND, "As found"],
    [without("dedup"), "Only the event id repaired"],
    [without("hosted", "blocked"), "More server events, no shared id"],
    [without("hosted", "blocked", "dedup", "reload", "value", "test", "pii", "late"), "All sales sent, no customer data"],
    [REPAIRED, "Everything repaired"],
  ];

  function remarks(result) {
    const { on, summary: s, bridge } = result, out = [];
    const orders = (k) => (bridge[k] || { orders: 0 }).orders, share = s.revenue_counted / s.revenue;
    if (result.mask === REPAIRED) {
      return [`What is left of the gap, ${pounds(s.declined_revenue)}, is the ${count(s.declined)} orders of customers who declined tracking. `
        + "It should stay."];
    }
    if (s.extra_purchases > 100 && share > 0.88 && share < 1.05) {
      out.push(`The total looks right, and it is a coincidence: ${count(s.extra_purchases)} purchases too many make up for the sales that are `
        + `missing or have no amount. ${count(s.orders_right)} of ${count(s.orders)} orders are reported correctly.`);
    } else if (s.extra_purchases > 100 && s.orders_missing > 100) {
      out.push(`${count(s.orders_missing)} orders are missing because of a fault and ${count(s.extra_purchases)} purchases are counted too often. `
        + "The two errors hide each other, so the number of purchases looks better than it is.");
    }
    if (on.dedup && !on.blocked) {
      out.push(`More server events without a shared id mean more double counts: ${plural(orders("dedup"), "sale is", "sales are")} now `
        + "counted twice. The id has to come first.");
    }
    if (share > 1.05) out.push(`The platform now reports ${pounds(s.revenue_counted - s.revenue)} more than the shop sold.`);
    if (!on.dedup && on.late && orders("late")) {
      out.push("The ids match, but the server's late copies arrive after the 48-hour limit. "
        + `${plural(orders("late"), "order is", "orders are")} still missing or counted twice because of it.`);
    }
    const unnamed = result.results.reduce((sum, r) => sum + (r.creditCause ? r.order.total : 0), 0);
    if (unnamed > 2_000_000) {
      out.push(`${pounds(unnamed)} of sales from ads arrive without anything that says who bought. They are counted, but no ad gets the credit, `
        + "and the ads look worse than they are.");
    }
    if (!on.dedup && on.reload) {
      out.push(`The shared id also catches most reloads. ${plural(orders("reload"), "order", "orders")} reopened after more than 48 hours still `
        + `${orders("reload") === 1 ? "counts" : "count"} again.`);
    }
    if (!out.length) out.push(`${count(s.orders_right)} of ${count(s.orders)} orders are reported once and with the right amount.`);
    return out.slice(0, 2);
  }

  function cost(result, key) {
    const f = result.findings.find((x) => x.fault === key);
    if (!f) return result.on[key] ? ["", "nothing found"] : ["ok", "fixed"];
    if (key === "pii") return ["", `${count(data.leaks)} addresses`];
    if (Math.abs(f.effect) >= f.credit && f.effect) return [f.effect < 0 ? "lost" : "extra", (f.effect > 0 ? "+" : "") + pounds(f.effect)];
    if (f.credit) return ["credit", `${pounds(f.credit)} not credited`];
    return ["", `${count(f.orders)} orders, total unchanged`];
  }

  const TILES = [
    ["right", "Orders right"], ["count", "Purchases counted"], ["roas", "ROAS shown (our estimate)"], ["merged", "Deduplicated"],
    ["strength", "Matching strength"],
  ];

  function lab(root, onChange) {
    let mask = AS_FOUND;
    const presets = build("div", { class: "presets", role: "group", "aria-label": "Ready-made mixes" },
      PRESETS.map(([m, name]) => build("button", { type: "button", "data-mask": m, on: { click: () => set(m) } }, name)));
    const switches = new Map(RANKED.map((key) => {
      const value = build("span", { class: "s-cost" });
      const flip = () => set(mask ^ (1 << KEYS.indexOf(key)));
      const button = build("button", { type: "button", class: "switch", role: "switch", on: { click: flip } },
        build("i", { class: "knob", "aria-hidden": "true" }), build("span", { class: "s-name" }, words[key].label), value);
      return [key, { button, value }];
    }));

    const real = build("i"), seen = build("i"), again = build("i"), shown = build("b"), realValue = build("b");
    const bars = build("div", { class: "two" },
      build("div", { class: "two-row book" }, build("span", null, "Order book"), build("span", { class: "two-track" }, real), realValue),
      build("div", { class: "two-row platform" }, build("span", null, "Ad platform"), build("span", { class: "two-track" }, seen, again), shown));
    const tiles = Object.fromEntries(TILES.map(([k, name]) => [k, {
      box: build("div", null, build("dt", null, name)), value: build("dd"), note: build("dd", { class: "small" }),
    }]));
    for (const t of Object.values(tiles)) t.box.append(t.value, t.note);
    const remark = build("div", { class: "remarks", role: "status" }), chart = build("figure", { class: "chart" });
    const head = build("p", { class: "s-head" }, build("span", null, "Fault"), build("span", null, "What the audit finds"));
    const legend = window.Charts.legend([["k-real", "in the shop"], ["k-seen", "known to the platform"], ["k-again", "counted too often"]]);

    root.append(presets, build("div", { class: "board" },
      build("div", { class: "switches" }, head, [...switches.values()].map((x) => x.button)),
      build("div", { class: "panel" }, build("div", { class: "sticky" }, bars), remark,
        build("dl", { class: "tiles" }, Object.values(tiles).map((t) => t.box)),
        build("div", { class: "chart-head" }, build("h3", null, "Revenue per day"), legend), chart)));

    function set(next) {
      mask = next;
      const result = audit(mask), s = result.summary, top = Math.max(s.revenue, s.revenue_counted);
      const extra = result.days.reduce((sum, d) => sum + d.revenue_extra, 0);
      for (const b of presets.children) b.setAttribute("aria-pressed", String(Number(b.dataset.mask) === mask));
      for (const [key, { button, value }] of switches) {
        const [tone, text] = cost(result, key);
        button.setAttribute("aria-checked", String(result.on[key]));
        value.className = `s-cost ${tone}`;
        value.replaceChildren(...(tone === "ok" ? [icon("ok"), text] : [text]));
      }
      real.style.setProperty("--size", (100 * s.revenue) / top);
      seen.style.setProperty("--size", (100 * (s.revenue_counted - extra)) / top);
      again.style.setProperty("--size", (100 * extra) / top);
      realValue.textContent = pounds(s.revenue);
      shown.textContent = pounds(s.revenue_counted);
      const put = (k, value, note) => { tiles[k].value.textContent = value; tiles[k].note.textContent = note; };
      put("right", count(s.orders_right), `of ${count(s.orders)}`);
      put("count", count(s.purchases_counted), s.orders_missing || s.extra_purchases
        ? `${count(s.orders_missing + s.declined)} missing (${count(s.declined)} declined), ${count(s.extra_purchases)} too often`
        : `${count(s.declined)} left out: they declined tracking`);
      put("roas", s.roas_shown.toFixed(2), `real: ${s.roas.toFixed(2)}`);
      put("merged", count(s.pairs_merged), `of ${count(s.pairs)} pairs`);
      put("strength", String(s.strength), "of 100, our measure");
      remark.replaceChildren(...remarks(result).map((t) => build("p", null, t)));
      const most = Math.max(...audit(AS_FOUND).days.map((d) => d.revenue), ...result.days.map((d) => d.revenue_counted));
      if (chart.clientWidth) {
        window.Charts.days(chart, result, { mode: "revenue", height: 220, max: most, label: "Revenue per day, in the shop and as counted" });
      }
      onChange(mask);
    }
    set(mask);
    return { redraw: () => set(mask), get mask() { return mask; } };
  }

  window.Lab = { lab, remarks };
})();
