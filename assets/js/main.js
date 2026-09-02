/* =============================================================================
   NarXploit — front-end engine
   Renders every section from window.NARX (data/content.js) and wires interactions.
   No framework, no build step.
   ============================================================================= */
(function () {
  "use strict";
  var D = window.NARX;
  if (!D) { console.error("NARX content not loaded"); return; }

  var $  = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var el = function (t, cls, html) { var e = document.createElement(t); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); };
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------- icons ---------------------------------- */
  var ICON = {
    learn:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 6l8-3 8 3-8 3-8-3z"/><path d="M4 6v6c0 2 4 4 8 4s8-2 8-4V6"/></svg>',
    compete: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 3h12v4a6 6 0 01-12 0V3z"/><path d="M9 21h6M12 15v6M4 4h2M18 4h2a3 3 0 01-3 3"/></svg>',
    shield:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/></svg>',
    build:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 6l-5 6 5 6M16 6l5 6-5 6M14 4l-4 16"/></svg>',
    github:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 00-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.6 2.4 1.1 3 .9.1-.7.3-1.1.6-1.4-2.2-.2-4.6-1.1-4.6-5a3.9 3.9 0 011-2.7c-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.7 1a9.4 9.4 0 015 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.7a3.9 3.9 0 011 2.7c0 3.9-2.4 4.8-4.6 5 .3.3.6.9.6 1.9v2.8c0 .3.2.6.7.5A10 10 0 0012 2z"/></svg>',
    telegram:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.9 4.3l-3.3 15.6c-.2 1.1-.9 1.3-1.8.8l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.2-8.3c.4-.3-.1-.5-.6-.2L6.2 13.3l-4.9-1.5c-1-.3-1.1-1 .2-1.5L20.6 2.9c.9-.3 1.6.2 1.3 1.4z"/></svg>',
    instagram:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>',
    linkedin:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.98 3.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM3 9h4v12H3zM10 9h3.8v1.7h.1c.5-.9 1.8-1.9 3.6-1.9 3.9 0 4.6 2.5 4.6 5.8V21H22h-.1v-5c0-1.2 0-2.8-1.7-2.8s-2 1.3-2 2.7V21h-4z"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23 12s0-3.3-.4-4.9a2.6 2.6 0 00-1.8-1.8C19.2 5 12 5 12 5s-7.2 0-8.8.4A2.6 2.6 0 001.4 7.2C1 8.7 1 12 1 12s0 3.3.4 4.9a2.6 2.6 0 001.8 1.8C4.8 19 12 19 12 19s7.2 0 8.8-.4a2.6 2.6 0 001.8-1.8C23 15.3 23 12 23 12zM10 15V9l5 3z"/></svg>',
    mail:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  };

  /* --------------------------- helpers / links ---------------------------- */
  var meetText = function () {
    var m = D.meeting;
    return '<span class="k">next up</span> <b>' + esc(m.day) + " " + esc(m.time) + "</b> · " + esc(m.room);
  };
  function setLinks() {
    $$("[data-telegram]").forEach(function (a) { a.href = D.links.telegram || "#"; a.target = "_blank"; a.rel = "noopener"; });
    $$("[data-mail]").forEach(function (a) { a.href = "mailto:" + (D.site.email || ""); });
    $$("[data-meetchip]").forEach(function (s) { s.innerHTML = meetText(); });
    $$("[data-status]").forEach(function (s) { s.textContent = "student cybersecurity community @ " + D.site.university; });
    $$("[data-tagline]").forEach(function (s) {
      s.innerHTML = "<b>" + esc(D.site.tagline) + "</b> " + esc(D.site.name) +
        " is " + esc(D.site.university) + "'s student cybersecurity community — CTF, red team, blue team, and NarXploit Academy. Learn to hack, ethically and from scratch. No experience required.";
    });
    $$("[data-ethics]").forEach(function (s) { s.textContent = D.ethics; });
    $$("[data-footer-meet]").forEach(function (s) {
      s.innerHTML = "Meetups: <b style='color:var(--muted)'>" + esc(D.meeting.day) + " " + esc(D.meeting.time) + "</b> · " + esc(D.meeting.room) + " · " + esc(D.site.university);
    });
    var yr = document.querySelector("[data-copyright]");
    if (yr) yr.textContent = "© " + D.site.founded + "–2026 " + D.site.name;
    document.title = D.site.name + " — Student Cybersecurity Community";
  }

  /* ------------------------------- render --------------------------------- */
  function renderStats() {
    var wrap = $("[data-stats]"); if (!wrap) return;
    D.stats.forEach(function (s) {
      var num = '<span class="stat__num" data-count="' + esc(s.num) + '">' + esc(s.num) + "</span>";
      wrap.appendChild(el("div", "stat", num + '<div class="stat__label">' + esc(s.label) + "</div>"));
    });
  }

  function renderMarquee() {
    var wrap = $("[data-marquee]"); if (!wrap) return;
    var tags = ["pwn", "reverse engineering", "web", "cryptography", "forensics", "OSINT",
                "red team", "blue team", "exploit dev", "DFIR", "CTF", "NarXploit Academy"];
    var html = tags.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("");
    wrap.innerHTML = html + html; // duplicate for seamless scroll
  }

  function renderValues() {
    var wrap = $("[data-values]"); if (!wrap) return;
    var vals = [
      ["learn by doing", "practical cybersecurity through guided, collaborative work"],
      ["ethics first", "authorized targets only, always"],
      ["everyone's welcome", "any major, any skill level, zero gatekeeping"],
      ["fun > winning", "the scoreboard is a bonus, not the point"],
    ];
    vals.forEach(function (v) {
      wrap.appendChild(el("div", "value", '<span class="value__k">▹</span><div><b>' + esc(v[0]) + "</b> — <span style='color:var(--muted)'>" + esc(v[1]) + "</span></div>"));
    });
  }

  function renderTimeline() {
    var wrap = $("[data-timeline]"); if (!wrap) return;
    var f = D.site.founded;
    var items = [
      [f, "A CTF team is born", "A few students, a shared terminal, and a scoreboard to climb."],
      [f + 1, "Doors open", "Workshops and study groups turn wins into shared knowledge."],
      [f + 2, "Red & Blue", "Offensive and defensive divisions form — attack and defend."],
      ["now", "A community", "NarXploit Academy, events, our own CTF, and a home for anyone curious."],
    ];
    items.forEach(function (it) {
      wrap.appendChild(el("div", "tl-item",
        '<span class="tl-year">' + esc(it[0]) + "</span><h4>" + esc(it[1]) + "</h4><p>" + esc(it[2]) + "</p>"));
    });
  }

  function renderPrograms() {
    var wrap = $("[data-programs]"); if (!wrap) return;
    D.programs.forEach(function (p, i) {
      var c = el("a", "card reveal");
      c.href = p.link; c.setAttribute("data-delay", String(i % 4));
      c.innerHTML =
        '<div class="card__icon">' + (ICON[p.icon] || "") + "</div>" +
        '<span class="card__tag">' + esc(p.tag) + "</span>" +
        "<h3>" + esc(p.title) + "</h3><p>" + esc(p.text) + "</p>";
      wrap.appendChild(c);
    });
  }

  function renderDivisions() {
    var wrap = $("[data-divisions]"); if (!wrap) return;
    D.divisions.forEach(function (d, i) {
      var pill = d.status === "open"
        ? '<span class="pill pill--open">open · just show up</span>'
        : d.status === "tryout" ? '<span class="pill pill--tryout">tryout</span>'
        : '<span class="pill pill--soon">soon</span>';
      var tags = (d.tags || []).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
      var c = el("div", "card track reveal");
      c.setAttribute("data-delay", String(i % 2));
      c.innerHTML =
        '<div class="track__head"><h3><span class="sym">' + esc(d.sym) + "</span> " + esc(d.name) + "</h3>" + pill + "</div>" +
        "<p style='color:var(--muted); font-size:0.95rem'>" + esc(d.focus) + "</p>" +
        '<div class="track__meta"><span class="slot">▹ ' + esc(d.slot) + "</span></div>" +
        "<ul>" + tags + "</ul>";
      wrap.appendChild(c);
    });
  }

  function renderGettingStarted() {
    var content = D.gettingStarted || {};
    var title = $("[data-getting-started-title]");
    var text = $("[data-getting-started-text]");
    if (title && content.title) title.textContent = content.title;
    if (text && content.text) text.textContent = content.text;
  }

  function renderFlagship() {
    var wrap = $("[data-flagship]"); if (!wrap) return;
    var f = D.flagship;
    var closesAt = Date.parse(f.registrationClosesAt || "");
    var registrationClosed = Number.isFinite(closesAt) && Date.now() >= closesAt;
    var prizes = (f.prizes || []).map(function (p) {
      return "<span class='flagship__prize'><b>" + esc(p.place) + "</b> " + esc(p.amount) + "</span>";
    }).join("");
    wrap.innerHTML =
      "<span class='card__tag'>flagship</span>" +
      "<div style='display:flex; align-items:center; gap:0.6rem; margin-bottom:0.5rem'>" +
      "<span class='pill pill--tryout'>" + esc(f.format || "international CTF") + "</span><span style='font-family:var(--f-mono); font-size:0.8rem; color:var(--dim)'>" + esc(f.when) + "</span></div>" +
      "<h3 style='font-size:1.5rem'>" + esc(f.name) + "</h3>" +
      "<p style='max-width:60ch'>" + esc(f.blurb) + "</p>" +
      (f.venue ? "<div class='flagship__venue'><b>" + esc(f.mode || "Offline") + "</b> · " + esc(f.venue) + "</div>" : "") +
      (f.registrationDeadline ? "<div class='flagship__deadline'>Registration closes: " + esc(f.registrationDeadline) + "</div>" : "") +
      (prizes ? "<div class='flagship__prizes'>" + prizes + "</div>" : "") +
      "<div class='flagship__actions'>" +
      "<a class='btn btn--primary btn--sm' href='/register.html'>" + esc(registrationClosed ? "Registration closed" : f.cta) + " →</a>" +
      "<a class='btn btn--ghost btn--sm' href='/guest-register.html'>" + esc(registrationClosed ? "Guest registration closed" : "Guest registration") + " →</a>" +
      "</div>";
  }

  function renderEvents() {
    var wrap = $("[data-events]"); if (!wrap) return;
    D.events.forEach(function (e, i) {
      var d = el("div", "event reveal" + (e.upcoming ? "" : " event--past"));
      d.setAttribute("data-delay", String(i % 3));
      d.innerHTML =
        '<div class="event__date"><div class="d">' + esc(e.d) + '</div><div class="m">' + esc(e.m) + "</div></div>" +
        '<div class="event__body"><h4>' + esc(e.title) + "</h4><p>" + esc(e.desc) + "</p></div>" +
        '<span class="event__type">' + esc(e.type) + (e.upcoming ? "" : " · past") + "</span>";
      wrap.appendChild(d);
    });
  }

  function memberCard(m) {
    var c = el("div", "card member reveal");
    c.innerHTML =
      '<div class="member__avatar">' + esc(m.handle.charAt(0).toUpperCase()) + "</div>" +
      "<h4>" + esc(m.handle) + "</h4>" +
      (m.role ? '<div class="member__role">' + esc(m.role) + "</div>" : "");
    return c;
  }
  function renderMembers() {
    var a = $("[data-members-active]"), e = $("[data-members-emeritus]"), et = $("[data-members-emeritus-title]");
    if (a) D.members.active.forEach(function (m) { a.appendChild(memberCard(m)); });
    if (e && D.members.emeritus.length) {
      D.members.emeritus.forEach(function (m) { e.appendChild(memberCard(m)); });
    } else {
      if (e) e.hidden = true;
      if (et) et.hidden = true;
    }
  }

  function renderAchievements() {
    var list = $("[data-achievements]");
    if (list) D.achievements.highlights.forEach(function (h) {
      var cls = h.place === "🥇" ? "gold" : h.place === "🥈" ? "silver" : h.place === "🥉" ? "bronze" : "na";
      var d = el("div", "ach reveal");
      d.innerHTML =
        '<div class="ach__place ' + cls + '">' + esc(h.place) + "</div>" +
        '<div><div class="ach__name">' + esc(h.name) + '</div><div class="ach__meta">' + esc(h.meta) + "</div></div>" +
        '<div class="ach__pts">' + esc(h.pts) + "</div>";
      list.appendChild(d);
    });
  }

  function renderSteps() {
    var wrap = $("[data-steps]"); if (!wrap) return;
    var steps = [
      ["Join Telegram", "That's basically the whole club. One click, you're in."],
      ["Come to a meeting", D.meeting.day + " " + D.meeting.time + " · " + D.meeting.room + ". No sign-up needed."],
      ["Try a challenge", "Open the beginner set whenever you like — at your own pace."],
    ];
    steps.forEach(function (s, i) {
      wrap.appendChild(el("div", "step",
        "<div class='step__n'>" + (i + 1) + "</div><div><h4>" + esc(s[0]) + "</h4><p>" + esc(s[1]) + "</p></div>"));
    });
  }

  function renderFaq() {
    var wrap = $("[data-faq]"); if (!wrap) return;
    D.faq.forEach(function (f) {
      wrap.appendChild(el("details", null,
        "<summary>" + esc(f.q) + "</summary><p>" + esc(f.a) + "</p>"));
    });
  }

  function renderSponsors() {
    var wrap = $("[data-sponsors]"); if (!wrap) return;
    if (!D.sponsors || !D.sponsors.length) {
      wrap.innerHTML = "<div class='sponsor'>Partners coming soon</div><div class='sponsor'>Your logo here</div>";
      return;
    }
    D.sponsors.forEach(function (s) {
      var node = s.url ? el("a", "sponsor" + (s.live ? " sponsor--live" : ""), esc(s.name)) : el("div", "sponsor" + (s.live ? " sponsor--live" : ""), esc(s.name));
      if (s.url) { node.href = s.url; node.target = "_blank"; node.rel = "noopener"; }
      wrap.appendChild(node);
    });
  }

  function renderSocials() {
    var wrap = $("[data-socials]"); if (!wrap) return;
    var order = [
      ["telegram", D.links.telegram], ["github", D.links.github],
      ["instagram", D.links.instagram], ["linkedin", D.links.linkedin],
      ["youtube", D.links.youtube], ["mail", "mailto:" + D.site.email],
    ];
    order.forEach(function (o) {
      var name = o[0], href = o[1];
      if (!href) return;
      var a = el("a", null, (ICON[name] || "") + "<span>" + name + "</span>");
      a.href = href; a.setAttribute("aria-label", name);
      a.style.display = "inline-flex"; a.style.alignItems = "center"; a.style.gap = "0.4rem";
      if (name !== "mail") { a.target = "_blank"; a.rel = "noopener"; }
      var svg = a.querySelector("svg"); if (svg) { svg.style.width = "15px"; svg.style.height = "15px"; }
      wrap.appendChild(a);
    });
  }

  /* ---------------------------- interactions ------------------------------ */
  function terminal() {
    var host = $("#term"); if (!host) return;
    var script = [
      { cmd: "whoami", out: "a beginner, five minutes ago" },
      { cmd: "ls divisions/", out: "ctf/  red-team/  blue-team/  narxploit-academy/" },
      { cmd: "cat mission.txt", out: "learn to hack — ethically, together." },
      { cmd: "./join.sh", out: "see you " + D.meeting.day.replace(/s$/, "") + "." },
    ];
    function lineEl(cmd) {
      var l = el("div", "l");
      l.innerHTML = '<span class="prompt"></span><span class="tok-cmd"></span>';
      return l;
    }
    if (reduce) {
      script.forEach(function (s) {
        var l = lineEl(); l.querySelector(".tok-cmd").textContent = s.cmd; host.appendChild(l);
        host.appendChild(el("div", "l", "<span class='tok-ok'>" + esc(s.out) + "</span>"));
      });
      host.appendChild(el("div", "l", '<span class="prompt"></span><span class="caret"></span>'));
      return;
    }
    var si = 0, ci = 0, cur = null;
    function step() {
      if (si >= script.length) { // rest with blinking caret, then loop after a pause
        host.appendChild(el("div", "l", '<span class="prompt"></span><span class="caret"></span>'));
        setTimeout(function () { host.innerHTML = ""; si = 0; ci = 0; step(); }, 6000);
        return;
      }
      var s = script[si];
      if (!cur) { cur = lineEl(); host.appendChild(cur); }
      var cmdSpan = cur.querySelector(".tok-cmd");
      if (ci <= s.cmd.length) {
        cmdSpan.textContent = s.cmd.slice(0, ci);
        cmdSpan.insertAdjacentHTML("beforeend", '<span class="caret"></span>');
        ci++;
        setTimeout(step, 55 + Math.random() * 45);
      } else {
        cmdSpan.textContent = s.cmd; // finalize, drop caret
        host.appendChild(el("div", "l", "<span class='tok-ok'>" + esc(s.out) + "</span>"));
        si++; ci = 0; cur = null;
        setTimeout(step, 750);
      }
    }
    step();
  }

  function reveal() {
    var els = $$(".reveal");
    if (reduce || !("IntersectionObserver" in window)) { els.forEach(function (e) { e.classList.add("in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    els.forEach(function (e) { io.observe(e); });
  }

  function counters() {
    if (reduce) return;
    $$("[data-count]").forEach(function (node) {
      var raw = node.getAttribute("data-count");
      var m = raw.match(/^(\d+)(.*)$/); if (!m) return;
      var target = parseInt(m[1], 10), suffix = m[2], started = false;
      var io = new IntersectionObserver(function (e) {
        if (e[0].isIntersecting && !started) {
          started = true; var t0 = null, dur = 1100;
          function tick(ts) { if (!t0) t0 = ts; var p = Math.min((ts - t0) / dur, 1);
            node.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))) + suffix;
            if (p < 1) requestAnimationFrame(tick); }
          requestAnimationFrame(tick); io.disconnect();
        }
      }, { threshold: 0.6 });
      io.observe(node);
    });
  }

  function nav() {
    var bar = $("#nav"), burger = $("#burger");
    var onScroll = function () { bar.classList.toggle("scrolled", window.scrollY > 8); };
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
    if (burger) burger.addEventListener("click", function () {
      var open = bar.classList.toggle("open");
      burger.classList.toggle("open", open);
      burger.setAttribute("aria-expanded", String(open));
    });
    $$(".nav__links a").forEach(function (a) {
      a.addEventListener("click", function () { bar.classList.remove("open"); burger && burger.classList.remove("open"); });
    });
    // scroll-spy
    var links = {}; $$(".nav__links a").forEach(function (a) { links[a.getAttribute("href").slice(1)] = a; });
    var secs = $$("main section[id]");
    if ("IntersectionObserver" in window) {
      var spy = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            Object.keys(links).forEach(function (k) { links[k].style.color = ""; });
            var a = links[en.target.id]; if (a) a.style.color = "var(--text)";
          }
        });
      }, { rootMargin: "-45% 0px -50% 0px" });
      secs.forEach(function (s) { spy.observe(s); });
    }
  }

  function cardGlow() {
    document.addEventListener("mousemove", function (e) {
      var c = e.target.closest && e.target.closest(".card"); if (!c) return;
      var r = c.getBoundingClientRect();
      c.style.setProperty("--mx", (e.clientX - r.left) + "px");
      c.style.setProperty("--my", (e.clientY - r.top) + "px");
    }, { passive: true });
  }

  /* -------------------------------- boot ---------------------------------- */
  setLinks();
  renderStats(); renderMarquee(); renderValues(); renderTimeline();
  renderPrograms(); renderDivisions(); renderGettingStarted();
  renderFlagship(); renderEvents(); renderMembers();
  renderAchievements(); renderSteps(); renderFaq(); renderSponsors(); renderSocials();
  setLinks(); // re-apply for nodes injected above

  terminal(); reveal(); counters(); nav(); cardGlow();
})();
