import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FileCode2,
  FileText,
  Crosshair,
  GitBranch,
  GitCompare,
  GitPullRequest,
  Layers,
  LayoutDashboard,
  ListChecks,
  PlayCircle,
  Settings,
  ShieldAlert,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

export const NAV_GROUPS = ['Home', 'Lifecycle', 'Results', 'Insights', 'Admin'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Menu section the item is listed under. */
  group: NavGroup;
  /** One line under the page title saying what the page is for. */
  hint: string;
  /** Hidden from the menu unless "Show all pages" is on (the page itself still opens by its address). */
  advanced?: boolean;
  /** Phase that builds this page; undefined = available now. */
  phase?: number;
  /** What the page will show and what it needs, for the not-built-yet page. */
  plan?: string[];
}

export const NAV: NavItem[] = [
  {
    path: '/',
    label: 'Overview',
    icon: LayoutDashboard,
    group: 'Home',
    hint: 'Where the project stands today, at a glance',
  },
  {
    path: '/requirements',
    label: 'Requirement Studio',
    icon: FileText,
    group: 'Lifecycle',
    hint: 'From a new requirement to approved, automated cases',
  },
  {
    path: '/agent-runs',
    advanced: true,
    label: 'Agent Execution Manager',
    icon: Cpu,
    group: 'Lifecycle',
    hint: 'Agent runs started from the dashboard: live status, logs and history',
  },
  {
    path: '/agents',
    advanced: true,
    label: 'AI Agent Operations',
    icon: Bot,
    group: 'Lifecycle',
    hint: 'What the AI agents did, and what they are waiting for',
  },
  {
    path: '/workflows',
    advanced: true,
    label: 'Agent Workflow Timeline',
    icon: Workflow,
    group: 'Lifecycle',
    hint: 'Each agent workflow, step by step',
  },
  {
    path: '/cases',
    label: 'Test Case Management',
    icon: ListChecks,
    group: 'Lifecycle',
    hint: 'Every plain-English test case and its status',
  },
  {
    path: '/code',
    advanced: true,
    label: 'Code Changes & Review',
    icon: FileCode2,
    group: 'Lifecycle',
    hint: 'Review generated test code before it is staged',
  },
  {
    path: '/suites',
    label: 'Suite Control Center',
    icon: Layers,
    group: 'Lifecycle',
    hint: 'Pick a suite and run it safely',
  },
  {
    path: '/manual',
    label: 'Manual Validation',
    icon: ClipboardList,
    group: 'Lifecycle',
    hint: 'Hand checks of the critical flows',
  },
  {
    path: '/runs',
    label: 'Test Execution Center',
    icon: PlayCircle,
    group: 'Results',
    hint: 'Test runs, results and the evidence behind them',
  },
  {
    path: '/builds',
    label: 'Build & CI Intelligence',
    icon: GitCompare,
    group: 'Results',
    hint: 'Builds, CI runs and release decisions',
  },
  {
    path: '/reports',
    advanced: true,
    label: 'Reports & Analytics',
    icon: BarChart3,
    group: 'Results',
    hint: 'Trends and pass rates over time',
  },
  {
    path: '/pull-requests',
    label: 'Pull Requests',
    icon: GitPullRequest,
    group: 'Lifecycle',
    hint: 'Approved code changes ready to push — open a PR from here',
  },
  {
    path: '/github',
    advanced: true,
    label: 'GitHub Activity',
    icon: GitPullRequest,
    group: 'Insights',
    hint: 'Pull requests, commits and checks',
  },
  {
    path: '/impact',
    advanced: true,
    label: 'Change Impact',
    icon: Crosshair,
    group: 'Insights',
    hint: 'Which tests a code change affects',
  },
  {
    path: '/jira',
    label: 'Traceability & Jira',
    icon: GitBranch,
    group: 'Insights',
    hint: 'Requirement → case → test → result, and linked defects',
  },
  {
    path: '/failures',
    advanced: true,
    label: 'Failure Intelligence',
    icon: ShieldAlert,
    group: 'Insights',
    hint: 'Failures grouped by likely cause',
  },
  {
    path: '/audit',
    advanced: true,
    label: 'Audit & Approvals',
    icon: ClipboardCheck,
    group: 'Admin',
    hint: 'Who approved what, and when',
  },
  {
    path: '/notifications',
    advanced: true,
    label: 'Notifications',
    icon: Bell,
    group: 'Admin',
    hint: 'Alerts and who gets them',
  },
  {
    path: '/settings',
    label: 'Settings & Integrations',
    icon: Settings,
    group: 'Admin',
    hint: 'Connections, accounts and permissions',
  },
];

export const LIVE_ICON = Activity;
