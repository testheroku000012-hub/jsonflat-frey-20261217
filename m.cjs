'use strict';
// Fastest Nested JSON Flattener to Dotted CSV.
// Method: CJS trampoline (main.ts sets --no-opt, then requires this file) +
// segment-trie interned paths + density-adaptive emission.
// - Cold one-shot run: --no-opt avoids paying JIT compilation for code that
//   runs exactly once; native JSON.parse / join / replaceAll do the heavy work.
// - Each distinct key segment path is interned once in a trie; the full
//   dotted column name is built only when a trie node is created, and the
//   column index is cached on the node (dotted-key collisions and mixed
//   shapes resolve through one full-name registry, once per distinct path).
// - Rows are stored as flat [column, cell, ...] pair arrays with raw
//   number/boolean cells (join/concat stringifies them). Emission is dense
//   scatter into a reused scratch array, except for very sparse rows
//   (<5% density, >64 columns) which use sorted comma-run emission.
const fs = require('node:fs');
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const file = fs.readdirSync(inDir)[0];
const data = JSON.parse(fs.readFileSync(inDir + '/' + file, 'utf8'));
const names = [];
const colMap = new Map();
const rowsPairs = new Array(data.length);
const root = { c: Object.create(null), full: '', col: -1 };
const RE = /[,"\n\r]/;
function colOfNode(child) {
  let c = colMap.get(child.full);
  if (c === undefined) { c = names.length; colMap.set(child.full, c); names.push(child.full); }
  child.col = c;
  return c;
}
function trav(obj, node, pairs) {
  const nc = node.c;
  for (const k in obj) {
    const v = obj[k];
    let child = nc[k];
    if (child === undefined) {
      child = { c: Object.create(null), full: node.full === '' ? k : node.full + '.' + k, col: -1 };
      nc[k] = child;
    }
    const t = typeof v;
    if (t === 'object' && v !== null && !Array.isArray(v)) { trav(v, child, pairs); continue; }
    let col = child.col;
    if (col < 0) col = colOfNode(child);
    if (t === 'string') pairs.push(col, RE.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v);
    else if (t === 'object') {
      if (v === null) pairs.push(col, '');
      else {
        const s = JSON.stringify(v);
        // len>=2: top-level comma guaranteed, quoting always required;
        // len 0 is '[]', never quoted. Only len 1 needs the regex scan.
        // The includes guard skips replaceAll's scan+copy for quote-free
        // (e.g. numeric) arrays, the common case.
        pairs.push(col, v.length > 1 ? '"' + (s.includes('"') ? s.replaceAll('"', '""') : s) + '"'
          : v.length === 0 ? s
          : RE.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s);
      }
    } else pairs.push(col, v);
  }
}
for (let r = 0; r < data.length; r++) {
  const pairs = [];
  rowsPairs[r] = pairs;
  trav(data[r], root, pairs);
}
const sorted = names.slice().sort();
const n = sorted.length;
const pos = new Array(n);
let out = '';
for (let i = 0; i < n; i++) {
  pos[colMap.get(sorted[i])] = i;
  if (i) out += ',';
  const s = sorted[i];
  out += RE.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}
out += '\n';
const scratch = new Array(n).fill('');
const commas = [''];
function commaRun(k) { let c = commas[k]; if (c === undefined) { c = ','.repeat(k); commas[k] = c; } return c; }
// Sparse-row cutoff derived once: pairs.length < sparseMax is the old
// (n > 64 && pairs.length < n * 0.1) test, with sparseMax 0 disabling it.
const sparseMax = n > 64 ? n * 0.1 : 0;
for (let r = 0; r < rowsPairs.length; r++) {
  const pairs = rowsPairs[r];
  const len = pairs.length;
  if (len < sparseMax) {
    if (len === 0) { out += commaRun(n - 1) + '\n'; continue; }
    for (let i = 0; i < len; i += 2) pairs[i] = pos[pairs[i]];
    for (let a = 2; a < len; a += 2) {
      const p = pairs[a], v = pairs[a + 1]; let b = a - 2;
      while (b >= 0 && pairs[b] > p) { pairs[b + 2] = pairs[b]; pairs[b + 3] = pairs[b + 1]; b -= 2; }
      pairs[b + 2] = p; pairs[b + 3] = v;
    }
    let s = ''; let cur = 0;
    for (let i = 0; i < len; i += 2) {
      const p = pairs[i];
      s += commaRun(p - cur + (cur > 0 ? 1 : 0)) + pairs[i + 1];
      cur = p + 1;
    }
    if (cur < n) s += commaRun(n - cur);
    out += s + '\n';
  } else {
    // Cache sorted positions back into pairs so the reset loop needs no
    // second pos[] lookup per cell.
    for (let i = 0; i < len; i += 2) { const p = pos[pairs[i]]; pairs[i] = p; scratch[p] = pairs[i + 1]; }
    out += scratch.join(',') + '\n';
    for (let i = 0; i < len; i += 2) scratch[pairs[i]] = '';
  }
}
fs.writeFileSync(outDir + '/' + file.replace(/\.in$/, '.out'), out);
