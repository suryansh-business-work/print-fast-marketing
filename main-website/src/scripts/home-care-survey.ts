// /lp/home-care/survey/ — the home care quote request, one question per screen.
// Validation rules, messages and the Zoho mapping are the landing page's own
// (home-care-form.ts, zoho-home-care.ts); this file only drives the steps.
import { submitHomeCareQuoteToZoho } from "@config/zoho-home-care";
import {
  HOME_CARE_MESSAGES,
  homeCareRules as rules,
  type HomeCareSelections,
  phoneDigits,
  todayIso,
} from "@config/home-care-form";

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector<T>(sel)!;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => [
  ...root.querySelectorAll<T>(sel),
];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

type Field = HTMLInputElement | HTMLTextAreaElement;

const form = $<HTMLFormElement>("[data-survey]");
const allSteps = $$<HTMLElement>("[data-step]", form);
const live = $("[data-live]");
const countText = $("[data-count]");
const bar = $("[data-bar]");
const barFill = $("[data-bar-fill]");
const backBtn = $<HTMLButtonElement>("[data-back]");
const skipBtn = $<HTMLButtonElement>("[data-skip]");
const nextBtn = $<HTMLButtonElement>("[data-next]");
const submitBtn = $<HTMLButtonElement>("[data-submit]");
const submitLabel = $("[data-submit-label]");
const errorSummary = $("[data-error-summary]");
const errorList = $("[data-error-list]");
const sendError = $("[data-send-error]");
const startInput = $<HTMLInputElement>("#sv-start");
startInput.min = todayIso();

const checked = (name: string) =>
  $$<HTMLInputElement>(`input[name="${name}"]:checked`, form).map((i) => i.value);
const text = (name: string) => (form.elements.namedItem(name) as Field | null)?.value.trim() ?? "";
const usedMail = () => checked("usedMail")[0] ?? "";

// The mail details screen exists only for agencies that have mailed before.
const activeSteps = () =>
  allSteps.filter((s) => !s.dataset.whenMail || s.dataset.whenMail === usedMail());
let current = allSteps[0];
const position = () => activeSteps().indexOf(current);
const isLast = () => position() === activeSteps().length - 1;

// --- Saved progress -----------------------------------------------------------
// Answers to the first eight screens survive a refresh for this tab only.
// Name, agency, email, phone and consent are never written anywhere.
const STORE = "pf-home-care-survey-v1";
const PERSISTED = [
  "agencyService", "goal", "territory", "communities", "audience", "usedMail",
  "mailWhere", "mailWhat", "mailResults", "challenge", "services",
  "budget", "startDate", "additionalInfo",
];
const persistedControls = () =>
  $$<Field>("input[name], textarea[name]", form).filter((el) => PERSISTED.includes(el.name));

function save() {
  const values: Record<string, string | string[]> = {};
  for (const el of persistedControls()) {
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (!el.checked) continue;
      values[el.name] = el.type === "checkbox" ? [...((values[el.name] as string[]) ?? []), el.value] : el.value;
    } else if (el.value) values[el.name] = el.value;
  }
  try {
    sessionStorage.setItem(STORE, JSON.stringify({ step: current.dataset.step, values }));
  } catch { /* Private mode or full storage: the survey still works, it just won't resume. */ }
}

function restore() {
  let saved: { step?: string; values?: Record<string, string | string[]> } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(STORE) || "null");
  } catch { /* Ignore anything unreadable. */ }
  if (!saved?.values) return;
  for (const el of persistedControls()) {
    const v = saved.values[el.name];
    if (v === undefined) continue;
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      el.checked = Array.isArray(v) ? v.includes(el.value) : v === el.value;
    } else el.value = String(v);
  }
  const step = activeSteps().find((s) => s.dataset.step === saved?.step);
  if (step) current = step;
}

// --- Validation -----------------------------------------------------------------
// The landing page's rules, shown inline as each field is left, then re-checked
// as the visitor types once a message is showing.
const touched = new Set<string>();

function setError(id: string, host: HTMLElement, message: string, controls: Field[]) {
  const err = document.getElementById(id);
  if (err) {
    err.textContent = message;
    err.hidden = !message;
  }
  host.classList.toggle("invalid", !!message);
  controls.forEach((c) => c.setAttribute("aria-invalid", String(!!message)));
}

function validateField(el: Field): string {
  const message = rules[el.name]?.(el.value.trim(), el.validity) ?? "";
  setError(el.id + "-err", el.closest<HTMLElement>("[data-field]")!, message, [el]);
  return message;
}

const serviceBoxes = $$<HTMLInputElement>('input[name="services"]', form);
const servicesGroup = $<HTMLFieldSetElement>('[data-group="services"]');
function validateServices(): string {
  const message = serviceBoxes.some((b) => b.checked) ? "" : HOME_CARE_MESSAGES.services;
  setError("sv-services-err", servicesGroup, message, serviceBoxes);
  return message;
}
const consentBox = $<HTMLInputElement>("#sv-consent");
function validateConsent(): string {
  const message = consentBox.checked ? "" : HOME_CARE_MESSAGES.consent;
  setError("sv-consent-err", consentBox.closest<HTMLElement>("[data-field]")!, message, [consentBox]);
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
  el.addEventListener("input", () => touched.has(el.name) && validateField(el));
});
serviceBoxes.forEach((b) => b.addEventListener("change", () => touched.has("services") && validateServices()));
consentBox.addEventListener("change", () => touched.has("consent") && validateConsent());

type Problem = { el: HTMLElement; message: string; step: HTMLElement };

/** Checks one screen; returns its problems in page order. */
function validateStep(step: HTMLElement): Problem[] {
  const problems: Problem[] = [];
  for (const el of textFields.filter((f) => step.contains(f))) {
    el.value = el.value.trim();
    touched.add(el.name);
    const message = validateField(el);
    if (message) problems.push({ el, message, step });
  }
  if (step.contains(servicesGroup)) {
    touched.add("services");
    const message = validateServices();
    if (message) problems.push({ el: serviceBoxes[0], message, step });
  }
  if (step.contains(consentBox)) {
    touched.add("consent");
    const message = validateConsent();
    if (message) problems.push({ el: consentBox, message, step });
  }
  return problems;
}

function shake(el: HTMLElement) {
  const host = el.closest<HTMLElement>("[data-field]") ?? el;
  host.classList.remove("shake");
  void host.offsetWidth; // Restart the animation if it is already running.
  host.classList.add("shake");
  host.addEventListener("animationend", () => host.classList.remove("shake"), { once: true });
}

function reveal(el: HTMLElement) {
  el.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
  el.focus({ preventScroll: true });
}

// --- Steps --------------------------------------------------------------------
const STEP_MS = 280;
let moving = false;

function renderChrome(announce: boolean) {
  const steps = activeSteps();
  const n = steps.indexOf(current) + 1;
  const total = steps.length;
  const label = `Step ${n} of ${total}`;
  countText.textContent = label;
  bar.setAttribute("aria-valuenow", String(n));
  bar.setAttribute("aria-valuemax", String(total));
  bar.setAttribute("aria-valuetext", label);
  barFill.style.width = `${(n / total) * 100}%`;
  backBtn.hidden = n === 1;
  nextBtn.hidden = isLast();
  submitBtn.hidden = !isLast();
  form.classList.toggle("on-last", isLast());
  renderSkip();
  if (isLast()) renderReview();
  if (announce) {
    const heading = $(".q", current).textContent ?? "";
    // Cleared first so the same text is read again after Back then Next.
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = `${label}: ${heading}`));
  }
}

/** Skip is offered on optional screens until something on them is answered. */
function renderSkip() {
  const answered = $$<Field>("input, textarea", current).some((el) =>
    el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? el.checked : !!el.value.trim(),
  );
  skipBtn.hidden = !("optional" in current.dataset) || answered;
}

function go(to: HTMLElement, dir: 1 | -1) {
  if (to === current || moving) return;
  const from = current;
  current = to;
  save();
  sendError.hidden = true;
  const enter = () => {
    from.hidden = true;
    from.classList.remove("leave-next", "leave-back");
    to.hidden = false;
    to.classList.remove("enter-next", "enter-back");
    void to.offsetWidth;
    to.classList.add(dir > 0 ? "enter-next" : "enter-back", "stagger");
    renderChrome(true);
    $(".q", to).focus({ preventScroll: true });
    const card = $("[data-card]");
    if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth" });
    setTimeout(() => {
      to.classList.remove("enter-next", "enter-back");
      moving = false;
    }, STEP_MS);
  };
  moving = true;
  from.classList.add(dir > 0 ? "leave-next" : "leave-back");
  // The old screen leaves in under half the time the new one takes to arrive.
  setTimeout(enter, reducedMotion.matches ? 80 : 120);
}

function next() {
  const problems = validateStep(current);
  if (problems.length) {
    problems.forEach((p) => shake(p.el));
    reveal(problems[0].el);
    return;
  }
  errorSummary.hidden = true;
  const steps = activeSteps();
  const to = steps[steps.indexOf(current) + 1];
  if (to) go(to, 1);
}
function back() {
  const steps = activeSteps();
  const to = steps[steps.indexOf(current) - 1];
  if (to) go(to, -1);
}

nextBtn.addEventListener("click", next);
backBtn.addEventListener("click", back);
skipBtn.addEventListener("click", next);

// Enter moves on, except in the textarea and on buttons and links, which keep
// their own meaning. The form's own submit is only ever the last screen's.
form.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  const t = e.target as HTMLElement;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement || t instanceof HTMLAnchorElement) return;
  e.preventDefault();
  if (isLast()) form.requestSubmit(submitBtn);
  else next();
});

form.addEventListener("input", (e) => {
  const t = e.target as Field;
  if (PERSISTED.includes(t.name)) save();
  renderSkip();
});
form.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (PERSISTED.includes(t.name)) save();
  if (t.name === "usedMail") renderChrome(false); // The step count may change.
  renderSkip();
});

// A tap on an answer to the direct mail question moves straight on. Keyboard
// users move between answers with the arrow keys, so they press Enter or Next.
$$<HTMLInputElement>('input[name="usedMail"]', form).forEach((radio) =>
  radio.closest("label")!.addEventListener("click", (e) => {
    if ((e as MouseEvent).detail === 0) return;
    setTimeout(() => radio.checked && current.contains(radio) && next(), reducedMotion.matches ? 120 : 320);
  }),
);

// --- Review of answers on the last screen -----------------------------------
const reviewWrap = $("[data-review-wrap]");
const review = $("[data-review]");
const REVIEW: [string, string, () => string][] = [
  ["Services you provide", "agencyServices", () => checked("agencyService").join("; ")],
  ["Goals", "goals", () => checked("goal").join("; ")],
  ["Service territory", "territory", () => text("territory")],
  ["Communities", "territory", () => text("communities")],
  ["Audiences", "audiences", () => checked("audience").join("; ")],
  ["Used direct mail before", "usedMail", usedMail],
  ["Biggest challenges", "challenges", () => checked("challenge").join("; ")],
  ["Services of interest", "services", () => checked("services").join("; ")],
  ["Budget", "details", () => (text("budget") ? `$${text("budget").replace(/^\$\s*/, "")}` : "")],
  ["Start date", "details", () => text("startDate")],
];

function renderReview() {
  const rows = REVIEW.map(([label, step, read]) => [label, step, read()] as const).filter(([, , v]) => v);
  review.replaceChildren(
    ...rows.map(([label, step, value]) => {
      const row = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      const edit = document.createElement("button");
      dt.textContent = label;
      dd.textContent = value;
      edit.type = "button";
      edit.className = "btn-link";
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", `Edit ${label.toLowerCase()}`);
      edit.addEventListener("click", () => go(allSteps.find((s) => s.dataset.step === step)!, -1));
      row.append(dt, dd, edit);
      return row;
    }),
  );
  reviewWrap.hidden = !rows.length;
}

// --- Sending ------------------------------------------------------------------
let sending = false;

function showProblems(problems: Problem[]) {
  // Back to the earliest screen with a problem; contact errors stay here.
  const target = problems[0];
  const sameStep = target.step === current;
  const list = () => {
    if (problems.length < 2) {
      errorSummary.hidden = true;
      return;
    }
    errorList.replaceChildren(
      ...problems.map(({ el, message, step }) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = "#" + el.id;
        a.textContent = message;
        a.addEventListener("click", (e) => {
          e.preventDefault();
          if (step === current) return reveal(el);
          go(step, -1);
          setTimeout(() => reveal(el), STEP_MS + 140);
        });
        li.append(a);
        return li;
      }),
    );
    errorSummary.hidden = false;
  };
  list();
  if (!sameStep) go(target.step, -1);
  setTimeout(
    () => {
      problems.filter((p) => p.step === current).forEach((p) => shake(p.el));
      reveal(target.el);
    },
    sameStep ? 0 : STEP_MS + 140,
  );
}

function answers(): HomeCareSelections {
  const mailed = usedMail() === "Yes";
  return {
    agencyServices: checked("agencyService"),
    goals: checked("goal"),
    audiences: checked("audience"),
    communities: text("communities"),
    usedMail: usedMail(),
    mailWhere: mailed ? text("mailWhere") : "",
    mailWhat: mailed ? text("mailWhat") : "",
    mailResults: mailed ? text("mailResults") : "",
    challenges: checked("challenge"),
  };
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending || !isLast()) return;
  sendError.hidden = true;

  const problems = activeSteps().flatMap(validateStep);
  if (problems.length) return showProblems(problems);
  errorSummary.hidden = true;

  // A filled honeypot is a bot: thank it and send nothing.
  if (text("url")) return finish();

  sending = true;
  submitBtn.disabled = true;
  submitBtn.classList.add("busy");
  submitBtn.setAttribute("aria-busy", "true");
  submitLabel.textContent = "Sending…";
  try {
    const params = new URLSearchParams(location.search);
    await submitHomeCareQuoteToZoho({
      fullName: text("fullName"),
      agency: text("agency"),
      email: text("email"),
      phone: phoneDigits(text("phone")),
      territory: text("territory"),
      services: checked("services"),
      budget: text("budget"),
      startDate: text("startDate"),
      answers: answers(),
      additionalInfo: text("additionalInfo"),
      consent: consentBox.checked,
      pageUrl: location.href,
      gclid: params.get("gclid") ?? undefined,
    });
    window.dispatchEvent(new Event("pf-campaign-lead"));
    finish();
  } catch {
    sendError.hidden = false;
    sendError.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
  } finally {
    sending = false;
    submitBtn.disabled = false;
    submitBtn.classList.remove("busy");
    submitBtn.removeAttribute("aria-busy");
    submitLabel.textContent = "Request my custom marketing quote";
  }
});

// --- Success ------------------------------------------------------------------
function finish() {
  const chips = [...checked("services"), text("territory"), ...checked("goal")].filter(Boolean);
  try {
    sessionStorage.removeItem(STORE);
  } catch { /* Nothing saved. */ }
  form.reset();
  const done = $("[data-done]");
  $("[data-chips]").replaceChildren(
    ...chips.map((c, i) => {
      const li = document.createElement("li");
      li.textContent = c;
      li.style.setProperty("--i", String(i));
      return li;
    }),
  );
  $("[data-chips]").style.setProperty("--chips", String(chips.length));
  form.classList.add("leave-next");
  setTimeout(() => {
    form.hidden = true;
    $("[data-progress]").classList.add("complete");
    barFill.style.width = "100%";
    done.hidden = false;
    live.textContent = "";
    $("[data-card]").scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "start" });
    $("[data-done-heading]").focus({ preventScroll: true });
  }, reducedMotion.matches ? 80 : 160);
}

// --- Start ----------------------------------------------------------------------
restore();
allSteps.forEach((s) => (s.hidden = s !== current));
current.classList.add("stagger");
renderChrome(false);
