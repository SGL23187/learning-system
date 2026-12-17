import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FrontendContribution } from '@lms/contracts';
import {
  WORKSPACE_ACTIVITIES,
  createWorkspaceSelection,
  preferredWorkspace,
  workspaceActivitiesFor,
  workspaceForContribution,
  workspaceForDestination,
  type WorkspaceActivity,
  type WorkspaceStorage,
} from './workspace';

type Contribution = Pick<FrontendContribution, 'slot' | 'moduleId' | 'componentKey'>;
const contribution = (slot: FrontendContribution['slot'], moduleId: string, componentKey = 'View'): Contribution => ({ slot, moduleId, componentKey });
const contextPanel = (moduleId: string, componentKey = 'View'): Contribution => contribution('context-panel', moduleId, componentKey);
const otherSlots: FrontendContribution['slot'][] = ['top-navigation', 'command-footer', 'terminal-dock', 'overlay'];
const defaultSessionDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

afterEach(() => {
  vi.restoreAllMocks();
  if (defaultSessionDescriptor) Object.defineProperty(globalThis, 'sessionStorage', defaultSessionDescriptor);
  else Reflect.deleteProperty(globalThis, 'sessionStorage');
});

class MemoryStorage implements WorkspaceStorage {
  readonly entries = new Map<string, string>();
  getItem(key: string): string | null { return this.entries.get(key) ?? null; }
  setItem(key: string, value: string): void { this.entries.set(key, String(value)); }
}

describe('workspace contribution routing', () => {
  it('maps the known primary and context-panel contributions', () => {
    expect(workspaceForContribution(contribution('primary', 'frontend.lab-workbench'))).toBe('lab');
    expect(workspaceForContribution(contribution('primary', 'frontend.experiment-inspector', 'ExperimentInspector'))).toBe('lab');
    expect(workspaceForContribution(contribution('primary', 'frontend.lesson-surface'))).toBe('learn');
    expect(workspaceForContribution(contribution('primary', 'frontend.archive-report'))).toBe('learn');
    expect(workspaceForContribution(contextPanel('frontend.environment-status'))).toBe('environment');
    expect(workspaceForContribution(contextPanel('frontend.system-logs'))).toBe('environment');
  });

  it('routes unknown primary extensions to learning independently of component keys', () => {
    for (const c of [contribution('primary', 'frontend.unknown'), contribution('primary', 'frontend.lesson-view'), contribution('primary', 'frontend.custom-a', ''), contribution('primary', 'frontend.custom-b', ''), contribution('primary', 'frontend.archive-report', ''), contribution('primary', 'frontend.unknown', '')]) {
      expect(workspaceForContribution(c)).toBe('learn');
    }
    expect(workspaceForContribution(contextPanel('frontend.environment-status'))).toBe('environment');
    expect(workspaceForContribution(contextPanel('frontend.system-logs'))).toBe('environment');
    expect(workspaceForContribution(contextPanel('frontend.unknown'))).toBeNull();
  });

  it('does not route a known module by identity in a different slot', () => {
    expect(workspaceForContribution(contextPanel('frontend.lab-workbench'))).toBeNull();
    expect(workspaceForContribution(contribution('overlay', 'frontend.lesson-surface'))).toBeNull();
    expect(workspaceForContribution(contribution('terminal-dock', 'frontend.environment-status'))).toBeNull();
    expect(workspaceForContribution(contribution('primary', 'frontend.environment-status'))).toBe('learn');
    expect(workspaceForContribution(contextPanel('frontend.unknown'))).toBeNull();
  });

  it.each(otherSlots)('ignores non-primary %s contributions regardless of module', (slot) => {
    for (const moduleId of ['frontend.lab-workbench', 'frontend.experiment-inspector', 'frontend.archive-report', 'frontend.environment-status', 'frontend.system-logs', 'frontend.unknown']) {
      expect(workspaceForContribution(contribution(slot, moduleId))).toBeNull();
    }
  });
});

describe('workspace availability', () => {
  it('orders activities learn, lab, environment and deduplicates visible contributions', () => {
    const surface = {
      contributions: [
        contextPanel('frontend.environment-status'),
        contextPanel('frontend.system-logs'),
        contribution('primary', 'frontend.lab-workbench'),
        contribution('primary', 'frontend.unknown'),
        contribution('primary', 'frontend.lesson-surface'),
        contribution('primary', 'frontend.archive-report'),
        contribution('overlay', 'frontend.archive-report'),
      ],
    };
    expect(WORKSPACE_ACTIVITIES).toEqual(['learn', 'lab', 'practice', 'environment']);
    expect(workspaceActivitiesFor(surface)).toEqual(['learn', 'lab', 'environment']); // no coding.practice contribution in this original three-tab case
  });

  it('shows the experiment activity for the real read-only inspector contribution, independently of component keys', () => {
    for (const componentKey of ['ExperimentInspector','DifferentComponentKey','']) expect(workspaceForContribution(contribution('primary','frontend.experiment-inspector',componentKey))).toBe('lab');
    expect(workspaceActivitiesFor({ contributions: [contribution('primary','frontend.lesson-surface'), contribution('primary','frontend.experiment-inspector'), contextPanel('frontend.environment-status')] })).toEqual(['learn','lab','environment']);
  });

  it('derives order from the fixed activity list rather than contribution or input order', () => {
    const contributions = [contextPanel('frontend.environment-status'), contribution('primary', 'frontend.lab-workbench'), contribution('primary', 'frontend.lesson-surface')];
    expect(workspaceActivitiesFor({ contributions })).toEqual(['learn', 'lab', 'environment']);
    expect(workspaceActivitiesFor({ contributions: [...contributions].reverse() })).toEqual(['learn', 'lab', 'environment']);
    expect(contributions).toEqual([contextPanel('frontend.environment-status'), contribution('primary', 'frontend.lab-workbench'), contribution('primary', 'frontend.lesson-surface')]);
  });

  it('treats revealed unknown primary extensions as learning', () => {
    expect(workspaceActivitiesFor({ contributions: [contribution('primary', 'frontend.custom')] })).toEqual(['learn']);
    expect(workspaceActivitiesFor({ contributions: [contribution('primary', 'frontend.custom'), contribution('primary', 'frontend.lab-workbench')] })).toEqual(['learn', 'lab']);
  });

  it('does not create or mutate permissions, or expose unrendered contributions', () => {
    const grantedRevealKeys = ['ui.lab-workbench'];
    const surface = {
      revision: 4,
      grantedRevealKeys,
      contributions: [contribution('primary', 'frontend.lesson-surface')],
      commands: [{ id: 'lab.open', requiresRevealKey: 'ui.lab-workbench' }],
      destinations: [{ id: 'lab.workbench', revealKey: 'ui.lab-workbench' }, { id: 'environment.status', revealKey: 'ui.environment' }, { id: 'logs.system' }],
    };
    const before = structuredClone(surface);
    expect(workspaceActivitiesFor(surface)).toEqual(['learn']);
    expect(surface).toEqual(before);
    expect(workspaceForContribution(contribution('primary', 'frontend.lab-workbench'))).toBe('lab');
    expect(workspaceForContribution(contextPanel('frontend.environment-status'))).toBe('environment');
    expect(workspaceActivitiesFor(surface)).toEqual(['learn']);
    expect(surface).toEqual(before);
  });

  it('returns no activities for an empty or non-routable snapshot', () => {
    expect(workspaceActivitiesFor({ contributions: [] })).toEqual([]);
    expect(workspaceActivitiesFor({ contributions: [contribution('overlay', 'frontend.custom'), contextPanel('frontend.unknown')] })).toEqual([]);
  });
});

describe('workspace destinations', () => {
  it('maps lab, learning and environment destinations', () => {
    expect(workspaceForDestination('lab.workbench')).toBe('lab');
    for (const id of ['artifact.', 'artifact.report', 'lesson.', 'lesson.first.run']) expect(workspaceForDestination(id)).toBe('learn');
    for (const id of ['environment.', 'environment.wsl', 'logs.', 'logs.system', 'diagnostics.', 'diagnostics.health']) expect(workspaceForDestination(id)).toBe('environment');
  });

  it('maps unknown and partial prefixes to null', () => {
    for (const id of [undefined, '', '.artifact', '.lesson', '.environment', '.logs', '.diagnostics', 'lab.', 'lab.unknown', 'artifactless', 'lessonless', 'environmentless', 'logsless', 'diagnosticsless', 'LESSON.first']) expect(workspaceForDestination(id)).toBeNull();
  });
});

describe('workspace selection', () => {
  it('restores a valid session selection using only the supplied storage and key', () => {
    const storage = new MemoryStorage();
    storage.entries.set('lms.workspace.active', 'lab');
    storage.entries.set('other.selection', 'environment');
    const firstTab = createWorkspaceSelection(storage);
    expect(firstTab.get()).toBe('lab');
    expect(createWorkspaceSelection(storage).get()).toBe('lab');
    expect([...storage.entries]).toEqual([['lms.workspace.active', 'lab'], ['other.selection', 'environment']]);
    const secondTab = createWorkspaceSelection(new MemoryStorage());
    expect(secondTab.get()).toBe('learn');
    firstTab.set('environment');
    expect(storage.getItem('lms.workspace.active')).toBe('environment');
    expect(secondTab.get()).toBe('learn');
  });

  it.each(['lab', 'environment', 'learn'])('round-trips a valid %s selection', (activity) => {
    const storage = new MemoryStorage();
    storage.entries.set('lms.workspace.active', activity);
    const selection = createWorkspaceSelection(storage);
    expect(selection.get()).toBe(activity);
    selection.set(activity);
    expect(createWorkspaceSelection(storage).get()).toBe(activity);
  });

  it.each([null, undefined, '', 'LAB', 'lab ', ' learn', 'unknown', '{}', 'null'])('treats %j as invalid persisted input and rejects it on set', (stored) => {
    const storage = new MemoryStorage();
    if (stored !== undefined) storage.entries.set('lms.workspace.active', stored);
    const selection = createWorkspaceSelection(storage);
    const observer = vi.fn();
    const unsubscribe = selection.subscribe(observer);
    expect(selection.get()).toBe('learn');
    selection.set('not-an-activity' as WorkspaceActivity);
    expect(selection.get()).toBe('learn');
    expect(storage.getItem('lms.workspace.active')).toBe(stored ?? null);
    expect(observer).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('does not notify on an unchanged value and unsubscribes each listener independently', () => {
    const selection = createWorkspaceSelection(new MemoryStorage());
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = selection.subscribe(first);
    const stopSecond = selection.subscribe(second);
    selection.set('learn');
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    selection.set('lab');
    expect(first).toHaveBeenCalledExactlyOnceWith('lab');
    expect(second).toHaveBeenCalledExactlyOnceWith('lab');
    stopFirst();
    stopFirst();
    selection.set('lab');
    expect(first).toHaveBeenCalledTimes(1);
    selection.set('lab');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    selection.set('environment');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenLastCalledWith('environment');
    stopSecond();
    selection.set('learn');
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('keeps notifications consistent when a listener unsubscribes another listener', () => {
    const selection = createWorkspaceSelection(new MemoryStorage());
    const late = vi.fn();
    let stopLate: () => void = () => {};
    selection.subscribe(() => { stopLate(); selection.set('environment'); });
    stopLate = selection.subscribe(late);
    selection.set('environment');
    expect(late).not.toHaveBeenCalled();
    selection.set('environment');
    expect(late).not.toHaveBeenCalled();
  });

  it('explicit null disables persistence without touching any ambient store', () => {
    { 
      const selection = createWorkspaceSelection(null);
      selection.set('environment');
      expect(selection.get()).toBe('environment');
      selection.set('learn');
      expect(selection.get()).toBe('learn');
    }
  });

  it('uses default sessionStorage when supplied, with guarded access', () => {
    const ambient = new MemoryStorage();
    ambient.entries.set('lms.workspace.active', 'environment');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get: () => ambient });
    const selection = createWorkspaceSelection();
    expect(selection.get()).toBe('environment');
    selection.set('lab');
    expect(ambient.entries.get('lms.workspace.active')).toBe('lab');
    expect(ambient.entries.size).toBe(1);
  });

  it('falls back to memory when the default sessionStorage getter throws', () => {
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get: () => { throw new Error('storage disabled'); } });
    { const selection = createWorkspaceSelection();
      expect(selection.get()).toBe('learn');
      selection.set('lab');
      expect(selection.get()).toBe('lab');
}
  });

  it('falls back to memory when sessionStorage is absent', () => {
    Reflect.deleteProperty(globalThis, 'sessionStorage');
    { const selection = createWorkspaceSelection();
      expect(selection.get()).toBe('learn');
      selection.set('environment');
      expect(selection.get()).toBe('environment');
}
  });

  it.each(['read', 'write', 'both'])('recovers from storage %s errors and retains valid in-memory updates', (mode) => {
    const storage = new MemoryStorage();
    if (mode !== 'read') storage.entries.set('lms.workspace.active', 'lab');
    const failure = () => { throw new Error('storage unavailable'); };
    if (mode === 'read' || mode === 'both') vi.spyOn(storage, 'getItem').mockImplementation(failure);
    if (mode === 'write' || mode === 'both') vi.spyOn(storage, 'setItem').mockImplementation(failure);
    const observer = vi.fn();
    let selection = createWorkspaceSelection(storage);
    {
      selection.subscribe(observer);
      selection.set(mode === 'write' ? 'learn' : 'environment');
      expect(selection.get()).toBe(mode === 'write' ? 'learn' : 'environment');
      selection.set(mode === 'write' ? 'learn' : 'environment');
      selection.set(mode === 'write' ? 'environment' : 'learn');
      expect(selection.get()).toBe(mode === 'write' ? 'environment' : 'learn');
      selection.set('lab');
      expect(selection.get()).toBe('lab');
}
    expect(observer.mock.calls).toEqual(mode === 'write' ? [['learn'], ['environment'], ['lab']] : [['environment'], ['learn'], ['lab']]);
    if (mode !== 'write') {
      const recovered = new MemoryStorage();
      recovered.entries.set('lms.workspace.active', 'environment');
      selection = createWorkspaceSelection(recovered);
      expect(selection.get()).toBe('environment');
    }
  });

  it('rejects malformed storage and never throws for missing or throwing methods', () => {
    const malformed = [
      undefined,
      null,
      {},
      { getItem: 'not a function', setItem: vi.fn() },
      { getItem: vi.fn(() => null), setItem: null },
      { getItem: () => { throw new Error('read failure'); }, setItem: () => { throw new Error('write failure'); } },
    ];
    for (const storage of malformed) {
      expect(() => {
        const selection = createWorkspaceSelection(storage as WorkspaceStorage | null | undefined);
        expect(selection.get()).toBe('learn');
        selection.set('lab');
        expect(selection.get()).toBe('lab');
      }).not.toThrow();
    }
  });
});

describe('workspace fallback', () => {
  it('retains a saved activity that is still available', () => {
    expect(preferredWorkspace('lab', ['environment', 'lab', 'learn'])).toBe('lab');
    expect(preferredWorkspace('environment', ['learn', 'environment'])).toBe('environment');
    expect(preferredWorkspace('learn', ['learn'])).toBe('learn');
  });

  it('falls back to the first available activity when the saved value is unavailable or invalid', () => {
    expect(preferredWorkspace('environment', ['lab', 'learn'])).toBe('lab');
    expect(preferredWorkspace('learn', ['environment', 'lab'])).toBe('environment');
    for (const saved of [null, undefined, '', 'unknown', 'Lab']) expect(preferredWorkspace(saved, ['lab', 'learn'])).toBe('lab');
  });

  it('defaults to learning when no activity is available', () => {
    expect(preferredWorkspace('environment', [])).toBe('learn');
    expect(preferredWorkspace(null, [])).toBe('learn');
  });

  it('does not mutate the available list and ignores malformed entries', () => {
    const values = ['invalid', 'environment', 'lab'] as WorkspaceActivity[];
    expect(preferredWorkspace(null, values)).toBe('environment');
    expect(preferredWorkspace('invalid', values)).toBe('environment');
    expect(preferredWorkspace('lab', ['invalid'])).toBe('learn');
    expect(values).toEqual(['invalid', 'environment', 'lab']);
  });

describe('coding practice workspace', () => {
  it('shows an independent practice activity for the real frontend.coding-practice primary contribution only', () => {
    const contributions = [contribution('primary', 'frontend.coding-practice', 'CodingPractice'), contribution('primary', 'frontend.lesson-surface', 'LessonPrimaryAction')];
    expect(workspaceForContribution(contributions[0])).toBe('practice');
    expect(workspaceActivitiesFor({ contributions })).toEqual(['learn','practice']);
    expect(workspaceForContribution(contextPanel('frontend.coding-practice'))).toBeNull();
    expect(workspaceActivitiesFor({ contributions: [contribution('primary','frontend.experiment-inspector','ExperimentInspector')] })).toEqual(['lab']);
  });
});
});
