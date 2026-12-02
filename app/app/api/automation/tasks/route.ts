// Compatibility alias: Dev-UI's automation page calls `/api/automation/tasks` for
// both listing and queuing tasks. Dev-Core's real route is `/api/automation` (no
// `/tasks` suffix) — same shapes either way, so a straight re-export is safe here.

export { GET, POST } from "../route";
