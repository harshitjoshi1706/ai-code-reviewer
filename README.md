# Review Studio

A collaborative code review workspace with a FastAPI server, React and TypeScript, Monaco, SQLite and local Ollama inference.

## Run on your Mac

Install Python 3.9 or newer and Node 20 or newer. From the project directory run

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. Register, create a workspace and project, then create a file. Invite another account using Team and the single use code. Both accounts need access to the same server. Presence and notifications use one server process. The default listener is local to this Mac.

## Local AI

Start Ollama and check the installed model.

```sh
ollama list
ollama pull qwen2.5-coder:3b
curl http://127.0.0.1:11434/api/tags
```

The default model is qwen2.5-coder:3b. Set OLLAMA_MODEL before starting the server to use another installed local model. Use short snippets on an 8 GB Mac. Reviews can cover a file, a Monaco selection, or up to five checked files with a combined limit of 12,000 characters. Save edits before reviewing. Set coding standards in Project settings. Findings can be inaccurate and should be checked against the snapshot.

## Collaboration and reviews

Edits save after a short pause using the file version. If another developer saved first, compare the draft and saved text, then discard or retain the draft. A deleted file can be recovered as a new file. Drafts are held in browser session storage for that tab. Review history is available on the workspace overview. Open a review to inspect its source snapshot, navigate lines, filter findings, change status and post comments.

## GitHub

In a project, open GitHub and enter a repository scoped fine grained token in the password field. Contents read permission supports browsing and importing. Pull requests read supports patch review. Publishing a PR conversation comment requires appropriate write permission and an explicit confirmation in the application. Tokens stay in component memory and are sent to GitHub through the server for each action. Use a test repository for verification. Never paste a token into chat.

## Checks

```sh
.venv/bin/python -m pytest -q
python3 -B -m unittest discover -s tests
npm --prefix frontend test
npm --prefix frontend run build
```

For the two session browser check, build first and close any server using port 8000. The script needs Google Chrome at the default Mac location, or set CHROME_PATH to its executable. It creates a temporary database and starts and stops its own server.

```sh
.venv/bin/python scripts/browser_check.py
TEST_OLLAMA=1 .venv/bin/python scripts/browser_check.py
```

The second command also requests a real local review. Browser checks create temporary accounts. GitHub tests mock remote responses. Live GitHub verification requires entering your own token.

## Storage and deployment

The team database defaults to studio.sqlite. Set DATABASE_URL to use another SQLAlchemy database. The original reviews.db belongs to the separate legacy app.py service. Keep backups and protect database files because they contain source and discussions. Schema version 1 is initialized at startup. PostgreSQL and Docker require separate environment verification. Docker Compose is available for local use. Remote access requires additional deployment and security work.

## Architecture

Backend routes live in auth.py, team.py, reviews.py and github.py. db.py defines storage and migrations. live.py handles project notifications. frontend/src contains the application, dashboard, editor, collaboration hooks and GitHub screen. Monaco loads with the project screen. Submitted code is never executed.

## Private projects

In Project settings choose private visibility. Workspace owners and admins can access private projects. Other members see the project name and can request access from the overview. An owner or admin can approve, deny or revoke access using Access requests. The server checks access for files, reviews, GitHub actions and live connections. Existing projects retain workspace visibility after migration.

For an isolated browser check on a different port, use `STUDIO_PORT=8001 .venv/bin/python scripts/browser_check.py`. Set `TEST_SELECTION=1` to include selection and multiple file review. Set `MOCK_BROWSER_MODEL=1` only for testing the UI with a fixed fixture. This mode does not verify inference.
