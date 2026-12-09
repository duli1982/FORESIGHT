# FORESIGHT — Strategic Command Center

FORESIGHT shows a recruitment Centre of Excellence what is coming next, not only what already happened.
It forecasts demand and recruiter capacity for the next 24 months, simulates "what if" futures,
warns before problems land, says where AI pays back, maps the skills teams will need, and writes
leadership briefs with **Gemini**.

Everything runs locally in your browser. Your data never leaves your machine; the only call to the
internet is the Gemini request for the Executive Brief, and only when you add a key.

---

## Quick start

```powershell
cd "C:\Users\Dule\Downloads\Mu Stuffs RSR\COE\FORESIGHT"
npm install        # first time only
npm run dev        # opens http://localhost:5180
```

Node.js 18 or newer is required.

### In VS Code

Open the `FORESIGHT` folder and press **F5** (or Run → Start Debugging → *Run FORESIGHT (Edge)*).
VS Code installs packages if needed, starts the dev server and opens the app at http://localhost:5180.
Stop it with the trash-can icon on the *FORESIGHT: start dev server* terminal.

> **Don't use the Live Server extension ("Go Live") or open `index.html` directly.**
> The app is TypeScript and must be compiled by Vite; without it the browser shows a blank page
> with the console error *"Expected a JavaScript-or-Wasm module script… MIME type application/octet-stream"*.
> FORESIGHT now shows a short "needs its dev server" message in that case.

| Command | What it does |
|---|---|
| `npm run dev` | Start the app with live reload |
| `npm test` | Run the engine test suite (Vitest) |
| `npm run build` | Type-check and build a static site into `dist/` |

## Adding your Gemini API key

1. Get a key at <https://aistudio.google.com/app/apikey>.
2. **Recommended:** copy `.env.example` to `.env` and fill in:
   ```
   VITE_GEMINI_API_KEY=your-key-here
   VITE_GEMINI_MODEL=gemini-2.5-flash
   ```
   `.env` is git-ignored, so the key stays out of version control.
3. **Or** paste it into `GEMINI_API_KEY_INLINE` in [`src/config.ts`](src/config.ts).
   If you do, don't commit or share that file.
4. Restart `npm run dev`. The side rail shows **Gemini · model** once the key is picked up.

Without a key, the Executive Brief uses a built-in rule-based writer, so the app is fully usable either way.

The `.env` key is used **only by `npm run dev`** on your machine. Production builds never contain it;
the published site calls Gemini through the server function described below.

---

## Published site (Cloudflare Pages)

Live at **https://foresight-f09.pages.dev** (Cloudflare Pages project `foresight`).

```
browser ──POST /api/brief { facts }──► functions/api/brief.ts ──(GEMINI_API_KEY secret)──► Gemini
```

- The Gemini key is an **encrypted Cloudflare secret**, not part of the website. Visitors can't see it.
- [`functions/api/brief.ts`](functions/api/brief.ts) only accepts FORESIGHT facts (≤ 40, ≤ 500 characters each)
  and always uses the fixed brief prompt, so it can't be used as a general Gemini proxy. Other sites can't call it.
- `wrangler.toml` holds the project settings; `GEMINI_MODEL` can be changed there.

**Publish an update:** just push to `main`. The GitHub Action in
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs the tests, builds and deploys.
It needs the repository secret `CLOUDFLARE_API_TOKEN` (Cloudflare token with *Account → Cloudflare Pages → Edit*);
without it the Action tests and builds but skips the deploy. Watch runs under the repo's **Actions** tab.

Manual deploy from your machine (after `npx wrangler login` once):

```powershell
npm run deploy
```

**Change the Gemini key** (e.g. after rotating it in Google AI Studio):

```powershell
npx wrangler pages secret put GEMINI_API_KEY --project-name foresight
```

> This machine has a global `NODE_ENV=development` variable. `vite.config.ts` overrides it for builds,
> so `npm run build` always produces a real production build.

---

## What's inside

| Module | What it answers |
|---|---|
| **Story** | What happened in the last 12 months and what will happen in the next 12, in plain sentences, per team and for the whole CoE. Gemini can retell it with citations to the computed facts. |
| **Command center** | Where are we, and where will we be? Drag the **time-travel slider** to any month up to Dec 2028 and every number moves with it. |
| **Workforce planning** | Demand, utilisation, capacity gap and time-to-fill per team, with 80% uncertainty ranges and a 12-month hiring plan. |
| **Scenario simulator** | What happens if demand surges, budgets shrink, AI moves faster or attrition spikes? Five prepared futures plus your own. |
| **Early warning** | Leading indicators (demand acceleration, attrition, time-to-fill drift, SLA breaches) plus projected capacity breaches, with lead time and what to do. Seasonal peaks get temporary capacity, not permanent hires. |
| **Pre-mortem** | "It's a year from now and we missed the goal — why?" Ranks the most likely causes from the failing simulations. |
| **AI radar** | Scores each recruitment process on value and feasibility: quick wins, payback, FTE released. |
| **Future skills** | Skills gap heatmap to 2028 and a reskilling plan that moves people from declining manual work into rising skills. |
| **Executive brief** | Gemini writes a leadership brief from numbered facts only. Every recommendation cites its facts, and invented citations are removed. |
| **Decision ledger** | Log forecasts, record decisions, enter actuals; FORESIGHT scores its own calibration over time. |
| **Data** | Drop raw ATS exports (Excel) or a monthly CSV. Shows how each field was read, and which ones are estimates, before the data is used. |

## How the model works

One driver chain feeds every module:

```
Demand (requisitions) ─► Workload (hours, net of AI) ─► Capacity (FTE × 130 productive h)
      ─► Gap vs sustainable 85% load ─► Time-to-fill · cost · shortage risk · skills
```

- **Forecast** ([`src/engine/forecast.ts`](src/engine/forecast.ts)): multiplicative seasonality plus a damped linear trend, with uncertainty that widens with the horizon. Built for messy real data: the trend uses the last 24 months, a step change (e.g. a business unit shrinking) is followed rather than extrapolated, seasonal patterns are kept only as far as they stand out from noise, and the level can't drift below half or above double the recent level.
- **Simulation** ([`src/engine/model.ts`](src/engine/model.ts)): 400 Monte Carlo runs per scenario. Each run draws demand strength, attrition and AI adoption speed. Leavers are backfilled after a 2-month hiring lead time, up to the budgeted headcount.
- **AI adoption** ([`src/engine/ai.ts`](src/engine/ai.ts)): an S-curve from ~12% today towards 85%. Each team has an "AI ceiling", the share of its hours AI can remove.
- **Shortfall vs net balance**: the CoE total nets teams against each other. *Shortfall* only counts teams that are short, because capacity rarely moves freely between teams.

All assumptions are plain constants with comments, so they can be tuned:

| File | Tune |
|---|---|
| `src/data/sampleData.ts` | Teams (hours per req, cost per FTE, base time-to-fill, AI ceiling), automation processes, skills |
| `src/engine/ai.ts` | Adoption curve, productive hours, sustainable utilisation |
| `src/engine/scenarios.ts` | Preset scenarios |
| `src/engine/warnings.ts` | Warning thresholds |

## Using your own data

Everything is read inside the browser. Nothing is uploaded, and only monthly totals per team are kept
(in the browser's local storage, until you reset to the sample).

### Raw ATS exports (Excel)

On the **Data** page, drop these together:

| Export | Needed columns | Gives |
|---|---|---|
| Requisitions, one row per requisition (e.g. *new openings trended.xlsx*) | `approved date`, `mapped business sector`, `original openings`; uses `closed date`, `req status`, `no of hired`, `recruiter full name`, `sourcer full name` | Requisitions, hires, time-to-fill per sector and month; recruiter FTE and attrition **estimated** from who works on open requisitions |
| Hires, one row per hire (e.g. *hires by.xlsx*), optional | `hired date`, `mapped business sector`, `ttf country met/missed` | Share of hires that missed the time-to-fill goal |

FORESIGHT shows a preview of how it read every field (measured or estimated) before the data replaces the sample,
then opens the **Story** page. Notes on the estimates:

- **Recruiter FTE**: everyone named as recruiter or sourcer on a requisition that is open in a month counts as one FTE,
  split across sectors by their share of open requisitions.
- **Attrition**: people who stop appearing on any requisition, as a monthly share (12-month average).
- **Recruiters vs sourcers**: `recruiter full name` and `sourcer full name` are kept apart. The **People on the account**
  card (Data and Story pages) shows who is active now per role and sector, FTE per sector, the sourcing share, and joiners
  and leavers per quarter. "Active" = named on an open requisition *and* on one approved in the last 3 months; "joined" =
  first requisition; "left" = no new requisition for 3+ months (moves to another account count too). A person named in
  both roles on the same requisition counts once, as recruiter. Only counts are stored, never names.
- **Effort per requisition**: one CoE-wide figure, calibrated so the last 12 months average 80% load. Utilisation is
  therefore relative: it shows which teams and months are heavier than usual, not an absolute timesheet figure.
- A trailing month that is incomplete in the export is left out; at most the last 36 months are used.
- AI radar and future skills keep their template processes and skills, with volumes scaled to your demand.

Logic: [`src/data/importExcel.ts`](src/data/importExcel.ts), tested in `importExcel.test.ts`.

### FORESIGHT's own CSV

One row per team per month:

```
month,team,requisitions,hires,recruiter_fte,time_to_fill,attrition_rate,sla_breach_pct
2026-10,Tech & Digital,79,68,20.5,55,0.024,0.11
```

Required columns are `month`, `team`, `requisitions` and `recruiter_fte`. Rates can be written `0.015` or `1.5%`.
Use 24 or more months per team so seasonality can be learned. Team names that match the sample teams
reuse their assumptions; new teams get defaults that you can edit in `sampleData.ts`.

**Never commit real exports to this repository**: it is public.

## Project layout

```
src/
  engine/      forecasting, simulation, warnings, radar, skills, pre-mortem, ledger (+ tests)
  ai/          Gemini client, shared prompt and the executive-brief builder
  data/        sample dataset, CSV import and Excel export import
  components/  SVG charts and shared UI
  views/       one file per page
  config.ts    ← Gemini key and model
functions/
  api/brief.ts Cloudflare Pages Function: writes the brief or story with Gemini on the server
```

## Sample data notice

The bundled dataset is **synthetic**: it is generated from a fixed seed to look like a typical recruitment CoE.
The sample ledger entries are also illustrative, and you can remove them from the Decision ledger page.
Replace both with real data before using the numbers for decisions.
