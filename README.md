# T-QWERY

T-QWERY is a browser-based SQL workspace for exploring CSV data. Each session gets an isolated temporary workspace with sample tables, CSV upload and paste support, a SQL editor, tabular results, and chart visualizations.

![Desktop view of the T-QWERY workspace, with the schema and upload panel beside the SQL editor and results](docs/screenshots/workspace-overview.png)

*The laptop workspace layout keeps the schema, data upload, query editor, and results visible together.*

## Features

- Upload a CSV file or paste CSV text to create a table.
- Query workspace data with `SELECT`, `CREATE`, `ALTER`, `DELETE`, and `DROP` statements.
- Inspect table schemas and preview tables in the UI.
- View query results as a table or as a bar chart, line chart, scatter plot, histogram, or box plot.
- Use DuckDB by default, or MySQL when configured and reachable.
- Automatically expire inactive workspaces after one hour.

CSV uploads are limited to 10 MB per file. The upload flow allows up to 10 tables per workspace; SQL-created tables are not subject to that limit.

## Requirements

- Python 3.10 or later
- Node.js 20 or later

## Database configuration

Without `MYSQL_DSN`, T-QWERY uses DuckDB. If `MYSQL_DSN` is set to a reachable MySQL server, it uses MySQL; otherwise it logs a warning and falls back to DuckDB.

```bash
MYSQL_DSN="mysql://user:password@127.0.0.1:3306/tqwery" ./scripts/dev.sh
```

The MySQL account must be able to create and drop schemas. Each workspace receives its own schema.

## Architecture

```mermaid
flowchart LR
    UI[React UI] -->|HTTP/JSON| API[FastAPI]
    API --> CSV[CSV validation]
    API --> STORE[Workspace store]
    API --> CHARTS[Chart recommendations]
    STORE --> ADAPTER[SQL engine adapter]
    API --> ADAPTER
    ADAPTER --> DUCK[(DuckDB)]
    ADAPTER --> MYSQL[(MySQL)]
```

| Path | Responsibility |
| --- | --- |
| `backend/app/main.py` | HTTP routes and application lifecycle |
| `backend/app/workspaces.py` | Workspace creation, table limits, expiration, and cleanup |
| `backend/app/csv_cleaner.py` | CSV size, encoding, and row validation |
| `backend/app/charts.py` | Chart recommendations based on query results |
| `backend/app/adapters/` | Shared SQL adapter contract and DuckDB/MySQL implementations |
| `backend/app/seeds/` | Sample data loaded into new workspaces |
| `backend/tests/` | API and backend tests |
| `frontend/src/` | React UI, API client, and chart rendering |
| `scripts/dev.sh` | Starts the API and frontend development server |

The adapters share query locking, result formatting, duplicate-column handling, and row limits. DuckDB workspaces run with external access disabled.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | API health and active database engine |
| `POST` | `/api/v1/workspaces` | Create a workspace and load sample tables |
| `GET` | `/api/v1/workspaces/{workspace_id}/tables` | List workspace tables and schemas |
| `POST` | `/api/v1/workspaces/{workspace_id}/uploads` | Upload a CSV file |
| `POST` | `/api/v1/workspaces/{workspace_id}/uploads/paste` | Create a table from pasted CSV text |
| `POST` | `/api/v1/workspaces/{workspace_id}/query` | Execute SQL and return rows and chart recommendations |
| `DELETE` | `/api/v1/workspaces/{workspace_id}` | Delete a workspace |

Query requests accept `sql` and an optional `max_rows` value (default 1,000; maximum 5,000). API errors use a JSON `detail` field.

## Development and tests

Run the backend tests with DuckDB:

```bash
unset MYSQL_DSN
PYTHONPATH=backend .venv/bin/python -m pytest -v backend/tests
```

Build and type-check the frontend:

```bash
npm --prefix frontend run build
```

The automated suite currently covers backend behavior. The MySQL adapter and frontend do not yet have dedicated automated test suites.

![Chart results for a grouped query, with the Bar visualization selected](docs/screenshots/chart-results.png)

*Example grouped query displayed as a bar chart, with the available chart types and data columns shown above it.*

## Setup Instructions

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
npm --prefix frontend install
./scripts/dev.sh
```

Open [http://localhost:5173](http://localhost:5173). The API runs on port 8000, with interactive documentation at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

The development script accepts `API_HOST`, `API_PORT`, and `VITE_PORT` overrides:

```bash
API_PORT=8080 VITE_PORT=5174 ./scripts/dev.sh
```

For a separately hosted production API, set `VITE_API_BASE_URL` when building the frontend:

```bash
VITE_API_BASE_URL=https://api.example.com npm --prefix frontend run build
```

Leave it unset when the UI and API share an origin. For separate origins, configure the API to allow requests from the UI origin through CORS.

## Limitations

T-QWERY is intended for local development and trusted environments. It has no authentication or rate limiting, and workspace state is held in one server process and lost on restart. Queries have a row limit but no execution-time or memory limit.

DuckDB external file and network access is disabled. MySQL queries run with the configured account's privileges; SQL can access other schemas or databases available to that account. Do not expose a MySQL-backed instance to untrusted users, and use a restricted, disposable database account.

## Contributions

Contributions are welcome. Please keep changes focused, add or update tests for backend behavior, and run the backend test suite and frontend build before submitting a pull request.

## Author

AJ Royce Niran George · [GitHub](https://github.com/aroycenirangeorge) · [LinkedIn](https://www.linkedin.com/in/ajroycenirangeorge) · [Email](mailto:syncwithajnira@gmail.com)

*Forged with all love, no hate. N!RA*
