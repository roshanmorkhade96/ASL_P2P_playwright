// Types shared by the dashboard server and web app. Every API response is one of these.

export const CASE_STATUSES = ['Draft', 'Approved', 'Automated', 'Needs-update', 'Deprecated'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

/**
 * How a case relates to the tests that actually exist (from `playwright test --list`):
 * - automated: status Automated and at least one test title starts with its ID
 * - automated-missing-test: status Automated but no test found (a discrepancy to fix)
 * - has-test-not-marked: a test exists but the status is not Automated yet
 * - not-automated: no test, and the status does not claim one
 * - automated-unverified: status Automated, but the test list could not be read to confirm it
 */
export type AutomationState =
  'automated' | 'automated-missing-test' | 'has-test-not-marked' | 'not-automated' | 'automated-unverified';

export interface LinkedTest {
  title: string;
  file: string; // repo-relative, forward slashes
  line: number;
  projects: string[];
  tags: string[];
}

export interface TestCaseSummary {
  id: string;
  title: string;
  status: string | null; // as written; may be an unknown value, reported in problems
  priority: string | null;
  requirement: string | null;
  feature: string; // test-cases/<area>/<file>.md -> "<area>/<file>"
  featureTitle: string; // the file's H1
  file: string; // repo-relative
  line: number;
  automatedIn: string | null;
  approved: string | null; // the "Approved:" field verbatim, or null
  dataImpact: string | null;
  automationState: AutomationState;
  linkedTests: LinkedTest[];
}

export interface TestCaseDetail extends TestCaseSummary {
  fields: Record<string, string>; // every "- **Key:** value" line, verbatim
  startingPoint: string | null;
  steps: string[];
  expected: string[];
  notes: string | null; // any other text in the case block
  fileLastCommit: GitCommitRef | null;
  fileUncommitted: boolean; // working tree differs from HEAD for this file
  sourceUrl: string | null; // web link to the file at the current branch, when the remote is known
}

export interface GitCommitRef {
  sha: string;
  shortSha: string;
  author: string;
  date: string; // ISO UTC
  subject: string;
  url: string | null;
}

export interface CaseInventory {
  cases: TestCaseSummary[];
  problems: string[]; // from the repo's own parser (duplicate IDs, missing status, ...)
  testsListedAt: string | null;
  testsError: string | null; // why the test list is unavailable, if it is
  orphanTests: LinkedTest[]; // tests whose title has no known case ID
  loadedAt: string;
}

export interface CountBy {
  key: string;
  count: number;
}

export interface CoverageRow {
  key: string;
  eligible: number; // Approved + Automated
  automated: number; // status Automated
  gap: number; // Approved (eligible but not automated)
  percent: number | null; // null when nothing is eligible
}

export interface CaseMetrics {
  total: number;
  byStatus: CountBy[]; // every known status, plus "Unknown" if any
  byPriority: CountBy[];
  byFeature: CountBy[];
  byRequirement: CountBy[];
  coverage: {
    eligible: number;
    automated: number;
    approvedNotAutomated: number;
    percent: number | null;
    byFeature: CoverageRow[];
    byRequirement: CoverageRow[];
    excluded: { draft: number; needsUpdate: number; deprecated: number; unknown: number };
  };
  discrepancies: {
    automatedWithoutTest: string[];
    testWithoutAutomatedStatus: string[];
  };
}

export type IntegrationState =
  | 'connected' // a real check succeeded
  | 'error' // a real check failed
  | 'configured' // settings present, not checked (or cannot be checked safely)
  | 'not-configured'
  | 'available' // local capability present (git, database, ...), verified
  | 'not-installed' // a dashboard capability that is not built yet
  | 'unverifiable'; // declared, but the dashboard has no way to check it

export interface IntegrationInfo {
  id: string;
  name: string;
  state: IntegrationState;
  summary: string;
  envVars: { name: string; set: boolean; required: boolean }[]; // names only; values are never sent
  setup: string[]; // instructions
  checkable: boolean; // POST /api/integrations/:id/check is supported
  checkNote: string | null; // why it cannot be checked, or what the check does
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface Overview {
  generatedAt: string;
  repo: { branch: string | null; headSha: string | null; dirtyFiles: number; remoteUrl: string | null };
  cases: CaseMetrics;
  caseProblems: string[];
  pendingCaseChanges: string[]; // test-cases files with uncommitted edits (awaiting review/git add)
  latestRun: (RunSummary & { byProject: ProjectCounts[]; failedResults: ResultRow[] }) | null; // null = no run recorded
  runsRecorded: number;
  rawResultFiles: number; // files now in allure-results/
  agents: AgentMetrics | null; // null = no agent event recorded yet
  agentCollector: CollectorStatus;
  integrations: IntegrationInfo[];
  recentCommits: GitCommitRef[];
}

export interface ApiError {
  error: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Agent activity (Phase 3). Everything here is derived from events recorded by .claude/hooks/agent-events.mjs.
// ---------------------------------------------------------------------------------------------------------------

/** The repository's subagents (.claude/agents/*.md). The brief's "Helper" is the healer. */
export const MONITORED_AGENTS = [
  {
    name: 'test-case-writer',
    label: 'Test case writer',
    role: 'Requirement → plain-English Draft cases (Gate 1 input)',
  },
  { name: 'playwright-test-planner', label: 'Planner', role: 'Explores the live app and plans scenarios' },
  {
    name: 'playwright-test-generator',
    label: 'Generator',
    role: 'Plans (PLAN-ONLY) and writes specs / page objects (BUILD)',
  },
  { name: 'playwright-test-healer', label: 'Healer ("Helper")', role: 'Diagnoses failing tests; proposes fixes only' },
] as const;

/** Observed state of one subagent run. "unknown" = it started but no end event arrived (session ended or went quiet). */
export type ExecutionStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'unknown';

/**
 * Observed state of a workflow (one slash-command run, or the agent activity of a session without a command):
 * running · waiting_approval (a gate question is open) · waiting_user (Claude finished its turn) ·
 * ended (session ended or the next command started) · unknown (no events for a long time while running).
 * There is no "completed/failed" for a workflow: the hook cannot see the outcome, only the steps.
 */
export type WorkflowStatus = 'running' | 'waiting_approval' | 'waiting_user' | 'ended' | 'unknown';

/** Card status of one agent: from its latest execution; "not_observed" = no event for it was ever recorded. */
export type AgentCardStatus = 'idle' | 'queued' | 'running' | 'unknown' | 'not_observed';

export interface ToolCall {
  toolExecutionId: string;
  executionId: string | null; // null = called by the main thread
  toolName: string;
  status: 'started' | 'completed' | 'failed';
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  inputSummary: string | null;
  errorMessage: string | null;
}

export type ArtifactGitState = 'committed' | 'staged' | 'modified' | 'untracked' | 'deleted' | 'unknown';

export interface ArtifactInfo {
  path: string;
  kind: string;
  toolName: string | null;
  executionId: string | null;
  workflowId: string | null;
  observedAt: string;
  /** Live from `git status`: what has happened to the file since. */
  gitState: ArtifactGitState;
}

export interface AgentExecution {
  executionId: string;
  agentId: string | null;
  agentName: string;
  workflowId: string | null;
  sessionId: string | null;
  status: ExecutionStatus;
  statusReason: string | null;
  taskSummary: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  toolCalls: number;
  toolFailures: number;
  retries: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  model: string | null;
  lastError: string | null;
  jiraIssueId: string | null;
}

export interface AgentExecutionDetail extends AgentExecution {
  tools: ToolCall[];
  artifacts: ArtifactInfo[];
  pagesVisited: string[]; // browser_navigate URLs (query strings removed)
  filesRead: string[]; // repo files the agent read (Read/Grep/Glob paths)
}

export interface AgentCard {
  name: string;
  label: string;
  role: string;
  status: AgentCardStatus;
  current: AgentExecution | null; // queued or running
  last: AgentExecution | null; // latest finished (or unknown) execution
  totals: {
    runs: number;
    completed: number;
    failed: number;
    cancelled: number;
    unknown: number;
    avgDurationMs: number | null;
  };
}

export interface WorkflowSummary {
  workflowId: string;
  sessionId: string | null;
  command: string | null; // /new-requirement, /agentic-test, /heal-tests; null = session without a command
  jiraIssueId: string | null;
  branch: string | null;
  status: WorkflowStatus;
  statusReason: string | null;
  currentStage: string | null;
  startedAt: string | null;
  endedAt: string | null;
  lastEventAt: string | null;
  agents: string[];
  executions: number;
  approvalsPending: number;
}

export interface TimelineEvent {
  seq: number;
  eventId: string;
  ts: string;
  eventType: string;
  agentName: string | null;
  executionId: string | null;
  toolName: string | null;
  status: string | null;
  durationMs: number | null;
  summary: string | null;
  artifactPath: string | null;
  errorMessage: string | null;
  gitCommitSha: string | null;
  pullRequestUrl: string | null;
}

export interface ApprovalRecord {
  approvalId: number;
  workflowId: string | null;
  gate: string | null;
  header: string | null;
  question: string | null;
  options: string[];
  decision: string | null; // the answer as given; null while pending
  actor: string | null; // never a name the hook did not see
  requestedAt: string | null;
  decidedAt: string | null;
}

/** One step of the expected lifecycle and whether an event for it was recorded. */
export interface StageCheck {
  stage: string;
  observed: boolean;
  at: string | null;
  detail: string | null;
}

export interface WorkflowDetail {
  workflow: WorkflowSummary;
  stages: StageCheck[];
  executions: AgentExecution[];
  approvals: ApprovalRecord[];
  artifacts: ArtifactInfo[];
  timeline: TimelineEvent[];
}

export interface CollectorStatus {
  hookInstalled: boolean; // agent-events.mjs is wired in .claude/settings.json
  spoolDir: string; // repo-relative
  spoolFiles: number;
  totalEvents: number;
  lastEventAt: string | null; // newest event timestamp
  lastIngestAt: string | null;
  ingestErrors: number;
  lastIngestError: string | null;
}

export interface AgentMetrics {
  workflows: number;
  workflowsRunning: number;
  workflowsEnded: number;
  executions: number;
  executionsCompleted: number;
  executionsFailed: number;
  running: number;
  pendingApprovals: number;
  avgExecutionMs: number | null;
  successRate: number | null; // completed / (completed + failed + cancelled), null when none finished
}

/** Pushed on /api/events/stream after each ingest. */
export interface LiveUpdate {
  seq: number; // highest event seq in this update
  sessions: string[];
  eventTypes: string[];
  at: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Test runs (Phase 4). Snapshotted from allure-results/ after each run; runs started from the dashboard.
// ---------------------------------------------------------------------------------------------------------------

/** Allure's statuses. "skipped" also covers tests that did not run because the run stopped early. */
export type ResultStatus = 'passed' | 'failed' | 'broken' | 'skipped' | 'unknown';
export type RunTrigger = 'local' | 'dashboard' | 'agent' | 'ci';

export interface StatusCounts {
  total: number;
  passed: number;
  failed: number;
  broken: number;
  skipped: number;
  flaky: number; // passed after at least one failed attempt (also counted in passed)
}

export interface RunSummary extends StatusCounts {
  runId: string;
  source: 'local' | 'github-actions';
  trigger: RunTrigger;
  /** The GitHub Actions run, for runs imported from CI. */
  ciRunUrl: string | null;
  status: 'complete' | 'interrupted';
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  projects: string[];
  environment: string | null;
  baseUrl: string | null;
  branch: string | null;
  commitSha: string | null;
  contextNote: string | null; // where branch / commit / trigger came from, or why they are unknown
  workflowId: string | null;
  ingestedAt: string;
  passRate: number | null; // passed ÷ (passed + failed + broken) × 100; skipped left out; null when none ran
  /** v2 Phase 5: the build this run executed; null when its commit was not recorded. */
  buildId?: string | null;
  buildNo?: number | null;
  buildCodeState?: 'committed' | 'uncommitted' | null;
}

export interface ProjectCounts extends StatusCounts {
  project: string;
}

export interface ResultRow {
  resultId: number;
  runId: string;
  caseId: string | null;
  title: string;
  specFile: string | null;
  project: string;
  status: ResultStatus;
  attempts: number;
  flaky: boolean;
  durationMs: number | null;
  errorMessage: string | null;
  tags: string[];
}

export interface AttemptInfo {
  uuid: string;
  status: ResultStatus;
  startedAt: string | null;
  durationMs: number | null;
  errorMessage: string | null;
}

export interface RunArtifact {
  artifactId: number;
  kind: string; // html | junit | traceability | allure-results | screenshot | video | trace | error-context | other
  name: string;
  location: string; // repo-relative path
  available: boolean; // re-checked on every request: the next run deletes most of these
  url: string | null; // dashboard URL to open it, when it can be served
  sizeBytes: number | null;
}

export interface ResultDetail extends ResultRow {
  errorTrace: string | null;
  attemptList: AttemptInfo[];
  artifacts: RunArtifact[];
  history: { runId: string; startedAt: string | null; status: ResultStatus; attempts: number }[];
}

export interface RunDetail {
  run: RunSummary;
  byProject: ProjectCounts[];
  results: ResultRow[];
  reports: RunArtifact[];
  /** What each browser project ran on (v2 Phase 7); empty when the run did not record it. */
  runtime?: RunRuntime[];
}

/** One report file the framework writes, and whether it belongs to a recorded run. */
export interface ReportFile {
  kind:
    | 'playwright-html'
    | 'junit'
    | 'traceability'
    | 'jira-results'
    | 'allure-results'
    | 'allure-report'
    | 'allure-single';
  name: string;
  location: string;
  available: boolean;
  modifiedAt: string | null;
  sizeBytes: number | null;
  url: string | null; // open in the dashboard (sandboxed), when it can be served
  runId: string | null; // the recorded run it was written by (modified within that run's window)
  note: string | null; // e.g. "written after the latest recorded run: may be from a test listing"
  summary: Record<string, number | string> | null; // JUnit totals, result-file count, ...
}

export interface RunnerCase {
  caseId: string;
  title: string;
  feature: string;
  priority: string | null;
  status: string;
  tests: { title: string; file: string; projects: string[]; changesData: boolean }[];
}

export interface RunnerState {
  enabled: boolean;
  reason: string | null; // why it is disabled
  projects: string[];
  active: DashboardRunInfo | null;
  last: DashboardRunInfo | null;
  externalRunActive: boolean; // allure-results is being written by a run the dashboard did not start
}

export interface DashboardRunInfo {
  dashboardRunId: string;
  status: 'running' | 'finished' | 'failed-to-start' | 'cancelled';
  requestedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  exitCode: number | null;
  project: string;
  caseIds: string[];
  allowData: boolean;
  command: string; // the argument list, for display
  output: string[]; // last lines, redacted
  runId: string | null;
  error: string | null;
}

export interface RunPlan {
  project: string;
  caseIds: string[];
  command: string;
  tests: { title: string; file: string; changesData: boolean }[];
  excludedDataTests: { title: string; file: string }[]; // left out because data changes were not allowed
  dataTests: { title: string; file: string }[]; // will change shared demo data (only when allowed)
  warnings: string[];
  /** The Application URL of the cases' requirement, passed to the run as BASE_URL. Null/absent = .env's BASE_URL. */
  baseUrl?: string | null;
}

export interface RunAnalytics {
  runs: (RunSummary & { byProject: ProjectCounts[] })[];
  mostFailing: { caseId: string | null; title: string; project: string; failures: number; runs: number }[];
  flaky: { caseId: string | null; title: string; project: string; flakyRuns: number; runs: number }[];
  slowest: { caseId: string | null; title: string; project: string; avgMs: number; maxMs: number; runs: number }[];
}

// ---------------------------------------------------------------------------------------------------------------
// Code changes, GitHub, Jira and traceability (Phase 5). Local git is read live (read-only commands); GitHub and
// Jira data exist only after a sync against the real API succeeded, and are never inferred.
// ---------------------------------------------------------------------------------------------------------------

/** Which part of the framework a repository path belongs to (decides how a change is traced to tests). */
export type FileArea =
  | 'spec'
  | 'page-object'
  | 'component'
  | 'flow'
  | 'fixture'
  | 'data'
  | 'util'
  | 'framework-config'
  | 'test-case'
  | 'requirement'
  | 'ci'
  | 'agent-workflow'
  | 'dashboard'
  | 'other';

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';

export interface CommitInfo extends GitCommitRef {
  merge: boolean;
  /** From GitHub's own merge message "Merge pull request #N from owner/branch"; null for other commits. */
  pullRequest: { number: number; branch: string | null } | null;
  files: { path: string; oldPath: string | null; kind: ChangeKind; area: FileArea }[];
}

export interface BranchStatus {
  branch: string | null; // null = detached HEAD
  headSha: string | null;
  base: string | null; // the default branch compared against ("main"), null when none was found
  ahead: number | null; // commits on this branch that are not on base
  behind: number | null;
  upstream: string | null; // e.g. origin/feat-x; null when the branch tracks nothing
  upstreamAhead: number | null; // local commits not pushed (as of the last fetch)
  upstreamBehind: number | null;
  uncommitted: number;
}

export interface RepoActivity {
  generatedAt: string;
  branch: BranchStatus;
  commits: CommitInfo[];
}

export type ImpactSource = 'working' | 'branch' | 'commit' | 'range';

/**
 * How strongly a change reaches a test, strongest first:
 * - direct: the test's own lines (or its spec file's shared setup) changed
 * - uses-changed-member: the spec calls a page-object member whose lines changed
 * - uses-changed-file: the spec reaches the changed file through imports or fixtures, but no changed member name
 *   appears in it (the change may still matter: constructors, helpers, shared setup)
 * - framework-wide: config or fixtures every test depends on changed
 */
export type ImpactLevel = 'direct' | 'uses-changed-member' | 'uses-changed-file' | 'framework-wide';
/** A case is also affected when its own text or its requirement section changed. */
export type CaseImpactLevel = ImpactLevel | 'case-text' | 'requirement-section';

export interface ImpactReason {
  level: CaseImpactLevel;
  changedFile: string;
  /** Path from the change to the test, e.g. ["src/pages/LoginPage.ts", "fixture loginPage", "tests/auth/sign-in.spec.ts"]. */
  chain: string[];
  /** Changed member names found in the spec (uses-changed-member only). */
  members: string[];
}

export interface ImpactedFile {
  path: string;
  oldPath: string | null;
  kind: ChangeKind;
  area: FileArea;
  /** Changed line ranges in the new version; null = the whole file (added, deleted, untracked or binary). */
  ranges: [number, number][] | null;
  /** Members (methods, locators) of a page object, component or flow whose lines changed. */
  members: string[];
  tests: number; // tests this file reaches
  cases: number;
  note: string | null;
}

export interface LatestCaseResult {
  project: string;
  status: ResultStatus;
  flaky: boolean;
  runId: string;
  startedAt: string | null;
}

export interface ImpactedTest {
  title: string;
  file: string;
  line: number;
  projects: string[];
  caseId: string | null;
  level: ImpactLevel;
  reasons: ImpactReason[];
}

export interface ImpactedCase {
  id: string;
  title: string;
  status: string | null;
  priority: string | null;
  file: string;
  line: number;
  level: CaseImpactLevel;
  reasons: ImpactReason[];
  tests: number;
  latest: LatestCaseResult[];
  /** Approved or Automated with a test: can be picked in the Run tests control. */
  runnable: boolean;
}

export interface ImpactReport {
  source: ImpactSource;
  label: string;
  base: string | null; // what the changes are compared with
  commit: CommitInfo | null; // source = commit
  generatedAt: string;
  files: ImpactedFile[];
  tests: ImpactedTest[];
  cases: ImpactedCase[];
  /** What this analysis cannot see, said plainly. */
  limits: string[];
  testsError: string | null;
}

export interface PullRequestInfo {
  number: number;
  title: string;
  author: string | null;
  state: string; // open | closed
  merged: boolean;
  draft: boolean;
  headBranch: string | null;
  baseBranch: string | null;
  url: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  mergedAt: string | null;
  requestedReviewers: string[];
  reviews: { user: string | null; state: string; submittedAt: string | null }[];
  jiraKeys: string[]; // only with JIRA_PROJECT set, from the branch name and title
}

export interface CiRunInfo {
  id: number;
  name: string | null;
  workflowPath: string | null;
  event: string | null;
  status: string | null;
  conclusion: string | null;
  branch: string | null;
  sha: string | null;
  attempt: number | null;
  actor: string | null;
  url: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  artifacts: { name: string; sizeBytes: number | null; expired: boolean; expiresAt: string | null }[] | null;
}

/** Shared shape of the GitHub and Jira views: whether the data is real and how fresh it is. */
export interface ExternalStatus {
  state: IntegrationState;
  configured: boolean;
  reason: string | null; // why nothing can be fetched, or the last sync error
  syncedAt: string | null; // last successful sync
  lastAttemptAt: string | null;
}

export interface GitHubView extends ExternalStatus {
  repo: string | null; // owner/name from origin
  pullRequests: PullRequestInfo[];
  ciRuns: CiRunInfo[];
}

export interface JiraIssueInfo {
  key: string;
  summary: string | null;
  type: string | null;
  status: string | null;
  priority: string | null;
  assignee: string | null;
  url: string | null;
  updatedAt: string | null;
  labels: string[];
  parentKey: string | null;
  links: {
    key: string;
    type: string;
    direction: 'inward' | 'outward';
    status: string | null;
    issueType: string | null;
  }[];
  foundBy: 'project-search' | 'reference';
  syncedAt: string;
}

/** A Jira key named somewhere in the repository, and where. */
export interface JiraReference {
  key: string;
  where: { kind: 'case-requirement' | 'branch' | 'commit' | 'pull-request' | 'workflow'; ref: string }[];
}

export interface JiraView extends ExternalStatus {
  baseUrl: string | null;
  project: string | null;
  issues: JiraIssueInfo[];
  references: JiraReference[];
  referenceNote: string | null; // why references could not be collected
}

export interface RequirementSection {
  name: string;
  line: number | null; // heading line in the requirement document
  caseFiles: string[];
  cases: number;
  eligible: number; // Approved + Automated
  automated: number;
  passing: number; // cases whose latest results all passed
  failing: number; // cases with a latest failed or broken result
}

export interface RequirementInfo {
  id: string;
  kind: 'document' | 'jira' | 'unknown';
  doc: string | null; // repo-relative requirement snapshot
  title: string | null;
  jira: { status: string | null; summary: string | null; url: string | null } | null;
  sections: RequirementSection[];
  cases: number;
  eligible: number;
  automated: number;
  passing: number;
  failing: number;
  notRun: number; // eligible cases with no recorded result
}

export interface TraceRow {
  requirement: string | null;
  section: string | null;
  feature: string;
  featureTitle: string;
  caseId: string;
  caseTitle: string;
  status: string | null;
  priority: string | null;
  caseFile: string;
  caseLine: number;
  approved: string | null;
  tests: { title: string; file: string; line: number }[];
  latest: LatestCaseResult[];
  /** Last commit that changed the case's spec file(s), and the pull request that merged it, when known. */
  lastChange: (GitCommitRef & { pullRequest: number | null; file: string }) | null;
  specUncommitted: boolean;
}

export interface Traceability {
  generatedAt: string;
  latestRunAt: string | null;
  requirements: RequirementInfo[];
  rows: TraceRow[];
  gaps: {
    approvedWithoutTest: string[];
    automatedNeverRun: string[];
    failingLatest: string[];
    testsWithoutCase: LinkedTest[];
  };
  defectsNote: string;
  testsError: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Phase 6: failure intelligence, agent analytics, audit and approvals
// ---------------------------------------------------------------------------------------------------------------------

/** Evidence-based failure categories. "product" is never chosen by a rule: it needs a person's triage. */
export type FailureCategory =
  'network' | 'environment' | 'locator' | 'timeout' | 'test-data' | 'assertion' | 'automation' | 'product' | 'unknown';

export interface FailureOccurrence {
  resultId: number;
  runId: string;
  runStartedAt: string | null;
  caseId: string | null;
  title: string;
  project: string;
  status: string;
  message: string | null;
}

export interface FailureGroup {
  signatureId: number;
  category: FailureCategory;
  /** The rule that chose the category, in words (explainability). */
  rule: string;
  fingerprint: string;
  sampleMessage: string | null;
  /** Lines quoted from the error (Expected/Received, Locator, the failing source line): evidence, not interpretation. */
  evidence: string[];
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  runs: number;
  tests: { caseId: string | null; title: string; project: string; historyKey: string | null }[];
  projects: string[];
  /** Per affected test: did its latest recorded result pass? null when it has not run since. */
  passedSince: number;
  /** Affected tests with no recorded result after their last failure in this group. */
  notRunSince: number;
  latest: FailureOccurrence[];
  /** Build numbers of the runs it happened in (runs without a known build are left out). */
  builds: number[];
  /** Agent workflows whose recorded test command produced those runs. */
  workflows: string[];
  /** Features of the affected cases. */
  features: string[];
  /** A starting point for a person, by category: a suggestion, not a diagnosis. */
  suggestion: string;
  /** An affected test also passed in other runs (it is in the intermittent list). */
  alsoPasses: boolean;
  /** Defects linked to this failure, or to one of its cases. */
  defects: { ref: string; via: 'failure' | 'case' }[];
}

export interface IntermittentTest {
  caseId: string | null;
  title: string;
  project: string;
  /** Oldest first, one entry per recorded run that ran the test. */
  sequence: { runId: string; startedAt: string | null; status: string; retried: boolean; buildNo: number | null }[];
  failures: number;
  passes: number;
  /** Times the status changed between consecutive runs. */
  flips: number;
  /** flips / (runs - 1): 1 means the status changed every run. */
  flakeRate: number;
  firstFailAt: string | null;
  lastFailAt: string | null;
  /** Passes that needed a retry. */
  retriedPasses: number;
  lastStatus: string;
  failedOnBuilds: number[];
}

export interface RetriedPass {
  resultId: number;
  runId: string;
  runStartedAt: string | null;
  caseId: string | null;
  title: string;
  project: string;
  attempts: number;
  attemptMessage: string | null;
  category: FailureCategory;
  rule: string;
}

export interface FailureIntelligence {
  generatedAt: string;
  runsConsidered: number;
  failedResults: number;
  groups: FailureGroup[];
  byCategory: { category: FailureCategory; occurrences: number; groups: number }[];
  /** Per run, oldest first: failures by category. */
  perRun: { runId: string; startedAt: string | null; counts: Partial<Record<FailureCategory, number>> }[];
  intermittent: IntermittentTest[];
  retriedPasses: RetriedPass[];
  rules: { category: FailureCategory; rule: string }[];
}

export interface AgentAnalyticsRow {
  agentName: string;
  executions: number;
  completed: number;
  failed: number;
  cancelled: number;
  unknown: number;
  running: number;
  successRate: number | null; // completed / finished, %
  avgDurationMs: number | null;
  medianDurationMs: number | null;
  toolCalls: number;
  toolFailures: number;
  /** Token totals over executions that reported them; withTokens says how many did. */
  inputTokens: number | null;
  outputTokens: number | null;
  withTokens: number;
  models: string[];
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface ToolAnalyticsRow {
  toolName: string;
  calls: number;
  completed: number;
  failed: number;
  unfinished: number;
  avgDurationMs: number | null;
  lastError: string | null;
  lastFailedAt: string | null;
}

export interface AgentAnalytics {
  generatedAt: string;
  events: number;
  agents: AgentAnalyticsRow[];
  tools: ToolAnalyticsRow[];
  /** Executions per day (UTC), oldest first. */
  perDay: { day: string; executions: number; failed: number }[];
}

export interface AuditEventRow {
  auditId: number;
  ts: string;
  action: string;
  actor: string;
  actorKind: string;
  source: string;
  workflowId: string | null;
  subject: string | null;
  prevState: string | null;
  newState: string | null;
  detail: string | null;
}

export interface AuditEvents {
  events: AuditEventRow[];
  total: number;
  actions: string[];
  sources: string[];
}

export interface GateApproval {
  approvalId: number;
  workflowId: string | null;
  sessionId: string | null;
  command: string | null;
  gate: string | null;
  header: string | null;
  question: string | null;
  options: string[];
  decision: string | null;
  actor: string | null;
  requestedAt: string | null;
  decidedAt: string | null;
  state: 'pending' | 'answered' | 'no-answer';
}

export interface CaseApproval {
  caseId: string;
  title: string;
  status: string | null;
  file: string;
  line: number;
  /** The "Approved:" field exactly as written. */
  approvedField: string | null;
  /** Parsed only when the field has the documented "<name>, <YYYY-MM-DD>" shape. */
  approver: string | null;
  approvedOn: string | null;
  /** Inconsistencies between the status and the approval field; empty when none. */
  issues: string[];
  fileUncommitted: boolean;
}

export interface Approvals {
  generatedAt: string;
  gates: GateApproval[];
  gateCounts: { pending: number; answered: number; noAnswer: number };
  hookInstalled: boolean;
  cases: CaseApproval[];
  caseCounts: {
    recorded: number; // approval field filled with name and date
    approvedStatus: number; // status Approved or Automated
    missingApproval: number; // status Approved/Automated but no approval recorded
    otherIssues: number;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Phase 7: CI result import
// ---------------------------------------------------------------------------------------------------------------------

export type CiImportOutcome = 'imported' | 'no-artifacts' | 'expired' | 'no-results' | 'error';

export interface CiImportResult {
  ciRunId: number;
  runId: string;
  workflow: string | null;
  url: string | null;
  createdAt: string | null;
  outcome: CiImportOutcome;
  results: number;
  message: string;
}

export interface CiImportStatus {
  configured: boolean;
  reason: string | null;
  /** When GitHub Refresh last listed the workflow runs; the import works from that list. */
  listedAt: string | null;
  pending: number;
  imported: number;
  recent: (CiImportResult & { importedAt: string })[];
  /** The scheduled update (refresh + import while the dashboard runs); null when DASHBOARD_CI_SYNC=off. */
  autoSync: CiAutoSyncInfo | null;
}

export interface CiAutoSyncInfo {
  enabled: true;
  intervalMinutes: number;
  lastAt: string | null;
  lastOk: boolean | null;
  lastMessage: string | null;
  nextAt: string | null;
}

// --- v2 Phase 1: people and Requirement Studio ------------------------------------------------------------------------
export type UserRole = 'test_lead' | 'senior_qa' | 'tester';

export interface CurrentUser {
  userId: number;
  username: string;
  displayName: string;
  role: UserRole;
  roleLabel: string;
  permissions: string[];
}

export interface AuthState {
  user: CurrentUser | null;
  /** False until someone creates the first account with `npm run dashboard:users`. */
  accountsExist: boolean;
}

export interface PersonRef {
  userId: number;
  displayName: string;
  role: UserRole;
}

export type RequirementState = 'active' | 'paused' | 'cancelled';
export type StageStatus = 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'blocked' | 'skipped';

export interface LifecycleStage {
  key: string;
  ordinal: number;
  label: string;
  status: StageStatus;
  ownerKind: 'human' | 'agent' | 'system';
  owner: string | null;
  startedAt: string | null;
  completedAt: string | null;
  note: string | null;
}

export interface RequirementSummary {
  reqId: string;
  title: string;
  project: string;
  feature: string | null;
  jiraKey: string | null;
  /** The build this requirement is tested against; dashboard-started runs use it as BASE_URL. Null = .env's BASE_URL. */
  appUrl: string | null;
  state: RequirementState;
  currentVersion: number;
  testLead: PersonRef | null;
  createdBy: PersonRef;
  createdAt: string;
  updatedAt: string;
  currentStage: { key: string; label: string; status: StageStatus } | null;
  stagesDone: number;
  stagesTotal: number;
}

export interface RequirementVersionInfo {
  version: number;
  sourceKind: 'file' | 'text' | 'jira';
  docName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  hasOriginal: boolean;
  textChars: number;
  textNote: string | null;
  changeNote: string | null;
  uploadedBy: PersonRef;
  uploadedAt: string;
}

export interface RequirementAuditEntry {
  auditId: number;
  ts: string;
  action: string;
  actor: string;
  actorKind: string;
  prevState: string | null;
  newState: string | null;
  detail: string | null;
  reason: string | null;
}

export interface RequirementDetail extends RequirementSummary {
  versions: RequirementVersionInfo[];
  stages: LifecycleStage[];
  activity: RequirementAuditEntry[];
  /** Playwright MCP tool calls by agent command for this requirement (from the event hook). */
  mcpCalls: { planner: number; caseWriter: number; generator: number; healer: number };
}

export interface RequirementVersionText {
  reqId: string;
  version: number;
  docName: string;
  text: string;
  textNote: string | null;
}

// --- v2 Phase 2: analysis, test plan, test cases, timeline ------------------------------------------------------------------
export type ReviewDecisionKind = 'approve' | 'reject' | 'request_changes' | 'comment';

export interface ReviewDecisionInfo {
  decisionId: number;
  kind: 'analysis' | 'plan' | 'case';
  artifactId: string;
  version: number;
  contentHash: string | null;
  decision: ReviewDecisionKind;
  comment: string | null;
  at: string;
  by: string;
  byRole: string;
}

export interface LinkedAgentRun {
  workflowId: string;
  command: string;
  status: string;
  statusReason: string | null;
  startedAt: string | null;
  endedAt: string | null;
  executions: {
    executionId: string;
    agentName: string;
    status: string;
    toolCalls: number;
    toolFailures: number;
    startedAt: string | null;
    endedAt: string | null;
  }[];
  files: { path: string; kind: string | null }[];
  /** The dashboard run behind this workflow, when the dashboard started it (Agent Execution Manager). */
  agentRunId?: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Agent Execution Manager: Claude Code runs started from the dashboard
// ---------------------------------------------------------------------------------------------------------------------

export type AgentRunStatus = 'running' | 'completed' | 'needs_human' | 'failed' | 'cancelled' | 'interrupted';

export interface AgentRunDenial {
  tool: string;
  target: string;
  /** The refusal text returned to the agent (a gate hook's reason, or the don't-ask notice). */
  reason: string | null;
  /** A write, shell command, question or gate: a person has to act. */
  needsPerson: boolean;
  /** The agent wrote the same file successfully later (it fixed what a hook refused); not blocking. */
  resolved?: boolean;
}

export interface AgentRunInfo {
  agentRunId: string;
  sessionId: string;
  reqId: string;
  command: string;
  label: string;
  status: AgentRunStatus;
  requestedBy: string;
  requestedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  stageKey: string;
  stageStatusAtStart: string | null;
  rerunOf: string | null;
  model: string | null;
  numTurns: number | null;
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  resultSubtype: string | null;
  /** The agent's final message (redacted). */
  resultText: string | null;
  error: string | null;
  permissionDenials: AgentRunDenial[];
  /** Files that differ from how they were when the run started (git working tree). */
  filesChanged: { path: string; change: string; area: string }[];
  /** Activity log lines (redacted); empty in lists. */
  log: string[];
  cancelledBy: string | null;
  /** The workflow the event hook recorded for this run's session, once its events arrived. */
  workflowId: string | null;
  gitBranch: string | null;
  gitHead: string | null;
  /** Continue this session by hand, where a person can answer the prompts. */
  resumeCommand: string;
  /** Generator and healer: which step this run was (plan = Gate 2 plan, build = build the approved plan, heal). */
  phase: 'plan' | 'build' | 'heal' | null;
  /** A build: the automation plan proposal it built. */
  planProposalId: number | null;
  /** What it handed to people, once it ended. */
  proposals: { written: number; pending: number; invalid: number; plan: boolean } | null;
  /** Playwright MCP tool calls recorded by the event hook for this run. Zero = no live-app exploration. */
  mcpToolCalls: number;
}

export type AgentProposalKind = 'automation_plan' | 'edit' | 'case_status';
export type AgentProposalStatus = 'pending' | 'approved' | 'applied' | 'rejected' | 'changes_requested' | 'invalid';

/** A decision a dashboard-started generator or healer run hands to people (instead of asking in a chat). */
export interface AgentProposalInfo {
  proposalId: number;
  agentRunId: string;
  reqId: string;
  command: string;
  seq: number;
  kind: AgentProposalKind;
  title: string;
  /** edit: locator | test-logic | expected-value | app-defect | fixme | fail | plan */
  category: string | null;
  reason: string | null;
  evidence: string | null;
  /** automation_plan: the plan in Markdown. */
  body: string | null;
  /** edit: the file to change; case_status: the spec that automates the case. */
  filePath: string | null;
  oldText: string | null;
  newText: string | null;
  caseId: string | null;
  caseIds: string[];
  affects: string[];
  /** Existing locator lines in src/pages/ that the edit changes or removes. */
  changedLocators: string[];
  /** What a decision must name: the person approves exactly this. */
  contentHash: string;
  status: AgentProposalStatus;
  /** invalid: why the dashboard refused it. */
  statusReason: string | null;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  comment: string | null;
  /** A pending edit that can no longer be applied as written, and why. */
  problem: string | null;
}

export interface AgentProposalsView {
  proposals: AgentProposalInfo[];
  /** May the signed-in person decide proposals (code.review)? */
  canDecide: boolean;
}

export interface AgentRunsState {
  enabled: boolean;
  reason: string | null;
  active: AgentRunInfo | null;
  timeoutMinutes: number;
  maxBudgetUsd: number | null;
}

export interface AgentCommandEligibility {
  command: string;
  label: string;
  stage: string;
  stageStatus: string | null;
  writes: string;
  enabled: boolean;
  allowed: boolean;
  reasons: string[];
  warnings: string[];
  /** Generator and healer: which step a run started now would be. */
  phase: 'plan' | 'build' | 'heal' | null;
  phaseLabel: string | null;
  /** The generator's latest automation plan proposal. */
  plan: {
    proposalId: number;
    agentRunId: string;
    status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
    decidedBy: string | null;
    decidedAt: string | null;
    comment: string | null;
    ready: boolean;
    stale: boolean;
    built: boolean;
  } | null;
  /** Proposals of earlier runs of this command still waiting for a decision. */
  pendingProposals: number;
}

export interface RequirementAgentCommands {
  reqId: string;
  state: AgentRunsState;
  /** May the signed-in person start agent runs (agents.start)? */
  canStart: boolean;
  commands: AgentCommandEligibility[];
  runs: AgentRunInfo[];
}

export interface PlanView {
  reqId: string;
  file: string;
  exists: boolean;
  command: string;
  status: string | null;
  approved: string | null;
  version: number | null;
  contentHash: string | null;
  text: string | null;
  sections: { name: string; present: boolean; items: number }[];
  scenarios: number;
  reviewHistory: string[];
  approvedHash: string | null;
  approvedVersion: number | null;
  changedAfterApproval: boolean;
  versions: { version: number; contentHash: string; firstSeenAt: string; decisions: string[] }[];
  runs: LinkedAgentRun[];
  decisions: ReviewDecisionInfo[];
}

export interface PlanVersionText {
  version: number;
  contentHash: string;
  content: string;
  firstSeenAt: string;
}

export interface CaseReview {
  id: string;
  title: string;
  status: string | null;
  priority: string | null;
  criticality: string | null;
  file: string;
  version: number;
  contentHash: string;
  approvedHash: string | null;
  changedAfterApproval: boolean;
  settled: boolean;
  content: string;
  lastDecision: { decision: string; at: string; by: string; comment: string | null } | null;
}

export interface CasesView {
  reqId: string;
  command: string;
  stageStatus: StageStatus;
  cases: CaseReview[];
  counts: { total: number; approved: number; rejected: number; open: number; changedAfterApproval: number };
  runs: LinkedAgentRun[];
  decisions: ReviewDecisionInfo[];
  /** Null until a Test Lead locks the scope. Once set, /automate-requirement can start with the open cases left as Draft. */
  scopeLock: { lockedAt: string; lockedBy: string | null } | null;
}

// Pending Push view: reviewed code ready to ship as a pull request (v2 Phase 11)
export interface PendingPushFile {
  path: string;
  changeType: 'added' | 'modified' | 'deleted' | 'unchanged';
  approvedBy: string | null;
  approvedAt: string | null;
  comment: string | null;
}

export interface PendingPushItem {
  reqId: string;
  title: string;
  sourceBranch: string | null;
  headSha: string | null;
  files: PendingPushFile[];
  existingPr: {
    prNumber: number | null;
    url: string | null;
    status: string;
    targetBranch: string;
  } | null;
}

export interface PendingPushView {
  sourceBranch: string | null;
  headSha: string | null;
  targetBranches: string[];
  defaultTarget: string | null;
  items: PendingPushItem[];
  ghStatus: { ok: boolean; message: string };
}

export interface PullRequestCreated {
  prNumber: number | null;
  url: string;
  targetBranch: string;
  sourceBranch: string;
  status: 'open' | 'draft';
}

export interface CaseVersionText {
  caseId: string;
  version: number;
  contentHash: string;
  content: string;
  firstSeenAt: string;
}

export interface AnalysisView {
  reqId: string;
  version: number;
  stageStatus: StageStatus;
  snapshotFile: string;
  snapshotExists: boolean;
  decisions: ReviewDecisionInfo[];
}

export interface TimelineStage extends LifecycleStage {
  runs: LinkedAgentRun[];
  decisions: ReviewDecisionInfo[];
  artifacts: string[];
}

// ---------------------------------------------------------------------------------------------------------------------
// v2 Phase 3: governance (permissions, change requests, approval audit)
// ---------------------------------------------------------------------------------------------------------------------

export interface PermissionCell {
  granted: boolean;
  byDefault: boolean;
  /** A Test Lead may switch it (never for Test Lead; only within the roles the permission may go to). */
  changeable: boolean;
  changed: { at: string; reason: string } | null;
}

export interface PermissionMatrix {
  roles: { role: UserRole; label: string; rank: number }[];
  permissions: { key: string; label: string; group: string; roles: Record<UserRole, PermissionCell> }[];
  history: {
    changeId: number;
    role: UserRole;
    permission: string;
    label: string;
    granted: boolean;
    at: string;
    by: string;
    reason: string;
  }[];
  people: (PersonRef & { username: string })[] | null;
}

export type ChangeRequestStatus = 'open' | 'approved' | 'rejected' | 'withdrawn';

export interface ChangeRequestInfo {
  crId: number;
  reqId: string;
  kind: 'plan' | 'case';
  artifactId: string;
  baseVersion: number;
  baseHash: string;
  /** The text the requester looked at (from the stored version). */
  baseContent: string | null;
  reason: string;
  proposedContent: string | null;
  status: ChangeRequestStatus;
  requestedBy: string;
  requestedByUserId: number;
  requestedByRole: UserRole;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionComment: string | null;
  resultVersion: number | null;
  /** For an open request: the artifact changed since it was raised, so it can only be rejected or withdrawn. */
  outdated: boolean;
}

export interface ChangeRequestsView {
  reqId: string;
  requests: ChangeRequestInfo[];
  counts: Record<ChangeRequestStatus, number>;
}

export interface GovernanceDecision {
  kind: 'review' | 'change_request' | 'permission';
  at: string;
  by: string;
  byRole: UserRole | null;
  action: string;
  subject: string;
  reqId: string | null;
  version: number | null;
  comment: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// v2 Phase 4: automation, code review, quality checks, healer
// ---------------------------------------------------------------------------------------------------------------------

export type CodeReviewStatus =
  'committed' | 'pending' | 'approved' | 'changes_requested' | 'rejected' | 'changed_after_approval';

export interface CodeChangeFile {
  path: string;
  changeType: 'added' | 'modified' | 'deleted' | 'unchanged';
  contentHash: string;
  staged: boolean;
  area: string;
  feature: string | null;
  caseIds: string[];
  reqIds: string[];
  agent: string | null;
  workflowId: string | null;
  command: string | null;
  writtenAt: string | null;
  review: CodeReviewStatus;
  lastDecision: { decision: string; by: string; at: string; comment: string | null } | null;
  qualityRun: number | null;
  /** The requirement's Test Lead, when the file belongs to one requirement. */
  reviewer: string | null;
}

export type QualityCheckStatus = 'pending' | 'running' | 'passed' | 'failed' | 'warning' | 'error' | 'skipped';

export interface QualityRunInfo {
  runId: number;
  reqId: string | null;
  status: 'running' | 'passed' | 'failed' | 'error';
  note: string | null;
  headSha: string | null;
  startedBy: string | null;
  startedAt: string;
  endedAt: string | null;
  checks: {
    key: string;
    label: string;
    status: QualityCheckStatus;
    summary: string | null;
    output: string | null;
    findings: { file: string; line: number | null; message: string }[];
    durationMs: number | null;
  }[];
  files: { path: string; contentHash: string }[];
}

export interface CodeChangesView {
  reqId: string | null;
  files: CodeChangeFile[];
  counts: { added: number; modified: number; deleted: number; unchanged: number; toReview: number; approved: number };
  latestQuality: QualityRunInfo | null;
  qualityRunning: number | null;
}

export interface CodeFileDetail {
  file: CodeChangeFile;
  /** Last commit's version, the staged (last approved) version and the working version; null when there is none. */
  head: string | null;
  index: string | null;
  working: string | null;
  tooLarge: boolean;
  commits: { sha: string; at: string; author: string; subject: string }[];
  reviews: {
    reviewId: number;
    reqId: string | null;
    changeType: string;
    contentHash: string;
    decision: string;
    comment: string | null;
    qualityRun: number | null;
    at: string;
    by: string;
    byRole: string;
  }[];
  agentWrites: {
    workflowId: string | null;
    command: string | null;
    agent: string | null;
    reqId: string | null;
    at: string;
  }[];
}

export interface AutomationFailure {
  caseId: string | null;
  title: string;
  specFile: string | null;
  project: string;
  status: string;
  error: string | null;
  category: FailureCategory | null;
  rule: string | null;
  runId: string;
  runAt: string | null;
}

export interface AutomationView {
  reqId: string;
  command: string;
  healCommand: string;
  cases: {
    id: string;
    title: string;
    status: string | null;
    criticality: string | null;
    priority: string | null;
    tests: { file: string; title: string; projects: string[] }[];
  }[];
  testsError: string | null;
  runs: LinkedAgentRun[];
  healRuns: LinkedAgentRun[];
  failures: AutomationFailure[];
  failuresFromRun: { runId: string; at: string | null; source: string } | null;
}

// --- v2 Phase 5: builds, executions, suites ---------------------------------------------------------------------------
export type TriggerKind = 'scheduled' | 'manual' | 'pull_request' | 'push' | 'other' | 'dashboard' | 'local';

/** One execution (a recorded test run) with what started it. */
export interface BuildExecution {
  runId: string;
  source: 'local' | 'github-actions';
  triggerKind: TriggerKind;
  triggerLabel: string;
  workflowName: string | null;
  workflowPath: string | null;
  ciRunUrl: string | null;
  /** The signed-in person who started a dashboard run. */
  requestedBy: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  branch: string | null;
  environment: string | null;
  baseUrl: string | null;
  projects: string[];
  total: number;
  passed: number;
  failed: number;
  broken: number;
  skipped: number;
  flaky: number;
  passRate: number | null;
  buildId: string | null;
}

export interface BuildInfo {
  buildId: string;
  /** Assigned by the dashboard in the order builds were first seen; not a CI number. */
  buildNo: number;
  commitSha: string;
  codeState: 'committed' | 'uncommitted';
  changedFiles: string[];
  branch: string | null;
  commitSubject: string | null;
  commitAuthor: string | null;
  committedAt: string | null;
  /** The application release, once runs record it (Phase 7); null until then. */
  appVersion: string | null;
  firstSeenAt: string;
  lastExecutedAt: string | null;
  browsers: string[];
  executions: BuildExecution[];
}

export interface BuildsView {
  builds: BuildInfo[];
  /** Recorded runs without a commit: their build cannot be identified. */
  unidentifiedRuns: number;
}

export interface SuiteCaseResult {
  project: string;
  status: string;
  resultId: number;
  runId: string;
  at: string | null;
  buildId: string | null;
  buildNo: number | null;
}

export interface SuiteCase {
  id: string;
  title: string;
  requirement: string | null;
  status: string | null;
  priority: string | null;
  criticality: string | null;
  dataImpact: string | null;
  /** The case file's "Automation:" field, verbatim (e.g. "Manual only — …"). */
  automationNote: string | null;
  manualOnly: boolean;
  automationState: AutomationState;
  specFiles: string[];
  approvedBy: string | null;
  /** Requirement Studio version of the case, when it belongs to a Studio requirement. */
  version: number | null;
  owner: string | null;
  /** Approved or Automated, with at least one test: the dashboard may run it. */
  runnable: boolean;
  changesData: boolean;
  /** Latest result per browser project, from the latest run that ran this case. */
  latest: SuiteCaseResult[];
  /** The automation result is hidden from you: you are validating this case by hand. */
  latestHidden?: boolean;
}

export interface SuiteSummary {
  suiteId: string; // <area>/<file>, as in test-cases/<area>/<file>.md
  name: string;
  feature: string;
  file: string;
  description: string | null;
  totals: {
    cases: number;
    approved: number;
    automated: number;
    manualOnly: number;
    critical: number;
    draft: number;
    needsUpdate: number;
    deprecated: number;
    runnable: number;
  };
  priority: string | null;
  approvalState: 'awaiting_approval' | 'approved' | 'empty';
  executionState: 'not_run' | 'passing' | 'failing' | 'partial';
  owners: string[];
  approvers: string[];
  requirements: string[];
  lastExecution: {
    runId: string;
    at: string | null;
    triggerLabel: string;
    buildId: string | null;
    buildNo: number | null;
  } | null;
  /** Results of this suite's tests in its last execution. */
  counts: { passed: number; failed: number; skipped: number; total: number } | null;
}

export interface SuitesView {
  project: string;
  features: { feature: string; suites: SuiteSummary[] }[];
  testsError: string | null;
}

export interface SuiteDetail extends SuiteSummary {
  cases: SuiteCase[];
  /** Executions that ran any of this suite's cases, with this suite's counts. */
  history: (BuildExecution & {
    buildNo: number | null;
    suiteCounts: { passed: number; failed: number; skipped: number; total: number };
  })[];
  fileAuthors: {
    createdBy: string | null;
    createdAt: string | null;
    modifiedBy: string | null;
    modifiedAt: string | null;
  };
  uncommitted: boolean;
  testsError: string | null;
  /** v2 Phase 6: the suite's manual-validation sample and its release readiness (final release approval: Phase 8). */
  manualValidation: ManualScopeSummary;
  releaseReadiness: ReleaseReadiness;
  executionGate: ExecutionGate;
}

/** Code-review gate for dashboard runs: code under tests/ and src/ must be reviewed before it runs. */
export interface ExecutionGate {
  enforced: boolean;
  unreviewed: { path: string; review: string }[];
}

// --- v2 Phase 6: manual validation ---------------------------------------------------------------------------------
export type ManualScopeKind = 'requirement' | 'suite';
export type ManualStatus = 'pending' | 'assigned' | 'in_progress' | 'passed' | 'failed' | 'blocked' | 'mismatch';
export type ManualEligibility = 'critical' | 'critical_or_high';
export type EvidenceRule = 'never' | 'failed' | 'always';

export interface ManualPolicy {
  /** null: the built-in default, no Test Lead has set one yet. */
  policyId: number | null;
  percent: number;
  eligibility: ManualEligibility;
  perFeature: boolean;
  includeFailing: boolean;
  includeChanged: boolean;
  dueDays: number;
  evidenceRequired: EvidenceRule;
  setBy: string | null;
  setAt: string | null;
  reason: string | null;
}

export interface ManualPolicyView {
  current: ManualPolicy;
  history: ManualPolicy[];
}

/** The automation side of a reconciliation: the latest result per browser project. */
export interface AutomationOutcome {
  /** failed if any project failed, passed if all that ran passed, null if it never ran (or the case is manual only). */
  status: 'passed' | 'failed' | null;
  projects: { project: string; status: string; runId: string; at: string | null; buildNo: number | null }[];
}

export interface ManualResultInfo {
  resultId: number;
  outcome: 'passed' | 'failed' | 'blocked';
  actualResult: string;
  notes: string | null;
  environment: string | null;
  defectRef: string | null;
  tester: string;
  submittedAt: string;
  /** The case's steps changed between sampling and this result. */
  caseChanged: boolean;
  /** The automation result when this was submitted (shown once a result exists). */
  automationAtSubmit: AutomationOutcome | null;
}

export interface ManualResolutionInfo {
  resolutionId: number;
  resultId: number;
  kind: 'confirm_failure' | 'retest';
  reason: string;
  defectRef: string | null;
  by: string;
  at: string;
}

export interface ReleaseExceptionInfo {
  exceptionId: number;
  taskId: number;
  caseId: string;
  resultId: number;
  blocker: 'failed' | 'mismatch' | 'blocked';
  reason: string;
  by: string;
  at: string;
}

export interface ManualEvidenceInfo {
  evidenceId: number;
  fileName: string;
  mediaType: string;
  byteSize: number;
  sha256: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface ManualTaskInfo {
  taskId: number;
  sampleId: number;
  scopeKind: ManualScopeKind;
  scopeId: string;
  caseId: string;
  caseTitle: string;
  feature: string;
  priority: string | null;
  reasons: string[];
  assignee: { userId: number; name: string } | null;
  assignedBy: string | null;
  assignedAt: string | null;
  dueAt: string | null;
  overdue: boolean;
  startedAt: string | null;
  status: ManualStatus;
  latestResult: ManualResultInfo | null;
  resultCount: number;
  /** null while hidden from the person who must validate it independently. */
  automation: AutomationOutcome | null;
  automationHidden: boolean;
  /** The latest decision on the latest result, if any. */
  resolution: ManualResolutionInfo | null;
  /** An authorized exception for the latest result, if any. */
  exception: ReleaseExceptionInfo | null;
  evidenceCount: number;
  /** The case file's steps differ from what was sampled. */
  caseChanged: boolean;
}

export interface ManualTaskDetail extends ManualTaskInfo {
  case: {
    file: string | null;
    status: string | null;
    dataImpact: string | null;
    startingPoint: string | null;
    steps: string[];
    expected: string[];
    notes: string | null;
    /** The case is no longer in the case files. */
    missing: boolean;
  };
  results: ManualResultInfo[];
  resolutions: ManualResolutionInfo[];
  evidence: ManualEvidenceInfo[];
  exceptions: ReleaseExceptionInfo[];
  /** What the signed-in viewer may do with this task. */
  can: { start: boolean; submit: boolean; attach: boolean; resolve: boolean; except: boolean; assign: boolean };
  evidenceRule: EvidenceRule;
}

export interface ManualProgress {
  selected: number;
  withResult: number;
  passed: number;
  failed: number;
  blocked: number;
  mismatch: number;
  open: number; // pending, assigned or in progress
  overdue: number;
}

export interface ManualSampleInfo {
  sampleId: number;
  scopeKind: ManualScopeKind;
  scopeId: string;
  status: 'open' | 'superseded';
  policy: Omit<ManualPolicy, 'setBy' | 'setAt' | 'reason'>;
  eligibleCount: number;
  requiredCount: number;
  population: { id: string; priority: string | null; criticality: string | null }[];
  buildId: string | null;
  buildNo: number | null;
  createdBy: string;
  createdAt: string;
  lockedAt: string | null;
  supersededAt: string | null;
  supersededBy: string | null;
  supersedeReason: string | null;
  tasks: ManualTaskInfo[];
  progress: ManualProgress;
}

/** A candidate selection, before a sample exists (what "Calculate sample" would choose now). */
export interface ManualSelectionPreview {
  eligible: { id: string; title: string; feature: string; priority: string | null; criticality: string | null }[];
  requiredCount: number;
  selected: { id: string; reasons: string[] }[];
  /** What the selection could not see (e.g. change impact unavailable). */
  notes: string[];
}

export type ReleaseStatus =
  | 'ready'
  | 'blocked_approval'
  | 'blocked_automation_pending'
  | 'blocked_automation_failed'
  | 'blocked_manual_pending'
  | 'blocked_manual_failed'
  | 'blocked_mismatch';

export interface ReleaseReadiness {
  status: ReleaseStatus;
  /** "READY FOR RELEASE", "BLOCKED – MANUAL VALIDATION PENDING", ... */
  label: string;
  blockers: { status: ReleaseStatus; label: string; detail: string }[];
  exceptions: ReleaseExceptionInfo[];
  /** What this assessment does not cover yet. */
  notes: string[];
}

/** One scope's manual validation, short: for suite pages, requirement pages and the overview list. */
export interface ManualScopeSummary {
  scopeKind: ManualScopeKind;
  scopeId: string;
  eligibleNow: number;
  requiredNow: number;
  sample: Omit<ManualSampleInfo, 'tasks' | 'population'> | null;
  /** The eligible population changed since the sample was calculated (cases added, removed or re-classified). */
  populationChanged: boolean;
}

export interface ManualScopeView {
  scopeKind: ManualScopeKind;
  scopeId: string;
  title: string;
  policy: ManualPolicy;
  preview: ManualSelectionPreview;
  sample: ManualSampleInfo | null;
  previousSamples: Omit<ManualSampleInfo, 'tasks' | 'population'>[];
  readiness: ReleaseReadiness;
  populationChanged: boolean;
  /** Why a sample cannot be calculated now (e.g. CI has not completed for a requirement), or null. */
  cannotSample: string | null;
  assignees: { userId: number; name: string; role: string }[];
  can: { sample: boolean; assign: boolean; resolve: boolean; except: boolean };
}

export interface ManualOverview {
  policy: ManualPolicy;
  scopes: (ManualScopeSummary & { title: string; readiness: ReleaseReadiness })[];
  myTasks: ManualTaskInfo[];
  /** Every open task (for leads), newest samples first. */
  openTasks: ManualTaskInfo[];
  signedIn: boolean;
}

// --- v2 Phase 7: build and CI intelligence --------------------------------------------------------------------------
/** What one browser project of a run really executed on; null fields were not recorded ("Unknown"). */
export interface RunRuntime {
  project: string;
  browserName: string | null;
  browserVersion: string | null;
  channel: string | null;
  playwrightVersion: string | null;
  nodeVersion: string | null;
  os: string | null;
  viewport: string | null;
  isMobile: boolean | null;
  environment: string | null;
  baseUrl: string | null;
  appVersion: string | null;
  capturedAt: string | null;
}

export interface BuildTotals {
  /** Distinct tests (title × browser project) with a result in the build: the latest result of each counts. */
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  passPct: number | null;
  failPct: number | null;
  /** Sum of the build's executions' durations. */
  durationMs: number | null;
  executions: number;
  projects: string[];
  appVersions: string[];
}

export type TestChange = 'fixed' | 'regressed' | 'new_failure' | 'added' | 'removed' | 'unchanged' | 'changed';

export interface TestComparison {
  title: string;
  project: string;
  caseId: string | null;
  feature: string;
  a: string | null; // passed | failed | skipped, null = not in that build
  b: string | null;
  change: TestChange;
}

export interface FeatureComparison {
  feature: string;
  a: { total: number; passed: number; failed: number } | null;
  b: { total: number; passed: number; failed: number } | null;
  verdict: 'improved' | 'regressed' | 'unchanged' | 'new' | 'removed';
}

export interface BuildRef {
  buildId: string;
  buildNo: number;
  commitSha: string;
  codeState: 'committed' | 'uncommitted';
  branch: string | null;
  commitSubject: string | null;
  lastExecutedAt: string | null;
}

export interface BuildComparison {
  a: BuildRef & { totals: BuildTotals };
  b: BuildRef & { totals: BuildTotals };
  /** Overall: regressed when anything newly fails, improved when something was fixed or the pass rate rose. */
  verdict: 'improved' | 'regressed' | 'unchanged';
  counts: Record<TestChange, number> & { newlyFailing: number };
  /** False when the two builds share no browser project or no test: the numbers are not comparable. */
  compatible: boolean;
  warnings: string[];
  tests: TestComparison[];
  features: FeatureComparison[];
}

export interface BuildTrendPoint extends BuildRef {
  totals: BuildTotals;
  /** Failed tests per browser project in this build. */
  failedByProject: Record<string, number>;
  incomplete: boolean;
}

export interface BuildTrends {
  builds: BuildTrendPoint[]; // newest first, at most 10
  projects: string[];
}

export interface CiRunCard {
  ciRunId: number;
  attempt: number;
  workflowName: string | null;
  workflowPath: string | null;
  event: string | null;
  triggerLabel: string;
  status: string | null;
  conclusion: string | null;
  branch: string | null;
  commitSha: string | null;
  actor: string | null;
  url: string | null;
  startedAt: string | null;
  /** GitHub's last update of a completed run; null while it runs. */
  completedAt: string | null;
  durationMs: number | null;
  /** The imported results, when this run was imported; null = not imported (yet). */
  imported: {
    runId: string;
    buildNo: number | null;
    environment: string | null;
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  } | null;
  importState: string | null; // the CI import's outcome for this run, if it looked at it
  artifacts: { name: string; expired: boolean; expiresAt: string | null }[];
}

export interface CronSchedule {
  workflowPath: string;
  workflowName: string | null;
  cron: string;
  description: string;
  /** When the schedule last should have fired (UTC), from the cron expression; null if it could not be read. */
  lastExpectedAt: string | null;
  nextExpectedAt: string | null;
  lastRun: CiRunCard | null;
  state: 'on_time' | 'late' | 'missed' | 'no_data' | 'unknown';
  note: string;
}

export interface CiOverview {
  /** The newest workflow run of any kind, by start time: never an older successful one in its place. */
  latest: CiRunCard | null;
  latestScheduled: CiRunCard | null;
  latestManual: CiRunCard | null;
  latestPush: CiRunCard | null;
  latestPullRequest: CiRunCard | null;
  /** The newest execution recorded by the dashboard from anywhere (local, dashboard, CI). */
  latestExecution: BuildExecution | null;
  schedules: CronSchedule[];
  /** When GitHub was last refreshed; CI data is only as fresh as that. */
  syncedAt: string | null;
  notes: string[];
}

export interface EnvironmentRow {
  runId: string;
  startedAt: string | null;
  triggerLabel: string;
  buildNo: number | null;
  project: string;
  runtime: RunRuntime | null;
  environment: string | null;
  status: 'passed' | 'failed' | 'no_tests';
  passed: number;
  failed: number;
  skipped: number;
}

export interface EnvironmentsView {
  rows: EnvironmentRow[];
  /** Per browser project: failures per build, newest build first (the last 10 builds). */
  failureTrend: { project: string; points: { buildNo: number; failed: number; total: number }[] }[];
}

// --- v2 Phase 8: final release approval and the executive overview ----------------------------------------------------
export type ReleaseApprovalState = 'not_ready' | 'pending' | 'approved' | 'rejected' | 'outdated';

export interface ReleaseDecisionInfo {
  decisionId: number;
  scopeKind: ManualScopeKind;
  scopeId: string;
  decision: 'approved' | 'rejected';
  /** The build (suite) or build commit (requirement) the decision was taken on. */
  buildRef: string | null;
  buildNo: number | null;
  /** The technical readiness when the decision was taken. */
  readinessStatus: ReleaseStatus;
  readinessLabel: string;
  blockers: { status: ReleaseStatus; label: string; detail: string }[];
  exceptionCount: number;
  reason: string | null;
  decidedBy: string;
  decidedAt: string;
}

export interface ReleaseApprovalInfo {
  scopeKind: ManualScopeKind;
  scopeId: string;
  state: ReleaseApprovalState;
  /** "RELEASE APPROVED", "RELEASE APPROVAL PENDING", ... */
  label: string;
  detail: string;
  /** Technical readiness, computed now. Kept apart from the decision. */
  readiness: ReleaseReadiness;
  build: { ref: string; no: number | null } | null;
  current: ReleaseDecisionInfo | null;
  /** Newest first. */
  history: ReleaseDecisionInfo[];
  can: { approve: boolean; reject: boolean };
  /** Why this person cannot decide now, or null. */
  lockedReason: string | null;
}

export interface FeatureHealth {
  feature: string;
  /** The first suite of the feature, for drill-down. */
  suiteIds: string[];
  /** Active (not deprecated) cases. */
  total: number;
  approved: number;
  /** Cases with status Automated, or approved with a Playwright test linked. */
  automated: number;
  /** Latest result per case and browser project. */
  passed: number;
  failed: number;
  skipped: number;
  passPct: number | null;
  /** Automated ÷ approved, in percent. */
  automationCoverage: number | null;
  /** Tests of this feature that both passed and failed in the recent runs. */
  flaky: number;
  lastCi: {
    runId: string;
    at: string | null;
    triggerLabel: string;
    passed: number;
    failed: number;
    skipped: number;
  } | null;
  lastExecution: { runId: string; at: string | null; triggerLabel: string } | null;
  manual: {
    required: number;
    selected: number;
    done: number;
    failed: number;
    mismatch: number;
    blocked: number;
  } | null;
  readiness: { status: ReleaseStatus; label: string; readySuites: number; suites: number };
  approvedSuites: number;
  /** Pass when every latest result passed, Fail when any failed, Not run, or Partial (some skipped or not run). */
  status: 'pass' | 'fail' | 'not_run' | 'partial';
}

export interface ExecutiveOverview {
  generatedAt: string;
  kpis: {
    features: number;
    suites: number;
    cases: number;
    approved: number;
    automated: number;
    passed: number;
    failed: number;
    /** Latest result skipped (not executed) plus manual checks recorded as Blocked. */
    blocked: number;
    manual: { required: number; selected: number; done: number; failed: number; mismatch: number; blocked: number };
    readySuites: number;
    approvedSuites: number;
  };
  /** The overall release status: technical readiness across all suites, and the recorded approvals, side by side. */
  release: {
    status: ReleaseStatus;
    label: string;
    readySuites: number;
    approvedSuites: number;
    suites: number;
    blockers: { status: ReleaseStatus; label: string; suites: string[] }[];
    approvals: {
      scopeKind: ManualScopeKind;
      scopeId: string;
      state: ReleaseApprovalState;
      label: string;
      decidedBy: string | null;
      decidedAt: string | null;
    }[];
    note: string;
  };
  features: FeatureHealth[];
  latestCi: CiRunCard | null;
  latestScheduled: CiRunCard | null;
  ciSyncedAt: string | null;
  trends: BuildTrendPoint[];
  quality: {
    automationCoverage: number | null;
    flakyTests: number;
    /** Failure groups seen in the recent runs, by category. */
    failureCategories: { category: FailureCategory; occurrences: number; groups: number }[];
    runsConsidered: number;
    /** Approved cases without any linked test. */
    unautomated: number;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// v2 Phase 9: defects, notifications, release history

export interface DefectLinkTarget {
  kind: 'signature' | 'case';
  signatureId: number | null;
  caseId: string | null;
}

export interface DefectSource {
  /** Where the reference was recorded. */
  kind: 'failure' | 'case' | 'manual-result' | 'manual-resolution';
  caseId: string | null;
  failure: { signatureId: number; category: FailureCategory; message: string | null; caseIds: string[] } | null;
  by: string;
  at: string;
  note: string | null;
}

export interface DefectInfo {
  ref: string;
  kind: 'jira' | 'url';
  url: string | null;
  /** From the cached Jira issue (last Jira Refresh), when there is one. */
  jira: {
    summary: string | null;
    status: string | null;
    type: string | null;
    priority: string | null;
    assignee: string | null;
    syncedAt: string;
  } | null;
  sources: DefectSource[];
  cases: string[];
  requirements: string[];
  features: string[];
  /** Latest recorded execution of each linked case, per browser, with its build. */
  latest: {
    caseId: string;
    project: string;
    status: string;
    runId: string;
    at: string | null;
    buildNo: number | null;
  }[];
  firstAt: string | null;
  lastAt: string | null;
}

export interface DefectsView {
  generatedAt: string;
  jiraConnected: boolean;
  defects: DefectInfo[];
  gaps: {
    /** Failure groups still failing with no defect linked (to the failure or one of its cases). */
    failuresWithoutDefect: {
      signatureId: number;
      category: FailureCategory;
      message: string | null;
      lastSeen: string;
      occurrences: number;
      tests: number;
      caseIds: string[];
    }[];
    casesWithoutRequirement: { caseId: string; title: string; status: string | null; feature: string }[];
    requirementsWithoutCoverage: {
      id: string;
      title: string | null;
      source: 'document' | 'studio';
      cases: number;
      eligible: number;
    }[];
  };
  notes: string[];
}

export type NotificationChannel = 'dashboard' | 'email' | 'teams';
export type NotificationEvent =
  | 'requirement_submitted'
  | 'planner_completed'
  | 'plan_approval_pending'
  | 'case_approval_pending'
  | 'automation_completed'
  | 'code_review_pending'
  | 'ci_failed'
  | 'critical_test_failed'
  | 'manual_assigned'
  | 'manual_overdue'
  | 'release_blocked'
  | 'release_approval_pending';

export interface NotificationItem {
  id: number;
  event: NotificationEvent;
  label: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string | null;
  link: string | null;
  subject: string | null;
  occurredAt: string;
  createdAt: string;
  deliveries: {
    channel: 'email' | 'teams';
    status: 'sent' | 'failed' | 'skipped';
    detail: string | null;
    at: string;
  }[];
}

export interface NotificationRuleInfo {
  event: NotificationEvent;
  label: string;
  severity: NotificationItem['severity'];
  enabled: boolean;
  channels: NotificationChannel[];
  isDefault: boolean;
  changedBy: string | null;
  changedAt: string | null;
  /** Channels chosen for this event that are not configured (nothing is sent on them). */
  unavailable: NotificationChannel[];
}

export interface NotificationsView {
  /** Events before this time are history and are not notified; null until the first scan. */
  since: string | null;
  total: number;
  channels: Record<NotificationChannel, boolean>;
  items: NotificationItem[];
  rules: NotificationRuleInfo[];
}

export interface ReleaseHistory {
  generatedAt: string;
  totals: {
    decisions: number;
    approved: number;
    rejected: number;
    /** Decisions followed by a later decision for the same scope. */
    superseded: number;
    scopes: number;
    currentlyApproved: number;
    currentlyRejected: number;
    medianLeadTimeHours: number | null;
  };
  months: { month: string; approved: number; rejected: number }[];
  decisions: {
    id: number;
    scopeKind: 'requirement' | 'suite';
    scopeId: string;
    decision: 'approved' | 'rejected';
    buildRef: string | null;
    buildNo: number | null;
    readinessLabel: string;
    reason: string | null;
    by: string;
    at: string;
    /** Hours from the build first being seen to this approval; null for rejections or unknown builds. */
    leadTimeHours: number | null;
    superseded: boolean;
  }[];
  note: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Overview: what changed in a recent window (the "Since yesterday" strip). Every figure is a count of dated records.

export interface ChangedTest {
  title: string;
  project: string;
  caseId: string | null;
  runId: string;
}

export interface RecentChanges {
  hours: number;
  since: string;
  until: string;
  runs: { count: number; passed: number; failed: number; latestRunId: string | null };
  /** Tests whose latest result in the window failed, where their latest result before it passed. */
  newlyFailing: { count: number; tests: ChangedTest[] };
  /** Tests whose latest result in the window passed, where their latest result before it failed. */
  fixed: { count: number; tests: ChangedTest[] };
  newFailureGroups: { count: number; categories: { category: FailureCategory; count: number }[] };
  approvals: { cases: number; plans: number; code: number; changesRequested: number };
  releaseDecisions: { approved: number; rejected: number };
  manual: { passed: number; failed: number; blocked: number };
  defectsLinked: number;
}
