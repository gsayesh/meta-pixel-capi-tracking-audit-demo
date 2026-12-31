(function () {
  "use strict";
  const { engine, data, meta, world, audit, AS_FOUND, build, count, exact, plural, date, when, clock, span } = window.UI;
  const HOSTED = 2, DAY = 86400, WINDOW = 2 * DAY;

  const amountSent = (e) => (typeof e.value === "string" ? `“${e.value}”` : e.value.toFixed(2));
  const paidOn = (o) => (o.payment === HOSTED ? "hosted checkout" : o.payment === 0 ? "card, in the shop" : "wallet, in the shop");

  function cell(side, content) {
    const c = typeof content === "string" ? { text: content } : content || { text: "–", state: "none empty" };
    return build("td", { class: c.state || null, "data-side": side }, build("span", { class: c.code ? "v code" : "v" }, c.text),
      c.note ? build("span", { class: "n" }, c.note) : null);
  }

  function table(heads, rows, caption) {
    const line = ([name, ...cells]) => build("tr", null, build("th", { scope: "row" }, name), cells.map((c, i) => cell(heads[i], c)));
    return build("table", { class: `cmp c${heads.length}` }, build("caption", { class: "sr" }, caption),
      build("thead", null, build("tr", null, build("td"), heads.map((t) => build("th", { scope: "col" }, t)))),
      build("tbody", null, rows.map(line)));
  }

  const VERDICT = { counted: "counted", duplicate: "dropped as a copy", refused: "refused" };
  const ALL_ROWS = ["time", "arrived", "id", "amount", "email", "phone", "click", "browser", "url", "test", "strength", "verdict"];

  function compare(r, only) {
    const o = r.order, browser = r.events.filter((e) => e.side === "browser"), server = r.events.filter((e) => e.side === "server");
    const sides = [...(browser.length ? browser : [null]), ...(server.length ? server : [null])];
    const loads = browser.length > 1 ? browser.map((_, i) => `Browser, load ${i + 1}`) : ["Browser pixel"];
    const heads = ["Order book", ...loads, "Server event"];
    const each = (fn) => sides.map((e) => (e ? fn(e) : { text: "no event", state: "none" }));
    const other = (e) => (e.side === "browser" ? server[0] : browser[0]);
    const tail = (text) => `…${text.slice(-10)}`;
    const none = { text: "–", state: "none" };
    const address = `/thank-you?order=${o.id}`;

    const rows = {
      time: ["Time of sale", when(o.at, true), ...each((e) => (e.at === o.at ? clock(e.at, true)
        : { text: when(e.at, true), state: "bad", note: `opened again after ${span(e.at - o.at)}` }))],
      arrived: ["Reached the platform", null, ...each((e) => {
        const lag = e.received - e.at;
        const note = lag > 7 * DAY ? "older than 7 days" : lag > WINDOW ? "outside the 48 hours" : lag > 3600 ? "late" : null;
        return { text: `after ${span(lag)}`, state: lag > WINDOW ? "bad" : null, note };
      })],
      id: ["Event id", null, ...each((e) => {
        const mate = e.load > 0 ? browser[0] : other(e), equal = mate && mate.id === e.id;
        return { text: e.id, code: true, state: !mate ? null : equal ? "good" : "bad", note: !mate ? null : equal ? "same id" : "ids differ" };
      })],
      amount: ["Amount", exact(o.total), ...each((e) => {
        const read = engine.readValue(e.value, e.currency);
        const note = read === null ? "text, not a number" : read !== o.total ? "100 times too small" : null;
        return { text: amountSent(e), code: true, state: read === o.total ? "good" : "bad", note };
      })],
      email: ["Email hash", { text: `${o.hashes[1]}…`, code: true, note: "of the cleaned address" },
        ...each((e) => hashCell(e.email, o.hashes, 0))],
      phone: ["Phone hash",
        o.hasPhone ? { text: `${o.hashes[3]}…`, code: true, note: "digits with country code" } : { text: "no phone given", state: "none" },
        ...each((e) => (o.hasPhone ? hashCell(e.phone, o.hashes, 2) : none))],
      click: ["Click id",
        o.click ? { text: tail(o.click), code: true, note: "from the landing address" } : { text: "not from a Meta ad", state: "none" },
        ...each((e) => (!o.click ? none : e.fbc ? { text: tail(o.click), code: true, state: "good" } : { text: "missing", state: "bad" }))],
      browser: ["Browser id", null, ...each((e) => (e.fbp ? { text: tail(o.fbp), code: true } : { text: "missing", state: "bad" }))],
      url: ["Page address", null, ...each((e) => (e.leaky
        ? { text: `${address}&email=•••••%40•••••`, code: true, state: "bad", note: "the address was readable, it is hidden here" }
        : { text: address, code: true }))],
      test: ["Test code", null,
        ...each((e) => (e.test ? { text: meta.testCode, code: true, state: "bad", note: "live event" } : { text: "none" }))],
      strength: ["Matching strength", null, ...each((e) => ({ text: `${e.strength} of 100`, state: e.strength < 25 ? "bad" : null }))],
      verdict: ["The platform", { text: plural(1, "order", "orders") }, ...each((e) => ({
        text: e === r.first ? "counted" : e.verdict === "counted" ? "counted again" : VERDICT[e.verdict],
        state: (e === r.first && !r.gap) || e.verdict === "duplicate" ? "good" : "bad",
      }))],
    };
    return table(heads, (only || ALL_ROWS).map((k) => rows[k]), `Order ${o.id} in the order book, the browser log and the server log`);
  }

  function hashCell(state, hashes, first) {
    if (!state) return { text: "missing", state: "bad" };
    return state === "good" ? { text: `${hashes[first + 1]}…`, code: true, state: "good" }
      : { text: `${hashes[first]}…`, code: true, state: "bad", note: "hashed as typed" };
  }

  const BROWSER_WORDS = [[", ", " on "], ["on desktop", "on a computer"], ["on iPhone", "on an iPhone"], ["on Mac", "on a Mac"]];

  function story(r, mask) {
    const o = r.order, on = engine.faultsOf(mask);
    if (r.status === "declined") {
      return ["none", "Not reported, and that is right.", "The customer declined tracking, so neither side may send anything."];
    }
    if (r.status === "missing") {
      const browserName = BROWSER_WORDS.reduce((name, [from, to]) => name.replace(from, to), meta.browsers[o.browser].name);
      const server = o.at < data.serverFrom ? `The logs hold no server event before ${date(data.serverFrom)}.`
        : "The server sent nothing either: most likely a tag in the browser starts the connector and was stopped as well.";
      const why = r.cause === "hosted"
        ? `The customer paid on ${meta.hostedHost}, and neither log holds an event for the order. `
          + "Most likely no pixel runs there and nothing tells the shop's connector."
        : r.cause === "late"
          ? `The only report left the shop ${span(r.events[0].received - o.at)} after the sale. The platform refuses events older than 7 days.`
          : `Neither log holds an event for this order, paid in the shop itself in ${browserName}. `
            + `Most likely an ad blocker or the browser's tracking protection stopped the pixel. ${server}`;
      return ["lost", "Missing.", why];
    }
    const parts = [], times = r.counted.length;
    const causes = new Set(r.extras.map((x) => x.cause));
    if (causes.has("dedup")) parts.push("Browser and server use different ids for the same sale, so the platform takes them for two.");
    if (causes.has("late")) parts.push("The ids match, but the server's copy came after the 48 hours in which copies are recognised.");
    if (causes.has("reload")) {
      parts.push(on.dedup ? "The thank-you page was opened again, and each load reports a new sale."
        : "The thank-you page was opened again after more than 48 hours, too late for the shared id to help.");
    }
    if (r.gap) {
      parts.push(engine.readValue(r.first.value, r.first.currency) === null
        ? `The amount came as text with a comma, so the sale counts without its ${exact(o.total)}.`
        : `The amount came 100 times too small: ${exact(o.total + r.gap)} instead of ${exact(o.total)}.`);
    }
    if (r.creditCause) {
      parts.push(r.creditCause === "hash"
        ? "The customer came from a Meta ad, but the click id is missing and the hashes are wrong: no ad gets the credit."
        : "The customer came from a Meta ad, but nothing on the event says who bought: no ad gets the credit.");
    }
    if (times > 1) return ["extra", `Counted ${times === 2 ? "twice" : `${times} times`}.`, parts.join(" ")];
    if (r.gap) return ["lost", "Counted with the wrong amount.", parts.join(" ")];
    if (r.events.some((e) => e.verdict === "duplicate")) parts.unshift("Both reports carry the same id, so the platform keeps one.");
    else if (r.events.length === 1) {
      parts.unshift(r.events[0].side === "server" ? "Only the server reported it, which is enough." : "Only the browser reported it.");
    } else if (r.events.some((e) => e.verdict === "refused")) {
      parts.unshift("The server's copy was too old and was refused; the browser's report counts.");
    }
    return r.creditCause ? ["credit", "Counted once, with the right amount, but no ad gets the credit.", parts.join(" ")]
      : ["good", "Counted once, with the right amount.", parts.join(" ")];
  }


  function meters(rows, tone) {
    return build("ul", { class: `meters ${tone}` }, rows.map(([name, part, whole, note]) => build("li", null,
      build("span", { class: "m-name" }, name),
      build("span", { class: "m-track", "aria-hidden": "true" }, build("i", { vars: { "--size": whole ? (100 * part) / whole : 0 } })),
      build("span", { class: "m-value" }, note || `${count(part)} of ${count(whole)}`))));
  }

  const byId = new Map(world.orders.map((o) => [o.id, o.index]));
  const resultOf = (id, mask = AS_FOUND) => audit(mask).results[byId.get(id)];
  const openLink = (id, mask) => build("p", { class: "open" },
    build("a", { href: "#orders", "data-order": id, "data-mask": mask ?? AS_FOUND }, `Open ${id} in the inspector`));
  const cap = (text) => build("p", { class: "cap" }, text);
  const hidden = () => build("mark", null, "•••••%40•••••.example");

  const PROOFS = {
    hosted(examples) {
      const agreed = audit(AS_FOUND).results.filter((r) => r.order.consent);
      const there = agreed.filter((r) => r.order.payment === HOSTED), here = agreed.filter((r) => r.order.payment !== HOSTED);
      const seen = (list) => list.filter((r) => r.first).length, nothing = { text: "no event", state: "bad" };
      const lines = examples.map((id) => {
        const r = resultOf(id);
        return [id, { text: exact(r.order.total), note: when(r.order.at) }, nothing, nothing];
      });
      return [cap("Orders that reached the platform, by checkout"),
        meters([["In the shop", seen(here), here.length], ["Hosted checkout", seen(there), there.length]], "seen"),
        table(["Order book", "Browser pixel", "Server event"], lines, "Three orders paid at the hosted checkout"), openLink(examples[0])];
    },
    value(examples) {
      const lines = examples.map((id) => {
        const r = resultOf(id), wrong = r.events.find((e) => engine.readValue(e.value, e.currency) !== r.order.total);
        const read = engine.readValue(wrong.value, wrong.currency), side = wrong.side === "browser" ? "browser pixel" : "server event";
        return [id, exact(r.order.total), { text: amountSent(wrong), code: true, note: side },
          { text: read === null ? "no amount" : exact(read), state: "bad" }];
      });
      return [table(["Order book", "Sent", "Read by a machine"], lines, "Amounts as sold, as sent and as read"), openLink(examples[0])];
    },
    dedup: (examples) => [cap(`Order ${examples[0]}`), compare(resultOf(examples[0]), ["arrived", "id", "amount", "verdict"]),
      openLink(examples[0])],
    blocked() {
      const rows = meta.browsers.map((b, i) => {
        const list = audit(AS_FOUND).results.filter((r) => r.order.browser === i && r.order.consent && r.order.payment !== HOSTED);
        return [b.name, list.filter((r) => r.cause === "blocked").length, list.length];
      }).sort((a, b) => b[1] / b[2] - a[1] / a[2]);
      return [cap("Orders paid in the shop that left no trace, by browser"), meters(rows, "lost")];
    },
    reload(examples) {
      const id = examples[0], r = resultOf(id);
      const lines = r.events.filter((e) => e.side === "browser").map((e, i) => [`Load ${i + 1}`,
        { text: when(e.at), note: i ? `${span(e.at - r.order.at)} later` : null }, { text: e.id, code: true },
        { text: i ? "counted again" : "counted", state: i ? "bad" : "good" }]);
      return [cap(`The thank-you page of order ${id}, ${exact(r.order.total)}`),
        table(["Page opened", "Event id", "The platform"], lines, "Each load of the thank-you page and what it caused"), openLink(id)];
    },
    hash: (examples) => [cap(`Order ${examples[0]}`), compare(resultOf(examples[0]), ["email", "phone", "click"]),
      build("p", { class: "open" }, build("a", { href: "#hashing" }, "See how the hash changes"))],
    test() {
      const lines = world.tests.slice(0, 5).map(([t, total], i) => [`TEST-00${i + 1}`, when(meta.start + t), exact(total),
        { text: "counted as a sale", state: "bad" }]);
      return [table(["Purchase with the test code", "Amount", "The platform"], lines, "Test purchases booked as sales"),
        build("p", { class: "small" }, `${world.tests.length - 5} more like these. None of them is in the order book.`)];
    },
    match() {
      const { labels, before } = data.identifiers;
      const share = ([have, could]) => (could ? (100 * have) / could : 0);
      const bar = (v) => build("td", { class: v < 1 ? "bad" : null }, build("i", { vars: { "--size": v }, "aria-hidden": "true" }),
        build("span", null, `${Math.round(v)}%`));
      return [cap("How often each identifier arrives in a usable form"), build("table", { class: "fill" },
        build("thead", null, build("tr", null, ["", "Browser", "Server"].map((t) => build("th", { scope: "col" }, t)))),
        build("tbody", null, before.map((x) => build("tr", null, build("th", { scope: "row" }, labels[x.identifier]),
          bar(share(x.browser)), bar(share(x.server))))))];
    },
    late() {
      const box = build("div", { class: "delay" });
      box.whenVisible = () => window.Charts.delays(box, audit(AS_FOUND));
      return [box, build("ul", { class: "legend" }, build("li", { class: "k-seen" }, build("i"), "under 48 hours"),
        build("li", { class: "k-again" }, build("i"), "over 48 hours"), build("li", { class: "k-lost" }, build("i"), "refused"))];
    },
    pii(examples) {
      return [cap("Two addresses from the browser log, with the email hidden"),
        build("pre", { class: "url" }, build("code", null, `https://${meta.shopHost}/thank-you?order=${examples[0]}&email=`, hidden())),
        build("pre", { class: "url" }, build("code", null, data.leakPage, hidden())), openLink(examples[0])];
    },
  };

  window.Evidence = { PROOFS, compare, story, paidOn, resultOf };
})();
