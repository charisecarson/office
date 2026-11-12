import { initShell } from './shell.js';

initShell();

const screen = document.querySelector('.shell')?.dataset.screen;

if (screen === 'home') {
  import('./home.js').then((m) => m.initHome());
} else if (screen === 'settings') {
  import('./settings.js').then((m) => m.initSettings());
}
