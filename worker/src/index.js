// ブラスリズム 合奏サーバー
// 役目：部屋の番号を発行し、曲・パート・開始時刻・得点を参加者どうしで共有する。音は送らない。
// 部屋・メンバーは D1（今までどおり、1.2秒ごとの /sync）。単音のみんなで遊ぶときの「当たった」「いまの点」は、
// 部屋ごとの Durable Object（RoomLive）が WebSocket でほかの人へそのまま中継する（/api/ws?room=番号&pid=…）。
import { DurableObject } from 'cloudflare:workers';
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
  const rs = await env.DB.prepare('SELECT rowid AS id,pid,name,part,score,combo,acc,done FROM players WHERE room=? AND seen>? ORDER BY rowid').bind(code, now - ACTIVE).all();
  const list = rs.results;
  // ホストがいなくなったら、問い合わせた人をホストにする
  if (!list.some(p => p.pid === room.host) && list.some(p => p.pid === pid)) {
    await env.DB.prepare('UPDATE rooms SET host=? WHERE code=?').bind(pid, code).run();
    room.host = pid;
  }
  return {
    t: Date.now(), pid, host: room.host === pid,
    // near の1のくらい＝同じ場所で合奏、2のくらい＝単音（リズムだけ）で遊ぶ部屋（表の形を変えずに入れるため）
    room: {code: room.code, song: room.song, level: room.level, near: !!(room.near & 1), one: !!(room.near & 2), state: room.state, startAt: room.start_at},
    players: list.map(p => ({id: p.id, name: p.name, part: p.part, score: p.score, combo: p.combo, acc: p.acc, done: !!p.done, host: p.pid === room.host, me: p.pid === pid}))
  };
}

// 日本国内向けの曲：日本の著作権法では保護期間が満了しているが、ほかの国では保護期間中の曲。
// 曲のデータはリポジトリにも静的ファイルにも置かず、D1 の jp_songs にだけ入れる。日本から接続したときだけ返し、
// それ以外は曲名も出さずに空の一覧を返す。ブラウザにもCDNにも残さない（private, no-store）。
// 国の判定は Cloudflare の request.cf.country。動作確認用の x-br-test-country は wrangler dev で DEV=1 のときだけ使う
const JP_HEADERS = {'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', ...CORS};
const jpOut = o => new Response(JSON.stringify(o), {status: 200, headers: JP_HEADERS});
async function jpSongs(req, env) {
  let country = req.cf?.country || '';
  if (env.DEV === '1' && req.headers.has('x-br-test-country')) country = String(req.headers.get('x-br-test-country')).toUpperCase();
  if (country !== 'JP' || !env.DB) return jpOut({songs: []});
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS jp_songs (id TEXT PRIMARY KEY, title TEXT, data TEXT, credit TEXT, sort INTEGER, updated INTEGER)').run();
    const rs = await env.DB.prepare('SELECT id, title, data, credit FROM jp_songs ORDER BY sort, id').all();
    const songs = [];
    for (const r of rs.results || []) {
      let data; try { data = JSON.parse(r.data); } catch (e) { continue; }
      if (!data || data.id !== r.id) continue;
      songs.push({id: r.id, title: r.title, credit: r.credit || '', data});
    }
    return jpOut({songs});
  } catch (e) {
    return jpOut({songs: []});
  }
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
    const url = new URL(req.url), now = Date.now();
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : bad('見つかりません', 404);
    const path = url.pathname.slice(4);
    try {
      if (path === '/time') return json({t: now});
      if (path === '/ws') {   // 単音のみんなで遊ぶときの中継（WebSocket）。部屋にいる人だけつなげる
        if (req.headers.get('Upgrade') !== 'websocket') return bad('WebSocket で接続してください', 426);
        const code = String(url.searchParams.get('room') ?? ''), pid = String(url.searchParams.get('pid') ?? '');
        if (!CODE.test(code) || !env.LIVE) return bad('部屋の番号は4けたの数字です');
        const me = await env.DB.prepare('SELECT rowid AS id FROM players WHERE room=? AND pid=?').bind(code, pid).first();
        if (!me) return bad('部屋から外れました。入り直してください', 404);
        const h = new Headers(req.headers); h.set('x-br-id', String(me.id));
        return env.LIVE.get(env.LIVE.idFromName(code)).fetch(new Request(req.url, {headers: h}));
      }
      if (path === '/jp-songs' && req.method === 'GET') return jpSongs(req, env);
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
          const r = await env.DB.prepare('INSERT OR IGNORE INTO rooms (code,song,level,near,state,start_at,host,updated) VALUES (?,?,?,?,?,0,?,?)')
            .bind(code, b.song, int(b.level, 0, 3), b.one ? 3 : 1, 'lobby', pid, now).run();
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
          st.push(env.DB.prepare('UPDATE rooms SET song=?, level=?, near=?, updated=? WHERE code=?').bind(b.set.song, int(b.set.level, 0, 3), (b.set.near ? 1 : 0) | (b.set.one ? 2 : 0), now, code));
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

// 部屋ごとの中継役（SQLite の Durable Object。保存はしない）。WebSocket のハイバネーションを使うので、
// だれも送っていない間は眠っていて時間の料金がかからない。'ping' には眠ったまま 'pong' を返す（料金なし）
const LIVE_MAX = 30;   // 1人あたり1秒に受けつける数（これを超えた分は捨てる）
export class RoomLive extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rate = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(req) {
    const id = int(req.headers.get('x-br-id'), 1, 2147483647, 0);
    if (!id) return new Response('bad', {status: 400});
    for (const old of this.ctx.getWebSockets(String(id))) { try { old.close(4000, 'replaced'); } catch (e) {} }   // つなぎ直し：前の線は閉じる
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [String(id)]);
    server.serializeAttachment({id});
    server.send(JSON.stringify({k: 'hi', id, t: Date.now()}));
    return new Response(null, {status: 101, webSocket: client});
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 300) return;
    const a = ws.deserializeAttachment() || {}, now = Date.now();
    let r = this.rate.get(a.id); if (!r || now - r.t > 1000) { r = {t: now, n: 0}; this.rate.set(a.id, r); }
    if (++r.n > LIVE_MAX) return;
    let m; try { m = JSON.parse(msg); } catch (e) { return; }
    if (!m || (m.k !== 'h' && m.k !== 's')) return;
    // 決まった項目だけを数にして送る（名前などは D1 の /sync で配る）
    const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };
    const out = {k: m.k, id: a.id, t: Math.round(num(m.t, -60, 3600) * 1000) / 1000, s: Math.round(num(m.s, 0, 9999999)), c: Math.round(num(m.c, 0, 99999))};
    if (m.k === 'h') out.q = ['p', 'g', 'm', 'h'].includes(m.q) ? m.q : 'g';
    else { out.a = Math.round(num(m.a, 0, 100)); out.d = m.d ? 1 : 0; }
    this.cast(JSON.stringify(out), ws);
  }
  cast(s, from) { for (const o of this.ctx.getWebSockets()) if (o !== from) { try { o.send(s); } catch (e) {} } }
  webSocketClose(ws, code) {
    const a = ws.deserializeAttachment() || {};
    if (a.id) this.cast(JSON.stringify({k: 'bye', id: a.id}), ws);
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) {}
  }
  webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) {} }
}
