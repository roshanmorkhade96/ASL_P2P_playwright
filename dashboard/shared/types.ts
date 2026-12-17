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

export type ImpactSource = 'working' | 'branch' | 'commit';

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
  'network' | 'environment' | 'locator' | 'timeout' | 'assertion' | 'automation' | 'product' | 'unknown';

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
}

export interface IntermittentTest {
  caseId: string | null;
  title: string;
  project: string;
  /** Oldest first, one entry per recorded run that ran the test. */
  sequence: { runId: string; startedAt: string | null; status: string; retried: boolean }[];
  failures: number;
  passes: number;
  /** Times the status changed between consecutive runs. */
  flips: number;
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
}
