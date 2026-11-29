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

const data = Object.assign({ assignments: [], today: [], reading: [], goals: [], todayDate: "", ratings: {}, late: [] }, load());
// Give every item an id so the late log can find it again
["assignments", "today", "reading", "goals"].forEach(n => data[n].forEach(it => { if (!it.id) it.id = newId(); }));
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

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

    // Count badge in the heading, e.g. "2/5"
    const h2 = panel.querySelector("h2");
    let badge = h2.querySelector(".count");
    if (!badge) { badge = document.createElement("span"); badge.className = "count"; h2.appendChild(badge); }
    const doneN = list.filter(x => x.done).length;
    badge.textContent = list.length ? doneN + "/" + list.length + " done" : "";

    // Today's tasks & habits: progress bar + a little reward when everything is checked
    if (name === "today") {
      let bar = panel.querySelector(".day-progress");
      if (!bar) { bar = document.createElement("div"); bar.className = "day-progress"; bar.innerHTML = "<i></i>"; ul.before(bar); }
      bar.querySelector("i").style.width = list.length ? (doneN / list.length * 100) + "%" : "0";
      let cheer = panel.querySelector(".all-done");
      if (list.length && doneN === list.length) {
        if (!cheer) { cheer = document.createElement("p"); cheer.className = "all-done"; ul.before(cheer); }
        cheer.textContent = "Everything done today. Nice work!";
      } else if (cheer) cheer.remove();
    }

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
      box.addEventListener("change", () => {
        item.done = box.checked;
        if (name === "assignments") logLate(item);
        save(); render();
      });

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
  renderNumbers();
}

// ---------- Measure 2: assignments turned in late ----------
// Checking off an assignment after its due date logs it as late.
// The log is kept separately, so deleting the assignment later doesn't erase the count.
function logLate(item) {
  data.late = data.late.filter(l => l.id !== item.id);
  if (item.done && item.due && daysUntil(item.due) < 0) {
    data.late.push({ id: item.id, title: item.title, course: item.course || "", due: item.due, doneOn: todayStr() });
  }
}

// ---------- Measure 1: daily execution rating (1-5) ----------
document.querySelectorAll("#rating button").forEach(b => b.addEventListener("click", () => {
  const r = Number(b.dataset.r), t = todayStr();
  if (data.ratings[t] === r) delete data.ratings[t]; else data.ratings[t] = r;
  save(); renderNumbers();
}));

function renderNumbers() {
  const t = todayStr();
  document.querySelectorAll("#rating button").forEach(b => b.classList.toggle("on", Number(b.dataset.r) === data.ratings[t]));

  const days = Object.keys(data.ratings).sort();
  const vals = days.map(d => data.ratings[d]);
  const avg = vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  const last7 = days.filter(d => { const n = daysUntil(d); return n <= 0 && n > -7; }).map(d => data.ratings[d]);
  const avg7 = last7.length ? (last7.reduce((a, b) => a + b, 0) / last7.length) : 0;
  document.getElementById("ratingStats").textContent = vals.length
    ? `Average ${avg.toFixed(1)} over ${vals.length} day${vals.length > 1 ? "s" : ""}` + (last7.length ? ` · last 7 days: ${avg7.toFixed(1)}` : "") + (data.ratings[t] ? "" : " · today not rated yet")
    : "No ratings yet. Rate today at the end of the day.";

  // last 14 days as small bars
  const spark = document.getElementById("ratingSpark");
  spark.innerHTML = "";
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const bar = document.createElement("span");
    const r = data.ratings[key];
    if (r) bar.style.height = (r * 20) + "%"; else bar.className = "none";
    bar.title = prettyDate(key) + (r ? ": " + r + "/5" : ": not rated");
    spark.appendChild(bar);
  }

  const lateN = data.late.length;
  const num = document.getElementById("lateCount");
  num.textContent = lateN;
  num.classList.toggle("bad", lateN > 0);
  const overdue = data.assignments.filter(a => !a.done && a.due && daysUntil(a.due) < 0).length;
  document.getElementById("lateStats").textContent = "Goal: 0 for the rest of the semester." +
    (overdue ? ` ${overdue} assignment${overdue > 1 ? "s are" : " is"} overdue right now.` : "");
  const ul = document.getElementById("lateList");
  ul.innerHTML = "";
  data.late.slice(-5).reverse().forEach(l => {
    const li = document.createElement("li");
    li.textContent = l.title + (l.course ? " (" + l.course + ")" : "") + ", due " + prettyDate(l.due) + ", done " + prettyDate(l.doneOn);
    ul.appendChild(li);
  });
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
    const item = { id: newId(), title: String(f.get("title") || "").trim(), done: false };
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
