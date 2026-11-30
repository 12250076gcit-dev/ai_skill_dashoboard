# AI Job Market Analysis Dashboard (Flask + Pandas + Plotly.js)

## Run it in VS Code
1. Open the `ai_job_dashboard` folder (File > Open Folder). Keep `ai_job_market.csv` next to `app.py`.
2. Open a terminal (Terminal > New Terminal) and create a virtual environment:
   - Windows: `python -m venv venv` then `venv\Scripts\activate`
   - Mac/Linux: `python3 -m venv venv` then `source venv/bin/activate`
3. `pip install -r requirements.txt`
4. `python app.py`
5. Open http://127.0.0.1:5000 in your browser. Stop the server with Ctrl+C.
(If port 5000 is busy on a Mac, change `port=5000` at the bottom of app.py.)

## Deploy to Render
This project includes a Render Blueprint (`render.yaml`). To deploy:
1. Push the project to GitHub.
2. In Render, choose **New > Blueprint** and connect this GitHub repository.
3. Review the `ai-job-dashboard` web service and choose **Apply**.

Render installs the packages from `requirements.txt` and starts the app with
Gunicorn. The included `cleaned_ai_jobs.xls` dataset is read from the app folder.
On Render's free plan, the service may sleep when unused and take a short time to
wake on the next visit.

## What each file does
| File | Purpose |
|---|---|
| `app.py` | The Flask backend. Loads/cleans the CSV with Pandas, applies filters, serves the pages and JSON data. |
| `ai_job_market.csv` | Your dataset (unchanged). |
| `requirements.txt` | Python packages: Flask, pandas, numpy. |
| `templates/base.html` | Shared layout: sidebar, filter bar, loads the JS. Other pages extend it. |
| `templates/index.html`, `skills.html`, `salary.html`, `relationships.html` | The four pages. They only contain empty chart boxes. |
| `templates/_insights.html` | The "Key findings" box reused on every page. |
| `static/css/style.css` | Blue/white/grey theme and responsive layout. |
| `static/js/dashboard.js` | Reads filters, asks Flask for data, draws Plotly charts. |
| `static/vendor/plotly.min.js` | Plotly.js stored locally, so the demo works without internet. |

## How the pieces talk to each other
1. You open `/salary`. Flask returns `salary.html` (empty chart boxes).
2. `dashboard.js` runs in the browser and calls `/api/meta` to fill the drop-downs.
3. It then calls e.g. `/api/salary?industry=Tech&experience=Mid`.
4. In `app.py`, `apply_filters()` narrows the Pandas DataFrame, the route computes the numbers and returns JSON.
5. `dashboard.js` passes that JSON to `Plotly.react(...)`, which draws the chart. No page reload happens when a filter changes.
Filters are saved in `sessionStorage`, so they stay when you switch pages. Click a bar/slice/point to cross-filter; click again to undo.

## Data processing (in `load_data()`)
- No missing values were found (the code still handles them). `posted_date` is parsed as `M/D/YYYY`.
- `salary_range_usd` ("92860-109598") is split into `salary_min`, `salary_max`, and `salary_mid = (min+max)/2`, used for every average.
- `skills_required` and `tools_preferred` are split into lists and de-duplicated per listing, so a skill is counted at most once per job. There are 22 distinct skills and 8 tools.

## What the data actually shows (full dataset)
- Skill demand is very even: TensorFlow is #1 with 452 listings (22.6%), the least requested skill has 389 (19.4%).
- Salaries are almost flat across every grouping. Highest/lowest job title differ by 4.5% of the mean, industries by 3.1%, skills by 4.1%.
- Experience level explains only 0.12% of salary variation (Entry $123.4k, Mid $121.4k, Senior $124.3k). The data does NOT show salaries rising with experience.
- Correlation between a skill's demand and its average salary is about r = -0.02 (no relationship).
These are honest results of the dataset, so the dashboard states them rather than inventing trends. Be ready to say in your presentation that the dataset looks synthetic/uniform and that this limits the conclusions.

## Design choices you may be asked about
- Salary bar charts start at $0 (a truncated axis would make 3% differences look huge). The "top paying skills" chart shows the difference from the overall average instead.
- Job-title x skill heatmap uses % of each title's listings, since titles have different numbers of listings.
- Heatmap cells in skill x experience with fewer than 5 listings are left blank.
- The insight text is generated from the filtered data and adds a warning when fewer than 100 listings remain.
