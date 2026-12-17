import type { FrontendContribution, SurfaceSnapshot } from '@lms/contracts';

export type WorkspaceActivity = 'learn' | 'lab' | 'practice' | 'environment';

export const WORKSPACE_ACTIVITIES = ['learn', 'lab', 'practice', 'environment'] as const;

const WORKSPACE_STORAGE_KEY = 'lms.workspace.active';

/** Structural subset of sessionStorage; memory stores work without DOM globals. */
export interface WorkspaceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isWorkspaceActivity(value: unknown): value is WorkspaceActivity {
  return typeof value === 'string' && (WORKSPACE_ACTIVITIES as readonly string[]).includes(value);
}

function asWorkspaceActivity(value: unknown): WorkspaceActivity {
  return isWorkspaceActivity(value) ? value : 'learn';
}

/** Maps a visible contribution to its workspace; unknown primary extensions join learning. */
export function workspaceForContribution(c: Pick<FrontendContribution, 'slot' | 'moduleId' | 'componentKey'>): WorkspaceActivity | null {
  switch (c.slot) {
    case 'primary':
      if (c.moduleId === 'frontend.coding-practice') return 'practice';
      // The experiment tab exposes a read-only inspector of the ongoing learning experiment.
      if (c.moduleId === 'frontend.lab-workbench' || c.moduleId === 'frontend.experiment-inspector') return 'lab';
      if (c.moduleId === 'frontend.lesson-surface' || c.moduleId === 'frontend.archive-report') return 'learn';
      return 'learn';
    case 'context-panel':
      return c.moduleId === 'frontend.environment-status' || c.moduleId === 'frontend.system-logs' ? 'environment' : null;
    default:
      return null;
  }
}

/** Returns activities backed by the snapshot's visible contributions, in fixed order. */
export function workspaceActivitiesFor(surface: Pick<SurfaceSnapshot, 'contributions'>): WorkspaceActivity[] {
  const present = new Set<WorkspaceActivity>();
  for (const contribution of surface.contributions) {
    const activity = workspaceForContribution(contribution);
    if (activity !== null) present.add(activity);
  }
  return WORKSPACE_ACTIVITIES.filter((activity) => present.has(activity));
}

/** Maps destination ids to workspaces without consulting availability or grants. */
export function workspaceForDestination(id: string | undefined): WorkspaceActivity | null {
  if (typeof id !== 'string') return null;
  if (id === 'lab.workbench') return 'lab';
  if (id.startsWith('lesson.') || id.startsWith('artifact.')) return 'learn';
  if (id.startsWith('environment.') || id.startsWith('logs.') || id.startsWith('diagnostics.')) return 'environment';
  return null;
}

function resolveStorage(storage: WorkspaceStorage | null | undefined): WorkspaceStorage | null {
  try {
    const candidate: unknown = storage === undefined ? (globalThis as unknown as { readonly sessionStorage?: unknown }).sessionStorage : storage;
    if (candidate !== null && typeof candidate === 'object'
      && typeof (candidate as WorkspaceStorage).getItem === 'function'
      && typeof (candidate as WorkspaceStorage).setItem === 'function') return candidate as WorkspaceStorage;
  } catch {
    // An inaccessible session store falls back to memory.
  }
  return null;
}

/** Per-tab selection persisted only in the supplied session storage, or in memory. */
export function createWorkspaceSelection(storage?: WorkspaceStorage | null): {
  get(): WorkspaceActivity;
  set(activity: WorkspaceActivity): void;
  subscribe(listener: (activity: WorkspaceActivity) => void): () => void;
} {
  let backend = resolveStorage(storage);
  let current: WorkspaceActivity = 'learn';
  if (backend) {
    try {
      current = asWorkspaceActivity(backend.getItem(WORKSPACE_STORAGE_KEY));
    } catch {
      backend = null;
    }
  }
  const listeners = new Set<(activity: WorkspaceActivity) => void>();
  return {
    get: () => current,
    set(activity: WorkspaceActivity): void {
      const next = asWorkspaceActivity(activity);
      if (next === current) return;
      current = next;
      if (backend) {
        try {
          backend.setItem(WORKSPACE_STORAGE_KEY, next);
        } catch {
          // Keep the in-memory selection usable for this tab.
          backend = null;
        }
      }
      for (const listener of [...listeners]) if (listeners.has(listener)) listener(next);
    },
    subscribe(listener: (activity: WorkspaceActivity) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** Restores a saved activity when available and otherwise chooses the first available one. */
export function preferredWorkspace(saved: string | null | undefined, available: readonly WorkspaceActivity[]): WorkspaceActivity {
  if (isWorkspaceActivity(saved) && available.includes(saved)) return saved;
  for (const activity of available) {
    if (isWorkspaceActivity(activity)) return activity;
  }
  return 'learn';
}
