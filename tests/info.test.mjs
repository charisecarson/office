import test from 'node:test';
import assert from 'node:assert/strict';
import { AMOUNT_MAX, formatRub, parseAmount, parseState, receivedText } from '../src/js/project-info-state.js';

test('сумма: целые рубли с пробелами и знаком рубля', () => {
  assert.equal(parseAmount('150000'), 150000);
  assert.equal(parseAmount('150 000'), 150000);
  assert.equal(parseAmount(' 150 000 ₽ '), 150000);
  assert.equal(parseAmount('30 000 руб.'), 30000);
  assert.equal(parseAmount(String(AMOUNT_MAX)), AMOUNT_MAX);
});

test('сумма: дробь, ноль, минус, буквы и слишком большое отклоняются', () => {
  ['', '0', '-5', '1,5', '1.5', '12a', 'много', String(AMOUNT_MAX + 1), '1 0000000000', null, undefined].forEach((v) => assert.equal(parseAmount(v), null, String(v)));
});

test('сумма на экране: разряды пробелами и рубль', () => {
  assert.equal(formatRub(150000), '150 000 ₽');
  assert.equal(formatRub(0), '0 ₽');
  assert.equal(formatRub(2500), '2 500 ₽');
});

test('«N из M получено»: пустой список без подписи', () => {
  assert.equal(receivedText({ items: [], received: 0, total: 0 }), '');
  assert.equal(receivedText({ received: 2, total: 5 }), '2 из 5 получено');
  assert.equal(receivedText({ received: 0, total: 3 }), '0 из 3 получено');
  assert.equal(receivedText(null), '');
});

test('состояние блока из страницы: битое заменяется запасным', () => {
  const fallback = { items: [], received: 0, total: 0 };
  assert.deepEqual(parseState('{"items":[{"id":1}],"received":0,"total":1}', fallback).items, [{ id: 1 }]);
  ['', 'не json', 'null', '[]', '{"items":5}'].forEach((v) => assert.equal(parseState(v, fallback), fallback, v));
});
