// Each visitor's items live only in their own browser (localStorage).
// Nothing is sent to a server, so your list stays private to you.
const KEY = "studyDashboard.v1";

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; }
  catch (e) { return {}; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); }
  catch (e) { /* storage blocked: items still work until the page reloads */ }
}

const data = Object.assign({ assignments: [], today: [], reading: [], goals: [], todayDate: "" }, load());

// Local-date helpers (avoid time-zone shifts from new Date("YYYY-MM-DD"))
function todayStr() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function daysUntil(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const due = new Date(y, m - 1, d);
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((due - now) / 86400000);
}
function prettyDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

// Today's tasks start fresh each day: finished ones from earlier days are cleared,
// unfinished ones carry over so nothing gets lost.
if (data.todayDate !== todayStr()) {
  data.today = data.today.filter(t => !t.done);
  data.todayDate = todayStr();
  save();
}

function dueBadge(iso) {
  const n = daysUntil(iso);
  let cls = "later", label;
  if (n < 0) { cls = "overdue"; label = (-n) + "d overdue"; }
  else if (n === 0) { cls = "overdue"; label = "Due today"; }
  else if (n === 1) { cls = "soon"; label = "Tomorrow"; }
  else if (n <= 3) { cls = "soon"; label = "In " + n + " days"; }
  else label = "In " + n + " days";
  const b = document.createElement("span");
  b.className = "badge " + cls;
  b.textContent = label;
  return b;
}

const EMPTY = {
  assignments: "No assignments yet. Add one above.",
  today: "Nothing for today yet.",
  reading: "Your reading list is empty.",
  goals: "Add a goal you're working toward."
};

function render() {
  document.querySelectorAll(".panel").forEach(panel => {
    const name = panel.dataset.list;
    const ul = panel.querySelector(".items");
    ul.innerHTML = "";
    let list = data[name].slice();

    // Assignments and goals: unfinished first, then by date
    if (name === "assignments" || name === "goals") {
      list.sort((a, b) => (a.done - b.done) || (a.due || "9999").localeCompare(b.due || "9999"));
    }

    if (!list.length) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = EMPTY[name];
      ul.appendChild(li);
      return;
    }

    list.forEach(item => {
      const li = document.createElement("li");
      if (item.done) li.classList.add("done");

      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !!item.done;
      box.setAttribute("aria-label", "Mark done");
      box.addEventListener("change", () => { item.done = box.checked; save(); render(); });

      const text = document.createElement("span");
      text.className = "text";
      const title = document.createElement("span");
      title.className = "title";
      title.textContent = item.title;
      text.appendChild(title);
      const metaParts = [];
      if (item.course) metaParts.push(item.course);
      if (item.due) metaParts.push((name === "goals" ? "Target " : "Due ") + prettyDate(item.due));
      if (metaParts.length) {
        const meta = document.createElement("span");
        meta.className = "meta";
        meta.textContent = metaParts.join(" · ");
        text.appendChild(meta);
      }

      li.append(box, text);

      if (name === "assignments" && item.due && !item.done) li.appendChild(dueBadge(item.due));

      if (name === "reading") {
        const sel = document.createElement("select");
        sel.className = "reading-status";
        sel.setAttribute("aria-label", "Reading status");
        ["Not started", "Reading", "Finished"].forEach(s => {
          const o = document.createElement("option"); o.textContent = s; sel.appendChild(o);
        });
        sel.value = item.status || "Not started";
        sel.addEventListener("change", () => { item.status = sel.value; item.done = sel.value === "Finished"; save(); render(); });
        box.remove(); // the status menu replaces the checkbox here
        li.appendChild(sel);
      }

      const del = document.createElement("button");
      del.className = "del";
      del.textContent = "×";
      del.title = "Remove";
      del.setAttribute("aria-label", "Remove " + item.title);
      del.addEventListener("click", () => {
        data[name] = data[name].filter(x => x !== item);
        save(); render();
      });
      li.appendChild(del);
      ul.appendChild(li);
    });
  });
  renderClashes();
}

// Flag any day in the next 14 days with 2+ unfinished assignments due
function renderClashes() {
  const box = document.getElementById("clashes");
  const byDay = {};
  data.assignments.forEach(a => {
    if (a.done || !a.due) return;
    const n = daysUntil(a.due);
    if (n < 0 || n > 14) return;
    (byDay[a.due] = byDay[a.due] || []).push(a);
  });
  const days = Object.keys(byDay).filter(d => byDay[d].length > 1).sort();
  if (!days.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = "";
  const head = document.createElement("strong");
  head.textContent = "Heads up: deadlines stacking up";
  const ul = document.createElement("ul");
  days.forEach(d => {
    const li = document.createElement("li");
    li.textContent = prettyDate(d) + ": " + byDay[d].map(a => a.title + (a.course ? " (" + a.course + ")" : "")).join(", ") + ". Start one of these early.";
    ul.appendChild(li);
  });
  box.append(head, ul);
}

document.querySelectorAll(".panel").forEach(panel => {
  const name = panel.dataset.list;
  const form = panel.querySelector(".add-form");
  form.addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(form);
    const item = { title: String(f.get("title") || "").trim(), done: false };
    if (!item.title) return;
    if (f.get("course")) item.course = String(f.get("course")).trim();
    if (f.get("due")) item.due = String(f.get("due"));
    if (name === "reading") item.status = "Not started";
    data[name].push(item);
    save(); render();
    form.reset();
    form.querySelector("input").focus();
  });
});

render();
