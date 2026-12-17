import { createRoot } from 'react-dom/client';
import '@lms/ui-kit/tokens.css';
import './styles.css';
import './dock-shell.css';
import './coding-practice.css';
import { LearningClient } from '@lms/frontend-runtime';
import { LearningProvider } from '@lms/frontend-runtime/react';
import { ShellFrame, shellModule } from '@lms/frontend-shell';
import { lessonModule } from '@lms/frontend-lesson-surface';
import { commandPaletteModule } from '@lms/frontend-command-palette';
import { archiveReportModule } from '@lms/frontend-archive-report';
import { systemLogsModule } from '@lms/frontend-system-logs';
import { environmentStatusModule } from '@lms/frontend-environment-status';
import { terminalModule } from '@lms/frontend-terminal';
import { labWorkbenchModule } from '@lms/frontend-lab-workbench';
import { experimentInspectorModule } from '../../../frontend/modules/experiment-inspector/src/index.tsx';
import { codingPracticeModule } from '../../../frontend/modules/coding-practice/src/index.tsx';
import { createBrowserTransport, installKeyboardRouter } from './keyboard.ts';

const client = new LearningClient(createBrowserTransport());
for (const module of [shellModule, lessonModule, commandPaletteModule, archiveReportModule, systemLogsModule, environmentStatusModule, terminalModule, labWorkbenchModule, experimentInspectorModule, codingPracticeModule]) client.registerModule(module);
// The permanent top navigation/settings component is mounted by the browser composition's own settings package.
import { settingsModule } from '../../../frontend/modules/settings/src/index.tsx';
client.registerModule(settingsModule);
installKeyboardRouter(() => Boolean(client.getState().surface?.grantedRevealKeys.includes('ui.commands')));
// ShellFrame owns the single footer instance as a flex sibling below both content and terminal.
createRoot(document.getElementById('root')!).render(<LearningProvider client={client}><ShellFrame /></LearningProvider>);