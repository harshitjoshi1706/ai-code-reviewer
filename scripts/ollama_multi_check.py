"""Exercise the real review endpoint against a temporary database."""
import os
import tempfile

with tempfile.TemporaryDirectory() as folder:
    os.environ["DATABASE_URL"] = "sqlite:///" + folder + "/test.sqlite"
    from fastapi.testclient import TestClient
    from backend.main import app
    with TestClient(app, base_url="http://127.0.0.1:8000") as client:
        def post(path, body):
            response = client.post("/api" + path, json=body)
            if not response.is_success:
                raise RuntimeError("Request failed with status " + str(response.status_code))
            return response.json()
        post("/register", {"name":"acceptance", "password":"temporary test password"})
        space = post("/spaces", {"name":"Acceptance"})
        project = post(f"/spaces/{space}/projects", {"name":"Review"})
        root = f"/projects/{project}"
        files = [post(root+"/files", {"path":path,"code":code}) for path,code in [
            ("a.py","def average(xs):\n    return sum(xs)/len(xs)\n"),
            ("b.py","def first(xs):\n    return xs[0]\n")]]
        rid = post(root+"/reviews", {"mode":"files","files":[
            {"id":f["id"],"version":f["version"]} for f in files]})
        result = client.get(f"/api/reviews/{rid}")
        result.raise_for_status()
        assert result.json()["review"]["path"] == "2 files"
        print("Real local model completed two-file review through application API.")
