# LIFE DROP — Review 2 working prototype

**A Web-Based Emergency Blood Donor Finder and Blood Availability Management System**  
BMS Institute of Technology & Management | Societal Project Review 2

This is a local academic prototype built with **Python, Flask, SQLite, HTML, CSS and JavaScript**. It is an original implementation of the project specification, not a copy of another application.

## Run on Windows (recommended)
1. Extract the ZIP into any folder.
2. Make sure Python 3.10 or newer is installed.
3. Open the extracted `LIFE_DROP_Prototype` folder and double-click **START_WINDOWS.bat**. It creates a virtual environment and installs Flask on the first run (internet required for that installation).
4. Open `http://127.0.0.1:5000` in Chrome or Edge.
5. Leave the terminal open while presenting. Stop with Ctrl+C.
   
If the first browser tab opens too quickly, refresh it when the server shows the local URL.

### Manual setup on Windows (PowerShell)
```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

### macOS/Linux
```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python app.py
```

The automated tests cover the Flask API and SQLite database. Use the demo checklist below before presenting.

The local SQLite database is created automatically on first run and retains changes. To reset the demo, **stop the server first**, then remove `lifedrop.db` (this deletes local demo changes); start the server again. Demo dates are seeded relative to the first startup. Reset before the review so reports are fresh.

## Demo credentials
- Username: `admin`
- Password: `LifedropDemo!26`
- Demo tracking ID: `LD-DEMO-007`

The admin sign-in fields are prefilled for the local classroom demonstration. Do not deploy this demo publicly with these shared credentials.

## Updating availability

1. In **Blood availability**, search for the blood group and city. Choose **+ Add units** for an increase or **Edit** to set the exact count and minimum reserve. Sign in when prompted.
2. If a verified institution in that city has no report for the selected group, choose **+ New report**. Each institution and group shares one expiry date. Only add units that share that date. Expired quantities are excluded and stale quantities require confirmation before addition.
3. Check the total and save. The server records the change in SQLite and the audit log. If another editor changed the report first, reopen the latest row and reapply the change.

Open two browsers against the same Flask server to see changes propagate. The server sends a revision through server-sent events at `/api/events` after each commit. Clients fetch current data through the usual access-controlled endpoints, with polling at `/api/revision` if the stream stalls. Unsaved admin edits defer automatic replacement until the changes are saved or the tab is reopened.

## Review presentation workflow (about 4 minutes)
1. **Dashboard** — introduce the purpose and reported data summary.
2. **Find donors** — select A+ and Bengaluru; the seeded search returns Demo Donor 01 and 02 (records without consent/willingness are excluded).
3. **Blood availability** — search A+ and Bengaluru; fresh stock is Available; the stale report is Unknown.
4. **Register** — add a fictional name and contact, e.g., Demo Donor 10 / 0000000010 / A+ / Bengaluru, with consent and willingness. Repeat the search to demonstrate real persistence.
5. **Emergency request** — submit a fictional request for 2 units; copy the generated tracking ID.
6. **Track request** — use the new ID to view Pending. Sign into the admin console and advance the request to Under review. Return to the tracking page to show the change.
7. **Our added feature — Campus Blood Exchange** — show Demo Campus North's O− shortage: 1 reported usable unit vs. minimum 3, so deficit=2. Demo Campus East has 7 units and a reserve of 3, so 4 units of surplus. The software recommends East and allows a proposal for 2 units. Review and accept the proposal; the audit log shows the decision. No physical stock movement occurs.
8. Open the **Audit log** to demonstrate recorded administration actions.

## What makes the added feature different?
A basic donor-finder lists volunteers by blood group and city. Our prototype goes beyond that by coordinating institutional shortage alerts with potential verified campus sources.

- Use fresh, unexpired reports only.
- Calculate shortage = max(0, minimum - usable units).
- Calculate potential surplus = max(0, usable units - source minimum - already proposed/accepted units).
- Match same group and city.
- Propose a transfer only if the source can cover the outstanding shortage without violating its own minimum.
- Administrative acceptance/decline and auditable history; acceptance is a coordination record, not a completed transfer.

This is the project differentiator from a conventional donor-search workflow; it is not a claim of worldwide novelty.

## Database and code
- `app.py`: Flask routes, validation, password checking, role and CSRF checks, data processing.
- `schema.sql`: 11 SQLite tables (users, donors, institutions, inventory, thresholds, requests, request_history, matches, audit_log, transfers, live_state).
- `templates/index.html`: application shell.
- `static/style.css` and `static/app.js`: responsive interface and API interaction.
- `test_app.py`: 32 automated test cases.
- `test_results.txt`: test execution in the development environment.
- To repeat tests after installation: `python -m unittest -v test_app` (use the activated virtual environment or its Python executable).

## Important limits
All seed records, names and contacts are fictional. This is a local prototype, not a live blood bank, clinical matching system, or emergency service. It has no real-time bank integration, independent identity/eligibility checks, notifications, or physical transfer confirmation. Use only fictional records. Before any deployment with real personal data, additional privacy, security, regulatory and clinical review is required.
