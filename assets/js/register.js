(function () {
  "use strict";

  var D = window.NARX;
  if (!D || !D.flagship) return;

  function one(selector) { return document.querySelector(selector); }
  function clean(value) { return String(value || "").trim(); }
  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  var name = one("[data-registration-name]");
  var date = one("[data-registration-date]");
  var blurb = one("[data-registration-blurb]");
  var format = one("[data-registration-format]");
  var route = one("[data-registration-route]");
  var deadline = one("[data-registration-deadline]");
  if (name) name.textContent = D.flagship.name;
  if (date) date.textContent = D.flagship.when;
  if (blurb) blurb.textContent = D.flagship.blurb;
  if (format) format.textContent = D.flagship.format;
  if (route) route.textContent = D.flagship.route;
  if (deadline) deadline.textContent = D.flagship.registrationDeadline;
  document.title = D.flagship.name + " · Registration";

  var routeFlow = one("[data-registration-route-flow]");
  if (routeFlow && D.flagship.route) {
    routeFlow.replaceChildren();
    String(D.flagship.route).split(/\s*→\s*/).forEach(function (stage, index) {
      if (index) routeFlow.appendChild(element("i", "", "→"));
      routeFlow.appendChild(element("span", "", stage));
    });
  }

  var prizes = one("[data-registration-prizes]");
  if (prizes) {
    (D.flagship.prizes || []).forEach(function (prize) {
      var card = element("div", "registration-prize");
      card.appendChild(element("span", "", prize.place));
      card.appendChild(element("b", "", prize.amount));
      prizes.appendChild(card);
    });
  }

  var organizerEmail = clean(D.site && D.site.email);
  var emailLink = one("[data-registration-email]");
  if (emailLink && organizerEmail) emailLink.href = "mailto:" + organizerEmail;

  var form = document.getElementById("registrationForm");
  var teamSize = document.getElementById("teamSize");
  var tabsHost = document.getElementById("memberTabs");
  var panelsHost = document.getElementById("memberPanels");
  var status = document.getElementById("registrationStatus");
  if (!form || !teamSize || !tabsHost || !panelsHost || !status) return;

  var memberTabs = [];
  var memberPanels = [];
  var activeMember = 0;
  var closesAt = Date.parse(D.flagship.registrationClosesAt || "");
  var registrationClosed = Number.isFinite(closesAt) && Date.now() >= closesAt;

  function makeField(index, key, labelText, type, options) {
    options = options || {};
    var label = element("label", options.wide ? "registration-field--wide" : "");
    var caption = element("span", "", labelText + " *");
    var input = type === "textarea" ? element("textarea") : element("input");
    if (type !== "textarea") input.type = type;
    if (type === "textarea") input.rows = options.rows || 4;
    input.dataset.memberField = key;
    input.dataset.memberIndex = String(index);
    input.maxLength = options.max || 120;
    input.required = true;
    if (options.placeholder) input.placeholder = options.placeholder;
    if (options.autocomplete) input.autocomplete = options.autocomplete;
    label.appendChild(caption);
    label.appendChild(input);
    return label;
  }

  function showMember(index) {
    activeMember = index;
    memberTabs.forEach(function (tab, tabIndex) {
      var selected = tabIndex === index;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    });
    memberPanels.forEach(function (panel, panelIndex) {
      panel.hidden = panelIndex !== index;
    });
  }

  function buildMember(index) {
    var tab = element("button", "member-tab", index === 0 ? "Captain" : "Member " + (index + 1));
    tab.type = "button";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", "member-panel-" + index);
    tab.addEventListener("click", function () { showMember(index); });
    tabsHost.appendChild(tab);
    memberTabs.push(tab);

    var panel = element("section", "member-panel");
    panel.id = "member-panel-" + index;
    panel.setAttribute("role", "tabpanel");

    var title = element("div", "member-panel__title");
    title.appendChild(element("span", "member-panel__number", String(index + 1).padStart(2, "0")));
    var titleCopy = element("div");
    titleCopy.appendChild(element("h4", "", index === 0 ? "Team captain" : "Team member " + (index + 1)));
    titleCopy.appendChild(element("p", "", index === 0 ? "Primary contact for the team" : "Participant information"));
    title.appendChild(titleCopy);
    panel.appendChild(title);

    var rowA = element("div", "registration-form__row registration-form__row--3");
    rowA.appendChild(makeField(index, "fullName", "Full name", "text", { max: 100, autocomplete: "name" }));
    rowA.appendChild(makeField(index, "email", "Email", "email", { max: 160, autocomplete: "email" }));
    rowA.appendChild(makeField(index, "phone", "Phone number", "tel", { max: 40, autocomplete: "tel" }));
    panel.appendChild(rowA);

    var rowB = element("div", "registration-form__row");
    rowB.appendChild(makeField(index, "telegram", "Telegram", "text", { max: 60, placeholder: "@username" }));
    rowB.appendChild(makeField(index, "organization", "University / organization", "text", { max: 120, autocomplete: "organization" }));
    panel.appendChild(rowB);

    var rowC = element("div", "registration-form__row");
    rowC.appendChild(makeField(index, "country", "Country", "text", { max: 80, autocomplete: "country-name" }));
    var role = element("div", "member-role");
    role.appendChild(element("span", "", "Team role"));
    role.appendChild(element("b", "", index === 0 ? "Captain" : "Member"));
    rowC.appendChild(role);
    panel.appendChild(rowC);

    panel.appendChild(makeField(index, "about", "About", "textarea", {
      max: 600,
      rows: 4,
      wide: true,
      placeholder: "Experience, achievements, and role in the team",
    }));

    panelsHost.appendChild(panel);
    memberPanels.push(panel);
  }

  for (var memberIndex = 0; memberIndex < 5; memberIndex += 1) buildMember(memberIndex);

  function applyTeamSize() {
    var count = Number(teamSize.value);
    memberTabs.forEach(function (tab, index) { tab.hidden = index >= count; });
    memberPanels.forEach(function (panel, index) {
      var enabled = index < count;
      panel.querySelectorAll("input, textarea").forEach(function (input) {
        input.disabled = !enabled || registrationClosed;
        input.required = enabled && !registrationClosed;
      });
    });
    if (activeMember >= count) showMember(0);
    else showMember(activeMember);
  }

  teamSize.addEventListener("change", applyTeamSize);
  applyTeamSize();

  if (registrationClosed) {
    form.classList.add("is-closed");
    form.querySelectorAll("input, select, textarea, button").forEach(function (control) {
      control.disabled = true;
    });
    var closedSubmit = form.querySelector('[type="submit"]');
    if (closedSubmit) closedSubmit.textContent = "Registration closed";
    status.className = "registration-status is-closed";
    status.textContent = "Registration closed on " + D.flagship.registrationDeadline + ".";
  }

  function memberValue(index, key) {
    var input = memberPanels[index].querySelector('[data-member-field="' + key + '"]');
    return clean(input && input.value);
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (registrationClosed) return;
    status.className = "registration-status";
    status.textContent = "";

    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    var count = Number(teamSize.value);
    var payload = {
      teamName: clean(form.elements.teamName.value),
      teamSize: count,
      website: clean(form.elements.website.value),
      consent: form.elements.consent.checked,
      members: [],
    };
    for (var index = 0; index < count; index += 1) {
      payload.members.push({
        fullName: memberValue(index, "fullName"),
        email: memberValue(index, "email"),
        phone: memberValue(index, "phone"),
        telegram: memberValue(index, "telegram"),
        organization: memberValue(index, "organization"),
        country: memberValue(index, "country"),
        about: memberValue(index, "about"),
      });
    }

    var submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Submitting…";
    try {
      var response = await fetch("/api/register", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      var result = await response.json().catch(function () { return {}; });
      if (!response.ok) {
        var detail = result.details && result.details.length ? " " + result.details[0] : "";
        throw new Error((result.error || "Registration failed.") + detail);
      }

      status.className = "registration-status is-ok";
      status.textContent = "Registration received. Application ID: " + result.id +
        (result.emailQueued ? " A confirmation email has been sent to the team captain." : "");
      form.reset();
      teamSize.value = "1";
      activeMember = 0;
      applyTeamSize();
      window.scrollTo({ top: form.offsetTop - 80, behavior: "smooth" });
    } catch (error) {
      status.textContent = error && error.message ? error.message : "Registration failed. Please try again.";
    } finally {
      submit.disabled = false;
      submit.textContent = "Submit registration →";
    }
  });
})();
