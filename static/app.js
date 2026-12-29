const $ = (s) => document.querySelector(s),
  view = $("#view"),
  headings = {
    home: "Home",
    donors: "Find blood donors",
    register: "Donor registration",
    stock: "Blood availability",
    request: "Emergency blood request",
    track: "Track a request",
    admin: "Admin console",
  };
const groups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
  stages = ["Pending", "Under review", "Matched", "Closed"];
let csrf = "",
  isAdmin = false,
  adminTab = "exchange",
  pageToken = 0;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
const txt = (v) => esc(v),
  attr = (v) => esc(v),
  pill = (v) =>
    '<span class="pill ' +
    String(v).toLowerCase().replaceAll(" ", "-") +
    '">' +
    esc(v) +
    "</span>";
const table = (heads, rows) =>
  rows.length
    ? '<div class="tablewrap"><table><thead><tr>' +
      heads.map((h) => "<th>" + esc(h) + "</th>").join("") +
      "</tr></thead><tbody>" +
      rows
        .map(
          (r) =>
            "<tr>" +
            r
              .map(
                (c, i) =>
                  '<td data-label="' + esc(heads[i]) + '">' + c + "</td>",
              )
              .join("") +
            "</tr>",
        )
        .join("") +
      "</tbody></table></div>"
    : '<div class="empty">No matching records.</div>';
const field = (label, name, val = "", type = "text", extra = "") =>
  "<label>" +
  label +
  '<input type="' +
  type +
  '" name="' +
  name +
  '" value="' +
  attr(val) +
  '" ' +
  extra +
  " required></label>";
const groupField = (v = "A+") =>
  '<label>Blood group<select name="group">' +
  groups
    .map(
      (g) => "<option " + (g === v ? "selected" : "") + ">" + g + "</option>",
    )
    .join("") +
  "</select></label>";
const cityField = () =>
  field("City", "city", "Bengaluru", "text", 'maxlength="80"');
const note = (text, warning = false) =>
  '<div class="notice ' + (warning ? "warn" : "") + '">' + text + "</div>";
const formData = (f) => Object.fromEntries(new FormData(f).entries());
function message(el, text, error = false) {
  if (!el) return;
  el.textContent = text;
  el.className = "message" + (error ? " error" : "");
  if (text && page() === "admin" && isAdmin) {
    setTimeout(() => {
      if (el.textContent === text) el.textContent = "";
    }, 5500);
  }
}
async function api(path, body) {
  const res = await fetch(
    "/api" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 403 && path !== "/session") await refreshSession();
    throw new Error(data.error || "Request failed");
  }
  return data;
}
// Live messages carry a revision only. Re-read the current view with its existing filters.
let revision,
  stream,
  lastEvent = 0,
  polling = false,
  liveRefresh;
function receiveRevision(value) {
  if (value === revision) return;
  revision = value;
  liveRefresh?.();
}
async function checkRevision() {
  if (polling) return;
  polling = true;
  try {
    const state = await api("/revision");
    receiveRevision(state.revision);
  } catch {
    // Retry on the next heartbeat check when the network recovers.
  } finally {
    polling = false;
  }
}
function connect() {
  if (stream || !window.EventSource) return;
  stream = new EventSource("/api/events");
  stream.onmessage = (e) => {
    lastEvent = Date.now();
    receiveRevision(e.data);
  };
  stream.onerror = () => {
    lastEvent = 0;
  };
}
window.addEventListener("pagehide", () => {
  stream?.close();
  stream = null;
});
window.addEventListener("pageshow", () => {
  if (revision) {
    connect();
    checkRevision();
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && revision) checkRevision();
});
// Some hosted proxies buffer event streams. Poll only if heartbeats aren't arriving.
setInterval(() => {
  if (revision && Date.now() - lastEvent > 6500) checkRevision();
}, 2000);

const sessionUpdates = window.BroadcastChannel
  ? new BroadcastChannel("lifedrop-session")
  : null;
if (sessionUpdates)
  sessionUpdates.onmessage = async () => {
    await refreshSession();
    if (page() === "admin") render();
    else if (!isAdmin) $(".stock-editor")?.close();
  };

async function refreshSession() {
  const d = await api("/session");
  csrf = d.csrf;
  isAdmin = d.admin;
  revision ??= d.revision;
  $("#authBtn").textContent = isAdmin ? "Console" : "Admin";
}
function page() {
  const key = location.hash.slice(1);
  return Object.hasOwn(headings, key) ? key : "home";
}
function setHeader(p) {
  document.body.dataset.page = p;
  document.title = headings[p] + " · LifeDrop";
  $("#heading").textContent = headings[p];
  if (p !== "home") $("#emblem").src = "/static/art/" + p + ".webp";
  document.querySelectorAll("a[data-page]").forEach((a) => {
    if (a.dataset.page === p) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}
function menu(open) {
  $("#menu").setAttribute("aria-expanded", open);
  $("#navigation").classList.toggle("open", open);
}
$("#menu").onclick = () => {
  const open = !$("#navigation").classList.contains("open");
  menu(open);
  if (open) $("#navigation a").focus();
};
document.addEventListener("focusin", (e) => {
  if (!e.target.closest("nav,#menu")) menu(false);
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu")) menu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#navigation").classList.contains("open")) {
    menu(false);
    $("#menu").focus();
  }
});
$(".skip").onclick = (e) => {
  e.preventDefault();
  $("#main").focus();
};
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let paused = reduced.matches;
function updateMotion() {
  document.body.classList.toggle("paused", paused);
  const b = $("#motion");
  if (b) {
    b.title = paused ? "Play animation" : "Pause animation";
    b.setAttribute("aria-label", b.title);
  }
}
reduced.addEventListener("change", () => {
  paused = reduced.matches;
  updateMotion();
});
function scene() {
  const hero = $(".hero"),
    layers = hero.querySelectorAll(".layer");
  const depth = [12, 23, -12, 31, -19, 16, -8];
  function move(x, y) {
    layers.forEach(
      (el, i) =>
        (el.style.transform =
          "translate3d(" + x * depth[i] + "px," + y * depth[i] + "px,0)"),
    );
  }
  hero.onpointermove = (e) => {
    if (paused || e.pointerType !== "mouse") return;
    const box = hero.getBoundingClientRect();
    move(
      (e.clientX - box.left) / box.width - 0.5,
      (e.clientY - box.top) / box.height - 0.5,
    );
  };
  hero.onpointerleave = () => {
    if (!paused) move(0, 0);
  };
  for (const card of document.querySelectorAll(".service")) {
    card.onpointermove = (e) => {
      if (paused || reduced.matches || e.pointerType !== "mouse") return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      card.style.transform = `perspective(800px) translateY(-4px) rotateX(${-8 * y}deg) rotateY(${7 * x}deg)`;
    };
    card.onpointerleave = () => card.style.removeProperty("transform");
  }
  $("#motion").onclick = () => {
    paused = !paused;
    updateMotion();
  };
  updateMotion();
}
async function home(t) {
  view.replaceChildren($("#landing").content.cloneNode(true));
  scene();
  let latest = 0;
  const stats = $("#stats");
  liveRefresh = async () => {
    const query = ++latest;
    let d;
    try {
      d = await api("/summary");
    } catch {
      if (query !== latest) return;
      stats.textContent =
        "Network summary unavailable. Try refreshing the page.";
      return;
    }
    if (t !== pageToken || query !== latest) return;
    stats.innerHTML = [
      ["users", d.donors, "Willing donors"],
      ["hospital", d.institutions, "Institutions"],
      ["droplet", d.available, "Usable units"],
      ["triangle-alert", d.alerts, "Shortage alerts"],
    ]
      .map(
        ([icon, n, label]) =>
          `<div class="stat"><span class="badge"><svg class="icon" aria-hidden="true"><use href="/static/icons.svg#${icon}"/></svg></span><div><strong>${n}</strong><span>${label}</span></div></div>`,
      )
      .join("");
  };
  await liveRefresh();
}
function expectedStock({ units, expiry_date, reported_date, minimum_units }) {
  return { units, expiry_date, reported_date, minimum_units };
}

function stockEditor(report, params, refresh) {
  const group = params.get("group");
  const missing = report.institutions.filter(
    (i) => !report.items.some((r) => r.institution_id === i.id),
  );
  const results = $("#results");
  if (missing.length) {
    const button = document.createElement("button");
    button.className = "mini";
    button.textContent = "+ New report";
    button.onclick = () => openEditor("create");
    results.querySelector(".section-head").append(button);
  }
  results.querySelectorAll("[data-operation]").forEach((button) => {
    button.onclick = () =>
      openEditor(
        button.dataset.operation,
        report.items.find((r) => r.id === Number(button.dataset.row)),
      );
  });
  function openEditor(mode, row) {
    const dialog = document.createElement("dialog");
    dialog.className = "stock-editor";
    dialog.setAttribute("aria-labelledby", "editor-title");
    view.append(dialog);
    dialog.onclose = () => dialog.remove();
    dialog.innerHTML =
      '<button type="button" class="close-editor subtle" aria-label="Close">×</button><div class="panel"></div>';
    dialog.querySelector("button").onclick = () => dialog.close();
    const panel = dialog.querySelector(".panel");
    if (isAdmin) showForm();
    else signIn(panel, showForm);
    dialog.showModal();

    function showForm() {
      const adding = mode === "add",
        creating = mode === "create";
      const expired = row && row.expiry_date < report.today;
      const base = expired ? 0 : (row?.units ?? 0);
      const title = creating
        ? "New stock report"
        : adding
          ? "Add units"
          : "Edit stock";
      const keepExpiry = adding && base > 0;
      const limit = adding ? 1000 - base : 1000;
      panel.innerHTML = `<h2 id="editor-title">${title}</h2>
        <p class="sub">${pill(group)} ${txt(row?.name ?? params.get("city"))}</p>
        <form>
          ${creating ? `<label>Institution<select name="institution">${missing.map((i) => `<option value="${i.id}">${txt(i.name)}</option>`).join("")}</select></label>` : ""}
          ${expired ? note("The previous stock expired. Enter only unexpired units and their expiry date.", true) : ""}
          ${adding && row.stale && base > 0 ? `<label class="checkbox"><input type="checkbox" required> I verified that the previous ${base} units are still available.</label>` : ""}
          ${field(adding ? "Units to add" : "Total units", "units", adding ? 1 : creating || expired ? "" : base, "number", `min="${adding ? 1 : 0}" max="${limit}" step="1" autofocus`)}
          ${adding ? "" : field("Minimum reserve", "minimum", row?.minimum_units ?? 3, "number", 'min="0" max="1000"')}
          ${keepExpiry ? `<p class="muted">All units will share the current expiry date of ${txt(row.expiry_date)}.</p>` : field("Expiry date", "expiry", expired ? "" : (row?.expiry_date ?? ""), "date", `min="${report.today}"`)}
          <output aria-live="polite"></output>
          <p class="muted">Report date · ${txt(report.today)} (UTC)</p>
          <div class="form-actions"><button>${adding ? "Add units" : "Save report"}</button><button type="button" class="subtle">Cancel</button></div>
          <div class="message" role="status"></div>
        </form>`;
      const form = panel.querySelector("form");
      form.querySelector("button[type=button]").onclick = () => dialog.close();
      const quantity = form.elements.units;
      function preview() {
        const n = quantity.valueAsNumber;
        form.querySelector("output").textContent = quantity.validity.valid
          ? adding
            ? `${base} + ${n} = ${base + n} units`
            : `New total · ${n} units`
          : `Enter a whole number from ${adding ? 1 : 0} to ${limit}.`;
      }
      quantity.oninput = preview;
      preview();
      if (dialog.open) quantity.focus();
      onSubmit(form, async () => {
        const values = formData(form);
        values.units = quantity.valueAsNumber + (adding ? base : 0);
        values.reported = report.today;
        values.group = group;
        if (row) values.expected = expectedStock(row);
        if (adding) values.minimum = row.minimum_units;
        if (keepExpiry) values.expiry = row.expiry_date;
        const result = await api(
          "/admin/stock" + (row ? "/" + row.id : ""),
          values,
        );
        if (!results.isConnected) return;
        if (dialog.open) dialog.close();
        $("#search [name=group]").value = group;
        $("#search [name=city]").value = params.get("city");
        await refresh();
        if (!results.isConnected || $("#msg").classList.contains("error"))
          return;
        message($("#msg"), result.message);
        const saved = results
          .querySelector('[data-row="' + result.id + '"]')
          ?.closest("tr");
        saved?.scrollIntoView({ block: "nearest" });
        if (saved && !paused && !reduced.matches)
          saved.animate(
            [{ backgroundColor: "#d9faef" }, { backgroundColor: "#fff" }],
            { duration: 1300 },
          );
      });
    }
  }
}

function search(p) {
  const donor = p === "donors";
  view.innerHTML =
    '<p class="sub">' +
    (donor
      ? "Search by city and blood group to find willing volunteers who consented to be listed."
      : "Search by blood group and city. Only administrators can add or edit units.") +
    '</p><div class="card"><form id="search" class="searchform">' +
    groupField() +
    cityField() +
    '<button>Search</button></form><div id="msg" role="status"></div></div><div id="results" aria-live="polite"></div>' +
    note(
      donor
        ? "Demo contacts are fictional. Blood group matching is a search filter only, not a confirmation of transfusion compatibility."
        : "Reports may be outdated or incomplete. Confirm availability and clinical suitability with a licensed blood bank.",
      true,
    );
  let latest = 0,
    submitted,
    lastData;
  const run = async (e, live = false) => {
    e?.preventDefault();
    const query = ++latest;
    const f = $("#search");
    if (!live) submitted = new URLSearchParams(formData(f));
    const params = submitted;
    try {
      let d = await api("/" + (donor ? "donors" : "stock") + "?" + params);
      if (query !== latest || !f.isConnected) return;
      if (live && lastData === JSON.stringify(d)) return;
      lastData = JSON.stringify(d);
      const label = donor ? "Matching donors" : "Reported stock";
      let html;
      if (donor)
        html = table(
          ["Donor", "Blood group", "City", "Demo contact"],
          d.items.map((r) => [
            txt(r.name),
            pill(r.blood_group),
            txt(r.city),
            txt(r.contact),
          ]),
        );
      else
        html = table(
          [
            "Institution",
            "Blood group",
            "Usable units",
            "Report date",
            "Status",
            "Manage stock",
          ],
          d.items.map((r) => [
            txt(r.name) + "<small>" + txt(r.city) + "</small>",
            pill(r.blood_group),
            r.status === "Unknown" ? "—" : txt(r.usable_units),
            txt(r.reported_date) +
              (r.stale ? "<small>Stale report</small>" : ""),
            pill(r.status) +
              (r.expiry_date < d.today
                ? "<small>Expired stock excluded</small>"
                : ""),
            `<div class="admin-controls"><button class="mini" data-operation="add" data-row="${r.id}" ${r.usable_units >= 1000 ? 'disabled title="Maximum of 1000 units"' : ""}>+ Add units</button><button class="mini subtle" data-operation="edit" data-row="${r.id}">Edit</button></div>`,
          ]),
        );
      $("#results").innerHTML =
        '<div class="section-head"><h2>' +
        label +
        '</h2><span class="muted">' +
        d.items.length +
        " record" +
        (d.items.length === 1 ? "" : "s") +
        "</span></div>" +
        html;
      if (!donor && !d.items.length)
        $("#results").innerHTML += note(
          "No reliable report is available for this location and group. Status: Unknown.",
        );
      if (!donor) stockEditor(d, params, run);
      message($("#msg"), "");
    } catch (err) {
      if (query === latest && f.isConnected) {
        lastData = null;
        $("#results").replaceChildren();
        message($("#msg"), err.message, true);
      }
    }
  };
  liveRefresh = () => run(null, true);
  $("#search").addEventListener("submit", run);
  run();
}
// Ignore responses for forms that have been replaced during navigation.
function onSubmit(form, submit) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    try {
      await submit(form);
    } catch (err) {
      message(form.querySelector("#msg, [role=status]"), err.message, true);
    } finally {
      button.disabled = false;
    }
  };
}
function register() {
  view.innerHTML =
    '<p class="sub">Join the donor directory using fictional details only.</p><div class="card formcard"><h2>Register a volunteer</h2><form id="register"><div class="formgrid" >' +
    field(
      "Full name",
      "name",
      "",
      "text",
      'maxlength="80" placeholder="Demo Donor 10"',
    ) +
    field(
      "Demo contact number",
      "contact",
      "",
      "tel",
      'placeholder="0000000010"',
    ) +
    groupField() +
    cityField() +
    '<label class="checkbox full"><input type="checkbox" name="consent" required> I consent to this fictional donor listing being shown in search results.</label><label class="checkbox full"><input type="checkbox" name="willing" checked> Mark as willing to be contacted.</label></div><div class="form-actions"><button>Register donor</button><a class="subtle action" href="#donors">Find donors</a></div><div id="msg" role="status"></div></form></div>' +
    note(
      "Registration is voluntary; administrators can update consent and willingness.",
    );
  onSubmit($("#register"), async (f) => {
    const d = formData(f);
    d.consent = f.consent.checked;
    d.willing = f.willing.checked;
    let r = await api("/donors", d);
    message(f.querySelector("#msg"), r.message);
    f.reset();
  });
}
function requestPage() {
  view.innerHTML =
    '<p class="sub">Use fictional details only. This demo does not contact emergency services.</p><div class="card formcard"><h2>Request blood</h2><form id="requestForm"><div class="formgrid" >' +
    field(
      "Requester name",
      "name",
      "",
      "text",
      'placeholder="Demo Requester"',
    ) +
    field("Demo contact", "contact", "", "tel", 'placeholder="0000000099"') +
    groupField() +
    field(
      "Units required",
      "units",
      "2",
      "number",
      'min="1" max="1000" step="1"',
    ) +
    cityField() +
    '</div><div class="form-actions"><button class="danger">Submit request</button></div><div id="msg" role="status"></div></form><div id="confirmation" role="status"></div></div>' +
    note(
      "This is an academic demonstration. For a real situation, contact qualified emergency services or a licensed blood bank.",
      true,
    );
  onSubmit($("#requestForm"), async (f) => {
    let d = await api("/requests", formData(f));
    sessionStorage.setItem("lastRequest", d.id);
    if (!f.isConnected) return;
    $("#confirmation").innerHTML =
      '<div class="notice"><strong>Request submitted</strong><p>Save your tracking ID:</p><p class="tracking-id">' +
      txt(d.id) +
      "</p><p>Status: " +
      pill(d.status) +
      '</p><button class="mini" id="trackNew" style="margin-top:8px">Track this request</button></div>';
    $("#trackNew").onclick = () => {
      location.hash = "track";
    };
    message($("#msg"), "");
    f.reset();
    $("#confirmation").scrollIntoView({
      block: "nearest",
      behavior: paused || reduced.matches ? "instant" : "smooth",
    });
  });
}
function tracking() {
  view.innerHTML =
    '<p class="sub">Enter a tracking ID to see request progress. Try the preloaded demo ID.</p><div class="card"><form id="trackForm" class="trackbox"><input class="inline-input" aria-label="Tracking ID" name="id" value="' +
    attr(sessionStorage.getItem("lastRequest") || "LD-DEMO-007") +
    '" placeholder="LD-DEMO-007" required><button>Track request</button></form><div id="msg" role="status"></div></div><div id="results" aria-live="polite"></div>';
  const form = $("#trackForm");
  let latest = 0,
    submitted,
    lastData;
  const run = async (e, live = false) => {
    e?.preventDefault();
    const query = ++latest;
    try {
      if (!live) submitted = form.querySelector("[name=id]").value.trim();
      const d = await api("/requests/" + encodeURIComponent(submitted));
      if (query !== latest || !form.isConnected) return;
      if (live && lastData === JSON.stringify(d)) return;
      lastData = JSON.stringify(d);
      let r = d.item,
        idx = stages.indexOf(r.status);
      $("#results").innerHTML =
        '<div class="card" style="margin-top:16px"><div class="result-head"><div><div class="tracking-id">' +
        txt(r.id) +
        '</div><p class="muted">' +
        txt(r.blood_group) +
        " · " +
        txt(r.units) +
        (r.units === 1 ? " unit" : " units") +
        " · " +
        txt(r.city) +
        "</p></div>" +
        pill(r.status) +
        '</div><div class="timeline">' +
        stages
          .map(
            (x, i) =>
              '<div class="step ' +
              (i === idx ? "current" : i < idx ? "done" : "") +
              '">' +
              (i < idx ? "✓ " : "") +
              x +
              "</div>",
          )
          .join("") +
        "</div><h3>Status history</h3>" +
        table(
          ["Status", "Updated (UTC)"],
          d.history.map((x) => [
            pill(x.new_status),
            txt(x.changed_at.replace("T", " ").slice(0, 19)),
          ]),
        ) +
        "</div>";
      message($("#msg"), "");
    } catch (err) {
      if (query !== latest || !form.isConnected) return;
      lastData = null;
      $("#results").innerHTML = "";
      message($("#msg"), err.message, true);
    }
  };
  liveRefresh = () => run(null, true);
  $("#trackForm").onsubmit = run;
  run();
}
function signIn(container, onSuccess) {
  container.innerHTML =
    '<div class="card login"><h2 id="editor-title">Administrator sign in</h2><p class="sub">Access donor operations, inventory, requests and Campus Blood Exchange.</p><form id="login"><label class="field">Username<input name="username" value="admin" required autocomplete="username"></label><label class="field">Password<input name="password" type="password" value="LifedropDemo!26" required autocomplete="current-password"></label><div class="form-actions"><button>Sign in</button></div><div class="message" role="status"></div></form>' +
    note("Credentials are prefilled for the local review demonstration.") +
    "</div>";
  onSubmit($("#login"), async (f) => {
    let d = await api("/login", formData(f));
    csrf = d.csrf;
    isAdmin = true;
    sessionUpdates?.postMessage("changed");
    $("#authBtn").textContent = "Console";
    if (f.isConnected) onSuccess();
  });
}
async function adminPage(t) {
  if (!isAdmin) {
    signIn(view, render);
    return;
  }
  if (!$("#adminBody"))
    view.innerHTML = '<p role="status">Loading records…</p>';
  let latest = 0,
    previous,
    editing = false;
  async function load(live = false) {
    const query = ++latest;
    const d = await api("/admin");
    if (t !== pageToken || query !== latest) return;
    const snapshot = JSON.stringify(d);
    if (live && previous === snapshot) return;
    if (live && editing) {
      message(
        $("#msg"),
        "New data available. Save your changes or reopen this tab to refresh.",
      );
      return;
    }
    previous = snapshot;
    showAdmin(t, d);
    $("#adminBody").oninput = () => {
      editing = true;
    };
  }
  liveRefresh = () =>
    load(true).catch((err) => {
      if (t === pageToken) message($("#msg"), err.message, true);
    });
  await load();
}
function showAdmin(t, d) {
  view.innerHTML =
    '<div class="result-head"><p class="sub" style="margin:0">Manage demonstration records and coordinate campus shortages.</p><button id="logout" class="subtle">Sign out</button></div><div class="grid stats" style="margin-top:18px">' +
    [
      ["Open requests", d.requests.filter((x) => x.status !== "Closed").length],
      ["Donor records", d.donors.length],
      ["Stock reports", d.stocks.length],
      ["Shortage alerts", d.alerts.length],
    ]
      .map(
        (x, i) =>
          '<div class="stat ' +
          (i === 3 ? "alert" : "") +
          '"><span>' +
          x[0] +
          "</span><strong>" +
          x[1] +
          "</strong></div>",
      )
      .join("") +
    '</div><div class="tabs">' +
    [
      ["exchange", "Campus exchange"],
      ["requests", "Requests"],
      ["stock", "Inventory"],
      ["donors", "Donors"],
      ["audit", "Audit log"],
    ]
      .map(
        (x) =>
          '<button class="' +
          (adminTab === x[0] ? "active" : "") +
          '" aria-pressed="' +
          (adminTab === x[0]) +
          '" data-tab="' +
          x[0] +
          '">' +
          x[1] +
          "</button>",
      )
      .join("") +
    '</div><div id="adminBody"></div><div id="msg" role="status"></div>';
  $("#logout").onclick = async () => {
    try {
      let r = await api("/logout", {});
      csrf = r.csrf;
      isAdmin = false;
      sessionUpdates?.postMessage("changed");
      $("#authBtn").textContent = "Admin";
      render();
    } catch (err) {
      if (t === pageToken) message($("#msg"), err.message, true);
    }
  };
  document.querySelectorAll("[data-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        adminTab = b.dataset.tab;
        render().then(() => $(".tabs .active")?.focus({ preventScroll: true }));
      }),
  );
  let body = $("#adminBody");
  if (adminTab === "exchange") {
    body.innerHTML =
      '<div class="card"><h2>Campus Blood Exchange</h2><p class="sub">Reserve-aware shortage coordination: a source must have fresh, usable stock above its own minimum. Proposed transfers are coordination records only.</p>' +
      table(
        [
          "Institution in shortage",
          "Group",
          "Reported units / minimum",
          "Suggested source",
          "Action",
        ],
        d.alerts.map((a) => {
          let deficit = a.outstanding_units;
          let options = a.sources
            .map(
              (s) =>
                '<option value="' +
                s.stock_id +
                '">' +
                txt(s.name) +
                " · surplus " +
                s.surplus +
                "</option>",
            )
            .join("");
          return [
            txt(a.name),
            pill(a.blood_group),
            txt(a.usable_units) +
              " / " +
              txt(a.minimum_units) +
              '<small class="pill shortage">Short by ' +
              (a.minimum_units - a.usable_units) +
              "</small>" +
              (a.outstanding_units === 0
                ? "<small>Proposal already recorded</small>"
                : ""),
            a.sources.length
              ? '<select aria-label="Suggested source" class="inline-input" id="src' +
                a.id +
                '">' +
                options +
                "</select>"
              : "No eligible surplus",
            a.sources.length
              ? '<button class="mini" data-propose="' +
                a.id +
                '" data-units="' +
                deficit +
                '">Propose ' +
                deficit +
                (deficit === 1 ? " unit" : " units") +
                "</button>"
              : "—",
          ];
        }),
      ) +
      '</div><div class="section-head"><h2>Transfer proposals</h2></div>' +
      table(
        ["From → To", "Group", "Units", "Status", "Decision"],
        d.transfers.map((x) => [
          txt(x.offering) + "<small>→ " + txt(x.receiving) + "</small>",
          pill(x.blood_group),
          txt(x.units),
          pill(x.status),
          x.status === "Proposed"
            ? '<div class="admin-controls"><button class="mini" data-review="' +
              x.id +
              '" data-status="Accepted">Accept</button><button class="mini subtle" data-review="' +
              x.id +
              '" data-status="Declined">Decline</button></div>'
            : "Recorded",
        ]),
      ) +
      note(
        "Acceptance records a coordination decision, not a confirmed donation, transportation event or change to physical inventory.",
      );
    document.querySelectorAll("[data-propose]").forEach(
      (b) =>
        (b.onclick = () =>
          save("/admin/transfers", {
            receiving: Number(b.dataset.propose),
            offering: Number($("#src" + b.dataset.propose).value),
            units: Number(b.dataset.units),
          })),
    );
    document.querySelectorAll("[data-review]").forEach(
      (b) =>
        (b.onclick = () =>
          save("/admin/transfers/" + b.dataset.review, {
            status: b.dataset.status,
          })),
    );
  } else if (adminTab === "requests") {
    body.innerHTML =
      "<h2>Emergency requests</h2>" +
      table(
        ["Tracking ID", "Blood group / units", "City", "Status", "Next action"],
        d.requests.map((r) => {
          let next = stages[stages.indexOf(r.status) + 1];
          return [
            txt(r.id) + "<small>" + txt(r.name) + "</small>",
            pill(r.blood_group) + " · " + txt(r.units),
            txt(r.city),
            pill(r.status),
            next
              ? '<button class="mini" data-req="' +
                attr(r.id) +
                '" data-next="' +
                next +
                '">' +
                next +
                "</button>"
              : "Complete",
          ];
        }),
      );
    document.querySelectorAll("[data-req]").forEach(
      (b) =>
        (b.onclick = () =>
          save("/admin/requests/" + b.dataset.req, {
            status: b.dataset.next,
          })),
    );
  } else if (adminTab === "stock") {
    body.innerHTML =
      '<h2>Inventory reports</h2><p class="sub">Change the reported count, reserve and dates. Expired or stale records are handled automatically.</p>' +
      table(
        ["Institution", "Group", "Status", "Units / minimum / dates", "Save"],
        d.stocks.map((r) => [
          txt(r.name),
          pill(r.blood_group),
          pill(r.status) + (r.shortage ? "<small>Shortage</small>" : ""),
          '<div class="admin-controls" id="stock' +
            r.id +
            '"><label>Units <input title="Units" name="units" type="number" min="0" value="' +
            r.units +
            '"></label><label>Min <input title="Minimum" name="minimum" type="number" min="0" value="' +
            r.minimum_units +
            '"></label><label>Expiry <input name="expiry" type="date" value="' +
            r.expiry_date +
            '"></label><label>Report <input name="reported" type="date" value="' +
            r.reported_date +
            '"></label></div>',
          '<button class="mini" data-stock="' + r.id + '">Save</button>',
        ]),
      );
    document.querySelectorAll("[data-stock]").forEach(
      (b) =>
        (b.onclick = () => {
          let c = $("#stock" + b.dataset.stock),
            v = Object.fromEntries(
              [...c.querySelectorAll("input")].map((x) => [x.name, x.value]),
            );
          v.expected = expectedStock(
            d.stocks.find((r) => r.id === Number(b.dataset.stock)),
          );
          save("/admin/stock/" + b.dataset.stock, v);
        }),
    );
  } else if (adminTab === "donors") {
    body.innerHTML =
      "<h2>Donor management</h2>" +
      table(
        ["Donor", "Group", "City", "Preferences", "Save"],
        d.donors.map((r) => [
          txt(r.name),
          pill(r.blood_group),
          txt(r.city),
          '<div class="admin-controls" id="donor' +
            r.id +
            '"><label><input name="consent" type="checkbox" ' +
            (r.consent ? "checked" : "") +
            '> Consent</label><label><input name="willing" type="checkbox" ' +
            (r.willing ? "checked" : "") +
            "> Willing</label></div>",
          '<button class="mini" data-donor="' + r.id + '">Save</button>',
        ]),
      );
    document.querySelectorAll("[data-donor]").forEach(
      (b) =>
        (b.onclick = () => {
          let c = $("#donor" + b.dataset.donor);
          save("/admin/donors/" + b.dataset.donor, {
            consent: c.querySelector("[name=consent]").checked,
            willing: c.querySelector("[name=willing]").checked,
          });
        }),
    );
  } else
    body.innerHTML =
      "<h2>Audit log</h2>" +
      table(
        ["Action", "Record", "Time (UTC)"],
        d.logs.map((r) => [
          txt(r.action),
          txt(r.target),
          txt(r.created_at.replace("T", " ").slice(0, 19)),
        ]),
      );
}
async function save(path, data) {
  const t = pageToken;
  try {
    let d = await api(path, data);
    if (t !== pageToken) return;
    await render();
    if (page() === "admin") message($("#msg"), d.message);
  } catch (err) {
    if (t === pageToken) message($("#msg"), err.message, true);
  }
}
async function render() {
  const t = ++pageToken,
    p = page();
  liveRefresh = null;
  setHeader(p);
  try {
    if (p === "home") await home(t);
    else if (p === "donors" || p === "stock") search(p);
    else if (p === "register") register();
    else if (p === "request") requestPage();
    else if (p === "track") tracking();
    else await adminPage(t);
  } catch (err) {
    if (t === pageToken)
      view.innerHTML =
        '<div class="notice warn">' + esc(err.message) + "</div>";
  }
}
window.addEventListener("hashchange", () => {
  if (page() !== "admin") adminTab = "exchange";
  window.scrollTo(0, 0);
  $("#main").focus({ preventScroll: true });
  render();
  if (!reduced.matches && !paused)
    $("#main").animate(
      [
        { opacity: 0.45, transform: "translateY(7px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 300, easing: "ease-out" },
    );
});
refreshSession()
  .then(() => {
    connect();
    return render();
  })
  .catch((e) => (view.textContent = e.message));
