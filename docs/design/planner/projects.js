(() => {
'use strict';
const { $, $$, store, toast } = window.UI;
const root = $('#pjs');
function setView(v) {
  root.dataset.view = v;
  $$('.seg [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  store.set('pj-view', v);
}
setView(store.get('pj-view') === 'list' ? 'list' : 'cards');
$$('.seg [data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
$('#grpFilter').addEventListener('click', e => {
  const b = e.target.closest('[data-g]'); if (!b) return;
  $$('#grpFilter [data-g]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  $$('.pjg').forEach(s => { s.hidden = b.dataset.g !== 'all' && s.dataset.g !== b.dataset.g; });
});
$('#np-g').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) $$('#np-g .chip').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
$('#npf').addEventListener('submit', () => {
  const n = $('#np-n').value.trim();
  if (n) toast('Проект «' + n + '» создан (в макете не сохраняется)');
  $('#npf').reset();
});
})();
