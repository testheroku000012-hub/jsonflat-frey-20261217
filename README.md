# Fastest Nested JSON Flattener to Dotted CSV

[![make.fun · u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/testheroku000012-hub/jsonflat-frey-20261217/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/testheroku000012-hub/jsonflat-frey-20261217/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

Reads the single JSON file in the input directory (an array of row objects),
flattens nested plain objects into dotted columns (`a.b.c`), and writes CSV
with columns sorted by JavaScript's default string sort. Arrays are emitted
as one compact-JSON cell, strings are CSV-quoted only when they contain a
comma, quote, LF, or CR, `null`/missing values are empty cells, and every
line ends with LF.

## Method

The entry is built around four choices, each kept only because it won in
local CPU-time benchmarks against the alternatives:

- **CJS trampoline.** `main.ts` is two lines: it sets the V8 flag below and
  requires `m.cjs`. Keeping the real program in a plain `.cjs` file avoids
  paying TypeScript handling for the whole program; locally this beat both
  putting everything in `main.ts` and an ESM `import` entry.
- **Cold `--no-opt`.** The program runs exactly once, so
  `v8.setFlagsFromString('--no-opt')` is set before any program code loads:
  no JIT compilation is paid for code that never gets warm, while the native
  `JSON.parse`, `Array.prototype.join`, and `replaceAll` still do the heavy
  work. This was the single biggest win locally.
- **Segment-trie interned paths.** Each distinct key-segment path is
  interned once in a trie (null-prototype child objects). The full dotted
  column name is concatenated only when a trie node is created, and the
  column index is cached on the node, so per-cell work never rebuilds or
  re-hashes a long dotted name. Dotted-key collisions (`{"a.b":1}` vs
  `{"a":{"b":2}}`) and mixed shapes (same key as string/number/object/array/
  `null`/`{}` across rows) resolve through one full-name registry, consulted
  once per distinct path. This beat per-cell name concatenation, most
  clearly on deep nesting.
- **Density-adaptive emission.** Rows are stored as flat
  `[column, cell, ...]` pair arrays with raw number/boolean cells. Emission
  scatters pairs into a reused scratch array and `join(',')`s it, except for
  very sparse rows (under 5% density with more than 64 columns), which use
  sorted comma-run emission instead. A hand-written raw scanner was also
  benchmarked and discarded: it lost on total CPU across the profile set.
- **Array-cell quote shortcut.** An array cell with two or more elements
  always contains a top-level comma, so it is quoted without a regex scan
  (and `replaceAll` is skipped when the JSON contains no quote character);
  an empty array (`[]`) is never quoted. Only single-element arrays pay
  the scan. Emission likewise caches each row's sorted column positions
  and the sparse-row cutoff instead of recomputing them per cell/row.

## Run

```sh
node main.ts
```

By default it reads the one file in `/input` and writes the matching `.out`
file to `/output`. Set `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` to override
the directories. Node.js standard library only, no network.

## Local benchmark

Measured on the author's shared development VM (Node v24.22.1; absolute
numbers are far slower than a dedicated grader, so only ratios matter).
CPU time is child-process user+system time.

Amplified work benchmark (module re-required 20x per process, median of 3
processes; 10 synthetic profiles mimicking the described hidden tests —
log, wide-sparse, arrays, deep nesting, key-order, long values, mixed
shapes, numbers, API users, text specials):

| variant | total CPU, 10 profiles (ms/run) | practice example (ms/run) |
| --- | ---: | ---: |
| baseline: name-concat + dense join | 435.0 | 78.9 |
| this entry (trampoline + trie + `--no-opt` + adaptive) | 315.7 | 65.7 |

One-shot process benchmark (median of 15 runs, gross CPU including Node
startup; the empty `main.ts` null entry measured 156–159 ms on this VM):

| input | baseline via same trampoline | this entry |
| --- | ---: | ---: |
| synthetic log profile | 218.5 ms | 191.4 ms |
| kit practice example | 305.7 ms | 257.0 ms |

Correctness was verified byte-for-byte against an independent reference
implementation on the 10 synthetic profiles, 25 edge cases (empty input,
no columns, `__proto__`/`constructor` keys, dotted collisions, emoji sort
order, `\uXXXX` escapes and surrogate pairs, nested/empty arrays, quote/
comma/CR/LF/tab strings, special keys, extreme numbers, depth-32 nesting,
mixed shapes), and all five official kit examples including the practice
file.

## License

MIT — see [LICENSE](LICENSE).
