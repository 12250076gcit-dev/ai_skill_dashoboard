"""
AI Job Market Analytics Dashboard - Flask backend
===========================================

Loads the cleaned AI jobs dataset, serves the dashboard UI, and exposes JSON
endpoints for filters and charts. Metrics (medians, donut, Pearson r/trend,
insights) are computed from data. "vs previous" deltas are returned only when a
valid baseline can be derived from posted_date; otherwise they are null.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent
CANDIDATES = [
    BASE_DIR / "cleaned_ai_jobs.xls",
    BASE_DIR / "cleaned_ai_jobs.xlsx",
    BASE_DIR / "cleaned_ai_jobs.csv",
    BASE_DIR / "ai_job_market.csv",
]

EXP_ORDER = ["Entry", "Mid", "Senior"]

# Donut bucketing (computed per posting, priority order):
# Python > SQL > Machine Learning > Other
ML_SKILLS = {
    "tensorflow", "pytorch", "keras", "scikit-learn", "sklearn", "mlflow",
    "hugging face", "reinforcement learning", "machine learning",
    "deep learning", "numpy", "pandas", "opencv", "xgboost", "lightgbm",
    "langchain", "fastapi", "computer vision", "nlp",
}

INDUSTRY_LABELS = {"Tech": "Technology"}

app = Flask(__name__)


# ----------------------------------------------------------------------------
# Data loading / cleaning
# ----------------------------------------------------------------------------
def split_list(text: Any) -> list[str]:
    if not isinstance(text, str):
        if pd.isna(text):
            return []
        text = str(text)
    items = [p.strip() for p in text.split(",") if p.strip()]
    return list(dict.fromkeys(items))


def read_dataset() -> tuple[pd.DataFrame, str]:
    errors = []
    for path in CANDIDATES:
        if not path.exists():
            continue
        # cleaned_ai_jobs.xls in this project may be CSV-formatted; try CSV first.
        try:
            df = pd.read_csv(path)
            return df, path.name
        except Exception as e:
            errors.append(f"{path.name} csv: {e}")
        try:
            df = pd.read_excel(path)
            return df, path.name
        except Exception as e:
            errors.append(f"{path.name} excel: {e}")
    raise RuntimeError("Could not load dataset. Tried: " + " | ".join(errors))


def load_data() -> tuple[pd.DataFrame, dict[str, Any]]:
    raw, source_name = read_dataset()
    raw.columns = [str(c).strip() for c in raw.columns]

    df = raw.copy()
    for col in ["industry", "job_title", "skills_required", "experience_level",
                "employment_type", "company_size", "tools_preferred", "salary_range_usd"]:
        if col in df.columns:
            df[col] = df[col].astype(str).str.strip()

    # Salary: prefer existing numeric min/max/mid, else parse salary_range_usd
    for col in ["salary_min", "salary_max", "salary_mid"]:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
    if "salary_min" not in df.columns or df["salary_min"].isna().all() or "salary_max" not in df.columns or df["salary_max"].isna().all():
        if "salary_range_usd" in df.columns:
            parts = (df["salary_range_usd"].astype(str).str.replace(",", "", regex=False)
                     .str.extract(r"(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)"))
            if "salary_min" not in df.columns:
                df["salary_min"] = pd.to_numeric(parts[0], errors="coerce")
            else:
                df["salary_min"] = df["salary_min"].fillna(pd.to_numeric(parts[0], errors="coerce"))
            if "salary_max" not in df.columns:
                df["salary_max"] = pd.to_numeric(parts[1], errors="coerce")
            else:
                df["salary_max"] = df["salary_max"].fillna(pd.to_numeric(parts[1], errors="coerce"))
    if "salary_mid" not in df.columns or df["salary_mid"].isna().all():
        df["salary_mid"] = (pd.to_numeric(df.get("salary_min"), errors="coerce")
                            + pd.to_numeric(df.get("salary_max"), errors="coerce")) / 2
    else:
        missing_mid = df["salary_mid"].isna()
        if missing_mid.any() and "salary_min" in df.columns and "salary_max" in df.columns:
            df.loc[missing_mid, "salary_mid"] = (
                pd.to_numeric(df.loc[missing_mid, "salary_min"], errors="coerce")
                + pd.to_numeric(df.loc[missing_mid, "salary_max"], errors="coerce")) / 2

    if "posted_date" in df.columns:
        df["posted_date"] = pd.to_datetime(df["posted_date"], errors="coerce")

    df["skills_list"] = df.get("skills_required", "").apply(split_list)
    df["tools_list"] = df["tools_preferred"].apply(split_list) if "tools_preferred" in df.columns else [[] for _ in range(len(df))]

    core = [c for c in ["industry", "job_title", "experience_level", "salary_mid"] if c in df.columns]
    df = df.dropna(subset=core).copy()
    if "salary_mid" in df.columns:
        df = df[df["salary_mid"].notna()].copy()

    last_updated = None
    if "posted_date" in df.columns and df["posted_date"].notna().any():
        last_updated = str(int(df["posted_date"].max().year))

    meta = {
        "source": source_name,
        "last_updated": last_updated,
        "has_posted_date": bool("posted_date" in df.columns and df["posted_date"].notna().any()),
    }
    print(f"[data] Loaded {len(df):,} rows from {source_name}")
    return df.reset_index(drop=True), meta


DF, DATA_META = load_data()
TOTAL_ROWS = len(DF)


# ----------------------------------------------------------------------------
# Filtering / helpers
# ----------------------------------------------------------------------------
def safe_num(value: Any, digits: int = 1) -> float | int | None:
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except Exception:
        pass
    try:
        f = float(value)
    except Exception:
        return None
    if np.isnan(f) or np.isinf(f):
        return None
    if digits <= 0:
        return int(round(f))
    return round(f, digits)


def display_industry(name: str) -> str:
    return INDUSTRY_LABELS.get(name, name)


def apply_filters(args) -> pd.DataFrame:
    f = DF
    # Accept both repeated parameters and comma-separated values for multiselect filters.
    def selected_values(param: str) -> list[str]:
        return [
            value.strip()
            for raw in args.getlist(param)
            for value in raw.split(",")
            if value.strip() and value.strip() != "All"
        ]

    # Values within a category are ORed; separate categories are combined with AND.
    for param, col in (("industry", "industry"), ("title", "job_title"), ("job_role", "job_title")):
        values = selected_values(param)
        if values and col in f.columns:
            if col == "industry":
                reverse_labels = {label: name for name, label in INDUSTRY_LABELS.items()}
                values = [reverse_labels.get(value, value) for value in values]
            f = f[f[col].isin(values)]

    experience = args.get("experience")
    if experience and experience != "All" and "experience_level" in f.columns:
        f = f[f["experience_level"] == experience]

    skills = selected_values("skill")
    if skills:
        f = f[f["skills_list"].apply(lambda listing_skills: any(skill in listing_skills for skill in skills))]
    return f


def explode_skills(f: pd.DataFrame) -> pd.DataFrame:
    cols = [c for c in ["job_id", "job_title", "industry", "experience_level", "salary_mid"] if c in f.columns]
    cols.append("skills_list")
    long = f[cols].explode("skills_list").dropna(subset=["skills_list"])
    long = long[long["skills_list"].astype(str).str.strip() != ""]
    return long.rename(columns={"skills_list": "skill"})


def skill_demand_table(f: pd.DataFrame) -> pd.DataFrame:
    if f.empty:
        return pd.DataFrame(columns=["skill", "count", "median_salary", "avg_salary"])
    long = explode_skills(f)
    if long.empty:
        return pd.DataFrame(columns=["skill", "count", "median_salary", "avg_salary"])
    t = (long.groupby("skill")
         .agg(count=("skill", "size"),
              median_salary=("salary_mid", "median"),
              avg_salary=("salary_mid", "mean"))
         .reset_index()
         .sort_values(["count", "skill"], ascending=[False, True])
         .reset_index(drop=True))
    return t


def bucket_for_posting(skills: list[str]) -> str:
    low = {s.strip().lower() for s in skills}
    if "python" in low:
        return "Python"
    if "sql" in low:
        return "SQL"
    if any(s in ML_SKILLS for s in low):
        return "Machine Learning"
    return "Other"


def donut_data(f: pd.DataFrame) -> dict[str, Any]:
    labels = ["Python", "SQL", "Machine Learning", "Other"]
    if f.empty:
        return {"labels": labels, "values": [0, 0, 0, 0], "total": 0}
    buckets = f["skills_list"].apply(bucket_for_posting).value_counts()
    values = [int(buckets.get(l, 0)) for l in labels]
    return {"labels": labels, "values": values, "total": int(sum(values))}


def corr_and_trend(x_vals: list[float], y_vals: list[float]) -> tuple[float | None, dict[str, Any] | None]:
    if len(x_vals) < 2 or len(y_vals) < 2:
        return None, None
    x = np.array(x_vals, dtype=float)
    y = np.array(y_vals, dtype=float)
    if np.std(x) == 0 or np.std(y) == 0:
        return None, None
    r = float(np.corrcoef(x, y)[0, 1])
    slope, intercept = np.polyfit(x, y, 1)
    xs = [float(x.min()), float(x.max())]
    ys = [float(slope * xs[0] + intercept), float(slope * xs[1] + intercept)]
    return r, {"x": xs, "y": ys}


def compute_deltas(f: pd.DataFrame) -> dict[str, float | None]:
    # No hardcoded deltas: only compute if a posted_date baseline exists.
    nulls = {"postings": None, "avg_salary": None, "median_salary": None}
    if "posted_date" not in f.columns or f["posted_date"].isna().all():
        return nulls
    dated = f.dropna(subset=["posted_date"])
    if dated.empty:
        return nulls
    mid_date = dated["posted_date"].median()
    current = dated[dated["posted_date"] >= mid_date]
    prior = dated[dated["posted_date"] < mid_date]
    if prior.empty or current.empty:
        return nulls

    def pct(cur: float, prev: float) -> float | None:
        if prev == 0 or pd.isna(prev) or pd.isna(cur):
            return None
        return round(((cur - prev) / prev) * 100, 1)

    return {
        "postings": pct(float(len(current)), float(len(prior))),
        "avg_salary": pct(float(current["salary_mid"].mean()), float(prior["salary_mid"].mean())),
        "median_salary": pct(float(current["salary_mid"].median()), float(prior["salary_mid"].median())),
    }


def build_insights(f: pd.DataFrame, top_table: pd.DataFrame, r: float | None) -> list[dict[str, str]]:
    insights: list[dict[str, str]] = []
    if f.empty:
        return insights
    n = len(f)
    if not top_table.empty:
        top = top_table.iloc[0]
        insights.append({
            "title": "Most demanded AI skill",
            "text": f"{top['skill']} appears in {int(top['count']):,} postings ({(top['count']/n*100):.1f}% of the selection).",
        })
    by_role = (f.groupby("job_title")["salary_mid"].median().sort_values(ascending=False))
    if len(by_role) >= 1:
        insights.append({
            "title": "Top-paying role (median)",
            "text": f"{by_role.index[0]} has the highest median salary at ${by_role.iloc[0]:,.0f}.",
        })
    by_ind = (f.groupby("industry")["salary_mid"].median().sort_values(ascending=False))
    if len(by_ind) >= 1:
        insights.append({
            "title": "Highest median salary by industry",
            "text": f"{display_industry(by_ind.index[0])} leads with a median salary of ${by_ind.iloc[0]:,.0f}.",
        })
    if r is not None:
        strength = "weak" if abs(r) < 0.3 else "moderate" if abs(r) < 0.6 else "strong"
        direction = "positive" if r >= 0 else "negative"
        insights.append({
            "title": "Skill demand vs salary",
            "text": f"Across skills, demand and median salary show a {strength} {direction} correlation (r = {r:.2f}).",
        })
    return insights[:5]


def build_recommendations(f: pd.DataFrame, top_table: pd.DataFrame, r: float | None) -> list[dict[str, str]]:
    recs: list[dict[str, str]] = []
    if f.empty:
        return recs
    if not top_table.empty:
        recs.append({
            "title": "Build core skill depth",
            "text": f"Prioritize high-demand skills such as {', '.join(top_table.head(3)['skill'].tolist())}, which appear most frequently in postings.",
        })
    if r is not None and abs(r) < 0.3:
        recs.append({
            "title": "Balance demand and pay",
            "text": "Skill demand and median pay are weakly linked in this data; pair common skills with specialization aligned to higher-paying roles.",
        })
    by_exp = f.groupby("experience_level")["salary_mid"].median()
    if set(["Entry", "Senior"]).issubset(by_exp.index) and by_exp["Senior"] > by_exp["Entry"]:
        diff = by_exp["Senior"] - by_exp["Entry"]
        recs.append({
            "title": "Plan for progression",
            "text": f"Median salary rises from Entry (${by_exp['Entry']:,.0f}) to Senior (${by_exp['Senior']:,.0f}), a ${diff:,.0f} difference.",
        })
    by_role = f.groupby("job_title")["salary_mid"].median().sort_values(ascending=False)
    if not by_role.empty:
        recs.append({
            "title": "Target higher-median roles",
            "text": f"Roles like {by_role.index[0]} show stronger median compensation in the current selection.",
        })
    return recs[:4]


# ----------------------------------------------------------------------------
# Routes
# ----------------------------------------------------------------------------
@app.route("/")
def overview_page():
    return render_template("index.html", page="dashboard", title="Dashboard")


@app.route("/skills")
def skills_page():
    return render_template("skills.html", page="skills", title="AI Skills Demand Analysis")


@app.route("/salary")
def salary_page():
    return render_template("salary.html", page="salary", title="Salary Analysis")


@app.route("/relationships")
def relationships_page():
    return render_template("relationships.html", page="relationships", title="Skills and Salary Relationships")


@app.route("/api/meta")
def api_meta():
    skills = sorted({s for lst in DF["skills_list"] for s in lst}) if "skills_list" in DF.columns else []
    industries = sorted([display_industry(x) for x in DF["industry"].dropna().unique().tolist()]) if "industry" in DF.columns else []
    titles = sorted(DF["job_title"].dropna().unique().tolist()) if "job_title" in DF.columns else []
    exp = [e for e in EXP_ORDER if e in set(DF.get("experience_level", pd.Series(dtype=str)))]
    return jsonify({
        "industries": industries,
        "titles": titles,
        "experiences": exp,
        "skills": skills,
        "total": TOTAL_ROWS,
        "last_updated": DATA_META.get("last_updated"),
        "source": DATA_META.get("source"),
        # compatibility keys
        "industry": industries,
        "title": titles,
        "experience": exp,
        "employment": sorted(DF["employment_type"].dropna().unique().tolist()) if "employment_type" in DF.columns else [],
        "size": sorted(DF["company_size"].dropna().unique().tolist()) if "company_size" in DF.columns else [],
        "min_date": DF["posted_date"].min().strftime("%Y-%m-%d") if "posted_date" in DF.columns and DF["posted_date"].notna().any() else None,
        "max_date": DF["posted_date"].max().strftime("%Y-%m-%d") if "posted_date" in DF.columns and DF["posted_date"].notna().any() else None,
    })


@app.route("/api/dashboard")
def api_dashboard():
    f = apply_filters(request.args)
    n = len(f)
    if n == 0:
        return jsonify({"n": 0, "total": TOTAL_ROWS, "empty": True})

    top = skill_demand_table(f)
    top10 = top.head(10)

    avg_salary = safe_num(f["salary_mid"].mean(), 0)
    median_salary = safe_num(f["salary_mid"].median(), 0)
    top_skill = top.iloc[0]["skill"] if not top.empty else None

    # Average salary midpoint by job title.
    role = (f.groupby("job_title")["salary_mid"].mean().sort_values(ascending=False).reset_index())
    role_chart = {
        "labels": role["job_title"].tolist(),
        "values": [safe_num(v, 0) for v in role["salary_mid"]],
    }

    # Salary by experience (box values)
    exp_box = {}
    for lvl in [e for e in EXP_ORDER if e in set(f["experience_level"])]:
        vals = f.loc[f["experience_level"] == lvl, "salary_mid"].dropna().tolist()
        exp_box[lvl] = [safe_num(v, 0) for v in vals]

    # Demand vs salary per skill (median salary), with r and trend
    scatter_skills = top["skill"].tolist()
    scatter_x = [int(v) for v in top["count"].tolist()]
    scatter_y = [safe_num(v, 0) for v in top["median_salary"].tolist()]
    r, trend = corr_and_trend(scatter_x, [float(v) if v is not None else np.nan for v in scatter_y])
    # remove any nan pairs for correlation safety already handled, but ensure response clean
    if r is not None and (np.isnan(r)):
        r = None
        trend = None

    # Average salary midpoint by industry.
    ind = (f.groupby("industry")["salary_mid"].mean().sort_values(ascending=False).reset_index())
    ind_chart = {
        "labels": [display_industry(x) for x in ind["industry"].tolist()],
        "values": [safe_num(v, 0) for v in ind["salary_mid"]],
    }
    jobs_by_industry = f.groupby("industry").size().sort_values(ascending=False)
    jobs_industry_chart = {
        "labels": [display_industry(x) for x in jobs_by_industry.index.tolist()],
        "values": [int(value) for value in jobs_by_industry.tolist()],
    }

    skill_long = explode_skills(f)
    top_industry_skills = top.head(5)["skill"].tolist()
    industry_series = []
    for industry in sorted(f["industry"].dropna().unique(), key=display_industry):
        counts = skill_long.loc[skill_long["industry"] == industry, "skill"].value_counts()
        industry_series.append({
            "name": display_industry(industry),
            "values": [int(counts.get(skill, 0)) for skill in top_industry_skills],
        })

    skill_names = sorted(skill_long["skill"].dropna().unique().tolist())
    title_names = sorted(f["job_title"].dropna().unique().tolist())
    skill_title_counts = (
        skill_long.groupby(["job_title", "skill"]).size()
        if not skill_long.empty else pd.Series(dtype=int)
    )
    title_totals = f["job_title"].value_counts()
    skill_title_values = []
    skill_title_count_values = []
    for title_name in title_names:
        counts = [int(skill_title_counts.get((title_name, skill), 0)) for skill in skill_names]
        total = int(title_totals.get(title_name, 0))
        skill_title_count_values.append(counts)
        skill_title_values.append([
            safe_num(count / total * 100, 1) if total else None
            for count in counts
        ])

    tools_long = f[["tools_list"]].explode("tools_list")["tools_list"].dropna()
    tools_long = tools_long[tools_long.astype(str).str.strip() != ""]
    tool_counts = tools_long.value_counts()

    salary_values = f["salary_mid"].dropna().to_numpy(dtype=float)
    histogram_counts, histogram_edges = np.histogram(
        salary_values,
        bins=min(20, max(1, len(salary_values))),
    )
    experience_names = [level for level in EXP_ORDER if level in set(f["experience_level"])]
    experience_summary = {"labels": [], "means": [], "medians": [], "counts": []}
    for level in experience_names:
        values = f.loc[f["experience_level"] == level, "salary_mid"].dropna()
        experience_summary["labels"].append(level)
        experience_summary["means"].append(safe_num(values.mean(), 0))
        experience_summary["medians"].append(safe_num(values.median(), 0))
        experience_summary["counts"].append(int(len(values)))

    skill_experience_stats = {}
    if not skill_long.empty:
        for (skill_name, level), group in skill_long.groupby(["skill", "experience_level"]):
            skill_experience_stats[(skill_name, level)] = {
                "count": int(len(group)),
                "mean": safe_num(group["salary_mid"].mean(), 0),
            }
    skill_experience_values = []
    skill_experience_counts = []
    for skill_name in skill_names:
        value_row = []
        count_row = []
        for level in experience_names:
            stats = skill_experience_stats.get((skill_name, level), {"count": 0, "mean": None})
            count_row.append(stats["count"])
            value_row.append(stats["mean"] if stats["count"] >= 5 else None)
        skill_experience_values.append(value_row)
        skill_experience_counts.append(count_row)

    top_paying = (
        top.sort_values(["avg_salary", "skill"], ascending=[False, True]).head(10)
        if not top.empty else top
    )
    salary_summary = {
        "mean": safe_num(salary_values.mean(), 0),
        "median": safe_num(np.median(salary_values), 0),
        "min": safe_num(salary_values.min(), 0),
        "max": safe_num(salary_values.max(), 0),
    }

    deltas = compute_deltas(f)

    payload = {
        "n": n,
        "total": TOTAL_ROWS,
        "empty": False,
        "kpis": {
            "total_jobs": n,
            "avg_salary": avg_salary,
            "median_salary": median_salary,
            "top_skill": top_skill,
        },
        "deltas": deltas,
        "top_skills": {
            "labels": top10["skill"].tolist(),
            "values": [int(v) for v in top10["count"].tolist()],
        },
        "donut": donut_data(f),
        "salary_by_role": role_chart,
        "experience_box": exp_box,
        "skill_scatter": {
            "skills": scatter_skills,
            "demand": scatter_x,
            "median_salary": scatter_y,
            "r": safe_num(r, 3) if r is not None else None,
            "trend": trend,
        },
        "salary_by_industry": ind_chart,
        "jobs_by_industry": jobs_industry_chart,
        "skills_by_industry": {
            "labels": top_industry_skills,
            "series": industry_series,
        },
        "skills_by_title": {
            "skills": skill_names,
            "titles": title_names,
            "values": skill_title_values,
            "counts": skill_title_count_values,
        },
        "preferred_tools": {
            "labels": tool_counts.index.tolist(),
            "values": [int(value) for value in tool_counts.values.tolist()],
        },
        "salary_distribution": {
            "centers": [safe_num((histogram_edges[i] + histogram_edges[i + 1]) / 2, 0)
                        for i in range(len(histogram_counts))],
            "counts": [int(value) for value in histogram_counts.tolist()],
        },
        "salary_summary": salary_summary,
        "experience_summary": experience_summary,
        "top_paying_skills": {
            "labels": top_paying["skill"].tolist(),
            "values": [safe_num(value, 0) for value in top_paying["avg_salary"].tolist()],
            "counts": [int(value) for value in top_paying["count"].tolist()],
        },
        "skill_experience": {
            "skills": skill_names,
            "experiences": experience_names,
            "values": skill_experience_values,
            "counts": skill_experience_counts,
        },
        "key_insights": build_insights(f, top, safe_num(r, 3) if r is not None else None),
        "recommendations": build_recommendations(f, top, safe_num(r, 3) if r is not None else None),
        "last_updated": DATA_META.get("last_updated"),
    }
    return jsonify(payload)


# Lightweight compatibility endpoint (kept minimal)
@app.route("/api/overview")
def api_overview():
    resp = api_dashboard()
    data = resp.get_json()
    if data.get("empty"):
        return jsonify({"n": 0, "total": TOTAL_ROWS, "empty": True})
    return jsonify({
        "n": data["n"],
        "total": TOTAL_ROWS,
        "kpis": {
            "listings": data["kpis"]["total_jobs"],
            "avg_salary": data["kpis"]["avg_salary"],
            "median_salary": data["kpis"]["median_salary"],
            "industries": DF["industry"].nunique() if "industry" in DF.columns else 0,
            "titles": DF["job_title"].nunique() if "job_title" in DF.columns else 0,
        },
        "top_skills": data["top_skills"],
        "experience_mix": {"labels": list(data["experience_box"].keys()),
                           "values": [len(v) for v in data["experience_box"].values()]},
        "industry_counts": data["salary_by_industry"],
        "salary_by_experience": {"labels": list(data["experience_box"].keys()),
                                 "values": [safe_num(np.median(v), 0) if v else None for v in data["experience_box"].values()],
                                 "counts": [len(v) for v in data["experience_box"].values()]},
        "insights": data["key_insights"],
    })


if __name__ == "__main__":
    app.run(debug=True, port=5000)
