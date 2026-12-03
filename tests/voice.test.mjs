import './dom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoice, errorInfo, micEnv, joinFragment, readResults, speechApi, MAX_EMPTY_RESTARTS, START_FAILED } from '../src/js/editor/voice.js';

const res = (text, isFinal) => Object.assign([{ transcript: text }], { isFinal });

class Mock {
  static all = [];
  constructor() {
    Mock.all.push(this);
    this.starts = 0;
    this.aborts = 0;
  }
  start() { this.starts += 1; }
  abort() { this.aborts += 1; }
}

function make() {
  Mock.all = [];
  const log = { final: [], interim: [], state: [], errors: [] };
  const voice = createVoice({
    Recognition: Mock,
    onFinal: (t) => log.final.push(t),
    onInterim: (t) => log.interim.push(t),
    onState: (s) => log.state.push(s),
    onError: (m) => log.errors.push(m),
  });
  return { voice, log, rec: () => Mock.all[0] };
}

test('speechApi: есть только при наличии API', () => {
  assert.equal(speechApi({}), null);
  assert.equal(speechApi({ webkitSpeechRecognition: Mock }), Mock);
  assert.equal(speechApi({ SpeechRecognition: Mock }), Mock);
});

test('readResults: окончательные и промежуточные с resultIndex', () => {
  const event = { resultIndex: 1, results: [res('старое', true), res(' привет ', true), res('как де', false)] };
  assert.deepEqual(readResults(event), { final: 'привет', interim: 'как де' });
  assert.deepEqual(readResults({}), { final: '', interim: '' });
});

test('joinFragment: пробелы и заглавные', () => {
  assert.equal(joinFragment('', 'привет мир'), 'Привет мир');
  assert.equal(joinFragment('Привет', 'мир'), ' мир');
  assert.equal(joinFragment('Привет ', 'мир'), 'мир');
  assert.equal(joinFragment('Конец.', 'новое'), ' Новое');
  assert.equal(joinFragment('Конец. ', 'новое'), 'Новое');
  assert.equal(joinFragment('', '   '), '');
  assert.equal(joinFragment('', '  много   пробелов '), 'Много пробелов');
  assert.equal(joinFragment('', 'код', { code: true }), 'код');
});

test('errorInfo: у каждой ошибки свой текст и код', () => {
  const codes = ['service-not-allowed', 'audio-capture', 'network', 'no-speech', 'language-not-supported', START_FAILED];
  const texts = codes.map((c) => errorInfo(c).text);
  assert.equal(new Set(texts).size, codes.length);
  codes.forEach((c) => assert.equal(errorInfo(c).code, c));
  assert.match(errorInfo('audio-capture').text, /Микрофон не найден/);
  assert.match(errorInfo('network').text, /Нет связи со службой распознавания/);
  assert.match(errorInfo('no-speech').text, /^Речь не распознана/);
  assert.deepEqual(errorInfo('weird'), { text: 'Голосовой ввод остановился', code: 'weird' });
  assert.equal(errorInfo('').code, 'unknown');
  assert.equal(errorInfo('aborted'), null);
});

test('errorInfo: not-allowed разбирается по состоянию страницы', () => {
  assert.deepEqual(errorInfo('not-allowed', { secure: false }).code, 'not-allowed/insecure');
  const policy = errorInfo('not-allowed', { secure: true, policy: false, permission: 'granted' });
  assert.equal(policy.code, 'not-allowed/policy');
  assert.match(policy.text, /Permissions-Policy/);
  assert.match(errorInfo('not-allowed', { secure: true, policy: true, permission: 'denied' }).text, /запрещён в браузере/);
  assert.equal(errorInfo('not-allowed', { secure: true, policy: true, permission: 'granted' }).code, 'not-allowed/granted');
  assert.deepEqual(errorInfo('not-allowed', {}).code, 'not-allowed');
  assert.match(errorInfo('not-allowed').text, /Нет доступа к микрофону/);
  assert.notEqual(errorInfo('service-not-allowed').text, errorInfo('not-allowed').text);
});

test('micEnv: политика, разрешение, HTTPS; без API — пусто', async () => {
  const win = {
    isSecureContext: true,
    document: { featurePolicy: { allowsFeature: (f) => f !== 'microphone' } },
    navigator: { permissions: { query: async ({ name }) => ({ state: name === 'microphone' ? 'granted' : 'prompt' }) } },
  };
  assert.deepEqual(await micEnv(win), { secure: true, policy: false, permission: 'granted' });
  assert.deepEqual(await micEnv({ isSecureContext: false, document: {}, navigator: {} }), { secure: false });
  const rejecting = { isSecureContext: true, document: {}, navigator: { permissions: { query: async () => { throw new TypeError('microphone'); } } } };
  assert.deepEqual(await micEnv(rejecting), { secure: true });
});

test('createVoice: настройки, фрагменты, остановка', () => {
  const { voice, log, rec } = make();
  voice.start();
  const r = rec();
  assert.equal(r.lang, 'ru-RU');
  assert.equal(r.continuous, true);
  assert.equal(r.interimResults, true);
  assert.equal(voice.active, true);
  r.onresult({ resultIndex: 0, results: [res('приве', false)] });
  r.onresult({ resultIndex: 0, results: [res('привет', true)] });
  assert.deepEqual(log.final, ['привет']);
  assert.equal(log.interim.at(-1), '');
  voice.stop();
  assert.equal(voice.active, false);
  assert.equal(r.aborts, 1);
  assert.deepEqual(log.state, [true, false]);
  assert.deepEqual(log.errors, []);
});

test('createVoice: перезапуск при onend, но не бесконечный', () => {
  const { voice, log, rec } = make();
  voice.start();
  const r = rec();
  for (let i = 0; i < MAX_EMPTY_RESTARTS; i += 1) r.onend();
  assert.equal(r.starts, 1 + MAX_EMPTY_RESTARTS);
  assert.equal(voice.active, true);
  r.onend();
  assert.equal(voice.active, false);
  assert.deepEqual(log.errors, ['no-speech']);
});

test('createVoice: результат сбрасывает счётчик перезапусков', () => {
  const { voice, rec } = make();
  voice.start();
  const r = rec();
  r.onend();
  r.onend();
  r.onresult({ resultIndex: 0, results: [res('да', true)] });
  r.onend();
  r.onend();
  r.onend();
  assert.equal(voice.active, true);
});

test('createVoice: ошибка останавливает без перезапуска и один раз показывает сообщение', () => {
  const { voice, log, rec } = make();
  voice.start();
  const r = rec();
  const onend = r.onend;
  r.onerror({ error: 'not-allowed' });
  onend();
  assert.equal(voice.active, false);
  assert.equal(r.starts, 1);
  assert.deepEqual(log.errors, ['not-allowed']);
});

test('createVoice: start бросает — остановка с сообщением', () => {
  const { voice, log } = make();
  Mock.prototype.start = function start() { throw new Error('busy'); };
  voice.start();
  Mock.prototype.start = function start() { this.starts += 1; };
  assert.equal(voice.active, false);
  assert.deepEqual(log.errors, [START_FAILED]);
  assert.deepEqual(log.state, []);
});

test('createVoice: повторный старт после остановки работает', () => {
  const { voice } = make();
  voice.start();
  voice.stop();
  voice.start();
  assert.equal(voice.active, true);
  assert.equal(Mock.all.length, 2);
});
