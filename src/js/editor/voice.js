// Голосовой ввод: чистая логика без редактора. Распознавание делает браузер (Web Speech API), на наш сервер ничего не уходит.

export const VOICE_LANG = 'ru-RU';
export const MAX_EMPTY_RESTARTS = 3;

export function speechApi(win = globalThis.window) {
  return win?.SpeechRecognition || win?.webkitSpeechRecognition || null;
}

// Из события распознавания: новые окончательные фрагменты и текущий промежуточный текст.
export function readResults(event) {
  let final = '';
  let interim = '';
  const list = event?.results;
  if (!list) return { final, interim };
  for (let i = event.resultIndex ?? 0; i < list.length; i += 1) {
    const text = list[i]?.[0]?.transcript ?? '';
    if (list[i].isFinal) final += text;
    else interim += text;
  }
  return { final: final.trim(), interim: interim.trim() };
}

const SENTENCE_END = /[.!?…]\s*$/;

function capitalize(text) {
  return text.charAt(0).toLocaleUpperCase('ru-RU') + text.slice(1);
}

// before — текст абзаца до курсора. Пробел между фрагментами, заглавная в начале абзаца и после конца предложения.
export function joinFragment(before, text, { code = false } = {}) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const atStart = before.trim() === '';
  const out = !code && (atStart || SENTENCE_END.test(before)) ? capitalize(clean) : clean;
  return before === '' || /\s$/.test(before) ? out : ` ${out}`;
}

export const START_FAILED = 'start-failed';

const SITE_HINT = 'Нажми значок слева от адреса сайта → «Микрофон» → «Разрешить» и обнови страницу';

function notAllowed(env) {
  if (env.secure === false) return ['insecure', 'Голосовой ввод работает только на защищённом сайте: адрес должен начинаться с https://'];
  if (env.policy === false) return ['policy', 'Микрофон запрещён для этой страницы настройкой сервера (заголовок Permissions-Policy), браузер тут ни при чём. Перешли код ниже тому, кто настраивает сайт'];
  if (env.permission === 'denied') return ['denied', `Доступ к микрофону для этого сайта запрещён в браузере. ${SITE_HINT}`];
  if (env.permission === 'granted') return ['granted', 'Браузер разрешает микрофон этому сайту, но не дал его распознаванию речи. Проверь доступ Chrome к микрофону в настройках системы и перезапусти Chrome'];
  return ['', `Нет доступа к микрофону. ${SITE_HINT}`];
}

const MESSAGES = {
  'service-not-allowed': 'Браузер не разрешил службу распознавания речи. Так бывает в окне инкогнито, в браузерах на основе Chrome и при запрете администратором компьютера. Попробуй обычное окно Chrome или Edge',
  'audio-capture': 'Микрофон не найден или занят другой программой. Проверь, что он подключён и выбран в настройках Chrome',
  network: 'Нет связи со службой распознавания речи: Chrome отправляет звук на серверы Google. Проверь интернет; мешать могут VPN и блокировщики',
  'no-speech': 'Речь не распознана: микрофон ничего не услышал. Говори ближе или проверь, тот ли микрофон выбран',
  'language-not-supported': 'Браузер не распознаёт русскую речь',
  [START_FAILED]: 'Голосовой ввод не запустился. Обнови страницу и попробуй ещё раз',
};

/**
 * Сообщение об ошибке распознавания: { text, code } или null (обрыв нами же: aborted).
 * env — что известно о странице: secure (HTTPS), policy (Permissions-Policy пускает микрофон), permission (granted, denied, prompt).
 */
export function errorInfo(code, env = {}) {
  if (code === 'aborted') return null;
  if (code === 'not-allowed') {
    const [why, text] = notAllowed(env);
    return { text, code: why ? `${code}/${why}` : code };
  }
  return { text: MESSAGES[code] ?? 'Голосовой ввод остановился', code: code || 'unknown' };
}

// Состояние микрофона для разбора not-allowed. Ничего не запрашивает и не включает.
export async function micEnv(win = globalThis.window) {
  const env = { secure: win?.isSecureContext };
  try {
    const policy = win?.document?.permissionsPolicy ?? win?.document?.featurePolicy;
    if (policy?.allowsFeature) env.policy = policy.allowsFeature('microphone');
  } catch { /* нет API политики */ }
  try {
    env.permission = (await win.navigator.permissions.query({ name: 'microphone' })).state;
  } catch { /* браузер не отвечает о микрофоне */ }
  return env;
}

/**
 * Управляет одним распознаванием. Callbacks: onFinal(text), onInterim(text), onState(active), onError(code) — текст по коду даёт errorInfo.
 * Перезапуск при onend во время записи (Chrome обрывает по паузе), но не больше MAX_EMPTY_RESTARTS подряд без результата.
 */
export function createVoice({ Recognition, onFinal, onInterim, onState, onError, lang = VOICE_LANG }) {
  let rec = null;
  let active = false;
  let empty = 0;
  let failed = false;

  const finish = (code) => {
    const was = active;
    active = false;
    onInterim('');
    if (rec) {
      const r = rec;
      rec = null;
      r.onresult = r.onerror = r.onend = null;
      try {
        r.abort();
      } catch { /* уже остановлено */ }
    }
    if (was) onState(false);
    if (code) onError(code);
  };

  const begin = () => {
    rec = new Recognition();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      const { final, interim } = readResults(event);
      if (final || interim) empty = 0;
      if (final) onFinal(final);
      onInterim(interim);
    };
    rec.onerror = (event) => {
      const code = event?.error ?? '';
      if (code === 'aborted') return;
      failed = true;
      finish(code || 'unknown');
    };
    rec.onend = () => {
      if (!active || failed) return;
      onInterim('');
      empty += 1;
      if (empty > MAX_EMPTY_RESTARTS) {
        finish('no-speech');
        return;
      }
      try {
        rec.start();
      } catch {
        finish(START_FAILED);
      }
    };
    rec.start();
  };

  return {
    get active() {
      return active;
    },
    start() {
      if (active) return;
      active = true;
      failed = false;
      empty = 0;
      try {
        begin();
      } catch {
        active = false;
        finish(START_FAILED);
        return;
      }
      onState(true);
    },
    stop() {
      finish(null);
    },
  };
}
