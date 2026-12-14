// ブラスリズム 合奏サーバー
// 役目：部屋の番号を発行し、曲・パート・開始時刻・得点を参加者どうしで共有する。音は送らない。
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400'
};
const json = (o, s = 200) => new Response(JSON.stringify(o), {status: s, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS}});
const bad = (m, s = 400) => json({error: m, t: Date.now()}, s);
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const int = (v, lo, hi, d = lo) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const ACTIVE = 15000;          // この時間内に通信があった人を「部屋にいる」とみなす
const KEEP = 6 * 3600 * 1000;  // 部屋を残す時間
const MAX_PLAYERS = 8;
const SONG = /^[a-z0-9-]{1,40}$/, PART = /^[A-Za-z:]{0,8}$/, CODE = /^\d{4}$/;

async function view(env, code, pid) {
  const now = Date.now();
  const room = await env.DB.prepare('SELECT code,song,level,near,state,start_at,host FROM rooms WHERE code=?').bind(code).first();
  if (!room) return null;
  const rs = await env.DB.prepare('SELECT pid,name,part,score,combo,acc,done FROM players WHERE room=? AND seen>? ORDER BY rowid').bind(code, now - ACTIVE).all();
  const list = rs.results;
  // ホストがいなくなったら、問い合わせた人をホストにする
  if (!list.some(p => p.pid === room.host) && list.some(p => p.pid === pid)) {
    await env.DB.prepare('UPDATE rooms SET host=? WHERE code=?').bind(pid, code).run();
    room.host = pid;
  }
  return {
    t: Date.now(), pid, host: room.host === pid,
    room: {code: room.code, song: room.song, level: room.level, near: !!room.near, state: room.state, startAt: room.start_at},
    players: list.map(p => ({name: p.name, part: p.part, score: p.score, combo: p.combo, acc: p.acc, done: !!p.done, host: p.pid === room.host, me: p.pid === pid}))
  };
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
    const url = new URL(req.url), now = Date.now();
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : bad('見つかりません', 404);
    const path = url.pathname.slice(4);
    try {
      if (path === '/time') return json({t: now});
      if (req.method !== 'POST') return bad('見つかりません', 404);
      const b = await req.json().catch(() => ({}));
      const name = clean(b.name, 12) || 'ななし';

      if (path === '/room') {
        if (!SONG.test(String(b.song))) return bad('曲の指定が正しくありません');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM players WHERE seen<?').bind(now - KEEP),
          env.DB.prepare('DELETE FROM rooms WHERE updated<?').bind(now - KEEP)
        ]);
        const pid = crypto.randomUUID();
        for (let i = 0; i < 8; i++) {
          const code = String(1000 + Math.floor(Math.random() * 9000));
          const r = await env.DB.prepare('INSERT OR IGNORE INTO rooms (code,song,level,near,state,start_at,host,updated) VALUES (?,?,?,1,?,0,?,?)')
            .bind(code, b.song, int(b.level, 0, 2), 'lobby', pid, now).run();
          if (r.meta.changes) {
            await env.DB.prepare('INSERT INTO players (room,pid,name,part,seen) VALUES (?,?,?,?,?)').bind(code, pid, name, PART.test(String(b.part)) ? b.part : '', now).run();
            return json(await view(env, code, pid));
          }
        }
        return bad('部屋を作れませんでした。もう一度ためしてください', 503);
      }

      const code = String(b.code ?? '');
      if (!CODE.test(code)) return bad('部屋の番号は4けたの数字です');

      if (path === '/join') {
        const room = await env.DB.prepare('SELECT code FROM rooms WHERE code=?').bind(code).first();
        if (!room) return bad('その番号の部屋は見つかりません', 404);
        const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM players WHERE room=? AND seen>?').bind(code, now - ACTIVE).first();
        if (c.n >= MAX_PLAYERS) return bad('この部屋は満員です（' + MAX_PLAYERS + '人まで）', 409);
        const pid = crypto.randomUUID();
        await env.DB.prepare('INSERT INTO players (room,pid,name,part,seen) VALUES (?,?,?,?,?)').bind(code, pid, name, '', now).run();
        return json(await view(env, code, pid));
      }

      const pid = String(b.pid ?? '');
      const me = await env.DB.prepare('SELECT p.pid, r.host, r.state FROM players p JOIN rooms r ON r.code=p.room WHERE p.room=? AND p.pid=?').bind(code, pid).first();
      if (!me) return bad('部屋から外れました。入り直してください', 404);
      const isHost = me.host === pid;

      if (path === '/sync') {
        const part = PART.test(String(b.part ?? '')) ? String(b.part ?? '') : '';
        const st = [env.DB.prepare('UPDATE players SET seen=?, part=?, score=?, combo=?, acc=?, done=? WHERE room=? AND pid=?')
          .bind(now, part, int(b.score, 0, 9999999), int(b.combo, 0, 99999), int(b.acc, 0, 100), b.done ? 1 : 0, code, pid)];
        if (isHost && b.set && SONG.test(String(b.set.song))) {
          st.push(env.DB.prepare('UPDATE rooms SET song=?, level=?, near=?, updated=? WHERE code=?').bind(b.set.song, int(b.set.level, 0, 2), b.set.near ? 1 : 0, now, code));
        }
        await env.DB.batch(st);
        return json(await view(env, code, pid));
      }

      if (path === '/start') {
        if (!isHost) return bad('はじめられるのはホストだけです', 403);
        await env.DB.batch([
          env.DB.prepare("UPDATE rooms SET state='play', start_at=?, updated=? WHERE code=?").bind(now + int(b.delay, 4000, 15000, 7000), now, code),
          env.DB.prepare('UPDATE players SET score=0, combo=0, acc=0, done=0 WHERE room=?').bind(code)
        ]);
        return json(await view(env, code, pid));
      }
      return bad('見つかりません', 404);
    } catch (e) {
      return bad('サーバーでエラーが起きました', 500);
    }
  }
};
