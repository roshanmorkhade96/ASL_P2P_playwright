-- Phase 3: agent event ingestion from the hook's spool files (.dashboard/events/*.jsonl).

-- Ingestion order (stable tie-break for events with the same timestamp) and the hook facts the projections need.
ALTER TABLE agent_event ADD COLUMN seq INTEGER;
ALTER TABLE agent_event ADD COLUMN session_id TEXT;
ALTER TABLE agent_event ADD COLUMN agent_id TEXT;
ALTER TABLE agent_event ADD COLUMN agent_type TEXT;
ALTER TABLE agent_event ADD COLUMN hook_event TEXT;
ALTER TABLE agent_event ADD COLUMN tool_use_id TEXT;
ALTER TABLE agent_event ADD COLUMN branch TEXT;
ALTER TABLE agent_event ADD COLUMN details_json TEXT;            -- sanitized, event-specific fields
CREATE UNIQUE INDEX idx_agent_event_seq ON agent_event (seq);
CREATE INDEX idx_agent_event_session ON agent_event (session_id, ts);

-- How far each spool file has been read, so a restart neither skips nor re-reads events.
CREATE TABLE spool_offset (
  file       TEXT PRIMARY KEY,                               -- file name inside .dashboard/events/
  offset     INTEGER NOT NULL,                               -- bytes consumed (only whole lines)
  updated_at TEXT NOT NULL
);

-- Lines that could not be ingested (kept for troubleshooting, never retried silently).
CREATE TABLE ingest_error (
  error_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  file       TEXT NOT NULL,
  line_no    INTEGER,
  error      TEXT NOT NULL,
  at         TEXT NOT NULL
);

-- Projections are rebuilt per session from agent_event, so they gain the session they belong to.
ALTER TABLE workflow ADD COLUMN session_id TEXT;
ALTER TABLE workflow ADD COLUMN status_reason TEXT;
CREATE INDEX idx_workflow_session ON workflow (session_id);
ALTER TABLE agent_execution ADD COLUMN session_id TEXT;
ALTER TABLE agent_execution ADD COLUMN agent_id TEXT;
ALTER TABLE agent_execution ADD COLUMN status_reason TEXT;
ALTER TABLE agent_execution ADD COLUMN cache_read_tokens INTEGER;
ALTER TABLE agent_execution ADD COLUMN cache_creation_tokens INTEGER;
ALTER TABLE agent_execution ADD COLUMN model TEXT;
CREATE INDEX idx_agent_execution_session ON agent_execution (session_id);
ALTER TABLE tool_execution ADD COLUMN session_id TEXT;
ALTER TABLE tool_execution ADD COLUMN input_summary TEXT;
CREATE INDEX idx_tool_execution_session ON tool_execution (session_id);
ALTER TABLE artifact ADD COLUMN session_id TEXT;
ALTER TABLE artifact ADD COLUMN tool_name TEXT;
ALTER TABLE approval ADD COLUMN session_id TEXT;
ALTER TABLE approval ADD COLUMN header TEXT;
ALTER TABLE approval ADD COLUMN options_json TEXT;
CREATE INDEX idx_approval_session ON approval (session_id);
