(function () {
  "use strict";

  const state = { industry: "All", title: "All", experience: "All", skill: "All" };

  function qs(sel) { return document.querySelector(sel); }
  function qsa(sel) { return Array.from(document.querySelectorAll(sel)); }
  function byId(id) { return document.getElementById(id); }

  function fmtNum(n) {
    if (n === null || n === undefined || Number.isNaN(n)) return "?";
    return Number(n).toLocaleString("en-US");
  }
  function fmtMoney(n) {
    if (n === null || n === undefined || Number.isNaN(n)) return "?";
    return "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
  }

  function setLoading(on) {
    const c = byId("content");
    if (c) c.classList.toggle("loading", !!on);
  }

  function showEmpty(show) {
    const b = byId("empty-banner");
    const c = byId("content");
    if (b) b.hidden = !show;
    if (c) c.style.display = show ? "none" : "";
  }

  function setResultCount(n, total) {
    const el = byId("result-count");
    if (!el) return;
    if (typeof n !== "number") { el.textContent = ""; return; }
    el.textContent = `Showing ${fmtNum(n)} of ${fmtNum(total)} postings`;
  }

  function applyDelta(el, value) {
    if (!el) return;
    if (value === null || value === undefined || Number.isNaN(value)) {
      el.hidden = true;
      el.textContent = "";
      el.classList.remove("down");
      return;
    }
    const v = Number(value);
    const up = v >= 0;
    el.hidden = false;
    el.classList.toggle("down", !up);
    const arrow = up ? "?" : "?";
    const sign = up ? "+" : "";
    el.textContent = `${arrow} ${sign}${v}% vs previous`;
  }

  const baseLayout = {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: "Inter, Segoe UI, Arial, sans-serif", color: "#cbd5e1", size: 12 },
    margin: { t: 20, r: 16, b: 40, l: 50 },
    xaxis: { gridcolor: "#22304a", zerolinecolor: "#22304a", linecolor: "#22304a", tickcolor: "#22304a" },
    yaxis: { gridcolor: "#22304a", zerolinecolor: "#22304a", linecolor: "#22304a", tickcolor: "#22304a" },
    legend: { bgcolor: "rgba(0,0,0,0)", font: { color: "#cbd5e1" } },
    hoverlabel: { bgcolor: "#111827", bordercolor: "#334155", font: { color: "#e5edf8" } },
  };

  const config = { responsive: true, displayModeBar: false };

  function mergeLayout(extra) {
    const out = JSON.parse(JSON.stringify(baseLayout));
    Object.keys(extra || {}).forEach(k => {
      if (out[k] && typeof out[k] === "object" && !Array.isArray(out[k]) && typeof extra[k] === "object" && !Array.isArray(extra[k])) {
        out[k] = Object.assign({}, out[k], extra[k]);
      } else {
        out[k] = extra[k];
      }
    });
    return out;
  }

  function plot(id, data, layoutExtra) {
    const el = byId(id);
    if (!el || typeof Plotly === "undefined") return;
    Plotly.react(el, data, mergeLayout(layoutExtra || {}), config);
  }

  async function fetchJson(url) {
    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) throw new Error(`Request failed: ${res.status}`);
    return res.json();
  }

  function buildQuery() {
    const p = new URLSearchParams();
    Object.entries(state).forEach(([k, v]) => { if (v && v !== "All") p.set(k, v); });
    const s = p.toString();
    return s ? `?${s}` : "";
  }

  function fillSelect(id, values, allLabel) {
    const sel = byId(id);
    if (!sel) return;
    const prev = sel.value || "All";
    sel.innerHTML = "";
    const optAll = document.createElement("option");
    optAll.value = "All";
    optAll.textContent = allLabel;
    sel.appendChild(optAll);
    (values || []).forEach(v => {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = v;
      sel.appendChild(o);
    });
    if (Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
  }

  function syncSelectsFromState() {
    if (byId("f-industry")) byId("f-industry").value = state.industry;
    if (byId("f-title")) byId("f-title").value = state.title;
    if (byId("f-experience")) byId("f-experience").value = state.experience;
    if (byId("f-skill")) byId("f-skill").value = state.skill;
  }

  function renderKpis(data) {
    const k = data.kpis || {};
    if (byId("kpi-jobs")) byId("kpi-jobs").textContent = fmtNum(k.total_jobs);
    if (byId("kpi-avg")) byId("kpi-avg").textContent = fmtMoney(k.avg_salary);
    if (byId("kpi-median")) byId("kpi-median").textContent = fmtMoney(k.median_salary);
    if (byId("kpi-top-skill")) byId("kpi-top-skill").textContent = k.top_skill || "?";
    const d = data.deltas || {};
    applyDelta(byId("delta-jobs"), d.postings);
    applyDelta(byId("delta-avg"), d.avg_salary);
    applyDelta(byId("delta-median"), d.median_salary);
  }

  function renderTopSkills(data) {
    const d = data.top_skills || { labels: [], values: [] };
    const labels = (d.labels || []).slice().reverse();
    const values = (d.values || []).slice().reverse();
    plot("chart-top-skills", [{
      type: "bar",
      orientation: "h",
      x: values,
      y: labels,
      marker: { color: "#3b82f6", line: { color: "rgba(255,255,255,0.05)", width: 1 } },
      hovertemplate: "<b>%{y}</b><br>Postings: %{x}<extra></extra>",
    }], {
      margin: { t: 10, r: 20, b: 40, l: 140 },
      xaxis: { title: "Number of postings", gridcolor: "#22304a" },
      yaxis: { automargin: true },
    });
    const el = byId("chart-top-skills");
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0]) {
        const skill = ev.points[0].y;
        if (skill) { state.skill = skill; syncSelectsFromState(); loadDashboard(); }
      }
    });
  }

  function renderDonut(data) {
    const d = data.donut || { labels: [], values: [], total: 0 };
    const colors = ["#3b82f6", "#06b6d4", "#8b5cf6", "#64748b"];
    plot("chart-donut", [{
      type: "pie",
      labels: d.labels || [],
      values: d.values || [],
      hole: 0.62,
      marker: { colors: colors, line: { color: "#101827", width: 2 } },
      textinfo: "label+percent",
      textposition: "outside",
      hovertemplate: "<b>%{label}</b><br>Postings: %{value}<br>%{percent}<extra></extra>",
    }], {
      margin: { t: 20, r: 20, b: 20, l: 20 },
      showlegend: false,
      annotations: [{
        text: `<b>${fmtNum(d.total || 0)}</b><br><span style="color:#93a4bf;font-size:12px">Postings</span>`,
        x: 0.5, y: 0.5, showarrow: false, font: { size: 20, color: "#e5edf8" }
      }]
    });
  }

  function renderRoleSalary(data) {
    const d = data.salary_by_role || { labels: [], values: [] };
    // show highest median at top if many; use horizontal bars for readability
    const labels = (d.labels || []).slice().reverse();
    const values = (d.values || []).slice().reverse();
    plot("chart-role-salary", [{
      type: "bar",
      orientation: "h",
      x: values,
      y: labels,
      marker: { color: "#7c3aed" },
      hovertemplate: "<b>%{y}</b><br>Median salary: $%{x:,.0f}<extra></extra>",
    }], {
      margin: { t: 10, r: 20, b: 40, l: 170 },
      xaxis: { title: "Median salary (USD)", tickprefix: "$", separatethousands: true },
      yaxis: { automargin: true },
    });
    const el = byId("chart-role-salary");
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0]) {
        const role = ev.points[0].y;
        if (role) { state.title = role; syncSelectsFromState(); loadDashboard(); }
      }
    });
  }

  function renderExpBox(data) {
    const box = data.experience_box || {};
    const order = ["Entry", "Mid", "Senior"].filter(l => Object.prototype.hasOwnProperty.call(box, l));
    const traces = order.map(level => ({
      type: "box",
      name: level,
      y: (box[level] || []).map(v => Number(v)),
      boxpoints: false,
      marker: { color: level === "Entry" ? "#22c55e" : level === "Mid" ? "#3b82f6" : "#f59e0b" },
      line: { width: 1.5 },
      hovertemplate: `<b>${level}</b><br>Salary: $%{y:,.0f}<extra></extra>`,
    }));
    plot("chart-exp-box", traces, {
      margin: { t: 10, r: 10, b: 40, l: 60 },
      yaxis: { title: "Salary (USD)", tickprefix: "$", separatethousands: true },
      showlegend: false,
    });
  }

  function renderScatter(data) {
    const s = data.skill_scatter || { skills: [], demand: [], median_salary: [], r: null, trend: null };
    const traces = [{
      type: "scatter",
      mode: "markers",
      x: s.demand || [],
      y: s.median_salary || [],
      text: s.skills || [],
      marker: { size: 9, color: "#38bdf8", opacity: 0.85, line: { color: "#0ea5e9", width: 1 } },
      hovertemplate: "<b>%{text}</b><br>Demand: %{x} postings<br>Median salary: $%{y:,.0f}<extra></extra>",
    }];
    if (s.trend && Array.isArray(s.trend.x) && Array.isArray(s.trend.y)) {
      traces.push({
        type: "scatter",
        mode: "lines",
        x: s.trend.x,
        y: s.trend.y,
        name: "Trend",
        line: { color: "#f97316", width: 2 },
        hoverinfo: "skip",
      });
    }
    const chip = byId("corr-chip");
    if (chip) chip.textContent = (s.r === null || s.r === undefined) ? "r = --" : `r = ${Number(s.r).toFixed(2)}`;
    plot("chart-scatter", traces, {
      margin: { t: 10, r: 20, b: 45, l: 60 },
      xaxis: { title: "Skill demand (postings)" },
      yaxis: { title: "Median salary (USD)", tickprefix: "$", separatethousands: true },
      showlegend: false,
    });
    const el = byId("chart-scatter");
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0] && ev.points[0].text) {
        state.skill = ev.points[0].text;
        syncSelectsFromState();
        loadDashboard();
      }
    });
  }

  function renderIndustrySalary(data) {
    const d = data.salary_by_industry || { labels: [], values: [] };
    const pairs = (d.labels || []).map((l, i) => ({ label: l, value: d.values[i] }))
      .sort((a, b) => (b.value || 0) - (a.value || 0));
    const labels = pairs.map(p => p.label).reverse();
    const values = pairs.map(p => p.value).reverse();
    plot("chart-industry", [{
      type: "bar",
      orientation: "h",
      x: values,
      y: labels,
      marker: { color: "#10b981" },
      hovertemplate: "<b>%{y}</b><br>Median salary: $%{x:,.0f}<extra></extra>",
    }], {
      margin: { t: 10, r: 20, b: 40, l: 110 },
      xaxis: { title: "Median salary (USD)", tickprefix: "$", separatethousands: true },
      yaxis: { automargin: true },
    });
    const el = byId("chart-industry");
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0]) {
        const ind = ev.points[0].y;
        if (ind) { state.industry = ind; syncSelectsFromState(); loadDashboard(); }
      }
    });
  }

  function renderList(id, items) {
    const el = byId(id);
    if (!el) return;
    el.innerHTML = "";
    (items || []).forEach(item => {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = item.title || "";
      const p = document.createElement("p");
      p.textContent = item.text || "";
      li.appendChild(strong);
      li.appendChild(p);
      el.appendChild(li);
    });
    if (!items || items.length === 0) {
      const li = document.createElement("li");
      const p = document.createElement("p");
      p.textContent = "No insights available for the current selection.";
      li.appendChild(p);
      el.appendChild(li);
    }
  }

  function renderDashboard(data) {
    if (!data || data.empty || (data.n === 0)) {
      setResultCount(0, data && data.total ? data.total : 0);
      showEmpty(true);
      return;
    }
    showEmpty(false);
    setResultCount(data.n, data.total);
    if (byId("last-updated") && data.last_updated) byId("last-updated").textContent = data.last_updated;
    renderKpis(data);
    renderTopSkills(data);
    renderDonut(data);
    renderRoleSalary(data);
    renderExpBox(data);
    renderScatter(data);
    renderIndustrySalary(data);
    renderList("insights-list", data.key_insights || []);
    renderList("recs-list", data.recommendations || []);
  }

  async function loadDashboard() {
    try {
      setLoading(true);
      const data = await fetchJson(`/api/dashboard${buildQuery()}`);
      renderDashboard(data);
    } catch (err) {
      console.error(err);
      const rc = byId("result-count");
      if (rc) rc.textContent = "Failed to load dashboard data.";
    } finally {
      setLoading(false);
    }
  }

  async function init() {
    // Only initialize dashboard behavior when dashboard elements exist
    if (!byId("chart-top-skills") || !byId("f-industry")) return;
    try {
      const meta = await fetchJson("/api/meta");
      fillSelect("f-industry", meta.industries || meta.industry || [], "All Industries");
      fillSelect("f-title", meta.titles || meta.title || [], "All Roles");
      fillSelect("f-experience", meta.experiences || meta.experience || [], "All Levels");
      fillSelect("f-skill", meta.skills || [], "All Skills");
      const lu = byId("last-updated");
      if (lu) lu.textContent = meta.last_updated || "?";
      syncSelectsFromState();
    } catch (e) {
      console.error("Failed to load meta", e);
    }

    const bind = (id, key) => {
      const el = byId(id);
      if (!el) return;
      el.addEventListener("change", () => { state[key] = el.value || "All"; loadDashboard(); });
    };
    bind("f-industry", "industry");
    bind("f-title", "title");
    bind("f-experience", "experience");
    bind("f-skill", "skill");

    const reset = byId("reset-filters");
    if (reset) reset.addEventListener("click", () => {
      state.industry = "All"; state.title = "All"; state.experience = "All"; state.skill = "All";
      syncSelectsFromState();
      loadDashboard();
    });

    await loadDashboard();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
