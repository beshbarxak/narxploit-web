(function () {
  "use strict";

  var D = window.NARX;
  if (!D || !D.flagship) return;

  function one(selector) { return document.querySelector(selector); }
  function clean(value) { return String(value || "").trim(); }
  function setText(selector, value) {
    var node = one(selector);
    if (node && value) node.textContent = value;
  }

  setText("[data-registration-name]", D.flagship.name);
  setText("[data-registration-date]", D.flagship.when);
  setText("[data-registration-date-fact]", D.flagship.when);
  setText("[data-registration-mode]", D.flagship.mode);
  setText("[data-registration-venue]", D.flagship.venue);
  setText("[data-registration-deadline]", D.flagship.registrationDeadline);
  document.title = D.flagship.name + " · Guest Registration";

  var organizerEmail = clean(D.site && D.site.email);
  var emailLink = one("[data-registration-email]");
  if (emailLink && organizerEmail) emailLink.href = "mailto:" + organizerEmail;

  var form = document.getElementById("guestRegistrationForm");
  var status = document.getElementById("guestRegistrationStatus");
  if (!form || !status) return;

  var closesAt = Date.parse(D.flagship.registrationClosesAt || "");
  var registrationClosed = Number.isFinite(closesAt) && Date.now() >= closesAt;
  if (registrationClosed) {
    form.classList.add("is-closed");
    form.querySelectorAll("input, select, textarea, button").forEach(function (control) {
      control.disabled = true;
    });
    var closedSubmit = form.querySelector('[type="submit"]');
    if (closedSubmit) closedSubmit.textContent = "Guest registration closed";
    status.className = "registration-status is-closed";
    status.textContent = "Guest registration closed on " + D.flagship.registrationDeadline + ".";
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (registrationClosed) return;
    status.className = "registration-status";
    status.textContent = "";

    var submit = form.querySelector('[type="submit"]');
    var data = new FormData(form);
    var payload = {
      fullName: clean(data.get("fullName")),
      email: clean(data.get("email")),
      phone: clean(data.get("phone")),
      telegram: clean(data.get("telegram")),
      organization: clean(data.get("organization")),
      category: clean(data.get("category")),
      location: clean(data.get("location")),
      website: clean(data.get("website")),
      consent: data.get("consent") === "on",
    };

    submit.disabled = true;
    submit.textContent = "Submitting…";
    try {
      var response = await fetch("/api/register-guest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      var result = await response.json().catch(function () { return {}; });
      if (!response.ok) {
        var detail = Array.isArray(result.details) ? " " + result.details.join("; ") : "";
        throw new Error((result.error || "Could not submit guest registration.") + detail);
      }
      form.reset();
      status.className = "registration-status is-ok";
      status.textContent = "Guest registration received. Application ID: " + result.id + ". Please wait for confirmation from the organizers.";
    } catch (error) {
      status.className = "registration-status";
      status.textContent = error && error.message ? error.message : "Could not submit guest registration.";
    } finally {
      submit.disabled = false;
      submit.textContent = "Submit guest registration →";
    }
  });
})();
