# BigDataServer — storage design

## Registry

- **Medium**: `projects.json` on local disk (atomic rewrite on update), plus **`project.json` inside each project directory** as the portable, copy-friendly source of truth for name/type/settings.
- **Global server settings**: `server.json` at the data root holds server-wide metadata (e.g. description).

## Project storage

- **Layout**: One directory per project under the data root, e.g. `data/projects/<projectId>/`.
- **Per-project config**: `data/projects/<projectId>/project.json` stores schema version, identity fields, and type-specific `settings` for migration and duplication.
- **Uploads**: Optional `uploads/` under each project for user files (see physical spec).
- **Static serving**: For `static` type, HTTP handler maps URL prefix to files under the project directory.

## Backup and retention

- MVP: operator responsibility; document paths in `03-ops/`.
