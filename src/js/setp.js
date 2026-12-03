// Телефон: верхняя плашка настроек сворачивается в строку «название и три главных значения», по нажатию раскрывается.
export function initSetp() {
  document.querySelectorAll('.setp').forEach((setp, n) => {
    const props = setp.querySelector(':scope > .setp__p');
    if (!props || props.id === 'att') return;
    props.id ||= `setp-${n}`;
    const summary = document.createElement('small');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'setp__tg';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', props.id);
    const title = document.createElement('b');
    title.textContent = setp.getAttribute('aria-label') || 'Настройки';
    const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chev.setAttribute('class', 'icon icon--sm');
    chev.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-chev-down');
    chev.append(use);
    toggle.append(title, summary, chev);

    const fill = () => {
      summary.textContent = [...setp.querySelectorAll('[data-setp-main]')]
        .slice(0, 3)
        .map((e) => e.textContent.trim())
        .filter(Boolean)
        .join(' · ');
    };
    fill();
    new MutationObserver(fill).observe(props, { subtree: true, childList: true, characterData: true });
    toggle.addEventListener('click', () => {
      const folded = setp.toggleAttribute('data-fold');
      toggle.setAttribute('aria-expanded', String(!folded));
    });
    setp.dataset.fold = '';
    setp.prepend(toggle);
  });
}
