import { initShell } from './shell.js';
import { showFlash, toast } from './toast.js';
import { initPromptCopy } from './prompt.js';
import { initGoogleEmbeds } from './gembed.js';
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
initGoogleEmbeds();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});

const screen = document.querySelector('.shell')?.dataset.screen;

if (screen && !screen.startsWith('client')) {
  initFocus();
  initToday();
}

const loadScreen = (loader, run) => loader().then(run).catch(() => {
  toast('Не удалось загрузить экран. Обнови страницу.', 'error');
});

if (screen === 'home') {
  loadScreen(() => import('./home.js'), (m) => m.initHome());
} else if (screen === 'projects') {
  loadScreen(() => import('./projects.js'), (m) => m.initProjects());
} else if (screen === 'settings') {
  loadScreen(() => import('./settings.js'), (m) => m.initSettings());
} else if (screen === 'project') {
  loadScreen(() => import('./project.js'), (m) => m.initProject());
} else if (screen === 'board') {
  loadScreen(() => import('./board.js'), (m) => m.initBoard());
} else if (screen === 'wall') {
  loadScreen(() => import('./wall.js'), (m) => m.initWall());
} else if (screen === 'project-files') {
  loadScreen(() => import('./project-files.js'), (m) => m.initProjectFiles());
} else if (screen === 'tool') {
  loadScreen(() => import('./tool.js'), (m) => m.initTool());
} else if (screen === 'task') {
  loadScreen(() => import('./task.js'), (m) => m.initTask());
} else if (screen === 'archive') {
  loadScreen(() => import('./archive.js'), (m) => m.initArchive());
} else if (screen === 'calendar') {
  loadScreen(() => import('./calendar.js'), (m) => m.initCalendar());
} else if (screen === 'client-home') {
  loadScreen(() => import('./home-tree.js'), (m) => m.initHomeTree());
} else if (screen === 'search') {
  loadScreen(() => import('./search.js'), (m) => m.initSearch());
}

// «Заметки» владелицы: правая колонка главной, «Всех проектов», проекта, задачи, страниц-инструментов и панель календаря.
if (document.querySelector('[data-gl-slot]')) {
  loadScreen(() => import('./general-list.js'), (m) => m.initGeneralList());
}

// Обсуждение задачи: у владелицы и у клиента один скрипт.
if (screen === 'task' || screen === 'client-task') {
  loadScreen(() => import('./comments.js'), (m) => m.initComments());
}
