"use strict";
// DISE online test series (student side). Everything dynamic is inserted with textContent; answers are graded on the server.
(() => {
const root = document.getElementById("examApp"); if (!root) return;
const API = "/api/exam?action=";
const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === "class") n.className = v; else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k === "value") n.value = v; else n.setAttribute(k, v === true ? "" : v); }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
};
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }, del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } } };
async function call(action, body, method = "POST") {
  const r = await fetch(API + action, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  if (action === "marksheet" && r.ok) return r.blob();
  const d = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error((d && d.error) || "Something went wrong. Please try again."); e.status = r.status; throw e; }
  return d;
}
const mmss = s => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const mount = (...n) => { root.replaceChildren(...n.flat().filter(Boolean)); root.scrollIntoView({ block: "start" }); };
const msg = (text, cls = "ex-error") => h("p", { class: cls, role: "alert" }, text);
let timer = null; const stopTimer = () => { clearInterval(timer); timer = null; };

// ---------- browse ----------
async function browse() {
  stopTimer();
  mount(h("p", { class: "ex-muted" }, "Loading tests…"));
  let tests = []; try { tests = (await call("tests", null, "GET")).tests; } catch (e) { return mount(msg(e.message)); }
  const only = root.dataset.slug; if (only) tests = tests.filter(t => t.slug === only);
  const f = { cls: "", board: "", subject: "" };
  const list = h("div", { class: "ex-grid" });
  const sel = (label, key, opts) => h("label", { class: "ex-filter" }, label, h("select", { onchange: e => { f[key] = e.target.value; paint(); } }, h("option", { value: "" }, "All"), ...opts.map(o => h("option", { value: o }, key === "cls" ? "Class " + o : o))));
  const uniq = k => [...new Set(tests.map(t => t[k]))].sort((a, b) => k === "class" ? a - b : String(a).localeCompare(b));
  function paint() {
    const shown = tests.filter(t => (!f.cls || t.class === f.cls) && (!f.board || t.board === f.board || t.board === "Both") && (!f.subject || t.subject === f.subject));
    list.replaceChildren(...(shown.length ? shown.map(card) : [h("p", { class: "ex-muted" }, tests.length ? "No tests match these filters." : "No tests are published yet. Please check again soon.")]));
  }
  const card = t => h("article", { class: "ex-card" },
    h("div", { class: "ex-tags" }, h("span", {}, `Class ${t.class}`), h("span", {}, t.board), h("span", {}, t.subject)),
    h("h3", {}, t.title), t.description && h("p", { class: "ex-muted" }, t.description),
    h("p", { class: "ex-meta" }, `${t.questions} questions · ${t.totalMarks} marks · ${t.durationMin} min${t.negative ? ` · −${t.negative} per wrong answer` : " · no negative marking"} · pass ${t.passPercent}%`),
    h("button", { class: "ex-btn", onclick: () => intro(t) }, "Start test"));
  const hist = store.get("dise-exam-history") || [];
  mount(
    only ? h("div", { class: "ex-filters" }, h("button", { class: "ex-btn ghost", onclick: showHistory }, `My results${hist.length ? ` (${hist.length})` : ""}`), h("a", { class: "ex-btn ghost", href: "/online-tests/" }, "All tests")) : h("div", { class: "ex-filters" }, sel("Class", "cls", uniq("class")), sel("Board", "board", ["CBSE", "RBSE"]), sel("Subject", "subject", uniq("subject")),
      h("button", { class: "ex-btn ghost", onclick: showHistory }, `My results${hist.length ? ` (${hist.length})` : ""}`)),
    list);
  paint();
}

// ---------- start ----------
function intro(t) {
  const saved = store.get("dise-exam-student") || {};
  const name = h("input", { id: "exName", autocomplete: "name", maxlength: 60, placeholder: "Student name", value: saved.name || "" });
  const phone = h("input", { id: "exPhone", type: "tel", inputmode: "numeric", autocomplete: "tel", maxlength: 14, placeholder: "10-digit mobile number", value: saved.phone || "" });
  const err = h("div", {}); const go = h("button", { class: "ex-btn", type: "submit" }, "Begin test");
  mount(h("form", { class: "ex-panel", onsubmit: async e => {
    e.preventDefault(); err.replaceChildren(); go.disabled = true;
    try { store.set("dise-exam-student", { name: name.value.trim(), phone: phone.value.trim() }); begin(await call("start", { testId: t.id, name: name.value, phone: phone.value }), t.id); }
    catch (x) { err.replaceChildren(msg(x.message)); go.disabled = false; }
  } },
    h("h2", {}, t.title), h("p", { class: "ex-meta" }, `Class ${t.class} · ${t.board} · ${t.subject} · ${t.questions} questions · ${t.totalMarks} marks · ${t.durationMin} minutes`),
    h("ul", { class: "ex-rules" }, h("li", {}, "The timer starts when you press Begin and cannot be paused."), h("li", {}, "The test submits itself when time is over."), h("li", {}, t.negative ? `Each wrong answer deducts ${t.negative} mark(s). Unanswered questions score 0.` : "There is no negative marking."), h("li", {}, `Pass mark: ${t.passPercent}% (${Math.round(t.totalMarks * t.passPercent) / 100} of ${t.totalMarks} marks).`), h("li", {}, "Correct answers are shown after you submit.")),
    h("label", { for: "exName" }, "Name"), name, h("label", { for: "exPhone" }, "Mobile number"), phone, err,
    h("div", { class: "ex-row" }, go, h("button", { class: "ex-btn ghost", type: "button", onclick: browse }, "Back"))));
}

// ---------- exam ----------
const key = id => "dise-exam-" + id;
function begin(a, testId) {
  stopTimer();
  const offset = a.serverNow - Date.now(), qs = a.test.questionList;
  const saved = store.get(key(a.attemptId)) || {};
  const st = { answers: saved.answers || {}, marked: saved.marked || {}, i: saved.i || 0, submitting: false };
  if (a.token) { const hs = store.get("dise-exam-active") || {}; hs[a.attemptId] = { testId, token: a.token }; store.set("dise-exam-active", hs); }
  const token = a.token || (store.get("dise-exam-active") || {})[a.attemptId]?.token;
  const persist = () => store.set(key(a.attemptId), { answers: st.answers, marked: st.marked, i: st.i });
  const clock = h("div", { class: "ex-clock", role: "timer", "aria-live": "off" }), body = h("div", {}), palette = h("div", { class: "ex-palette" });
  const left = () => (a.endsAt - (Date.now() + offset)) / 1000;
  async function submit(auto) {
    if (st.submitting) return; if (!auto && !confirm(`Submit now? You answered ${Object.keys(st.answers).length} of ${qs.length} questions.`)) return;
    st.submitting = true; stopTimer(); mount(h("p", { class: "ex-muted" }, "Submitting and checking your answers…"));
    try { const r = await call("submit", { testId, attemptId: a.attemptId, token, answers: st.answers }); finish(r, token); }
    catch (e) { st.submitting = false; if (e.status === 410 || e.status === 409) { store.del(key(a.attemptId)); mount(msg(e.message), h("button", { class: "ex-btn", onclick: browse }, "Back to tests")); } else { mount(msg(e.message + " Your answers are saved on this device."), h("button", { class: "ex-btn", onclick: () => submit(true) }, "Try submitting again")); } }
  }
  function paint() {
    const q = qs[st.i];
    palette.replaceChildren(...qs.map((x, n) => h("button", { class: `ex-dot${n === st.i ? " cur" : ""}${x.id in st.answers ? " done" : ""}${st.marked[x.id] ? " mark" : ""}`, "aria-label": `Question ${n + 1}${x.id in st.answers ? ", answered" : ""}${st.marked[x.id] ? ", marked for review" : ""}`, onclick: () => { st.i = n; persist(); paint(); } }, n + 1)));
    body.replaceChildren(
      h("p", { class: "ex-meta" }, `Question ${st.i + 1} of ${qs.length} · ${q.marks} mark${q.marks === 1 ? "" : "s"}`),
      h("h3", { class: "ex-q" }, q.text),
      h("div", { class: "ex-opts", role: "radiogroup" }, ...q.options.map((o, n) => h("label", { class: `ex-opt${st.answers[q.id] === n ? " on" : ""}` }, h("input", { type: "radio", name: "opt", checked: st.answers[q.id] === n || null, onchange: () => { st.answers[q.id] = n; persist(); paint(); } }), h("span", {}, String.fromCharCode(65 + n)), o))),
      h("div", { class: "ex-row" },
        h("button", { class: "ex-btn ghost", disabled: st.i === 0 || null, onclick: () => { st.i--; persist(); paint(); } }, "← Previous"),
        h("button", { class: "ex-btn ghost", onclick: () => { delete st.answers[q.id]; persist(); paint(); } }, "Clear"),
        h("button", { class: `ex-btn ghost${st.marked[q.id] ? " active" : ""}`, onclick: () => { st.marked[q.id] = !st.marked[q.id]; if (!st.marked[q.id]) delete st.marked[q.id]; persist(); paint(); } }, st.marked[q.id] ? "★ Marked" : "☆ Mark for review"),
        st.i < qs.length - 1 ? h("button", { class: "ex-btn", onclick: () => { st.i++; persist(); paint(); } }, "Next →") : h("button", { class: "ex-btn", onclick: () => submit(false) }, "Submit test")));
  }
  const tick = () => { const s = left(); clock.textContent = mmss(s); clock.classList.toggle("low", s < 60); if (s <= 0) submit(true); };
  mount(h("div", { class: "ex-top" }, h("strong", {}, a.test.title), clock),
    h("div", { class: "ex-layout" }, h("div", { class: "ex-panel" }, body), h("aside", { class: "ex-side" }, h("h4", {}, "Questions"), palette, h("p", { class: "ex-legend" }, "Green = answered · Gold = marked · Outline = not answered"), h("button", { class: "ex-btn danger", onclick: () => submit(false) }, "Submit test"))));
  paint(); tick(); timer = setInterval(tick, 1000);
}

// ---------- result ----------
function finish(r, token) {
  const hist = store.get("dise-exam-history") || []; if (!hist.some(x => x.id === r.attemptId)) { hist.unshift({ id: r.attemptId, testId: r.testId, token }); store.set("dise-exam-history", hist.slice(0, 30)); }
  store.del(key(r.attemptId)); const act = store.get("dise-exam-active") || {}; delete act[r.attemptId]; store.set("dise-exam-active", act);
  showResult(r, token);
}
function showResult(r, token) {
  stopTimer();
  const stat = (n, l) => h("div", { class: "ex-stat" }, h("b", {}, String(n)), h("span", {}, l));
  const dl = h("button", { class: "ex-btn", onclick: async e => { e.target.disabled = true; try { const b = await call("marksheet", { testId: r.testId, attemptId: r.attemptId, token }); const u = URL.createObjectURL(b); const a = h("a", { href: u, download: "DISE-marksheet.pdf" }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); } catch (x) { alert(x.message); } e.target.disabled = false; } }, "Download PDF marksheet");
  mount(h("div", { class: "ex-panel" }, h("h2", {}, r.title), h("p", { class: "ex-meta" }, `${r.name} · Class ${r.class} · ${r.board} · ${r.subject}`),
    h("p", { class: `ex-badge ${r.passed ? "pass" : "fail"}`, role: "status" }, `${r.passed ? "PASS" : "FAIL"} · pass mark ${r.passMarks} of ${r.total} (${r.passPercent}%)`),
    h("div", { class: "ex-stats" }, stat(`${r.score}/${r.total}`, "Marks"), stat(`${r.percentage}%`, "Percentage"), stat(r.correct + r.wrong + r.skipped, "Total questions"), stat(r.correct + r.wrong, "Attempted"), stat(r.correct, "Correct"), stat(r.wrong, "Wrong"), stat(r.skipped, "Not attempted"), stat(mmss(r.timeTakenSec || 0), "Time taken")),
    h("div", { class: "ex-row" }, dl, h("button", { class: "ex-btn ghost", onclick: browse }, "More tests"), h("button", { class: "ex-btn ghost", onclick: showHistory }, "My results"))),
    h("h3", { class: "ex-h" }, "Review your answers"),
    ...r.review.map((q, n) => h("article", { class: `ex-review ${q.status}` },
      h("p", { class: "ex-meta" }, `Q${n + 1}${q.ref ? " (" + q.ref + ")" : ""} · ${q.status === "correct" ? "Correct" : q.status === "wrong" ? "Wrong" : "Not attempted"} · ${q.marks} mark${q.marks === 1 ? "" : "s"} · ${q.sourceType === "Verified PYQ" ? "Verified PYQ" + (q.year ? " " + q.year : "") : "Practice question"}`), h("p", { class: "ex-q" }, q.text),
      h("ul", {}, ...q.options.map((o, i) => h("li", { class: `${i === q.correct ? "right" : ""}${i === q.chosen && i !== q.correct ? " bad" : ""}` }, `${String.fromCharCode(65 + i)}. ${o}`, i === q.correct ? " ✓ correct answer" : "", i === q.chosen && i !== q.correct ? " ✗ your answer" : ""))),
      q.explanation && h("p", { class: "ex-expl" }, "Explanation: " + q.explanation))));
}
async function showHistory() {
  const items = (store.get("dise-exam-history") || []).map(x => ({ id: x.id, testId: x.testId, token: x.token }));
  mount(h("p", { class: "ex-muted" }, "Loading your results…"));
  let rows = []; try { rows = items.length ? (await call("history", { items })).history : []; } catch (e) { return mount(msg(e.message)); }
  mount(h("div", { class: "ex-panel" }, h("h2", {}, "My results"), h("p", { class: "ex-muted" }, "Results are remembered on this device and browser."),
    rows.length ? h("table", { class: "ex-table" }, h("thead", {}, h("tr", {}, ...["Test", "Class", "Marks", "%", "Date", ""].map(x => h("th", {}, x)))),
      h("tbody", {}, ...rows.map(r => h("tr", {}, h("td", {}, r.title), h("td", {}, r.class), h("td", {}, `${r.score}/${r.total}`), h("td", {}, r.percentage + "%"), h("td", {}, new Date(r.submittedAt).toLocaleDateString("en-IN")),
        h("td", {}, h("button", { class: "ex-btn small", onclick: async () => { const tk = items.find(i => i.id === r.attemptId).token; try { showResult(await call("result", { testId: r.testId, attemptId: r.attemptId, token: tk }), tk); } catch (e) { alert(e.message); } } }, "View")))))) : h("p", {}, "No results yet."),
    h("button", { class: "ex-btn", onclick: browse }, "Back to tests")));
}

// ---------- start-up: resume an unfinished attempt after a refresh ----------
(async () => {
  const act = store.get("dise-exam-active") || {};
  for (const [id, v] of Object.entries(act)) {
    try { const a = await call("resume", { testId: v.testId, attemptId: id, token: v.token }); return begin({ ...a, token: v.token }, v.testId); }
    catch (e) { if (e.status === 410 || e.status === 404) { delete act[id]; store.set("dise-exam-active", act); store.del(key(id)); } }
  }
  browse();
})();
})();
