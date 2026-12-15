# Changelog

## [1.0.0-beta.3] - 2026-12-15

### Added

- See each person's tracker avatar on a card's name tag. Cards assigned to Souzu's own account are tagged too, so they no longer look unassigned.
- See the Jira epic a card belongs to as a tag on the card, in place of the first lines of its description.

### Changed

- Run the container with one `docker run` and no config file. Plugins added with `docker exec <container> souzu plugin add` stay in the data volume when the container is recreated.
- Let the Tracker page look up project choices by itself once the fields it needs are filled. A list with nothing to pick says so instead of opening empty.
- Scroll each board column on its own, keeping the page and the column titles in place.

### Removed

- Remove the import offer on a new instance's first page. Import settings from the settings menu instead.

## [1.0.0-beta.2] - 2026-12-14

### Added

- Export your settings to a file and import them on another instance from the settings menu. Tokens and keys stay out of the file; the import asks for the ones it needs.
- Start a fresh instance or container from exported settings with `souzu start --import <file>` or `SOUZU_IMPORT`. Write a token as `${VAR}` in the file to read it from the environment.
- See an offer to import settings on the first page of a new instance.

### Changed

- Show the new Souzu logo, a tipping bamboo tube, in the header and the browser tab.

## [1.0.0-beta.1] - 2026-12-11

### Added

- Run a self-hosted kanban board that hands work to Claude Code or Codex CLI, with review gates, run logs, and stop controls.
- Keep multiple boards in one instance and connect each to SQLite, Jira Cloud, GitHub Issues, or GitLab Issues.
- Store engine and board data in SQLite, PostgreSQL, MySQL, SQL Server, or MongoDB.
- Let users work on the board from their own MCP clients with revocable personal tokens.
- Install Souzu with npm or Docker and add official plugins only where you need them.
