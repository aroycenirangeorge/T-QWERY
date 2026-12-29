from concurrent.futures import ThreadPoolExecutor
import io
from fastapi.testclient import TestClient
from app.main import app


def test_workspace_seeds_upload_paste_query_and_cleanup():
    with TestClient(app) as client:
        health = client.get("/healthz")
        assert health.status_code == 200
        assert health.json()["engine"] == "duckdb"

        # 1. Starter CSV seeding (3 tables)
        ws_res = client.post("/api/v1/workspaces")
        assert ws_res.status_code == 201
        ws = ws_res.json()
        ws_id = ws["workspace_id"]
        seeded_names = {t["table_name"] for t in ws["tables"]}
        assert {"employee", "departments", "projects"}.issubset(seeded_names)

        # 2. Pasted CSV upload
        paste_res = client.post(
            f"/api/v1/workspaces/{ws_id}/uploads/paste",
            json={"table_name": "sales", "csv_text": "region,amount\nNorth,120\nSouth,85"},
        )
        assert paste_res.status_code == 201
        assert paste_res.json()["row_count"] == 2

        # 3. Multipart CSV file upload
        file_res = client.post(
            f"/api/v1/workspaces/{ws_id}/uploads",
            files={"file": ("extra.csv", io.BytesIO(b"id,score\n1,90\n2,75\n"), "text/csv")},
        )
        assert file_res.status_code == 201
        assert file_res.json()["table_name"] == "extra"

        # 4. SQL query + chart recommendations
        q_res = client.post(
            f"/api/v1/workspaces/{ws_id}/query",
            json={"sql": "SELECT department, SUM(salary) AS total_salary FROM employee GROUP BY department"},
        )
        assert q_res.status_code == 200
        q_body = q_res.json()
        assert q_body["columns"] == ["department", "total_salary"]
        assert q_body["row_count"] >= 1
        assert q_body["truncated"] is False
        assert "execution_time_ms" in q_body
        assert any(c["type"] == "bar" for c in q_body["recommended_charts"])
        assert not {c["type"] for c in q_body["recommended_charts"]} & {"pie", "area"}

        # 5. Workspace deletion & isolation check
        del_res = client.delete(f"/api/v1/workspaces/{ws_id}")
        assert del_res.status_code == 204
        assert client.get(f"/api/v1/workspaces/{ws_id}/tables").status_code == 404


def test_ten_table_cap_enforced():
    with TestClient(app) as client:
        ws_id = client.post("/api/v1/workspaces").json()["workspace_id"]
        try:
            # Already 3 seeded tables; add 7 more -> 10 total allowed
            for i in range(7):
                res = client.post(
                    f"/api/v1/workspaces/{ws_id}/uploads/paste",
                    json={"table_name": f"custom_{i}", "csv_text": "k,v\na,1\nb,2"},
                )
                assert res.status_code == 201

            # 11th table must be rejected with 409
            over_res = client.post(
                f"/api/v1/workspaces/{ws_id}/uploads/paste",
                json={"table_name": "overflow_table", "csv_text": "k,v\na,1"},
            )
            assert over_res.status_code == 409
        finally:
            client.delete(f"/api/v1/workspaces/{ws_id}")


def test_build_adapter_falls_back_to_duckdb_when_mysql_unreachable():
    from app.adapters.duckdb_adapter import DuckDBAdapter
    from app.adapters.factory import build_adapter

    fallback = build_adapter("mysql://root:pass@127.0.0.1:33999/tqwery")
    assert isinstance(fallback, DuckDBAdapter)
    assert fallback.engine_name == "duckdb"


def test_create_alter_delete_and_drop_table():
    with TestClient(app) as client:
        ws_id = client.post("/api/v1/workspaces").json()["workspace_id"]
        url = f"/api/v1/workspaces/{ws_id}/query"
        for sql in (
            "CREATE TABLE temp_items (id INTEGER, price INTEGER)",
            "ALTER TABLE temp_items ADD COLUMN note VARCHAR",
            "DELETE FROM temp_items WHERE id = 1",
            "DROP TABLE temp_items",
        ):
            assert client.post(url, json={"sql": sql}).status_code == 200
        tables = client.get(f"/api/v1/workspaces/{ws_id}/tables").json()["tables"]
        assert "temp_items" not in {t["table_name"] for t in tables}


def test_ttl_expiration_returns_410():
    from app import main as main_mod

    with TestClient(app) as client:
        ws_id = client.post("/api/v1/workspaces").json()["workspace_id"]
        main_mod.store.workspaces[ws_id] = 1.0

        res = client.get(f"/api/v1/workspaces/{ws_id}/tables")
        assert res.status_code == 410
        assert ws_id not in main_mod.store.workspaces


def test_invalid_and_oversized_csv_rejected():
    with TestClient(app) as client:
        ws_id = client.post("/api/v1/workspaces").json()["workspace_id"]
        try:
            bad_ext = client.post(
                f"/api/v1/workspaces/{ws_id}/uploads",
                files={"file": ("data.txt", io.BytesIO(b"a,b\n1,2\n"), "text/plain")},
            )
            assert bad_ext.status_code == 400

            header_only = client.post(
                f"/api/v1/workspaces/{ws_id}/uploads/paste",
                json={"table_name": "empty_tbl", "csv_text": "id,name"},
            )
            assert header_only.status_code == 400

            huge_csv = b"a,b\n" + (b"x,1\n" * 3_000_000)
            too_big = client.post(
                f"/api/v1/workspaces/{ws_id}/uploads",
                files={"file": ("huge.csv", io.BytesIO(huge_csv), "text/csv")},
            )
            assert too_big.status_code == 413
        finally:
            client.delete(f"/api/v1/workspaces/{ws_id}")


def test_cross_workspace_table_isolation():
    with TestClient(app) as client:
        ws_a = client.post("/api/v1/workspaces").json()["workspace_id"]
        ws_b = client.post("/api/v1/workspaces").json()["workspace_id"]
        try:
            client.post(
                f"/api/v1/workspaces/{ws_a}/uploads/paste",
                json={"table_name": "secret_sales", "csv_text": "region,amount\nEast,999"},
            )

            names_b = {t["table_name"] for t in client.get(f"/api/v1/workspaces/{ws_b}/tables").json()["tables"]}
            assert "secret_sales" not in names_b

            q_b = client.post(
                f"/api/v1/workspaces/{ws_b}/query",
                json={"sql": "SELECT * FROM secret_sales"},
            )
            assert q_b.status_code == 400
        finally:
            client.delete(f"/api/v1/workspaces/{ws_a}")
            client.delete(f"/api/v1/workspaces/{ws_b}")


def _workspace(client):
    return client.post("/api/v1/workspaces").json()["workspace_id"]


def test_sql_cannot_read_server_files(tmp_path):
    secret = tmp_path / "secret.csv"
    secret.write_text("password\nhunter2\n", encoding="utf-8")
    with TestClient(app) as client:
        url = f"/api/v1/workspaces/{_workspace(client)}/query"
        for sql in (
            f"SELECT * FROM read_csv_auto('{secret.as_posix()}')",
            f"COPY employee TO '{(tmp_path / 'out.csv').as_posix()}'",
            "SET enable_external_access = true",
        ):
            assert client.post(url, json={"sql": sql}).status_code == 400, sql


def test_max_rows_and_duplicate_column_names():
    with TestClient(app) as client:
        url = f"/api/v1/workspaces/{_workspace(client)}/query"
        limited = client.post(url, json={"sql": "SELECT * FROM employee", "max_rows": 2}).json()
        assert limited["row_count"] == 2 and limited["truncated"] is True

        twins = client.post(url, json={"sql": "SELECT 1 AS a, 2 AS a, 1.5::DECIMAL(5,2) AS d"}).json()
        assert twins["rows"] == [{"a": 1, "a_2": 2, "d": 1.5}]


def test_ragged_csv_is_rejected():
    with TestClient(app) as client:
        res = client.post(
            f"/api/v1/workspaces/{_workspace(client)}/uploads/paste",
            json={"table_name": "bad", "csv_text": "a,b\n1,2,3"},
        )
        assert res.status_code == 400
        assert "Row 2" in res.json()["detail"]


def test_parallel_queries_on_one_workspace_stay_correct():
    with TestClient(app) as client:
        url = f"/api/v1/workspaces/{_workspace(client)}/query"

        def row_count(_):
            return client.post(url, json={"sql": "SELECT * FROM employee"}).json().get("row_count")

        with ThreadPoolExecutor(max_workers=8) as pool:
            assert set(pool.map(row_count, range(200))) == {4}


def test_chart_recommendations_use_supported_chart_types():
    from app.charts import recommend_charts

    charts = recommend_charts(
        ["department", "salary", "bonus"],
        [
            {"department": "Engineering", "salary": 100, "bonus": 10},
            {"department": "Sales", "salary": 80, "bonus": 5},
        ],
    )

    assert {chart["type"] for chart in charts} == {
        "bar",
        "line",
        "scatter",
        "histogram",
        "boxplot",
    }
    line = next(chart for chart in charts if chart["type"] == "line")
    assert line["params"] == {"x": "department", "y": "salary"}


def test_chart_recommendations_require_numeric_data():
    from app.charts import recommend_charts

    charts = recommend_charts(["department"], [{"department": "Engineering"}])

    assert charts == []


def test_chart_recommendations_accept_numeric_text_but_not_booleans():
    from app.charts import recommend_charts

    text_numbers = recommend_charts(
        ["department", "amount"],
        [
            {"department": "Sales", "amount": "10"},
            {"department": "Ops", "amount": "20"},
            {"department": "Support", "amount": "  "},
        ],
    )
    boolean_values = recommend_charts(
        ["department", "active"],
        [{"department": "Sales", "active": True}, {"department": "Ops", "active": False}],
    )

    assert any(chart["type"] == "histogram" for chart in text_numbers)
    assert boolean_values == []


def test_unique_names_resolves_collisions_with_generated_suffixes():
    from app.adapters.base import unique_names

    assert unique_names(["a", "a", "a_2"]) == ["a", "a_2", "a_2_2"]
