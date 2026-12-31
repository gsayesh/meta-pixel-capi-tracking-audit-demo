(function (root) {
  "use strict";

  const KEYS = ["hosted", "blocked", "value", "dedup", "reload", "test", "match", "hash", "late", "pii"];
  const POINTS = { email: 30, phone: 20, click_id: 20, browser_id: 10, name_address: 10, customer_id: 5, ip_agent: 5 };
  const DAY = 86400, WINDOW = 48 * 3600, MAX_AGE = 7 * DAY, MIN_ORDERS = 3;
  const BLOCKER = 1;
  const CARD = 0, HOSTED = 2;

  const maskOf = (keys) => KEYS.reduce((m, k, i) => (keys.includes(k) ? m | (1 << i) : m), 0);
  const faultsOf = (mask) => Object.fromEntries(KEYS.map((k, i) => [k, Boolean((mask >> i) & 1)]));

  function unpack(data) {
    const o = data.orders, meta = data.meta;
    return o.t.map((t, i) => ({
      index: i, id: meta.prefix + (meta.firstOrder + i), number: meta.firstOrder + i, at: meta.start + t, total: o.p[i], payment: o.k[i],
      consent: o.c[i] === 1, shield: o.s[i], browser: o.b[i], source: o.o[i], guest: o.g[i] === 1, webkit: meta.browsers[o.b[i]].webkit,
      emailClean: o.e[i] === 1, hasPhone: o.f[i] > 0, phoneClean: o.f[i] === 1, clickAge: o.a[i], redirected: o.x[i] === 1,
      reloads: o.r[i], browserDelay: o.d[i][0], serverDelay: o.d[i][1], nonce: o.n[i], fbp: o.fbp[i], click: o.cl[i], hashes: o.h[i], lines: o.l[i],
    }));
  }

  const money2 = (pence) => (pence / 100).toFixed(2);
  const thousands = (pence) => money2(pence).replace(/\B(?=(\d{3})+(?!\d))/g, ",");


  function events(order, on, meta) {
    if (!order.consent) return [];
    const out = [];
    const url = `https://${meta.shopHost}/thank-you?order=${order.id}`;
    const leaky = on.pii && order.guest;

    if (order.payment !== HOSTED && !order.shield) {
      const loads = on.reload ? [0, ...order.reloads] : [0];
      loads.forEach((offset, load) => {
        const at = order.at + offset;
        if (at >= meta.end) return;
        const received = at + order.browserDelay;
        const forgotten = order.webkit && order.clickAge + offset > DAY;
        out.push({
          side: "browser", load, at, received, url, leaky,
          id: on.dedup ? `${received * 1000 + (order.nonce % 1000)}.${String((order.nonce + 7919 * load) % 100000).padStart(5, "0")}`
            : `purchase.${order.id}`,
          value: on.value ? thousands(order.total) : order.total / 100, currency: meta.currency,
          email: hashState(order.emailClean, on.hash), phone: order.hasPhone ? hashState(order.phoneClean, on.hash) : "",
          fbp: true, fbc: order.clickAge >= 0 && !(order.redirected && on.match) && !forgotten, person: false, test: false,
        });
      });
    }

    const connector = order.shield !== BLOCKER && order.at >= meta.connectorStart;
    if (order.payment === HOSTED ? !on.hosted : !on.blocked || connector) {
      const stuck = on.late && order.at >= meta.outageStart && order.at < meta.outageEnd;
      const wrongUnit = on.value && order.payment === CARD;
      out.push({
        side: "server", load: 0, at: order.at, received: (stuck ? meta.outageEnd : order.at) + order.serverDelay, url, leaky,
        id: on.dedup ? `srv_${order.number}` : `purchase.${order.id}`,
        value: (wrongUnit ? Math.floor((order.total + 50) / 100) : order.total) / 100, currency: meta.currency,
        email: on.match ? "" : hashState(order.emailClean, on.hash), phone: on.match || !order.hasPhone ? "" : hashState(order.phoneClean, on.hash),
        fbp: !on.match, fbc: !on.match && order.clickAge >= 0, person: !on.match, test: on.test && order.at >= meta.connectorStart,
      });
    }
    return out;
  }

  const hashState = (clean, hashedRaw) => (hashedRaw && !clean ? "typed" : "good");


  function readValue(value, currency) {
    if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
    if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
    if (typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim())) return Math.round(Number(value.trim()) * 100);
    return null;
  }
  const money = (event) => readValue(event.value, event.currency) || 0;

  function judge(list) {
    const sorted = list.slice().sort((a, b) => a.received - b.received || (a.side === "browser" ? 0 : 1) - (b.side === "browser" ? 0 : 1));
    const first = new Map();
    for (const e of sorted) {
      if (e.side === "server" && e.received - e.at > MAX_AGE) { e.verdict = "refused"; continue; }
      if (first.has(e.id) && e.received - first.get(e.id) <= WINDOW) e.verdict = "duplicate";
      else { e.verdict = "counted"; first.set(e.id, e.received); }
    }
    return sorted;
  }


  function usable(e) {
    const found = [];
    if (e.email === "good") found.push("email");
    if (e.phone === "good") found.push("phone");
    if (e.fbc) found.push("click_id");
    if (e.fbp) found.push("browser_id");
    if (e.person) found.push("name_address", "customer_id");
    found.push("ip_agent");
    return found;
  }
  const strong = (found) => found.some((k) => k === "email" || k === "phone" || k === "click_id");

  function strength(found, order) {
    const best = 100 - (order.hasPhone ? 0 : POINTS.phone) - (order.clickAge >= 0 ? 0 : POINTS.click_id);
    return pyRound((100 * found.reduce((sum, k) => sum + POINTS[k], 0)) / best);
  }
  function pyRound(x) {
    const low = Math.floor(x), diff = x - low;
    return diff > 0.5 || (diff === 0.5 && low % 2 === 1) ? low + 1 : low;
  }


  function explain(order, on, meta) {
    const list = judge(events(order, on, meta));
    const r = { order, events: list, status: "reported", cause: "", first: null, gap: 0, extras: [], credited: false, adRevenue: 0, creditCause: "" };
    for (const e of list) { e.found = usable(e); e.strength = strength(e.found, order); }
    const counted = list.filter((e) => e.verdict === "counted");
    r.counted = counted;
    if (!counted.length) {
      if (!order.consent) { r.status = "declined"; return r; }
      r.status = "missing";
      r.cause = list.some((e) => e.verdict === "refused") ? "late" : order.payment === HOSTED ? "hosted" : "blocked";
      return r;
    }
    r.first = counted[0];
    r.gap = money(r.first) - order.total;
    r.extras = counted.slice(1).map((e) => ({ cause: whyTwice(e, list), pence: money(e), event: e }));
    if (order.clickAge >= 0) {
      const tied = counted.filter((e) => strong(e.found));
      r.credited = tied.length > 0;
      r.adRevenue = tied.reduce((sum, e) => sum + money(e), 0);
      if (!tied.length) r.creditCause = counted.some((e) => e.email === "typed" || e.phone === "typed") ? "hash" : "match";
    }
    return r;
  }

  function whyTwice(extra, list) {
    if (extra.side === "browser" && list.some((e) => e.side === "browser" && e.at < extra.at)) return "reload";
    const others = list.filter((e) => e.side !== extra.side && e.verdict !== "refused");
    if (others.length && others.every((e) => e.id !== extra.id)) return "dedup";
    if (extra.side === "server" && extra.received - extra.at > WINDOW && list[0].id === extra.id) return "late";
    return "counted_again";
  }


  function audit(world, mask) {
    const { orders, meta } = world, on = faultsOf(mask);
    const results = orders.map((o) => explain(o, on, meta));
    const s = {
      orders: orders.length, revenue: 0, declined: 0, declined_revenue: 0, purchases_counted: 0, revenue_counted: 0, orders_reported: 0,
      orders_missing: 0,
      orders_right: 0, extra_purchases: 0, pairs: 0, pairs_merged: 0, ad_revenue: 0, ad_revenue_shown: 0, ad_spend: meta.adSpend,
    };
    const bridge = {};
    const days = Array.from({ length: meta.days }, () => ({ orders: 0, revenue: 0, counted: 0, revenue_counted: 0, extra: 0, revenue_extra: 0 }));
    const add = (cause, purchases, pence, orders) => {
      const row = (bridge[cause] = bridge[cause] || { orders: 0, purchases: 0, pence: 0 });
      row.orders += orders; row.purchases += purchases; row.pence += pence;
    };
    const dayOf = (at) => days[Math.floor((at - meta.start) / DAY)];
    const scores = { browser: [0, 0], server: [0, 0] }, lags = [];
    const f = Object.fromEntries(KEYS.map((k) => [k, { orders: 0, touched: 0, effect: 0, credit: 0 }]));
    const n = {
      textOrders: 0, unitOrders: 0, valueGaps: 0, differ: 0, repeats: 0, reloadCounted: 0, marked: 0, bare: 0, typed: 0, late: 0, over48: 0,
      refused: 0, leaks: 0,
    };

    for (const r of results) {
      const o = r.order, list = r.events, day = dayOf(o.at);
      s.revenue += o.total; day.orders += 1; day.revenue += o.total;
      if (o.clickAge >= 0) { s.ad_revenue += o.total; s.ad_revenue_shown += r.adRevenue; }
      if (r.status === "declined") { s.declined += 1; s.declined_revenue += o.total; add("declined", -1, -o.total, 1); }
      else if (r.status === "missing") {
        s.orders_missing += 1; add(r.cause, -1, -o.total, 1);
        f[r.cause].effect -= o.total;
        if (r.cause !== "late") { f[r.cause].orders += 1; f[r.cause].touched += o.total; }
      } else {
        s.orders_reported += 1;
        if (!r.gap && !r.extras.length) s.orders_right += 1;
        if (r.gap) { add("value", 0, r.gap, 1); n.valueGaps += 1; f.value.orders += 1; f.value.touched += o.total; f.value.effect += r.gap; }
        const seen = new Set();
        for (const x of r.extras) {
          add(x.cause, 1, x.pence, seen.has(x.cause) ? 0 : 1);
          if (x.cause === "dedup" && !seen.has("dedup")) { f.dedup.orders += 1; f.dedup.touched += o.total; }
          if (x.cause === "reload") n.reloadCounted += 1;
          if (f[x.cause]) f[x.cause].effect += x.pence;
          const d = dayOf(x.event.at);
          d.extra += 1; d.revenue_extra += x.pence;
          seen.add(x.cause); s.extra_purchases += 1;
        }
        if (r.creditCause) f[r.creditCause].credit += o.total;
      }

      const browser = list.filter((e) => e.side === "browser"), server = list.filter((e) => e.side === "server");
      if (browser.length && server.length) {
        s.pairs += 1;
        if (list.some((e) => e.verdict === "duplicate") && new Set(r.counted.map((e) => e.side)).size === 1) s.pairs_merged += 1;
        if (browser[0].id !== server[0].id) n.differ += 1;
      }
      if (browser.length > 1) { f.reload.orders += 1; f.reload.touched += o.total; n.repeats += browser.length - 1; }
      let bare = false, typed = false, leaky = false, text = false, unit = false;
      for (const e of list) {
        scores[e.side][0] += e.strength; scores[e.side][1] += 1;
        if (e.verdict === "counted") {
          const d = dayOf(e.at);
          d.counted += 1; d.revenue_counted += money(e); s.purchases_counted += 1; s.revenue_counted += money(e);
        }
        const read = readValue(e.value, e.currency);
        if (read === null) text = true; else if (read !== o.total) unit = true;
        if (e.email === "typed" || e.phone === "typed") typed = true;
        if (e.leaky) { leaky = true; n.leaks += 1; }
        if (e.test) n.marked += 1;
        if (e.side === "server") {
          const lag = e.received - e.at;
          lags.push(lag);
          if (!e.email && !e.phone && !e.fbp) { bare = true; n.bare += 1; }
          if (lag > 3600) { n.late += 1; f.late.orders += 1; f.late.touched += o.total; }
          if (lag > WINDOW) n.over48 += 1;
          if (e.verdict === "refused") n.refused += 1;
        }
      }
      if (bare) { f.match.orders += 1; f.match.touched += o.total; }
      if (typed) { f.hash.orders += 1; f.hash.touched += o.total; n.typed += 1; }
      if (leaky) { f.pii.orders += 1; f.pii.touched += o.total; }
      n.textOrders += text; n.unitOrders += unit;
    }

    if (on.test) {
      for (const [t, total] of world.tests) {
        const at = meta.start + t, stuck = on.late && at >= meta.outageStart && at < meta.outageEnd, received = (stuck ? meta.outageEnd : at) + 2;
        n.marked += 1; lags.push(received - at);
        if (received - at > MAX_AGE) continue;
        const d = dayOf(at);
        d.counted += 1; d.revenue_counted += total; d.extra += 1; d.revenue_extra += total;
        s.purchases_counted += 1; s.revenue_counted += total; s.extra_purchases += 1;
        add("test", 1, total, 1);
        f.test.orders += 1; f.test.touched += total; f.test.effect += total;
      }
    }

    const both = [scores.browser[0] + scores.server[0], scores.browser[1] + scores.server[1]];
    const mean = ([sum, count]) => (count ? pyRound(sum / count) : null);
    s.strength = mean(both); s.strength_browser = mean(scores.browser); s.strength_server = mean(scores.server);
    s.dedupe_rate = s.pairs ? Math.round((1000 * s.pairs_merged) / s.pairs) / 10 : null;
    s.roas = s.ad_revenue / s.ad_spend; s.roas_shown = s.ad_revenue_shown / s.ad_spend;

    const funnel = coverage(world.funnel, on, s);
    n.leaks += funnel.leaks; n.marked += funnel.marked;
    if (!f.value.orders) f.value.orders = n.textOrders + n.unitOrders;
    const raised = {
      hosted: f.hosted.orders >= MIN_ORDERS, blocked: f.blocked.orders >= MIN_ORDERS, value: n.textOrders + n.unitOrders >= MIN_ORDERS,
      dedup: n.differ >= MIN_ORDERS, reload: f.reload.orders >= MIN_ORDERS, test: n.marked > 0, match: n.bare >= MIN_ORDERS,
      hash: n.typed >= MIN_ORDERS, late: n.late >= MIN_ORDERS, pii: n.leaks > 0,
    };
    const findings = KEYS.filter((k) => raised[k]).map((k) => ({ fault: k, ...f[k] }));
    s.findings = findings.length;
    lags.sort((a, b) => a - b);
    const at = (share) => lags[Math.floor(share * (lags.length - 1))];
    const over = (limit) => lags.filter((x) => x > limit).length;
    const lag = lags.length ? {
      purchases: lags.length, median_seconds: at(0.5), p95_seconds: at(0.95), longest_seconds: lags[lags.length - 1],
      over_1_hour: over(3600), over_48_hours: over(WINDOW), over_7_days: over(MAX_AGE),
    } : {};
    return { mask, on, results, summary: s, bridge, days, findings, facts: n, coverage: funnel.steps, lag };
  }

  function coverage(funnel, on, s) {
    const steps = funnel.steps.map(({ step, happened, consenting }) => {
      const [open, , protectedOnes] = consenting;
      const all = (row) => row.reduce((a, b) => a + b, 0);
      const arrives = (row) => row[1] + (on.late ? 0 : row[2]) + row[3] + row[4] + (on.blocked ? 0 : row[0]);
      const browser = all(open), paired = arrives(open), alone = arrives(protectedOnes);
      const twice = on.dedup ? paired : on.late ? open[3] : 0;
      return { step, happened, browser, server: paired + alone, counted: browser + twice + alone };
    });
    steps.push({ step: "Purchase", happened: s.orders, counted: s.purchases_counted });
    const sum = (rows, shields, phases) => shields.reduce((a, i) => a + phases.reduce((b, p) => b + rows[i][p], 0), 0);
    const sent = on.blocked ? [1, 2, 3, 4] : [0, 1, 2, 3, 4];
    return {
      steps,
      leaks: on.pii ? sum(funnel.leaks, [0], [0, 1, 2, 3, 4]) + sum(funnel.leaks, [0, 2], sent) : 0,
      marked: on.test ? funnel.steps.reduce((a, x) => a + sum(x.consenting, [0, 2], [1, 2, 3, 4]), 0) : 0,
    };
  }

  const api = { KEYS, POINTS, maskOf, faultsOf, unpack, events, judge, explain, audit, readValue, usable, strength, thousands };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PixelAudit = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
