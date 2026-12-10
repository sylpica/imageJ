// N6/N11 バイアスゲート（2026-12-10 追加要件N6/N11で常備）
// 使い方: node tests/bias-gate.mjs — 閾値を超えたら exit 1 で失敗する。
// 計測対象: 「正解が単独最長」の割合（N6）、断定表現・ヘッジ表現の正解/誤答の出現率乖離、
//           問題文とのキーワード重複の正解偏り、数値選択肢での正解の中央値偏り（N11）。
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function load(file) {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(base, file), 'utf8'), ctx);
  return ctx.window.IJDATA2;
}
const banks = [
  { name: 'imagej', qs: load('data-questions.js').questions },
  { name: 'edu', qs: load('data-edu.js').eduQuestions },
];

const ASSERT = [/必ず/, /全て/, /すべて/, /絶対(?!値)/, /決して/, /のみ/, /一切/, /常に/, /全く/];
const HEDGE = ['含む', 'など', '場合がある', 'ことがある', 'できる', '可能性', '一般的', '通常は', 'しばしば', '主に'];
const hasAssert = s => ASSERT.some(re => re.test(s));
const hasHedge = s => HEDGE.some(w => s.includes(w));
function bigrams(s) {
  const t = s.replace(/[^぀-ヿ一-鿿]/g, '');
  const set = new Set();
  for (let i = 0; i + 1 < t.length; i++) set.add(t.slice(i, i + 2));
  return set;
}
function overlap(q, c) {
  const qb = bigrams(q); if (!qb.size) return 0;
  const cb = bigrams(c);
  let n = 0; cb.forEach(b => { if (qb.has(b)) n++; });
  return n / Math.max(1, Math.min(qb.size, cb.size));
}
const numRe = /^-?[\d０-９]+(\.[\d０-９]+)?\s*(%|％|倍|bit|ビット|px|画素|nm|μm|mm|dpi|MB|KB|GB|段階|値|個|回|秒|分)?$/;

let failed = false;
function check(label, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label + ' — ' + detail);
  if (!ok) failed = true;
}

for (const bank of banks) {
  const qs = bank.qs;
  let uniq = 0, aC = 0, aW = 0, hC = 0, hW = 0, nC = 0, nW = 0, ovC = 0, ovW = 0;
  const ranks = [];
  for (const q of qs) {
    const lens = q.c.map(c => [...c].length);
    const max = Math.max(...lens);
    if (lens[q.a] === max && lens.filter(l => l === max).length === 1) uniq++;
    q.c.forEach((c, i) => {
      const correct = i === q.a;
      if (correct) { nC++; ovC += overlap(q.q, c); } else { nW++; ovW += overlap(q.q, c); }
      if (hasAssert(c)) correct ? aC++ : aW++;
      if (hasHedge(c)) correct ? hC++ : hW++;
    });
    const nums = q.c.map(c => { const m = c.replace(/[０-９]/g, s => String.fromCharCode(s.charCodeAt(0) - 0xFEE0)).match(/-?[\d.]+/); return numRe.test(c.trim()) && m ? parseFloat(m[0]) : null; });
    if (nums.filter(v => v !== null).length >= 3) {
      const sorted = nums.map((v, i) => [v, i]).filter(x => x[0] !== null).sort((a, b) => a[0] - b[0]);
      ranks.push(sorted.findIndex(x => x[1] === q.a) / (sorted.length - 1));
    }
  }
  const r = (a, b) => a / b;
  check(`${bank.name} N6 unique-longest-correct <= 40%`, r(uniq, qs.length) <= 0.40, `${uniq}/${qs.length} = ${(100 * r(uniq, qs.length)).toFixed(1)}%`);
  const aDiv = Math.abs(r(aC, nC) - r(aW, nW)) * 100;
  check(`${bank.name} N11 assertive divergence <= 5pt`, aDiv <= 5, `correct ${(100 * r(aC, nC)).toFixed(1)}% vs wrong ${(100 * r(aW, nW)).toFixed(1)}% (div ${aDiv.toFixed(1)}pt)`);
  const hDiv = Math.abs(r(hC, nC) - r(hW, nW)) * 100;
  check(`${bank.name} N11 hedge divergence <= 10pt`, hDiv <= 10, `correct ${(100 * r(hC, nC)).toFixed(1)}% vs wrong ${(100 * r(hW, nW)).toFixed(1)}% (div ${hDiv.toFixed(1)}pt)`);
  check(`${bank.name} N11 keyword overlap correct <= wrong + 0.02`, ovC / nC <= ovW / nW + 0.02, `correct ${(ovC / nC).toFixed(3)} vs wrong ${(ovW / nW).toFixed(3)}`);
  if (ranks.length >= 5) {
    const mean = ranks.reduce((a, b) => a + b, 0) / ranks.length;
    check(`${bank.name} N11 numeric median rank in 0.3..0.7`, mean >= 0.3 && mean <= 0.7, `n=${ranks.length} mean=${mean.toFixed(2)}`);
  } else {
    console.log(`SKIP ${bank.name} N11 numeric median — numeric questions ${ranks.length} < 5`);
  }
}
if (failed) { console.error('BIAS GATE FAILED'); process.exit(1); }
console.log('BIAS GATE PASSED');
