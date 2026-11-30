# App ideas

## S3 fleet health dashboard

A static app served from object storage that shows whether every app works from the browser entry point through to its database.

- **Checks:** Static page and assets, API health and readiness, database connectivity and migrations, and object storage when the app uses it.
- **Status:** Overall state, per-app state, dependency failures, check duration, and last successful check.
- **Deploy signal:** A machine-readable green/red status plus an SVG badge. Green means every required check passed. Red means fix the failed checks and redeploy.
- **Authentication:** No login for a trusted private network. Require login and redact internal details before exposing the dashboard publicly.
- **Privacy:** Show status and timing only. Never expose credentials, connection strings, query values, article data, user data, or payloads.
- **Operations:** Use a registry of apps and dependencies. Run checks on a bounded schedule. Rate-limit public probes and keep destructive actions out of the dashboard.
- **First slice:** Registry-driven checks, one read-only status API, and a static dashboard with manual refresh.
