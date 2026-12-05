import { el, icon } from './text.js';

const FILTER_SEL = [
  '[data-status-filter]',
  '[data-direction-filter]',
  '[data-type-filter]',
  '[data-section-filter]',
  '[data-fav-filter]',
  '[data-hide-done]',
  '[data-pj-status]',
  '#att',
].join(', ');

export function countActiveNavFilters(box) {
  let count = 0;

  box.querySelectorAll('input[type="radio"]:checked').forEach((inp) => {
    if (inp.hasAttribute('data-wall-cols')) return;
    if (inp.value && inp.value !== 'all') count += 1;
  });

  box.querySelectorAll('input[type="checkbox"]:checked').forEach((inp) => {
    if (inp.hasAttribute('data-hide-done') || inp.hasAttribute('data-fav-filter')) count += 1;
  });

  box.querySelectorAll('[data-pj-status] [data-s][aria-pressed="true"]').forEach((btn) => {
    if (btn.dataset.s && btn.dataset.s !== 'all') count += 1;
  });

  box.querySelectorAll('#att [data-att][aria-pressed="true"]').forEach(() => {
    count += 1;
  });

  return count;
}

// На телефоне (≤ 760 px) сворачивает полосы фильтров в проектах, общем списке проектов и информации/справочнике
// в компактную кнопку «Фильтры» со счётчиком активных и раскрывающейся панелью. На десктопе скрыто через CSS.
export function initMobileFilters() {
  const navgs = document.querySelectorAll('.navg');
  let seq = 0;

  navgs.forEach((navg) => {
    const box = navg.querySelector(':scope > .navg__f');
    if (!box || !box.querySelector(FILTER_SEL)) return;

    seq += 1;
    if (!box.id) box.id = `mflt-panel-${seq}`;

    const bar = el('div', 'mflt__bar');
    const btn = el('button', 'sbtn mflt__btn');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', box.id);

    const cnt = el('span', 'mflt__cnt');
    cnt.hidden = true;

    btn.append(
      icon('sort', 'icon--sm'),
      el('span', 'mflt__lbl', 'Фильтры'),
      cnt,
      icon('chev-down', 'icon--sm mflt__chev'),
    );
    bar.append(btn);
    box.before(bar);

    const setOpen = (open) => {
      navg.dataset.mflt = open ? 'open' : 'closed';
      btn.setAttribute('aria-expanded', String(open));
    };

    const sync = () => {
      const n = countActiveNavFilters(box);
      cnt.textContent = String(n);
      cnt.hidden = n === 0;
      btn.toggleAttribute('data-active', n > 0);
    };

    setOpen(false);
    sync();

    btn.addEventListener('click', () => {
      setOpen(navg.dataset.mflt !== 'open');
    });

    box.addEventListener('change', sync);
    box.addEventListener('click', () => requestAnimationFrame(sync));

    const obs = new MutationObserver(sync);
    obs.observe(box, {
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-pressed', 'checked', 'hidden'],
    });
  });
}
