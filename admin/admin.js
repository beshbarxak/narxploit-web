"use strict";
/* NarXploit admin — schema-driven CRUD editor. No inline code (strict CSP). */
(function () {
  const app = document.getElementById("app");
  const state = { authed: false, csrf: null, schema: null, sections: [], data: null, active: null, dirty: false };

  /* ------------------------------- DOM helper -------------------------------- */
  function h(tag, props, kids) {
    const e = document.createElement(tag);
    if (props) for (const k in props) {
      if (k === "class") e.className = props[k];
      else if (k === "text") e.textContent = props[k];
      else if (k === "html") e.innerHTML = props[k]; // only used with static strings
      else if (k.startsWith("on") && typeof props[k] === "function") e.addEventListener(k.slice(2), props[k]);
      else if (props[k] != null) e.setAttribute(k, props[k]);
    }
    if (kids != null) (Array.isArray(kids) ? kids : [kids]).forEach((c) => {
      if (c == null) return;
      e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return e;
  }

  /* --------------------------------- API ------------------------------------- */
  async function api(method, path, body) {
    const headers = {};
    const opts = { method, headers, credentials: "same-origin" };
    if (body !== undefined) { headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    if (method !== "GET" && state.csrf) headers["X-CSRF-Token"] = state.csrf;
    let res, data = null;
    try { res = await fetch(path, opts); } catch { return { status: 0, data: { error: "network error" } }; }
    try { data = await res.json(); } catch { /* no body */ }
    return { status: res.status, data };
  }

  /* ------------------------------ model paths -------------------------------- */
  function isContainer(n) { return n && typeof n.kind === "string"; }

  function defaultScalar(f) {
    switch (f.type) {
      case "number": return f.min != null ? f.min : 0;
      case "bool": return false;
      case "tags": return [];
      case "select": return (f.options && f.options[0]) || "";
      default: return "";
    }
  }
  function defaultObject(fields) {
    const o = {};
    for (const k in fields) o[k] = isContainer(fields[k]) ? defaultContainer(fields[k]) : defaultScalar(fields[k]);
    return o;
  }
  function defaultContainer(node) {
    if (node.kind === "list") return [];
    if (node.kind === "scalar") return defaultScalar(node.field);
    return defaultObject(node.fields);
  }

  /* -------------------------------- toast ------------------------------------ */
  let toastEl;
  function toast(msg, kind, detail) {
    if (!toastEl) { toastEl = h("div", { class: "toast toast--hidden" }); document.body.appendChild(toastEl); }
    toastEl.className = "toast toast--" + (kind || "ok");
    toastEl.textContent = "";
    toastEl.appendChild(h("div", { text: msg }));
    if (detail) toastEl.appendChild(h("pre", { text: detail }));
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toastEl.className = "toast toast--hidden"; }, detail ? 9000 : 3500);
  }

  function markDirty() {
    state.dirty = true;
    const btn = document.getElementById("saveBtn");
    if (btn) btn.disabled = false;
    const dot = document.getElementById("dirtyDot");
    if (dot) dot.style.display = "inline-block";
  }

  /* ------------------------------ field render ------------------------------- */
  function renderField(f, value, onChange) {
    const wrap = h("div", { class: f.type === "bool" ? "field field--bool" : "field" });
    let input;

    if (f.type === "textarea") {
      input = h("textarea", { maxlength: f.max || 2000 });
      input.value = value == null ? "" : String(value);
      input.addEventListener("input", () => onChange(input.value));
    } else if (f.type === "select") {
      input = h("select");
      (f.options || []).forEach((o) => input.appendChild(h("option", { value: o, text: o })));
      input.value = value == null ? "" : String(value);
      input.addEventListener("change", () => onChange(input.value));
    } else if (f.type === "bool") {
      input = h("input", { type: "checkbox" });
      input.checked = !!value;
      input.addEventListener("change", () => onChange(input.checked));
    } else if (f.type === "tags") {
      input = h("input", { type: "text" });
      input.value = Array.isArray(value) ? value.join(", ") : "";
      input.addEventListener("input", () =>
        onChange(input.value.split(",").map((s) => s.trim()).filter(Boolean)));
    } else {
      const map = { number: "number", url: "url", email: "email", date: "date" };
      input = h("input", { type: map[f.type] || "text" });
      if (f.max) input.setAttribute("maxlength", f.max);
      if (f.type === "number") { if (f.min != null) input.min = f.min; if (f.max != null) input.max = f.max; }
      input.value = value == null ? "" : String(value);
      input.addEventListener("input", () =>
        onChange(f.type === "number" ? (input.value === "" ? 0 : Number(input.value)) : input.value));
    }

    const label = h("label", { text: f.label || "" });
    if (f.type === "bool") { wrap.appendChild(input); wrap.appendChild(label); }
    else { wrap.appendChild(label); wrap.appendChild(input); }
    if (f.type === "tags") wrap.appendChild(h("div", { class: "hint", text: "comma-separated" }));
    return wrap;
  }

  /* ------------------------- object / list render ---------------------------- */
  function renderObjectFields(fields, obj, host) {
    for (const key of Object.keys(fields)) {
      const child = fields[key];
      if (isContainer(child)) {
        if (child.kind === "list") {
          host.appendChild(renderList(child, obj[key] || (obj[key] = []), child.label || key));
        } else if (child.kind === "object") {
          const grp = h("div", { class: "obj-group" }, h("div", { class: "obj-group__title", text: child.label || key }));
          if (!obj[key] || typeof obj[key] !== "object") obj[key] = defaultObject(child.fields);
          renderObjectFields(child.fields, obj[key], grp);
          host.appendChild(grp);
        } else if (child.kind === "scalar") {
          host.appendChild(renderField(child.field, obj[key], (v) => { obj[key] = v; markDirty(); }));
        }
      } else {
        host.appendChild(renderField(child, obj[key], (v) => { obj[key] = v; markDirty(); }));
      }
    }
  }

  function renderList(node, arr, label) {
    const box = h("div", { class: "obj-group" });
    const head = h("div", { class: "obj-group__title" }, [
      document.createTextNode((label || "").toUpperCase()),
      h("span", { class: "list__count", id: "cnt", text: `${arr.length}${node.max ? " / " + node.max : ""}` }),
    ]);
    box.appendChild(head);
    const itemsHost = h("div");
    box.appendChild(itemsHost);

    function refreshCount() { head.querySelector("#cnt").textContent = `${arr.length}${node.max ? " / " + node.max : ""}`; }

    function drawItems() {
      itemsHost.textContent = "";
      arr.forEach((item, i) => {
        const titleVal = (node.titleField && item && item[node.titleField]) || `item ${i + 1}`;
        const card = h("div", { class: "list__item" });
        const ctrls = h("div", { class: "list__ctrls" }, [
          h("button", { class: "btn btn--sm", text: "↑", title: "move up",
            onclick: () => { if (i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; markDirty(); drawItems(); } } }),
          h("button", { class: "btn btn--sm", text: "↓", title: "move down",
            onclick: () => { if (i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; markDirty(); drawItems(); } } }),
          h("button", { class: "btn btn--sm btn--danger", text: "✕", title: "remove",
            onclick: () => { arr.splice(i, 1); markDirty(); drawItems(); refreshCount(); } }),
        ]);
        card.appendChild(h("div", { class: "list__itemhead" }, [
          h("div", { class: "list__itemtitle" }, [document.createTextNode("▹ "), h("b", { text: String(titleVal) })]),
          ctrls,
        ]));
        const body = h("div");
        renderObjectFields(node.item, item, body);
        card.appendChild(body);
        itemsHost.appendChild(card);
      });
    }
    drawItems();

    const addBtn = h("button", { class: "btn list__add", text: "+ Add",
      onclick: () => {
        if (node.max && arr.length >= node.max) { toast(`Max ${node.max} items`, "err"); return; }
        arr.push(defaultObject(node.item)); markDirty(); drawItems(); refreshCount();
      } });
    box.appendChild(addBtn);
    return box;
  }

  /* ------------------------------ section view ------------------------------- */
  function renderContentNode(key, host) {
    const node = state.schema[key];
    if (!node) return;

    const section = h("section", { class: "content-group" });
    section.appendChild(h("h3", { class: "content-group__title", text: node.label || key }));
    section.appendChild(h("div", { class: "content-group__key", text: key }));

    if (node.kind === "scalar") {
      section.appendChild(renderField(node.field, state.data[key], (v) => { state.data[key] = v; markDirty(); }));
    } else if (node.kind === "list") {
      if (!Array.isArray(state.data[key])) state.data[key] = [];
      section.appendChild(renderList(node, state.data[key], node.label || key));
    } else {
      if (!state.data[key] || typeof state.data[key] !== "object") state.data[key] = defaultObject(node.fields);
      const fields = h("div");
      renderObjectFields(node.fields, state.data[key], fields);
      section.appendChild(fields);
    }

    host.appendChild(section);
  }

  function registrationDatum(label, value, href) {
    const box = h("div", { class: "reg-data" });
    box.appendChild(h("span", { text: label }));
    if (href && value) box.appendChild(h("a", { href, text: value }));
    else box.appendChild(h("b", { text: value || "—" }));
    return box;
  }

  function renderRegistrationMember(member, index) {
    const card = h("div", { class: "reg-member" });
    card.appendChild(h("div", { class: "reg-member__head" }, [
      h("span", { class: "reg-member__number", text: String(index + 1).padStart(2, "0") }),
      h("div", {}, [
        h("h4", { text: member.fullName || `Member ${index + 1}` }),
        h("div", { class: "reg-member__role", text: member.role || (index === 0 ? "Captain" : "Member") }),
      ]),
    ]));
    const data = h("div", { class: "reg-member__data" }, [
      registrationDatum("Email", member.email, member.email ? `mailto:${member.email}` : ""),
      registrationDatum("Phone", member.phone, member.phone ? `tel:${member.phone}` : ""),
      registrationDatum("Telegram", member.telegram),
      registrationDatum("Organization", member.organization),
      registrationDatum("Country", member.country),
    ]);
    card.appendChild(data);
    card.appendChild(h("div", { class: "reg-about" }, [
      h("span", { text: "About" }),
      h("p", { text: member.about || "—" }),
    ]));
    return card;
  }

  function csvCell(value) {
    let text = value == null ? "" : String(value);
    if (/^[=+\-@]/.test(text.trimStart())) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function downloadRegistrationsCsv(registrations) {
    const rows = [[
      "Registration ID", "Submitted", "Status", "Team", "Team size", "Member number",
      "Role", "Full name", "Email", "Phone", "Telegram", "Organization", "Country", "About",
    ]];
    registrations.forEach((registration) => {
      (registration.members || []).forEach((member, index) => rows.push([
        registration.id,
        registration.createdAt,
        registration.status,
        registration.teamName,
        registration.teamSize,
        index + 1,
        member.role || (index === 0 ? "Captain" : "Member"),
        member.fullName,
        member.email,
        member.phone,
        member.telegram,
        member.organization,
        member.country,
        member.about,
      ]));
    });
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = h("a", { href: url, download: `narxploit-registrations-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function renderRegistrations(host) {
    const loading = h("div", { class: "reg-empty", text: "Loading registrations…" });
    host.appendChild(loading);
    const response = await api("GET", "/api/registrations");
    if (!host.isConnected || state.active !== "registrations") return;
    loading.remove();
    if (response.status !== 200) {
      host.appendChild(h("div", { class: "reg-empty reg-empty--error", text: (response.data && response.data.error) || "Could not load registrations." }));
      return;
    }

    const registrations = (response.data && response.data.registrations) || [];
    const counts = { new: 0, reviewing: 0, approved: 0, rejected: 0 };
    registrations.forEach((item) => { if (counts[item.status] != null) counts[item.status] += 1; });
    host.appendChild(h("div", { class: "reg-summary" }, [
      h("div", {}, [h("b", { text: registrations.length }), h("span", { text: "total" })]),
      h("div", {}, [h("b", { text: counts.new }), h("span", { text: "new" })]),
      h("div", {}, [h("b", { text: counts.reviewing }), h("span", { text: "reviewing" })]),
      h("div", {}, [h("b", { text: counts.approved }), h("span", { text: "approved" })]),
    ]));

    if (!registrations.length) {
      host.appendChild(h("div", { class: "reg-empty", text: "No team registrations yet." }));
      return;
    }

    const search = h("input", { type: "search", placeholder: "Search team or participant…", "aria-label": "Search registrations" });
    const statusFilter = h("select", { "aria-label": "Filter registrations by status" });
    [
      ["", "All statuses"],
      ["new", "New"],
      ["reviewing", "Reviewing"],
      ["approved", "Approved"],
      ["rejected", "Rejected"],
    ].forEach(([value, text]) => statusFilter.appendChild(h("option", { value, text })));
    const shown = h("span", { class: "reg-tools__shown" });
    const exportButton = h("button", { class: "btn", type: "button", text: "Export CSV" });
    host.appendChild(h("div", { class: "reg-tools" }, [search, statusFilter, shown, exportButton]));

    const list = h("div", { class: "reg-list" });
    const entries = [];
    let applyFilters = function () {};
    registrations.forEach((registration) => {
      const status = h("select", { class: `reg-status reg-status--${registration.status}`, "aria-label": `Status for ${registration.teamName}` });
      ["new", "reviewing", "approved", "rejected"].forEach((value) => {
        const option = h("option", { value, text: value });
        option.selected = registration.status === value;
        status.appendChild(option);
      });
      status.addEventListener("change", async () => {
        const nextStatus = status.value;
        status.disabled = true;
        const result = await api("PUT", `/api/registrations/${registration.id}`, { status: nextStatus });
        status.disabled = false;
        if (result.status === 200) {
          registration.status = nextStatus;
          status.className = `reg-status reg-status--${nextStatus}`;
          applyFilters();
          const notification = result.data && result.data.notification;
          if (notification && notification.queued) {
            toast(`Registration marked ${nextStatus}. Email queued for the captain`, "ok");
          } else if (notification && !notification.skipped) {
            toast(
              `Registration marked ${nextStatus}, but the captain email failed`,
              "err",
              notification.error
            );
          } else {
            toast(`Registration marked ${nextStatus}`, "ok");
          }
        } else {
          status.value = registration.status;
          toast(
            (result.data && result.data.error) || "Could not update status",
            "err",
            result.data && result.data.detail
          );
        }
      });

      const created = new Date(registration.createdAt);
      const dateText = Number.isNaN(created.getTime()) ? registration.createdAt : created.toLocaleString();
      const card = h("article", { class: "reg-card" });
      card.appendChild(h("div", { class: "reg-card__head" }, [
        h("div", {}, [
          h("div", { class: "reg-card__id", text: `#${registration.id}` }),
          h("h3", { text: registration.teamName }),
          h("p", { text: `${registration.teamSize} member${registration.teamSize === 1 ? "" : "s"} · submitted ${dateText}` }),
        ]),
        status,
      ]));
      const members = h("div", { class: "reg-members" });
      (registration.members || []).forEach((member, index) => members.appendChild(renderRegistrationMember(member, index)));
      card.appendChild(members);
      list.appendChild(card);
      entries.push({
        card,
        registration,
        searchText: JSON.stringify(registration).toLowerCase(),
      });
    });
    host.appendChild(list);

    applyFilters = function () {
      const query = search.value.trim().toLowerCase();
      const requiredStatus = statusFilter.value;
      let visible = 0;
      entries.forEach((entry) => {
        const match = (!query || entry.searchText.includes(query)) &&
          (!requiredStatus || entry.registration.status === requiredStatus);
        entry.card.hidden = !match;
        if (match) visible += 1;
      });
      shown.textContent = `${visible} of ${entries.length} teams`;
    };
    search.addEventListener("input", applyFilters);
    statusFilter.addEventListener("change", applyFilters);
    exportButton.addEventListener("click", () => {
      const visible = entries.filter((entry) => !entry.card.hidden).map((entry) => entry.registration);
      downloadRegistrationsCsv(visible);
      toast(`Exported ${visible.length} team${visible.length === 1 ? "" : "s"}`, "ok");
    });
    applyFilters();
  }

  function downloadGuestRegistrationsCsv(registrations) {
    const rows = [[
      "Registration ID", "Submitted", "Status", "Full name", "Email", "Phone",
      "Telegram", "Organization", "Category", "City / country",
    ]];
    registrations.forEach((guest) => rows.push([
      guest.id,
      guest.createdAt,
      guest.status,
      guest.fullName,
      guest.email,
      guest.phone,
      guest.telegram,
      guest.organization,
      guest.category,
      guest.location,
    ]));
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = h("a", { href: url, download: `narxploit-guests-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function renderGuestRegistrations(host) {
    const loading = h("div", { class: "reg-empty", text: "Loading guest registrations…" });
    host.appendChild(loading);
    const response = await api("GET", "/api/guest-registrations");
    if (!host.isConnected || state.active !== "guest-registrations") return;
    loading.remove();
    if (response.status !== 200) {
      host.appendChild(h("div", { class: "reg-empty reg-empty--error", text: (response.data && response.data.error) || "Could not load guest registrations." }));
      return;
    }

    const registrations = (response.data && response.data.registrations) || [];
    const counts = { new: 0, reviewing: 0, approved: 0, rejected: 0 };
    registrations.forEach((item) => { if (counts[item.status] != null) counts[item.status] += 1; });
    host.appendChild(h("div", { class: "reg-summary" }, [
      h("div", {}, [h("b", { text: registrations.length }), h("span", { text: "total" })]),
      h("div", {}, [h("b", { text: counts.new }), h("span", { text: "new" })]),
      h("div", {}, [h("b", { text: counts.reviewing }), h("span", { text: "reviewing" })]),
      h("div", {}, [h("b", { text: counts.approved }), h("span", { text: "approved" })]),
    ]));

    if (!registrations.length) {
      host.appendChild(h("div", { class: "reg-empty", text: "No guest registrations yet." }));
      return;
    }

    const search = h("input", { type: "search", placeholder: "Search guest…", "aria-label": "Search guest registrations" });
    const statusFilter = h("select", { "aria-label": "Filter guest registrations by status" });
    [
      ["", "All statuses"],
      ["new", "New"],
      ["reviewing", "Reviewing"],
      ["approved", "Approved"],
      ["rejected", "Rejected"],
    ].forEach(([value, text]) => statusFilter.appendChild(h("option", { value, text })));
    const shown = h("span", { class: "reg-tools__shown" });
    const exportButton = h("button", { class: "btn", type: "button", text: "Export CSV" });
    host.appendChild(h("div", { class: "reg-tools" }, [search, statusFilter, shown, exportButton]));

    const list = h("div", { class: "reg-list" });
    const entries = [];
    let applyFilters = function () {};
    registrations.forEach((guest) => {
      const status = h("select", { class: `reg-status reg-status--${guest.status}`, "aria-label": `Status for ${guest.fullName}` });
      ["new", "reviewing", "approved", "rejected"].forEach((value) => {
        const option = h("option", { value, text: value });
        option.selected = guest.status === value;
        status.appendChild(option);
      });
      status.addEventListener("change", async () => {
        const nextStatus = status.value;
        status.disabled = true;
        const result = await api("PUT", `/api/guest-registrations/${guest.id}`, { status: nextStatus });
        status.disabled = false;
        if (result.status === 200) {
          guest.status = nextStatus;
          status.className = `reg-status reg-status--${nextStatus}`;
          applyFilters();
          toast(`Guest registration marked ${nextStatus}`, "ok");
        } else {
          status.value = guest.status;
          toast((result.data && result.data.error) || "Could not update guest status", "err");
        }
      });

      const created = new Date(guest.createdAt);
      const dateText = Number.isNaN(created.getTime()) ? guest.createdAt : created.toLocaleString();
      const card = h("article", { class: "reg-card" });
      card.appendChild(h("div", { class: "reg-card__head" }, [
        h("div", {}, [
          h("div", { class: "reg-card__id", text: `#${guest.id}` }),
          h("h3", { text: guest.fullName }),
          h("p", { text: `${guest.category} · submitted ${dateText}` }),
        ]),
        status,
      ]));
      const details = h("div", { class: "reg-members" });
      details.appendChild(h("div", { class: "reg-member" }, [
        h("div", { class: "reg-member__data" }, [
          registrationDatum("Email", guest.email, guest.email ? `mailto:${guest.email}` : ""),
          registrationDatum("Phone", guest.phone, guest.phone ? `tel:${guest.phone}` : ""),
          registrationDatum("Telegram", guest.telegram),
          registrationDatum("Organization", guest.organization),
          registrationDatum("Category", guest.category),
          registrationDatum("City / country", guest.location),
        ]),
      ]));
      card.appendChild(details);
      list.appendChild(card);
      entries.push({ card, registration: guest, searchText: JSON.stringify(guest).toLowerCase() });
    });
    host.appendChild(list);

    applyFilters = function () {
      const query = search.value.trim().toLowerCase();
      const requiredStatus = statusFilter.value;
      let visible = 0;
      entries.forEach((entry) => {
        const match = (!query || entry.searchText.includes(query)) &&
          (!requiredStatus || entry.registration.status === requiredStatus);
        entry.card.hidden = !match;
        if (match) visible += 1;
      });
      shown.textContent = `${visible} of ${entries.length} guests`;
    };
    search.addEventListener("input", applyFilters);
    statusFilter.addEventListener("change", applyFilters);
    exportButton.addEventListener("click", () => {
      const visible = entries.filter((entry) => !entry.card.hidden).map((entry) => entry.registration);
      downloadGuestRegistrationsCsv(visible);
      toast(`Exported ${visible.length} guest${visible.length === 1 ? "" : "s"}`, "ok");
    });
    applyFilters();
  }

  function renderSection(key) {
    const section = state.sections.find((item) => item.key === key) || state.sections[0];
    if (!section) return;
    state.active = section.key;
    document.querySelectorAll(".side__nav button").forEach((b) =>
      b.classList.toggle("active", b.dataset.key === section.key));
    const main = document.getElementById("sectionHost");
    main.textContent = "";
    main.appendChild(h("h2", { class: "sec-title", text: section.label || section.key }));
    main.appendChild(h("div", { class: "sec-help", text: `// ${section.key}` }));
    const special = Boolean(section.view);
    const saveBtn = document.getElementById("saveBtn");
    const reloadBtn = document.getElementById("reloadBtn");
    const modeLabel = document.getElementById("modeLabel");
    if (saveBtn) saveBtn.hidden = special;
    if (reloadBtn) reloadBtn.textContent = special ? "Refresh" : "Reload";
    if (modeLabel) modeLabel.textContent = section.view === "registrations" ? "team registrations" :
      section.view === "guest-registrations" ? "guest registrations" : "content editor";
    if (section.view === "registrations") { renderRegistrations(main); return; }
    if (section.view === "guest-registrations") { renderGuestRegistrations(main); return; }
    (section.content || []).forEach((contentKey) => renderContentNode(contentKey, main));
  }

  /* -------------------------------- actions ---------------------------------- */
  async function save() {
    const btn = document.getElementById("saveBtn");
    if (btn) btn.disabled = true;
    const { status, data } = await api("PUT", "/api/content", state.data);
    if (status === 200) {
      state.dirty = false;
      const dot = document.getElementById("dirtyDot"); if (dot) dot.style.display = "none";
      toast("Saved ✓ — the public site is updated", "ok");
    } else if (status === 401) {
      toast("Session expired — please log in again", "err");
      setTimeout(renderLogin, 800);
    } else if (status === 400 && data && data.details) {
      if (btn) btn.disabled = false;
      toast("Validation failed", "err", data.details.join("\n"));
    } else {
      if (btn) btn.disabled = false;
      toast((data && data.error) || "Save failed", "err");
    }
  }

  async function reload() {
    const activeSection = state.sections.find((section) => section.key === state.active);
    if (activeSection && activeSection.view) {
      renderSection(activeSection.key);
      toast("Registrations refreshed", "ok");
      return;
    }
    if (state.dirty && !confirm("Discard unsaved changes and reload from server?")) return;
    const res = await api("GET", "/api/content");
    if (res.status === 200) { state.data = res.data; state.dirty = false; renderSection(state.active || state.sections[0].key); toast("Reloaded from server", "ok"); }
    else toast("Reload failed", "err");
  }

  async function logout() {
    await api("POST", "/api/logout");
    state.authed = false; state.csrf = null; state.data = null;
    renderLogin();
  }

  /* --------------------------------- views ----------------------------------- */
  function renderShell() {
    app.className = "";
    app.textContent = "";
    const nav = h("nav", { class: "side__nav" });
    state.sections.forEach((section) => {
      nav.appendChild(h("button", {
        "data-key": section.key,
        text: section.label || section.key,
        onclick: () => renderSection(section.key),
      }));
    });
    const side = h("aside", { class: "side" }, [
      h("div", { class: "side__brand", html: 'NAR<span class="x">X</span> admin' }),
      nav,
    ]);
    const topbar = h("div", { class: "topbar" }, [
      h("div", {}, [
        h("span", { id: "dirtyDot", class: "dirty-dot" }),
        h("span", { id: "modeLabel", class: "mono", text: "content editor" }),
      ]),
      h("div", { class: "topbar__actions" }, [
        h("a", { class: "btn btn--sm", href: "/", target: "_blank", text: "View site ↗" }),
        h("button", { id: "reloadBtn", class: "btn btn--sm", text: "Reload", onclick: reload }),
        h("button", { class: "btn btn--sm", text: "Logout", onclick: logout }),
        h("button", { id: "saveBtn", class: "btn btn--primary", text: "Save", disabled: "", onclick: save }),
      ]),
    ]);
    document.getElementById("dirtyDot") && (document.getElementById("dirtyDot").style.display = "none");
    const main = h("main", { class: "main" }, [topbar, h("div", { id: "sectionHost" })]);
    app.appendChild(h("div", { class: "shell" }, [side, main]));
    renderSection(state.sections[0].key);
    const dd = document.getElementById("dirtyDot"); if (dd) dd.style.display = "none";
  }

  function renderLogin(errMsg) {
    app.className = "";
    app.textContent = "";
    const err = h("div", { class: "login__err", text: errMsg || "" });
    const pw = h("input", { type: "password", id: "pw", autocomplete: "current-password", autofocus: "" });
    async function submit() {
      err.textContent = "";
      const { status, data } = await api("POST", "/api/login", { password: pw.value });
      if (status === 200) { state.authed = true; state.csrf = data.csrf; boot(true); }
      else err.textContent = (data && data.error) || "Login failed";
    }
    pw.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
    const card = h("div", { class: "login__card" }, [
      h("div", { class: "login__logo", html: 'NAR<span class="x">X</span>PLOIT' }),
      h("div", { class: "login__sub", text: "admin · content editor" }),
      h("label", { for: "pw", text: "Password" }),
      pw,
      h("button", { text: "Sign in", onclick: submit }),
      err,
    ]);
    app.appendChild(h("div", { class: "login" }, card));
    pw.focus();
  }

  /* --------------------------------- boot ------------------------------------ */
  async function boot(afterLogin) {
    if (!afterLogin) {
      const s = await api("GET", "/api/session");
      if (s.status !== 200 || !s.data.authenticated) return renderLogin();
      state.authed = true; state.csrf = s.data.csrf;
    }
    const [sch, cont] = await Promise.all([api("GET", "/api/schema"), api("GET", "/api/content")]);
    if (sch.status === 401 || cont.status === 401) return renderLogin("Session expired");
    if (sch.status !== 200 || cont.status !== 200) { app.textContent = "Failed to load admin data."; return; }
    state.schema = sch.data.schema;
    state.sections = sch.data.sections || (sch.data.order || []).map((key) => ({
      key,
      label: (state.schema[key] && state.schema[key].label) || key,
      content: [key],
    }));
    state.data = cont.data;
    if (!state.sections.length) { app.textContent = "No editable admin sections configured."; return; }
    renderShell();
  }

  window.addEventListener("beforeunload", (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });
  boot(false);
})();
