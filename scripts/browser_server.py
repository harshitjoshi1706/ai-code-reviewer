"""Isolated browser test server. Never used by the application entry point."""
import os
import uvicorn
from backend.main import app

if os.getenv("MOCK_BROWSER_MODEL") == "1":
    import app as legacy
    def fixture_review(code, language, standards=""):
        return {"summary": "Browser test fixture", "findings": [
            {"title": "Example finding", "category": "quality", "severity": "low",
             "line": 1, "description": "Fixture description", "impact": "Fixture impact",
             "fix": "Inspect the code"}]}
    legacy.model_review = fixture_review

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("STUDIO_PORT", "8000")),
                timeout_graceful_shutdown=2, access_log=False)
