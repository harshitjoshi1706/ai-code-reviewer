# Project status

| Feature | Backend | Frontend | Automated tests | Browser verification |
| --- | --- | --- | --- | --- |
| Accounts | Sessions, registration, profile, logout | Connected | Auth tests pass | Registration verified in two sessions |
| Workspaces | Membership, invitations and roles | Team controls | Role and isolation tests pass | Invitation and join verified |
| Projects | Settings and visibility | Dashboard and settings | Project tests pass | Creation and settings verified |
| Private access | Grants, requests and authorization | Request, approve, deny and revoke controls | Access and revocation tests pass | Request and approval verified |
| Files | Version checked writes and deletion | Monaco, explorer and file controls | Stale version tests pass | Creation and synchronized editing verified |
| Conflict recovery | Version checks | Compare, discard, retain and recover controls | Conflict tests pass | Compare and retain verified |
| AI review | Local model, validation, bounded context | File, selection and multiple file controls | Model and context tests pass | Real file, selection and multiple-file inference succeeded in Chrome |
| Review management | Snapshots, statuses and comments | Filters, progress and discussion | Review tests pass | Sample review, status, filter and comment verified |
| GitHub | Browse, import, patch and confirmed publish | Token field and connected screen | Mocked integration tests pass | Live verification awaits user token and test repository |
| Dashboard | Project and finding data | Overview and navigation | Statistics tests pass | Navigation and restricted project request verified |
| Storage | Schema migration and SQLite | Startup | Existing project migration test passes | Temporary database startup verified |

## Acceptance results

25 backend pytest cases, 17 legacy unittest cases and 3 frontend tests passed. TypeScript and the production build passed. The build reports a large Monaco chunk.

Two independent Chrome sessions verified synchronization, conflict comparison, retention and discard, discussion, filters, private access approval, profile editing, file rename and deletion, and recovery after deletion.

Real Ollama inference completed for file and selection reviews. A separate Chrome run completed a two-file review using the short example in `frontend/scripts/multi-review.mjs`. A real two-file review also passed through the application API. The earlier longer browser runs closed before the result appeared. Chrome diagnostic output showed a clean exit with code 0, and the precise cause remains unconfirmed.

Docker Desktop built the image and started an isolated container. Its HTTP home page returned 200. The test container and its image tag were removed. The build context now excludes databases, environment files and local dependencies.

## Remaining limitations

- Live GitHub browsing, import and PR review require the user to enter a token in the application and select a test repository. No GitHub comment was published. Publishing requires separate explicit confirmation.
- GitHub error handling has automated coverage. Live permission and rate limit responses remain unverified.
- PostgreSQL was not provisioned or tested.
- Presence requires one worker. Monaco produces a large lazy loaded bundle. Model findings can be inaccurate.

The application databases were preserved. Browser and API acceptance checks used temporary databases.
