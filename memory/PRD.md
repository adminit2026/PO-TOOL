# PO Review Hub
Excel PO approval tool (React + FastAPI + MongoDB). See handoff for full feature history.

## 2026-12 Database Backup & Restore
- Settings > "Database Backup & Restore" > Export Full Database (admin only, read-only).
- POST /api/admin/backup/export -> PO_Tool_Full_Backup_YYYY-MM-DD_HH-MM.zip (all collections auto-discovered, Extended JSON JSONL, indexes, manifest.json with counts/schema/date/SHA-256, restore_backup.py, README).
- Excludes password hashes/tokens/secrets. Original uploaded Excel files are never persisted by the app (temp, deleted) -> listed in manifest as separate-backup items.
- Backend: backend/services/db_backup.py. Exports whichever DB the running backend uses (production when run on deployed app).
