import os,tempfile
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine,event,inspect
from backend import db
from backend.main import app
from backend.auth import attempts
from backend.live import origins

@pytest.fixture
def team(tmp_path,monkeypatch):
    engine=create_engine(os.getenv("TEST_DATABASE_URL","sqlite:///"+str(tmp_path/"test.sqlite")))
    if engine.dialect.name=="sqlite":event.listen(engine,"connect",db.foreign_keys)
    monkeypatch.setattr(db,"engine",engine)
    db.Session.configure(bind=engine)
    attempts.clear()
    with TestClient(app,base_url=origins[0]) as a:
        b=TestClient(app,base_url=origins[0])
        for c,name in [(a,"alice"),(b,"bob")]:
            assert c.post("/api/register",json=dict(name=name,password="long password")).status_code==200
        s=a.post("/api/spaces",json={"name":"team"}).json()
        p=a.post(f"/api/spaces/{s}/projects",json=dict(name="core",standards="Use hints")).json()
        yield a,b,f"/api/spaces/{s}",f"/api/projects/{p}"
    engine.dispose()

def join(a,b,s):
    key=a.post(s+"/invite",json={}).json()
    assert b.post("/api/join",json=dict(token=key)).is_success
    assert b.post("/api/join",json=dict(token=key)).status_code==404

def test_auth(team):
    a,b,s,p=team
    assert a.put("/api/me",json={"name":"Alice A"}).json()["display"]=="Alice A"
    assert a.post("/api/logout",json={}).is_success
    assert a.get(s).status_code==401
    assert a.post("/api/login",json=dict(name="alice",password="wrong password")).status_code==401
    assert a.post("/api/login",json=dict(name="alice",password="long password")).is_success
    assert a.get(s,headers={"origin":"https://invalid.test"}).status_code==403
    assert a.get(s).is_success

def test_roles(team):
    a,b,s,p=team
    assert b.get(s).status_code==403 and b.get(p+"/files").status_code==403
    join(a,b,s)
    assert b.post(s+"/invite",json={}).status_code==403
    uid=b.get("/api/me").json()["id"]
    for role in ["admin","remove"]:
        assert a.put(f"{s}/members/{uid}",json=dict(role=role)).is_success
        assert b.post(s+"/invite",json={}).is_success==(role=="admin")

def test_sync(team):
    a,b,s,p=team
    join(a,b,s)
    path="/api/live/"+p.split("/")[-1]
    with a.websocket_connect(origins[0].replace("http","ws")+path,headers={"origin":origins[0]}) as socket:
        assert socket.receive_json()==["alice"]
        files=p+"/files"
        for x in ("../x","/etc","a//b","a\\b","a/.."):
            assert b.post(files,json=dict(path=x,code="x")).status_code==422
        f=b.post(files,json=dict(path="a.py",code="1")).json()
        assert socket.receive_json()==["alice"]
        url=files+"/"+str(f["id"])
        edit=dict(version=1,path="b.py",code="2")
        assert a.put(url,json=edit).json()==2
        assert b.put(url,json=edit).status_code==409
        db.migrate()
        assert b.get(files).json()[0]["code"]=="2"
        assert b.request("DELETE",url+"?version=2",json={}).is_success
        assert not b.get(files).json()

def test_review(team):
    a,b,s,p=team
    rid=a.post(p+"/reviews",json=dict(mode="demo")).json()
    url=f"/api/reviews/{rid}"
    assert b.get(url).status_code==403
    fid=a.get(url).json()["findings"][0]["id"]
    assert b.put(f"/api/findings/{fid}",json=dict(status="resolved")).status_code==403
    join(a,b,s)
    assert b.put(f"/api/findings/{fid}",json=dict(status="resolved")).is_success
    assert a.post(url+"/comments",json=dict(finding=fid,body="<unsafe>")).is_success
    assert b.get(url).json()["comments"][0]["body"]=="<unsafe>"
    assert a.get(s).json()["history"][0]["findings"][0]["status"]=="resolved"

def test_context(team):
    a,b,s,p=team
    files=[a.post(p+"/files",json=dict(path=x,code="abc\ndef")).json() for x in ("a","b")]
    targets=[dict(id=f["id"],version=1) for f in files]
    with patch("app.model_review",return_value=dict(summary="ok",findings=[])) as model:
        assert a.post(p+"/reviews",json=dict(mode="files",files=targets)).is_success
        assert "--- b" in model.call_args.args[0]
        assert a.post(p+"/reviews",json=dict(mode="selection",selection=dict(file=targets[0],before="abc\n",selected="def"))).is_success
        assert model.call_args.args==("def","a","Use hints")

def test_github(team):
    a,b,s,p=team
    auth=dict(repo="owner/repo",token="test_only_token")
    pr=dict(**auth,number=2,path="foo",sha="abc",patch="+change")
    with patch("backend.github.call",return_value=[dict(filename="foo",sha="abc",patch="+change")]) as call,patch("app.model_review",return_value=dict(summary="ok",findings=[])):
        rid=a.post(p+"/reviews",json=dict(mode="pull",pull=pr)).json()
        url=f"/api/reviews/{rid}"
        assert auth["token"] not in a.get(url).text
        assert a.post(url+"/publish",json=dict(**auth,body="ok",confirm=False)).status_code==422
        assert call.call_count==1
        call.return_value={"id":123}
        assert a.post(url+"/publish",json=dict(**auth,body="ok",confirm=True)).json()==123

def test_private_project_access(team):
    a,b,s,p=team
    join(a,b,s)
    assert a.put(p,json=dict(name="core",standards="Hints",visibility="private")).is_success
    assert b.get(p+"/files").status_code==403
    assert b.post(p+"/reviews",json=dict(mode="demo")).status_code==403
    assert b.get(s).json()["projects"]==[]
    assert b.get(s).json()["restricted"][0]["state"]=="none"
    assert b.post(p+"/access",json={}).json()=="pending"
    uid=b.get("/api/me").json()["id"]
    assert b.put(p+"/access/"+str(uid),json=dict(state="approved")).status_code==403
    assert a.put(p+"/access/"+str(uid),json=dict(state="approved")).is_success
    assert b.get(p+"/files").is_success
    assert a.put(p+"/access/"+str(uid),json=dict(state="denied")).is_success
    assert b.get(p+"/files").status_code==403

def test_upgrade_existing_project_visibility(tmp_path,monkeypatch):
    engine=create_engine("sqlite:///"+str(tmp_path/"old.sqlite"))
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE schema_versions(version INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("INSERT INTO schema_versions VALUES(1)")
        conn.exec_driver_sql("CREATE TABLE projects(id INTEGER PRIMARY KEY, space INTEGER, name VARCHAR, standards TEXT, updated VARCHAR)")
        conn.exec_driver_sql("INSERT INTO projects VALUES(1,1,'existing','Keep','today')")
    monkeypatch.setattr(db,"engine",engine)
    db.migrate()
    db.migrate()
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT name, standards, visibility FROM projects").one()==("existing","Keep","workspace")
    engine.dispose()
