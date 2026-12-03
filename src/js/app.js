import { initShell } from './shell.js';
import { showFlash } from './toast.js';
import { initPromptCopy } from './prompt.js';
import { initFocus } from './focus.js';
import { initToday } from './today.js';
import { initDatePickers } from './datepicker.js';
import { initTimePickers } from './timepicker.js';
import { initDialogBackdrop } from './dialog.js';

initShell();
initDatePickers();
initTimePickers();
initDialogBackdrop();
showFlash();
initPromptCopy();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});

const screen = document.querySelector('.shell')?.dataset.screen;

if (screen && !screen.startsWith('client')) {
  initFocus();
  initToday();
}

if (screen === 'home') {
  import('./home.js').then((m) => m.initHome());
} else if (screen === 'projects') {
  import('./projects.js').then((m) => m.initProjects());
} else if (screen === 'settings') {
  import('./settings.js').then((m) => m.initSettings());
} else if (screen === 'project') {
  import('./project.js').then((m) => m.initProject());
} else if (screen === 'board') {
  import('./board.js').then((m) => m.initBoard());
} else if (screen === 'wall') {
  import('./wall.js').then((m) => m.initWall());
} else if (screen === 'project-files') {
  import('./project-files.js').then((m) => m.initProjectFiles());
} else if (screen === 'tool') {
  import('./tool.js').then((m) => m.initTool());
} else if (screen === 'task') {
  import('./task.js').then((m) => m.initTask());
} else if (screen === 'archive') {
  import('./archive.js').then((m) => m.initArchive());
} else if (screen === 'calendar') {
  import('./calendar.js').then((m) => m.initCalendar());
} else if (screen === 'client-home') {
  import('./home-tree.js').then((m) => m.initHomeTree());
} else if (screen === 'search') {
  import('./search.js').then((m) => m.initSearch());
}

// «Заметки» владелицы: правая колонка главной, «Всех проектов», проекта, задачи, страниц-инструментов и панель календаря.
if (document.querySelector('[data-gl-slot]')) {
  import('./general-list.js').then((m) => m.initGeneralList());
}

// Обсуждение задачи: у владелицы и у клиента один скрипт.
if (screen === 'task' || screen === 'client-task') {
  import('./comments.js').then((m) => m.initComments());
}
