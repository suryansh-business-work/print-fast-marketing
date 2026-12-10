import { submitHomeCareQuoteToZoho } from "@config/zoho-home-care";

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector<T>(sel)!;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => [
  ...root.querySelectorAll<T>(sel),
];
const checked = (name: string) =>
  $$<HTMLInputElement>(`input[name="${name}"]:checked`).map((i) => i.value);
const value = (id: string) => ($<HTMLInputElement>("#" + id)?.value ?? "").trim();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// --- Mobile menu --------------------------------------------------------------
// A disclosure: the button shows and hides the panel. Escape or a tap outside
// closes it, as does choosing a link, and widening past the mobile breakpoint.
const menu = $("[data-menu]");
const menuToggle = $<HTMLButtonElement>("[data-menu-toggle]");
const desktop = matchMedia("(min-width: 961px)");
function setMenu(open: boolean, returnFocus = false) {
  menu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  if (!open && returnFocus) menuToggle.focus();
}
menuToggle.addEventListener("click", () => setMenu(!menu.classList.contains("open")));
menu.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("a")) setMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) setMenu(false, true);
});
document.addEventListener("click", (e) => {
  const t = e.target as Node;
  if (menu.classList.contains("open") && !menu.contains(t) && !menuToggle.contains(t)) setMenu(false);
});
desktop.addEventListener("change", () => setMenu(false));

// --- Selections carry into the quote ----------------------------------------
// Everything picked on the page is summarised in the quote form's
// "Agency services / goals / audiences" box, which the visitor can review and
// edit. Once they type in it, it is theirs and is no longer rewritten.
const form = $<HTMLFormElement>("#quote-form");
const summaryBox = $<HTMLTextAreaElement>("#q-selections");
const quoteTerritory = $<HTMLInputElement>("#q-territory");
let summaryEdited = false;
let territoryEdited = false;

function summary() {
  const lines: string[] = [];
  const add = (label: string, items: string[] | string) => {
    const text = Array.isArray(items) ? items.join("; ") : items;
    if (text) lines.push(`${label}: ${text}`);
  };
  add("Services provided", checked("agencyService"));
  add("Goals", checked("goal"));
  add("Audiences", checked("audience"));
  add("Communities", value("target-communities"));
  add("Used direct mail before", checked("usedMail"));
  add("Mailed in", value("mail-where"));
  add("What and how often", value("mail-what"));
  add("Results", value("mail-results"));
  add("Biggest challenges", checked("challenge"));
  add("What worked well", value("worked-well"));
  return lines.join("\n");
}

function syncSelections() {
  if (!summaryEdited) summaryBox.value = summary();
  if (!territoryEdited) quoteTerritory.value = value("target-territory");
}
document.addEventListener("input", (e) => {
  const t = e.target as HTMLElement;
  if (t.hasAttribute("data-select")) syncSelections();
});
document.addEventListener("change", (e) => {
  const t = e.target as HTMLElement;
  if (t.hasAttribute("data-select")) syncSelections();
});
summaryBox.addEventListener("input", () => (summaryEdited = summaryBox.value.trim() !== ""));
quoteTerritory.addEventListener("input", () => (territoryEdited = quoteTerritory.value.trim() !== ""));
syncSelections();

// Every quote CTA puts the cursor in the first field once the scroll lands.
$$('[data-quote-link]').forEach((a) =>
  a.addEventListener("click", () => {
    if (form.hidden) return;
    setTimeout(() => $<HTMLInputElement>("#q-name").focus({ preventScroll: true }), 500);
  }),
);

// --- Sample postcards carousel ----------------------------------------------
// A scroll-snap track, so it swipes natively. It advances one card every few
// seconds, wraps at the end, and stops while hovered, focused, off screen or
// paused, and entirely for visitors who prefer reduced motion.
const carousel = $("[data-carousel]");
const track = $("[data-carousel-track]");
const toggle = $<HTMLButtonElement>("[data-carousel-toggle]");
const INTERVAL = 3500;
let paused = reducedMotion.matches;
let hovered = false;
let focused = false;
let visible = true;
let timer = 0;

const step = () => {
  const slide = track.querySelector<HTMLElement>(".slide");
  if (!slide) return 0;
  const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
  return slide.offsetWidth + gap;
};
const atEnd = () => track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
const move = (dir: 1 | -1) => {
  const behavior: ScrollBehavior = reducedMotion.matches ? "auto" : "smooth";
  if (dir === 1 && atEnd()) track.scrollTo({ left: 0, behavior });
  else if (dir === -1 && track.scrollLeft <= 4) track.scrollTo({ left: track.scrollWidth, behavior });
  else track.scrollBy({ left: dir * step(), behavior });
};
const schedule = () => {
  clearInterval(timer);
  if (!paused && !hovered && !focused && visible) timer = window.setInterval(() => move(1), INTERVAL);
};
const renderToggle = () => {
  toggle.setAttribute("aria-label", paused ? "Play the slideshow" : "Pause the slideshow");
  $("[data-toggle-icon]", toggle).textContent = paused ? "▶" : "❚❚";
};

$("[data-carousel-next]").addEventListener("click", () => {
  move(1);
  schedule();
});
$("[data-carousel-prev]").addEventListener("click", () => {
  move(-1);
  schedule();
});
toggle.addEventListener("click", () => {
  paused = !paused;
  renderToggle();
  schedule();
});
// With the track focused, the arrow keys move one card at a time.
track.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  e.preventDefault();
  move(e.key === "ArrowRight" ? 1 : -1);
});
carousel.addEventListener("pointerenter", () => ((hovered = true), schedule()));
carousel.addEventListener("pointerleave", () => ((hovered = false), schedule()));
carousel.addEventListener("focusin", () => ((focused = true), schedule()));
carousel.addEventListener("focusout", () => ((focused = false), schedule()));
// A swipe or drag counts as taking over: stop the clock for this visit.
track.addEventListener("touchstart", () => ((paused = true), renderToggle(), schedule()), { passive: true });
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  schedule();
}).observe(carousel);
document.addEventListener("visibilitychange", () => {
  visible = document.visibilityState === "visible";
  schedule();
});
renderToggle();
schedule();

// --- Quote form validation ---------------------------------------------------
// Inline messages per field, shown once a field is left or the form is sent.
// The rules mirror what Zoho enforces, so a request that passes here is one
// Zoho will store rather than silently refuse.
type Field = HTMLInputElement | HTMLTextAreaElement;
const touched = new Set<string>();
const servicesGroup = $<HTMLFieldSetElement>('[data-group="services"]');
const serviceBoxes = $$<HTMLInputElement>('input[name="services"]', form);

const phoneDigits = (raw: string) => {
  const d = raw.replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
};
const todayIso = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const startInput = $<HTMLInputElement>("#q-start");
startInput.min = todayIso();

const rules: Record<string, (v: string, el: Field) => string> = {
  fullName: (v) =>
    !v ? "Enter your full name." : v.length < 2 || !/\p{L}/u.test(v) ? "Enter a valid name." : "",
  agency: (v) => (!v ? "Enter your agency name." : v.length < 2 ? "Enter a valid agency name." : ""),
  email: (v, el) =>
    !v
      ? "Enter your business email."
      : el.validity.typeMismatch || el.validity.patternMismatch
        ? "Enter an email like name@agency.com."
        : "",
  phone: (v) => {
    if (!v) return "Enter your phone number.";
    const d = phoneDigits(v);
    return d.length !== 10 || /^[01]/.test(d) ? "Enter a 10-digit US phone number, like 732-555-0100." : "";
  },
  territory: (v) => (!v ? "Enter the towns, ZIP codes or counties you serve." : v.length < 2 ? "Enter a valid service territory." : ""),
  budget: (v, el) => {
    if (!v) return "";
    if (el.validity.patternMismatch) return "Enter a whole dollar amount, like 5,000.";
    return Number(v.replace(/\D/g, "")) < 1 ? "Enter an amount greater than zero." : "";
  },
  startDate: (v, el) => {
    if (!v) return el.validity.badInput ? "Enter a complete date." : "";
    if (v < todayIso()) return "Choose today or a later date.";
    const max = new Date();
    max.setFullYear(max.getFullYear() + 2);
    return new Date(v) > max ? "Choose a date within the next two years." : "";
  },
  selections: (v) => (v.length > 5000 ? "Keep this under 5,000 characters." : ""),
  additionalInfo: (v) => (v.length > 5000 ? "Keep this under 5,000 characters." : ""),
};

function setError(id: string, host: HTMLElement, message: string, controls: Field[]) {
  const err = $<HTMLElement>("#" + id);
  err.textContent = message;
  err.hidden = !message;
  host.classList.toggle("invalid", !!message);
  controls.forEach((c) => c.setAttribute("aria-invalid", String(!!message)));
}

function validateField(el: Field): string {
  const v = el.value.trim();
  const message = rules[el.name]?.(v, el) ?? "";
  setError(el.id + "-err", el.closest<HTMLElement>("[data-field]")!, message, [el]);
  return message;
}
function validateServices(): string {
  const message = serviceBoxes.some((b) => b.checked) ? "" : "Select at least one service.";
  setError("q-services-err", servicesGroup, message, serviceBoxes);
  return message;
}
function validateConsent(): string {
  const box = $<HTMLInputElement>("#q-consent");
  const message = box.checked ? "" : "Please accept the Terms and Conditions to continue.";
  setError("q-consent-err", box.closest<HTMLElement>("[data-field]")!, message, [box]);
  return message;
}

const textFields = $$<Field>("input[name]:not([type=checkbox]):not([type=radio]), textarea[name]", form).filter(
  (el) => el.name in rules,
);
textFields.forEach((el) => {
  el.addEventListener("blur", () => {
    el.value = el.value.trim();
    touched.add(el.name);
    validateField(el);
  });
  // After the first complaint, re-check as they type so the message clears.
  el.addEventListener("input", () => {
    if (touched.has(el.name)) validateField(el);
  });
});
serviceBoxes.forEach((b) => b.addEventListener("change", () => touched.has("services") && validateServices()));
$("#q-consent").addEventListener("change", () => touched.has("consent") && validateConsent());

function validateAll() {
  const problems: { el: HTMLElement; message: string }[] = [];
  for (const el of textFields) {
    el.value = el.value.trim();
    touched.add(el.name);
    const message = validateField(el);
    if (message) problems.push({ el, message });
  }
  touched.add("services");
  const services = validateServices();
  if (services) problems.push({ el: serviceBoxes[0], message: services });
  touched.add("consent");
  const consent = validateConsent();
  if (consent) problems.push({ el: $("#q-consent"), message: consent });
  // Field order on the page, so the summary reads top to bottom.
  return problems.sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
}

const errorSummary = $("[data-error-summary]");
const errorList = $("[data-error-list]");
const sendError = $("[data-send-error]");
const submitButton = $<HTMLButtonElement>("[data-submit]");
const submitLabel = submitButton.textContent ?? "";
let sending = false;

function finish() {
  form.hidden = true;
  const done = $("[data-quote-done]");
  done.hidden = false;
  done.focus({ preventScroll: true });
  $("#quote").scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "start" });
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending) return;
  sendError.hidden = true;

  const problems = validateAll();
  if (problems.length) {
    errorList.replaceChildren(
      ...problems.map(({ el, message }) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = "#" + el.id;
        a.textContent = message;
        a.addEventListener("click", (e) => {
          e.preventDefault();
          el.focus();
        });
        li.append(a);
        return li;
      }),
    );
    errorSummary.hidden = false;
    problems.length > 1 ? errorSummary.focus() : problems[0].el.focus();
    return;
  }
  errorSummary.hidden = true;

  const data = new FormData(form);
  // A filled honeypot is a bot: thank it and send nothing.
  if (String(data.get("url") ?? "").trim()) return finish();

  sending = true;
  submitButton.disabled = true;
  submitButton.textContent = "Sending…";
  try {
    const params = new URLSearchParams(location.search);
    await submitHomeCareQuoteToZoho({
      fullName: String(data.get("fullName")),
      agency: String(data.get("agency")),
      email: String(data.get("email")),
      phone: phoneDigits(String(data.get("phone"))),
      territory: String(data.get("territory")),
      services: data.getAll("services").map(String),
      budget: String(data.get("budget") ?? ""),
      startDate: String(data.get("startDate") ?? ""),
      selections: String(data.get("selections") ?? ""),
      additionalInfo: String(data.get("additionalInfo") ?? ""),
      consent: data.get("consent") === "on",
      pageUrl: location.href,
      gclid: params.get("gclid") ?? undefined,
    });
    window.dispatchEvent(new Event("pf-campaign-lead"));
    form.reset();
    finish();
  } catch {
    sendError.hidden = false;
  } finally {
    sending = false;
    submitButton.disabled = false;
    submitButton.textContent = submitLabel;
  }
});
