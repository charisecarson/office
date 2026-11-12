import { initShell } from './shell.js';
import { showFlash } from './toast.js';
import { initPromptCopy } from './prompt.js';

initShell();
showFlash();
initPromptCopy();

const screen = document.querySelector('.shell')?.dataset.screen;

if (screen === 'home') {
  import('./home.js').then((m) => m.initHome());
} else if (screen === 'settings') {
  import('./settings.js').then((m) => m.initSettings());
} else if (screen === 'project') {
  import('./project.js').then((m) => m.initProject());
} else if (screen === 'task') {
  import('./task.js').then((m) => m.initTask());
} else if (screen === 'archive') {
  import('./archive.js').then((m) => m.initArchive());
}
