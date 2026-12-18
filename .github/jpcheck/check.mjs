// 日本国内向けの曲のデータ・曲名がリポジトリに入っていないかを確かめる（ローカル用）。
// 曲の一覧はリポジトリの外にある（既定 /home/claude/jpsongs）。このスクリプト自身は曲の id・曲名を持たない。
//   node .github/jpcheck/check.mjs [曲のフォルダ]
// 一覧が見つからないとき（GitHub Actions など）は何もせずに終わる。見つかったら 1 で終わる。
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = process.argv[2] || process.env.JP_SONGS_DIR || '/home/claude/jpsongs';
const idx = join(dir, 'songs', 'index.json');
if (!existsSync(idx)) { console.log('日本国内向けの曲の一覧がないので確かめません: ' + idx); process.exit(0); }
const list = JSON.parse(readFileSync(idx, 'utf8'));
const needles = [];
for (const s of list) {
  needles.push(['id', s.id], ['曲名', s.title]);
  const f = join(dir, 'songs', s.id + '.json');
  if (existsSync(f)) {   // 旋律・和音・低音の書き出し（先頭の長めの部分）もさがす
    const d = JSON.parse(readFileSync(f, 'utf8'));
    for (const [k, v] of Object.entries(d.sec || {})) for (const f2 of ['m', 'c', 'b']) if (v[f2] && v[f2].length >= 40) needles.push([k + '.' + f2, v[f2].slice(0, 60)]);
  }
}
if (list.length === 0 || needles.length === 0) { console.log('一覧が空です'); process.exit(1); }
const files = execFileSync('git', ['-C', repo, 'ls-files', '-z'], {encoding: 'utf8'}).split('\0').filter(Boolean);
const extra = [];   // 追跡していない作業中のファイルも見る（配信されるフォルダの中のもの）
for (const f of execFileSync('git', ['-C', repo, 'ls-files', '-z', '--others', '--exclude-standard'], {encoding: 'utf8'}).split('\0').filter(Boolean)) extra.push(f);
let bad = 0, n = 0;
for (const f of [...new Set([...files, ...extra, 'index.html'])]) {
  const p = join(repo, f); if (!existsSync(p)) continue;
  const buf = readFileSync(p); n++;
  const txt = buf.toString('utf8');
  for (const [k, v] of needles) if (txt.includes(v)) { console.log('見つかった: ' + f + ' に ' + k + '（' + (k === '曲名' || k === 'id' ? '…' : v.slice(0, 12) + '…') + '）'); bad++; }
}
console.log((bad ? 'NG' : 'OK') + '：' + n + ' ファイル・' + list.length + ' 曲（' + needles.length + ' 個の文字列）を確かめました');
process.exit(bad ? 1 : 0);
