"use strict";
/* =============================================================================
   Content schema — the single source of truth for BOTH
   (a) server-side validation of anything the admin panel saves, and
   (b) the form UI the admin panel renders (served via GET /api/schema).

   Node types:
     scalar field : { type: 'text'|'textarea'|'url'|'email'|'number'|'select'|'bool'|'date'|'tags', ... }
     container    : { kind: 'object', fields: {...} }
                    { kind: 'list', item: {...}, titleField, max }
                    { kind: 'scalar', field: <scalar field> }   // a bare top-level value

   Limits are enforced server-side; never trust the client.
   ============================================================================= */

const SCHEMA = {
  site: {
    kind: "object", label: "Site identity",
    fields: {
      name:       { type: "text", label: "Name", max: 60, required: true },
      university: { type: "text", label: "University", max: 120 },
      city:       { type: "text", label: "City", max: 80 },
      tagline:    { type: "text", label: "Tagline", max: 160 },
      founded:    { type: "number", label: "Founded year", min: 1990, max: 2100 },
      memberNoun: { type: "text", label: "Member noun (e.g. operators)", max: 40 },
      email:      { type: "email", label: "Contact email", max: 160 },
    },
  },

  links: {
    kind: "object", label: "Links",
    fields: {
      github:    { type: "url", label: "GitHub", max: 300 },
      instagram: { type: "url", label: "Instagram", max: 300 },
      telegram:  { type: "url", label: "Telegram", max: 300 },
      linkedin:  { type: "url", label: "LinkedIn", max: 300 },
      youtube:   { type: "url", label: "YouTube", max: 300 },
    },
  },

  meeting: {
    kind: "object", label: "Recurring meeting",
    fields: {
      day:  { type: "text", label: "Day", max: 40 },
      time: { type: "text", label: "Time", max: 20 },
      room: { type: "text", label: "Room", max: 80 },
      note: { type: "text", label: "Note", max: 160 },
    },
  },

  stats: {
    kind: "list", label: "Hero stats", titleField: "label", max: 8,
    item: {
      num:   { type: "text", label: "Number", max: 20, required: true },
      label: { type: "text", label: "Label", max: 60, required: true },
    },
  },

  programs: {
    kind: "list", label: "What We Do (pillars)", titleField: "title", max: 8,
    item: {
      icon:  { type: "select", label: "Icon", options: ["learn", "compete", "shield", "build"] },
      tag:   { type: "text", label: "Tag", max: 40 },
      title: { type: "text", label: "Title", max: 60, required: true },
      text:  { type: "textarea", label: "Text", max: 400 },
      link:  { type: "url", label: "Anchor link", max: 80 },
    },
  },

  divisions: {
    kind: "list", label: "Divisions", titleField: "name", max: 12,
    item: {
      name:   { type: "text", label: "Name", max: 60, required: true },
      sym:    { type: "text", label: "Symbol", max: 20 },
      status: { type: "select", label: "Status", options: ["open", "tryout", "soon"] },
      focus:  { type: "textarea", label: "Focus", max: 400 },
      slot:   { type: "text", label: "Weekly slot", max: 80 },
      tags:   { type: "tags", label: "Tags", max: 10, itemMax: 30 },
    },
  },

  academy: {
    kind: "list", label: "NarXploit Academy weeks", titleField: "title", max: 30,
    item: {
      n:     { type: "text", label: "Marker (e.g. wk 01)", max: 20 },
      title: { type: "text", label: "Title", max: 80, required: true },
      desc:  { type: "textarea", label: "Description", max: 300 },
    },
  },

  flagship: {
    kind: "object", label: "Flagship CTF",
    fields: {
      name:  { type: "text", label: "Name", max: 80 },
      blurb: { type: "textarea", label: "Blurb", max: 500 },
      when:  { type: "text", label: "When", max: 80 },
      format: { type: "text", label: "Format", max: 100 },
      mode: { type: "text", label: "Participation mode", max: 40 },
      venue: { type: "text", label: "Venue", max: 180 },
      registrationDeadline: { type: "text", label: "Registration deadline", max: 100 },
      registrationClosesAt: { type: "text", label: "Registration closes at (ISO 8601)", max: 40 },
      cta:   { type: "text", label: "CTA label", max: 60 },
      prizes: {
        kind: "list", label: "Prize fund", titleField: "place", max: 5,
        item: {
          place:  { type: "text", label: "Place", max: 30, required: true },
          amount: { type: "text", label: "Amount", max: 40, required: true },
        },
      },
    },
  },

  events: {
    kind: "list", label: "Events", titleField: "title", max: 60,
    item: {
      d:        { type: "text", label: "Day (dd)", max: 4 },
      m:        { type: "text", label: "Month (Jul)", max: 6 },
      year:     { type: "number", label: "Year", min: 1990, max: 2100 },
      title:    { type: "text", label: "Title", max: 140, required: true },
      desc:     { type: "textarea", label: "Description", max: 400 },
      type:     { type: "text", label: "Type", max: 40 },
      upcoming: { type: "bool", label: "Upcoming?" },
    },
  },

  members: {
    kind: "object", label: "Members",
    fields: {
      active: {
        kind: "list", label: "Active", titleField: "handle", max: 100,
        item: {
          handle: { type: "text", label: "Handle", max: 40, required: true },
          role:   { type: "text", label: "Role", max: 60 },
        },
      },
      emeritus: {
        kind: "list", label: "Emeritus", titleField: "handle", max: 100,
        item: {
          handle: { type: "text", label: "Handle", max: 40, required: true },
          role:   { type: "text", label: "Role", max: 60 },
        },
      },
    },
  },

  achievements: {
    kind: "object", label: "Achievements",
    fields: {
      highlights: {
        kind: "list", label: "Highlights", titleField: "name", max: 30,
        item: {
          place: { type: "text", label: "Place (🥇 / ★)", max: 12 },
          name:  { type: "text", label: "Name", max: 120, required: true },
          meta:  { type: "text", label: "Meta", max: 80 },
          pts:   { type: "text", label: "Points", max: 40 },
        },
      },
    },
  },

  sponsors: {
    kind: "list", label: "Sponsors", titleField: "name", max: 30,
    item: {
      name: { type: "text", label: "Name", max: 80, required: true },
      live: { type: "bool", label: "Live (not placeholder)?" },
      url:  { type: "url", label: "URL", max: 400 },
    },
  },

  faq: {
    kind: "list", label: "FAQ", titleField: "q", max: 30,
    item: {
      q: { type: "text", label: "Question", max: 160, required: true },
      a: { type: "textarea", label: "Answer", max: 600 },
    },
  },

  ethics: {
    kind: "scalar", label: "Ethics statement",
    field: { type: "textarea", label: "Ethics", max: 400 },
  },
};

// The admin navigation mirrors the seven main sections of the public site.
// `content` points at the existing top-level schema keys, so related settings can
// be edited together without changing the shape of data/content.json.
const ADMIN_SECTIONS = [
  {
    key: "about",
    label: "About",
    content: ["site", "links", "meeting", "stats", "ethics"],
  },
  {
    key: "what-we-do",
    label: "What We Do",
    content: ["programs"],
  },
  {
    key: "divisions",
    label: "Divisions",
    content: ["divisions"],
  },
  {
    key: "getting-started",
    label: "Getting Started",
    content: ["academy", "faq"],
  },
  {
    key: "events",
    label: "Events",
    content: ["flagship", "events"],
  },
  {
    key: "members",
    label: "Members",
    content: ["members"],
  },
  {
    key: "achievements",
    label: "Achievements",
    content: ["achievements"],
  },
  {
    key: "registrations",
    label: "Registrations",
    view: "registrations",
    content: [],
  },
  {
    key: "guest-registrations",
    label: "Guests",
    view: "guest-registrations",
    content: [],
  },
];

const ORDER = ADMIN_SECTIONS.map((section) => section.key);

module.exports = { SCHEMA, ADMIN_SECTIONS, ORDER };
