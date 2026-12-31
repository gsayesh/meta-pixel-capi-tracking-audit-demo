(function () {
  "use strict";
  const { data, meta, build, draw, icon, count, pounds, signed, plural, date, when, span } = window.UI;
  const DAY = 86400;


  const ORDER = ["hosted", "value", "declined", "blocked", "late", "dedup", "reload", "test"];

  function bridge(box, result) {
    if (!box.rows) {
      const part = (row, name) => row.querySelector(name);
      box.rows = new Map([...box.querySelectorAll(".row")].map((row) => [row.dataset.key, {
        row, bar: part(row, ".bar-fill"), second: part(row, ".again"), amount: part(row, ".amount"), note: part(row, ".rownote"),
      }]));
    }
    const s = result.summary, faults = ORDER.map((key) => [key, result.bridge[key] || { orders: 0, purchases: 0, pence: 0 }]);
    let run = s.revenue, top = s.revenue;
    for (const [, x] of faults) { run += x.pence; top = Math.max(top, run); }
    const at = (pence) => (100 * pence) / top;
    const place = (bar, from, size) => { bar.style.setProperty("--from", at(from)); bar.style.setProperty("--size", at(size)); };

    const book = box.rows.get("book");
    place(book.bar, 0, s.revenue);

    run = s.revenue;
    for (const [key, x] of faults) {
      const { row, bar, amount, note } = box.rows.get(key), next = run + x.pence, on = key === "declined" || result.on[key];
      row.classList.toggle("fixed", !on);
      if (x.pence) row.classList.toggle("plus", x.pence > 0);
      place(bar, Math.min(run, next), Math.abs(x.pence));
      row.style.setProperty("--end", at(next));
      amount.replaceChildren(...(on ? [x.pence ? signed(x.pence) : "£0"] : [icon("ok"), "fixed"]));
      const unit = key === "test" ? ["test order", "test orders"] : ["order", "orders"];
      note.textContent = on ? plural(x.orders, ...unit) : "";
      run = next;
    }
    book.row.style.setProperty("--end", 100 * (s.revenue / top));

    const last = box.rows.get("platform"), extra = result.days.reduce((sum, d) => sum + d.revenue_extra, 0);
    last.amount.textContent = pounds(s.revenue_counted);
    last.note.textContent = plural(s.purchases_counted, "purchase", "purchases");
    place(last.bar, 0, s.revenue_counted - extra);
    place(last.second, s.revenue_counted - extra, extra);
  }


  const MARKS = data.marks;

  function step(max, ticks) {
    const raw = max / ticks, power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((m) => m * power).find((x) => x >= raw);
  }

  function days(figure, result, options = {}) {
    const mode = options.mode || "count";
    const pick = mode === "count"
      ? (d) => ({ real: d.orders, shown: d.counted, extra: d.extra })
      : (d) => ({ real: d.revenue, shown: d.revenue_counted, extra: d.revenue_extra });
    const rows = result.days.map(pick), say = mode === "count" ? count : pounds;
    const most = options.max || Math.max(...rows.map((r) => Math.max(r.real, r.shown)));

    const plot = figure.querySelector(".plot") || figure.appendChild(build("div", { class: "plot" }));
    const width = Math.max(300, plot.clientWidth), narrow = width < 560, height = options.height || (narrow ? 230 : 300);
    const box = { left: mode === "count" ? 34 : 46, right: 0, top: options.marks && !narrow ? 54 : 10, bottom: 26 };
    const inner = { w: width - box.left - box.right, h: height - box.top - box.bottom };
    const unit = step(most, 4), ceiling = most * 1.04;
    const slot = inner.w / rows.length, bar = Math.min(24, slot - (narrow ? 2 : 6));
    const x = (i) => box.left + slot * i, y = (v) => box.top + inner.h * (1 - v / ceiling);

    const label = options.label || "Orders and counted purchases per day";
    const svg = draw("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": label });
    for (let v = 0; v <= ceiling; v += unit) {
      const tick = mode === "count" ? count(v) : v ? `£${count(v / 100000)}k` : "0";
      svg.append(draw("line", { class: v ? "grid" : "axis", x1: box.left, x2: width - box.right, y1: y(v), y2: y(v) }),
        draw("text", { class: "tick", x: box.left - 8, y: y(v) + 4, "text-anchor": "end" }, tick));
    }
    rows.forEach((r, i) => {
      const left = x(i) + (slot - bar) / 2, first = r.shown - r.extra;
      if (first > 0) svg.append(draw("rect", { class: "seen", x: left, width: bar, y: y(first), height: y(0) - y(first) }));
      if (r.extra > 0) {
        const gap = first > 0 ? Math.min(2, y(first) - y(r.shown)) : 0;
        svg.append(draw("rect", { class: "again", x: left, width: bar, y: y(r.shown), height: Math.max(0, y(first) - y(r.shown) - gap) }));
      }
      if (i % 7 === 0) svg.append(draw("text", { class: "tick", x: left, y: height - 7 }, date(meta.start + i * DAY)));
    });
    svg.append(draw("path", { class: "real", d: rows.map((r, i) => `${i ? "V" : "M" + x(0) + " "}${y(r.real)}H${x(i + 1)}`).join("") }));

    if (options.marks && !narrow) {
      for (const m of MARKS) {
        const from = x(m.day);
        if (m.to !== undefined) {
          svg.append(draw("path", { class: "mark", d: `M${from} 46V40H${x(m.to) + slot * 0.4}V46` }),
            draw("text", { class: "marktext", x: from, y: 34 }, m.name));
        } else {
          svg.append(draw("line", { class: "mark", x1: from, x2: from, y1: 2, y2: box.top + inner.h }),
            draw("text", { class: "marktext", x: from + 7, y: 12 }, m.name));
        }
      }
    }

    const hover = draw("rect", { class: "hover", y: box.top, height: inner.h, width: slot, visibility: "hidden" });
    svg.prepend(hover);
    plot.replaceChildren(svg);

    const tip = plot.appendChild(build("div", { class: "tip", hidden: true, role: "status" }));
    let current = -1;
    function show(i) {
      if (i < 0 || i >= rows.length) return hide();
      current = i;
      shut = hide;
      const r = rows[i], line = (cls, value, name) => build("div", { class: `tip-row ${cls}` }, build("i"), build("b", null, value), " ", name);
      hover.setAttribute("x", x(i));
      hover.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.replaceChildren(build("strong", null, date(meta.start + i * DAY)), line("k-real", say(r.real), "in the shop"),
        line("k-seen", say(r.shown - r.extra), "known to the platform"), r.extra ? line("k-again", say(r.extra), "counted too often") : null);
      const wide = tip.offsetWidth, middle = x(i) + slot / 2;
      tip.style.left = `${Math.min(Math.max(0, middle > width / 2 ? middle - wide - 14 : middle + 14), width - wide)}px`;
    }
    function hide() { current = -1; tip.hidden = true; hover.setAttribute("visibility", "hidden"); }
    const find = (event) => Math.floor((event.clientX - svg.getBoundingClientRect().left - box.left) / slot);
    svg.addEventListener("pointermove", (event) => show(find(event)));
    svg.addEventListener("pointerdown", (event) => show(find(event)));
    svg.addEventListener("pointerleave", (event) => { if (event.pointerType !== "touch") hide(); });
    svg.setAttribute("tabindex", "0");
    svg.addEventListener("keydown", (event) => {
      const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (move) { event.preventDefault(); show(Math.min(rows.length - 1, Math.max(0, current + move))); }
      if (event.key === "Escape") hide();
    });
    svg.addEventListener("blur", hide);
  }

  let shut = null;
  document.addEventListener("pointerdown", (event) => { if (shut && !event.target.closest(".plot svg")) { shut(); shut = null; } });

  function legend(items) {
    return build("ul", { class: "legend" }, items.map(([cls, name]) => build("li", { class: cls }, build("i"), name)));
  }
  const DAY_KEYS = [["k-real", "in the shop"], ["k-seen", "known to the platform"], ["k-again", "counted too often"]];

  function dayTable(result) {
    const cell = (text) => build("td", null, text);
    const cells = (d, i) => build("tr", null, build("th", { scope: "row" }, date(meta.start + i * DAY)), cell(count(d.orders)),
      cell(count(d.counted)), cell(count(d.extra)), cell(pounds(d.revenue)), cell(pounds(d.revenue_counted)));
    const heads = ["Day", "Orders", "Counted", "of these too often", "Revenue", "Revenue counted"];
    return build("details", { class: "astable" }, build("summary", null, "Show the figures as a table"),
      build("div", { class: "scroll" }, build("table", null,
        build("thead", null, build("tr", null, heads.map((t) => build("th", { scope: "col" }, t)))),
        build("tbody", null, result.days.map(cells)))));
  }


  function delays(box, result) {
    const points = [];
    for (const r of result.results) {
      for (const e of r.events) if (e.side === "server") points.push({ at: e.at, lag: e.received - e.at, id: r.order.id, verdict: e.verdict });
    }
    const width = Math.max(280, box.clientWidth), height = 270, edge = { left: 34, right: 6, top: 14, bottom: 26 };
    const first = Math.floor((data.serverFrom - meta.start) / DAY), start = meta.start + first * DAY, end = meta.end;
    const longest = Math.max(...points.map((p) => p.lag)), most = Math.ceil(Math.max(8, longest / DAY));
    const x = (t) => edge.left + ((width - edge.left - edge.right) * (t - start)) / (end - start);
    const y = (d) => edge.top + (height - edge.top - edge.bottom) * (1 - d / most);
    const label = `Delay of each server purchase, by time of sale. The longest delay is ${span(longest)}.`;
    const svg = draw("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": label });
    for (let d = 0; d < most; d += 2) {
      svg.append(draw("line", { class: d ? "grid" : "axis", x1: edge.left, x2: width - edge.right, y1: y(d), y2: y(d) }),
        draw("text", { class: "tick", x: edge.left - 8, y: y(d) + 4, "text-anchor": "end" }, String(d)));
    }
    for (const p of points) {
      const tone = p.verdict === "refused" ? "dot lost" : p.lag > 2 * DAY ? "dot late" : "dot";
      svg.append(draw("circle", { class: tone, cx: x(p.at), cy: y(p.lag / DAY), r: 3 },
        draw("title", null, `${p.id}: sold ${when(p.at)}, sent after ${span(p.lag)}`)));
    }
    const limit = (d, text, atEnd) => svg.append(
      draw("line", { class: "limit", x1: edge.left, x2: width - edge.right, y1: y(d), y2: y(d) }),
      draw("text", { class: "limittext", x: atEnd ? width - edge.right : edge.left + 6, y: y(d) - 6, "text-anchor": atEnd ? "end" : "start" }, text));
    limit(7, "7 days: refused", true);
    limit(2, "48 hours: copies count again", false);
    for (let day = first; day < meta.days; day += 4) {
      svg.append(draw("text", { class: "tick", x: x(meta.start + day * DAY), y: height - 7 }, date(meta.start + day * DAY)));
    }
    box.replaceChildren(build("p", { class: "axisname" }, "Days between the sale and the server's report"), svg);
  }

  window.Charts = { bridge, days, dayTable, delays, legend, DAY_KEYS, MARKS };
})();
