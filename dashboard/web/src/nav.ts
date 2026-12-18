import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  ClipboardCheck,
  ClipboardList,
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

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Phase that builds this page; undefined = available now. */
  phase?: number;
  /** What the page will show and what it needs, for the not-built-yet page. */
  plan?: string[];
}

export const NAV: NavItem[] = [
  { path: '/', label: 'Overview', icon: LayoutDashboard },
  { path: '/requirements', label: 'Requirement Studio', icon: FileText },
  { path: '/agents', label: 'AI Agent Operations', icon: Bot },
  { path: '/workflows', label: 'Agent Workflow Timeline', icon: Workflow },
  { path: '/cases', label: 'Test Case Management', icon: ListChecks },
  { path: '/code', label: 'Code Changes & Review', icon: FileCode2 },
  { path: '/suites', label: 'Suite Control Center', icon: Layers },
  { path: '/manual', label: 'Manual Validation', icon: ClipboardList },
  { path: '/runs', label: 'Test Execution Center', icon: PlayCircle },
  { path: '/builds', label: 'Build & CI Intelligence', icon: GitCompare },
  { path: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
  { path: '/github', label: 'GitHub Activity', icon: GitPullRequest },
  { path: '/impact', label: 'Change Impact', icon: Crosshair },
  { path: '/jira', label: 'Traceability & Jira', icon: GitBranch },
  { path: '/failures', label: 'Failure Intelligence', icon: ShieldAlert },
  { path: '/audit', label: 'Audit & Approvals', icon: ClipboardCheck },
  { path: '/notifications', label: 'Notifications', icon: Bell },
  { path: '/settings', label: 'Settings & Integrations', icon: Settings },
];

export const LIVE_ICON = Activity;
