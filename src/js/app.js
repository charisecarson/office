import { initShell } from './shell.js';
import { showFlash } from './toast.js';
import { initPromptCopy } from './prompt.js';
import { initFocus } from './focus.js';

initShell();
showFlash();
initPromptCopy();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});

const screen = document.querySelector('.shell')?.dataset.screen;

if (screen && !screen.startsWith('client')) initFocus();

if (screen === 'home') {
  import('./home.js').then((m) => m.initHome());
} else if (screen === 'settings') {
  import('./settings.js').then((m) => m.initSettings());
} else if (screen === 'project') {
  import('./project.js').then((m) => m.initProject());
} else if (screen === 'board') {
  import('./board.js').then((m) => m.initBoard());
} else if (screen === 'wall') {
  import('./wall.js').then((m) => m.initWall());
} else if (screen === 'task') {
  import('./task.js').then((m) => m.initTask());
} else if (screen === 'prompts') {
  import('./prompt-board.js').then((m) => m.initPromptBoard());
} else if (screen === 'archive') {
  import('./archive.js').then((m) => m.initArchive());
} else if (screen === 'plan') {
  import('./plan.js').then((m) => m.initPlan());
} else if (screen === 'client-home') {
  import('./home-tree.js').then((m) => m.initHomeTree());
} else if (screen === 'search') {
  import('./search.js').then((m) => m.initSearch());
}

// Обсуждение задачи: у владелицы и у клиента один скрипт.
if (screen === 'task' || screen === 'client-task') {
  import('./comments.js').then((m) => m.initComments());
}
