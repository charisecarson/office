// Заголовок вкладки делят фокус-сессия (таймер) и напоминание календаря (мигает поверх): пишет в него только этот модуль.
export const baseTitle = document.title;

let focus = null;
let alert = null;
let timer = 0;

function apply() {
  const blink = alert && Math.floor(Date.now() / 1000) % 2 === 1;
  document.title = blink ? alert : (focus ?? baseTitle);
}

export function setFocusTitle(text) {
  focus = text;
  apply();
}

export function setAlertTitle(text) {
  alert = text;
  clearInterval(timer);
  timer = text ? setInterval(apply, 1000) : 0;
  apply();
}
