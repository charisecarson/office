import { el } from './text.js';

// Построчное сравнение двух текстов по наибольшей общей подпоследовательности.
function lcsMarks(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const markA = new Array(n).fill(true);
  const markB = new Array(m).fill(true);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      markA[i] = false;
      markB[j] = false;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return [markA, markB];
}

function column(title, lines, marks) {
  const box = el('section', 'diff__col');
  box.append(el('h3', 'diff__title', title));
  const body = el('div', 'diff__body');
  lines.forEach((text, i) => {
    const row = el('div', marks[i] ? 'diff__line diff__line--changed' : 'diff__line', text === '' ? ' ' : text);
    body.append(row);
  });
  box.append(body);
  return box;
}

export function diffView(leftTitle, leftText, rightTitle, rightText) {
  const a = String(leftText).split('\n').slice(0, 2000);
  const b = String(rightText).split('\n').slice(0, 2000);
  const [ma, mb] = lcsMarks(a, b);
  const wrap = el('div', 'diff');
  wrap.append(column(leftTitle, a, ma), column(rightTitle, b, mb));
  return wrap;
}
