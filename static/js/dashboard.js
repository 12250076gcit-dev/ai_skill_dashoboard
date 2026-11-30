(function () {
  "use strict";

  const initialParams = new URLSearchParams(window.location.search);
  const readMultiValues = (key) => initialParams.getAll(key)
    .reduce((values, raw) => values.concat(raw.split(",")), [])
    .map(value => value.trim())
    .filter(value => value && value !== "All");
  const state = {
    industry: readMultiValues("industry"),
    title: readMultiValues("title"),
    experience: initialParams.get("experience") || "All",
    skill: readMultiValues("skill"),
  };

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
    font: { family: "Inter, Segoe UI, Arial, sans-serif", color: "#334155", size: 12 },
    margin: { t: 20, r: 16, b: 40, l: 50 },
    xaxis: { gridcolor: "#e2e8f0", zerolinecolor: "#cbd5e1", linecolor: "#cbd5e1", tickcolor: "#cbd5e1" },
    yaxis: { gridcolor: "#e2e8f0", zerolinecolor: "#cbd5e1", linecolor: "#cbd5e1", tickcolor: "#cbd5e1" },
    legend: { bgcolor: "rgba(255,255,255,0)", font: { color: "#334155" } },
    hoverlabel: { bgcolor: "#ffffff", bordercolor: "#cbd5e1", font: { color: "#1e293b" } },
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
    Object.entries(state).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach(item => p.append(key, item));
      } else if (value && value !== "All") {
        p.set(key, value);
      }
    });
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

  function updateMultiSelectSummary(key) {
    const config = {
      industry: { id: "industry-summary", empty: "All industries" },
      title: { id: "title-summary", empty: "All roles" },
      skill: { id: "skill-summary", empty: "All skills" },
    }[key];
    const summary = config && byId(config.id);
    if (!summary) return;
    const selected = state[key];
    summary.textContent = selected.length === 0
      ? config.empty
      : selected.length === 1 ? selected[0] : `${selected.length} selected`;
    summary.title = selected.join(", ");
  }

  function fillMultiSelect(containerId, values, key) {
    const container = byId(containerId);
    if (!container) return;
    const availableValues = values || [];
    state[key] = state[key].filter(value => availableValues.includes(value));
    container.innerHTML = "";
    availableValues.forEach(value => {
      const label = document.createElement("label");
      label.className = "filter-option";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = value;
      checkbox.checked = state[key].includes(value);
      checkbox.addEventListener("change", () => {
        state[key] = Array.from(container.querySelectorAll("input:checked")).map(input => input.value);
        updateMultiSelectSummary(key);
        loadDashboard();
      });
      label.appendChild(checkbox);
      label.appendChild(document.createTextNode(value));
      container.appendChild(label);
    });
    updateMultiSelectSummary(key);
  }

  function syncFiltersFromState() {
    const multiSelects = {
      industry: "f-industry-options",
      title: "f-title-options",
      skill: "f-skill-options",
    };
    Object.entries(multiSelects).forEach(([key, containerId]) => {
      const container = byId(containerId);
      if (container) {
        container.querySelectorAll("input[type=checkbox]").forEach(input => {
          input.checked = state[key].includes(input.value);
        });
      }
      updateMultiSelectSummary(key);
    });
    if (byId("f-experience")) byId("f-experience").value = state.experience;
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
    const minCount = values.length ? Math.min(...values) - 2 : 0;
    const maxCount = values.length ? Math.max(...values) + 2 : 1;
    plot("chart-top-skills", [{
      type: "scatter",
      mode: "lines+markers",
      y: values,
      x: labels,
      line: { color: "#6c63ff", width: 2 },
      marker: { color: "#6c63ff", size: 7 },
      hovertemplate: "<b>%{x}</b><br>Postings: %{y}<extra></extra>",
    }], {
      margin: { t: 10, r: 12, b: 62, l: 54 },
      xaxis: { tickangle: -45, tickfont: { size: 8 }, automargin: true },
      yaxis: { title: "Number of Job Listings", range: [minCount, maxCount], automargin: true },
      showlegend: false,
    });
    const el = byId("chart-top-skills");
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0]) {
        const skill = ev.points[0].x;
        if (skill) { state.skill = [skill]; syncFiltersFromState(); loadDashboard(); }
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
      marker: { colors: colors, line: { color: "#ffffff", width: 2 } },
      textinfo: "label+percent",
      textposition: "outside",
      hovertemplate: "<b>%{label}</b><br>Postings: %{value}<br>%{percent}<extra></extra>",
    }], {
      margin: { t: 20, r: 20, b: 20, l: 20 },
      showlegend: false,
      annotations: [{
        text: `<b>${fmtNum(d.total || 0)}</b><br><span style="color:#64748b;font-size:12px">Postings</span>`,
        x: 0.5, y: 0.5, showarrow: false, font: { size: 20, color: "#1e293b" }
      }]
    });
  }

  function renderRoleSalary(data, chartId = "chart-role-salary") {
    const d = data.salary_by_role || { labels: [], values: [] };
    // Order job titles by mean salary for a readable low-to-high line.
    const labels = (d.labels || []).slice().reverse();
    const values = (d.values || []).slice().reverse();
    plot(chartId, [{
      type: "bar",
      x: labels,
      y: values,
      marker: { color: "rgba(139,92,246,0.55)" },
      hovertemplate: "<b>%{x}</b><br>Average salary: $%{y:,.0f}<extra></extra>",
    }], {
      margin: { t: 10, r: 12, b: 72, l: 58 },
      xaxis: { tickangle: -45, tickfont: { size: 8 }, automargin: true },
      yaxis: { title: "Average salary (USD)", tickprefix: "$", separatethousands: true, rangemode: "tozero" },
      showlegend: false,
    });
    const el = byId(chartId);
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0]) {
        const role = ev.points[0].x;
        if (role) { state.title = [role]; syncFiltersFromState(); loadDashboard(); }
      }
    });
  }

  function renderExpBox(data) {
    const box = data.experience_box || {};
    const order = ["Entry", "Mid", "Senior"].filter(l => Object.prototype.hasOwnProperty.call(box, l));
    const groups = order.map(level => {
      const salaries = (box[level] || []).map(Number).filter(Number.isFinite);
      return { level, salaries };
    }).filter(group => group.salaries.length);

    if (!groups.length) {
      plot("chart-exp-box", [], { showlegend: true });
      return;
    }

    const allSalaries = groups.reduce((values, group) => values.concat(group.salaries), []);
    const minSalary = Math.min(...allSalaries);
    const maxSalary = Math.max(...allSalaries);
    const binCount = 24;
    const xMin = minSalary;
    const xMax = maxSalary > minSalary ? maxSalary : minSalary + 1000;
    const binSize = (xMax - xMin) / binCount;
    const salaryGrid = Array.from({ length: binCount }, (_, i) => xMin + binSize * (i + 0.5));
    const colors = { Entry: "#22c55e", Mid: "#3b82f6", Senior: "#f59e0b" };
    // Shared salary bins make the experience-level listing counts directly comparable.
    const traces = groups.map(group => {
      const counts = Array(binCount).fill(0);
      group.salaries.forEach(salary => {
        const index = Math.min(Math.floor((salary - xMin) / binSize), binCount - 1);
        if (index >= 0) counts[index] += 1;
      });
      return {
        type: "scatter",
        mode: "lines+markers",
        name: group.level,
        x: salaryGrid,
        y: counts,
        line: { color: colors[group.level], width: 2 },
        marker: { color: colors[group.level], size: 5 },
        hovertemplate: `<b>${group.level}</b><br>Salary range midpoint: $%{x:,.0f}<br>Listings: %{y}<extra></extra>`,
      };
    });
    plot("chart-exp-box", traces, {
      margin: { t: 10, r: 10, b: 48, l: 60 },
      xaxis: { title: "Salary midpoint (USD)", tickprefix: "$", separatethousands: true },
      yaxis: { title: "Number of listings", rangemode: "tozero" },
      legend: { orientation: "h", y: 1.12 },
      showlegend: true,
    });
  }

  function renderScatter(data, chartId = "chart-scatter") {
    const s = data.skill_scatter || { skills: [], demand: [], median_salary: [], r: null, trend: null };
    const overallMedian = Number(data.kpis && data.kpis.median_salary);
    if (!Number.isFinite(overallMedian)) {
      console.error("Cannot render skill salary differences without the overall median salary.");
      plot(chartId, [], {});
      return;
    }
    const salaryDifferences = (s.median_salary || []).map(value => Number(value) - overallMedian);
    const axisLimit = Math.max(...salaryDifferences.map(value => Math.abs(value)), 1) * 1.15;
    const traces = [{
      type: "scatter",
      mode: "markers",
      x: s.demand || [],
      y: salaryDifferences,
      text: s.skills || [],
      customdata: (s.median_salary || []).map((salary, i) => [salary, salaryDifferences[i]]),
      marker: {
        size: 9,
        color: salaryDifferences.map(value => value >= 0 ? "#22c55e" : "#f97316"),
        opacity: 0.9,
        line: { color: "#e2e8f0", width: 1 },
      },
      hovertemplate: "<b>%{text}</b><br>Demand: %{x} listings<br>Median salary: $%{customdata[0]:,.0f}<br>Difference from overall median: $%{customdata[1]:+,.0f}<extra></extra>",
    }];
    if (s.trend && Array.isArray(s.trend.x) && Array.isArray(s.trend.y)) {
      traces.push({
        type: "scatter",
        mode: "lines",
        x: s.trend.x,
        y: s.trend.y.map(value => Number(value) - overallMedian),
        name: "Trend",
        line: { color: "#fbbf24", width: 2, dash: "dash" },
        hoverinfo: "skip",
      });
    }
    const chip = byId("corr-chip");
    if (chip) chip.textContent = (s.r === null || s.r === undefined) ? "r = --" : `r = ${Number(s.r).toFixed(2)}`;
    plot(chartId, traces, {
      margin: { t: 10, r: 20, b: 45, l: 60 },
      xaxis: { title: "Skill demand (listings)" },
      yaxis: {
        title: "Skill median vs overall median (USD)",
        tickprefix: "$",
        separatethousands: true,
        range: [-axisLimit, axisLimit],
        zeroline: false,
      },
      shapes: [{
        type: "line",
        xref: "paper",
        x0: 0,
        x1: 1,
        y0: 0,
        y1: 0,
        line: { color: "#94a3b8", width: 1, dash: "dot" },
      }],
      showlegend: false,
    });
    const el = byId(chartId);
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0] && ev.points[0].text) {
        state.skill = [ev.points[0].text];
        syncFiltersFromState();
        loadDashboard();
      }
    });
  }

  function renderIndustrySalary(data, chartId = "chart-industry") {
    const d = data.salary_by_industry || { labels: [], values: [] };
    const pairs = (d.labels || []).map((l, i) => ({ label: l, value: d.values[i] }))
      .sort((a, b) => (a.value || 0) - (b.value || 0));
    const labels = pairs.map(p => p.label);
    const values = pairs.map(p => p.value);
    const overallAverage = Number(data.kpis && data.kpis.avg_salary);
    const differences = pairs.map(p => {
      if (!Number.isFinite(overallAverage) || overallAverage === 0 || !Number.isFinite(Number(p.value))) {
        return "N/A vs avg";
      }
      const percent = (Number(p.value) / overallAverage - 1) * 100;
      return `${percent > 0 ? "+" : ""}${percent.toFixed(1)}% vs avg`;
    });
    plot(chartId, [{
      type: "bar",
      x: labels,
      y: values,
      text: differences,
      textposition: "outside",
      cliponaxis: false,
      marker: {
        color: labels.map((_, i) => i === labels.length - 1 ? "#10b981" : "rgba(16,185,129,0.45)"),
      },
      hovertemplate: "<b>%{x}</b><br>Average salary: $%{y:,.0f}<br>%{text}<extra></extra>",
    }], {
      margin: { t: 28, r: 12, b: 54, l: 58 },
      xaxis: { tickangle: -35, tickfont: { size: 8 }, automargin: true },
      yaxis: { title: "Average salary (USD)", tickprefix: "$", separatethousands: true, rangemode: "tozero" },
      showlegend: false,
    });
    const el = byId(chartId);
    if (el) el.on('plotly_click', (ev) => {
      if (ev && ev.points && ev.points[0]) {
        const ind = ev.points[0].x;
        if (ind) { state.industry = [ind]; syncFiltersFromState(); loadDashboard(); }
      }
    });
  }

  function renderTopPayingSkills(data) {
    const d = data.top_paying_skills || { labels: [], values: [], counts: [] };
    const skills = (d.labels || []).map((label, index) => ({
      label,
      salary: Number(d.values[index]),
      count: Number(d.counts[index]),
    })).sort((a, b) => b.salary - a.salary);
    const maxSalary = Math.max(0, ...skills.map(skill => skill.salary));
    plot("chart-skill-pay", [{
      type: "bar",
      orientation: "h",
      y: skills.map(skill => skill.label),
      x: skills.map(skill => skill.salary),
      text: skills.map(skill => `$${(skill.salary / 1000).toFixed(1)}k`),
      textposition: "outside",
      textfont: { size: 9 },
      cliponaxis: false,
      customdata: skills.map(skill => skill.count),
      marker: { color: skills.map((_, index) => index === 0 ? "#7c3aed" : "rgba(124,58,237,0.55)") },
      hovertemplate: "<b>%{y}</b><br>Mean salary midpoint: $%{x:,.0f}<br>Listings with skill: %{customdata}<extra></extra>",
    }], {
      margin: { t: 10, r: 42, b: 42, l: 150 },
      xaxis: {
        title: "Mean salary midpoint (USD)",
        tickprefix: "$",
        separatethousands: true,
        range: maxSalary > 0 ? [0, maxSalary * 1.18] : undefined,
        rangemode: "tozero",
      },
      yaxis: { autorange: "reversed", automargin: true },
      showlegend: false,
    });
  }

  function renderSkillsByIndustry(data, chartId = "chart-skills-industry") {
    const d = data.skills_by_industry || { labels: [], series: [] };
    const compactLayout = chartId === "chart-role-skills-industry";
    const traces = (d.series || []).map(series => ({
      type: "bar",
      name: series.name,
      x: d.labels || [],
      y: series.values || [],
      hovertemplate: "<b>%{x}</b><br>%{y} listings in %{fullData.name}<extra></extra>",
    }));
    plot(chartId, traces, {
      barmode: "group",
      margin: compactLayout
        ? { t: 10, r: 122, b: 54, l: 52 }
        : { t: 12, r: 12, b: 72, l: 54 },
      xaxis: { tickangle: compactLayout ? -30 : -35, automargin: true, tickfont: { size: compactLayout ? 9 : 12 } },
      yaxis: { title: "Number of listings", rangemode: "tozero" },
      legend: compactLayout
        ? { orientation: "v", x: 1.02, xanchor: "left", y: 0.5, yanchor: "middle", font: { size: 9 } }
        : { orientation: "h", y: -0.28 },
      showlegend: true,
    });
    const el = byId(chartId);
    if (el) el.on("plotly_click", ev => {
      const industry = ev && ev.points && ev.points[0] && ev.points[0].data.name;
      if (industry) {
        state.industry = [industry];
        syncFiltersFromState();
        loadDashboard();
      }
    });
  }

  function renderSalaryDistribution(data) {
    const d = data.salary_distribution || { centers: [], counts: [] };
    const mean = data.salary_summary && Number(data.salary_summary.mean);
    plot("chart-hist", [{
      type: "bar",
      x: d.centers || [],
      y: d.counts || [],
      marker: { color: "rgba(59,130,246,0.68)" },
      hovertemplate: "Salary midpoint: $%{x:,.0f}<br>Listings: %{y}<extra></extra>",
    }], {
      margin: { t: 10, r: 12, b: 48, l: 55 },
      xaxis: { title: "Salary midpoint (USD)", tickprefix: "$", separatethousands: true },
      yaxis: { title: "Number of listings", rangemode: "tozero" },
      shapes: Number.isFinite(mean) ? [{
        type: "line",
        xref: "x",
        yref: "paper",
        x0: mean,
        x1: mean,
        y0: 0,
        y1: 1,
        line: { color: "#ef4444", dash: "dash", width: 2 },
      }] : [],
      showlegend: false,
    });
  }

  function renderSalaryBox(data) {
    const box = data.experience_box || {};
    const colors = { Entry: "#22c55e", Mid: "#3b82f6", Senior: "#f59e0b" };
    const traces = Object.keys(box).map(level => ({
      type: "box",
      name: level,
      y: (box[level] || []).map(Number),
      boxpoints: false,
      boxmean: true,
      marker: { color: colors[level] || "#64748b" },
      line: { color: colors[level] || "#64748b", width: 1.5 },
      hovertemplate: `<b>${level}</b><br>Salary midpoint: $%{y:,.0f}<extra></extra>`,
    }));
    plot("chart-box", traces, {
      margin: { t: 10, r: 12, b: 48, l: 60 },
      yaxis: { title: "Salary midpoint (USD)", tickprefix: "$", separatethousands: true, rangemode: "tozero" },
      showlegend: false,
    });
  }

  function renderJobsByIndustry(data) {
    const d = data.jobs_by_industry || { labels: [], values: [] };
    const labels = d.labels || [];
    plot("chart-jobs-industry", [{
      type: "bar",
      orientation: "h",
      y: labels,
      x: d.values || [],
      marker: { color: labels.map((_, i) => i === 0 ? "#3b82f6" : "rgba(59,130,246,0.55)") },
      hovertemplate: "<b>%{y}</b><br>Job postings: %{x}<extra></extra>",
    }], {
      margin: { t: 10, r: 12, b: 42, l: 145 },
      xaxis: { title: "Number of job postings", rangemode: "tozero" },
      yaxis: { autorange: "reversed", automargin: true },
      showlegend: false,
    });
    const el = byId("chart-jobs-industry");
    if (el) el.on("plotly_click", ev => {
      const industry = ev && ev.points && ev.points[0] && ev.points[0].y;
      if (industry) {
        state.industry = [industry];
        syncFiltersFromState();
        loadDashboard();
      }
    });
  }

  function renderHighestPayingRoles(data) {
    const d = data.salary_by_role || { labels: [], values: [] };
    const roles = (d.labels || []).map((label, index) => ({
      label,
      salary: Number(d.values[index]),
    })).sort((a, b) => b.salary - a.salary);
    plot("chart-highest-paying-roles", [{
      type: "bar",
      orientation: "h",
      y: roles.map(role => role.label),
      x: roles.map(role => role.salary),
      marker: { color: roles.map((_, index) => index === 0 ? "#22c55e" : "rgba(34,197,94,0.55)") },
      hovertemplate: "<b>%{y}</b><br>Average salary midpoint: $%{x:,.0f}<extra></extra>",
    }], {
      margin: { t: 10, r: 12, b: 42, l: 160 },
      xaxis: { title: "Average salary midpoint (USD)", tickprefix: "$", separatethousands: true, rangemode: "tozero" },
      yaxis: { autorange: "reversed", automargin: true },
      showlegend: false,
    });
    const el = byId("chart-highest-paying-roles");
    if (el) el.on("plotly_click", ev => {
      const role = ev && ev.points && ev.points[0] && ev.points[0].y;
      if (role) {
        state.title = [role];
        syncFiltersFromState();
        loadDashboard();
      }
    });
  }

  function renderSeniorityDistribution(data) {
    const d = data.experience_summary || { labels: [], counts: [] };
    const labels = d.labels || [];
    const values = d.counts || [];
    const colors = { Entry: "#315cde", Mid: "#829eea", Senior: "#d7def6" };
    plot("chart-seniority-distribution", [{
      type: "pie",
      labels,
      values,
      hole: 0.52,
      sort: false,
      textinfo: "value",
      textposition: "inside",
      insidetextfont: { color: "#172554", size: 12 },
      marker: {
        colors: labels.map(level => colors[level] || "#94a3b8"),
        line: { color: "#ffffff", width: 2 },
      },
      hovertemplate: "<b>%{label}</b><br>Listings: %{value} (%{percent})<extra></extra>",
    }], {
      margin: { t: 8, r: 8, b: 48, l: 8 },
      legend: {
        orientation: "h",
        x: 0.5,
        xanchor: "center",
        y: -0.12,
        font: { size: 10 },
      },
      showlegend: true,
    });
  }

  function renderDetailPage(page, data) {
    if (page === "skills") {
      renderTopSkills(data);
      renderSkillsByIndustry(data);
    } else if (page === "salary") {
      renderSalaryDistribution(data);
      renderSalaryBox(data);
      renderRoleSalary(data, "chart-title");
      renderIndustrySalary(data, "chart-industry");
      renderTopPayingSkills(data);
    } else if (page === "relationships") {
      renderJobsByIndustry(data);
      renderSeniorityDistribution(data);
      renderHighestPayingRoles(data);
      renderSkillsByIndustry(data, "chart-role-skills-industry");
    }
  }

  // Hide filtered category charts and reflow the remaining dashboard panels.
  function updateChartVisibility() {
    const grid = qs(".dashboard-grid");
    const roleCard = byId("chart-role-salary-card");
    const industryCard = byId("chart-industry-card");
    if (!grid || !roleCard || !industryCard) return;

    roleCard.hidden = state.title.length === 1;
    industryCard.hidden = state.industry.length === 1;

    const visibleCards = Array.from(grid.children).filter(card => !card.hidden);
    grid.classList.toggle("dashboard-grid--four", visibleCards.length === 4);
    grid.classList.toggle("dashboard-grid--five", visibleCards.length === 5);
    visibleCards.forEach((card, index) => {
      card.classList.remove("dashboard-card-half", "dashboard-card-wide");
      if (visibleCards.length === 5) {
        card.classList.add(index < 3 ? "dashboard-card-half" : "dashboard-card-wide");
      }
    });
  }

  function renderDashboard(data) {
    updateChartVisibility();
    if (!data || data.empty || (data.n === 0)) {
      setResultCount(0, data && data.total ? data.total : 0);
      showEmpty(true);
      return;
    }
    showEmpty(false);
    setResultCount(data.n, data.total);
    const page = document.body.dataset.page || "dashboard";
    if (page !== "dashboard") {
      renderDetailPage(page, data);
      return;
    }
    renderKpis(data);
    renderTopSkills(data);
    renderDonut(data);
    renderRoleSalary(data);
    renderExpBox(data);
    renderScatter(data);
    renderIndustrySalary(data);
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
    if (!byId("f-industry-options")) return;
    qsa(".filter-dropdown").forEach(dropdown => {
      dropdown.addEventListener("toggle", () => {
        const field = dropdown.closest(".filter-field");
        if (field) field.classList.toggle("filter-field-open", dropdown.open);
        if (dropdown.open) {
          qsa(".filter-dropdown").forEach(other => {
            if (other !== dropdown) {
              other.open = false;
              const otherField = other.closest(".filter-field");
              if (otherField) otherField.classList.remove("filter-field-open");
            }
          });
        }
      });
    });
    document.addEventListener("click", event => {
      if (!event.target.closest(".filter-dropdown")) {
        qsa(".filter-dropdown[open]").forEach(dropdown => { dropdown.open = false; });
      }
    });

    try {
      const meta = await fetchJson("/api/meta");
      fillMultiSelect("f-industry-options", meta.industries || meta.industry || [], "industry");
      fillMultiSelect("f-title-options", meta.titles || meta.title || [], "title");
      fillSelect("f-experience", meta.experiences || meta.experience || [], "All Levels");
      fillMultiSelect("f-skill-options", meta.skills || [], "skill");
      syncFiltersFromState();
    } catch (e) {
      console.error("Failed to load meta", e);
    }

    const experience = byId("f-experience");
    if (experience) {
      experience.addEventListener("change", () => {
        state.experience = experience.value || "All";
        loadDashboard();
      });
    }

    const reset = byId("reset-filters");
    if (reset) reset.addEventListener("click", () => {
      state.industry = [];
      state.title = [];
      state.experience = "All";
      state.skill = [];
      syncFiltersFromState();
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
