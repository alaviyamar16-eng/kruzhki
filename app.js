'use strict';
{
const $ = id => document.getElementById(id);
const KEY = 'kruzhki', SIZE = 640, PART = 59, MAX = 10;
let cfg = null, file = null, url = null, pos = { x: .5, y: .5 }, busy = false, waiting = 0;
try { cfg = JSON.parse(localStorage.getItem(KEY)); } catch {}

const show = (id, on = true) => { $(id).hidden = !on; };
const say = (text, bad = false) => { $('msg').textContent = text; $('msg').className = bad ? 'bad' : ''; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(token, method, params = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries(params)) v instanceof Blob ? body.append(k, v, 'note.mp4') : body.append(k, v);
  let r;
  try {
    r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body: Object.keys(params).length ? body : undefined }); // пустую форму Telegram отклоняет
  } catch {
    throw new Error('Нет связи с Telegram. Проверьте интернет или включите VPN и нажмите ещё раз.');
  }
  const d = await r.json().catch(() => ({}));
  if (d.ok) return d.result;
  if (r.status === 429 && d.parameters?.retry_after <= 60) { await sleep(d.parameters.retry_after * 1000); return api(token, method, params); }
  const e = new Error(r.status === 401 || r.status === 404 ? 'Telegram не принял токен. Скопируйте его целиком.' : `Telegram ответил: ${d.description || r.status}`);
  throw e;
}

function screen() {
  show('setup', !cfg); show('start', false); show('work', !!cfg); show('reset', !!cfg); show('open', false);
  if (cfg) $('open').href = `https://t.me/${cfg.bot}`;
}

$('connect').onclick = async () => {
  const token = $('token').value.trim();
  if (!/^\d+:[\w-]+$/.test(token)) return say('Это не похоже на токен. Он выглядит как цифры, двоеточие и набор букв.', true);
  $('connect').disabled = true; say('Проверяю…');
  try {
    const me = await api(token, 'getMe');
    $('token').value = '';
    $('botlink').href = `https://t.me/${me.username}`; $('botlink').textContent = '@' + me.username;
    show('setup', false); show('start'); say('Жду «Старт»…');
    waitOwner(token, me.username, ++waiting);
  } catch (e) { say(e.message, true); }
  $('connect').disabled = false;
};

async function waitOwner(token, bot, id) {
  let offset = 0;
  while (id === waiting) {
    let list;
    try { list = await api(token, 'getUpdates', { offset, timeout: 10 }); }
    catch (e) { say(e.message, true); await sleep(3000); continue; }
    for (const u of list) {
      offset = u.update_id + 1;
      const m = u.message;
      if (m?.chat?.type !== 'private') continue;
      const name = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ');
      say(''); $('yes').textContent = `Это я: ${name}`; show('yes'); show('no');
      const mine = await new Promise(r => { $('yes').onclick = () => r(true); $('no').onclick = () => r(false); });
      show('yes', false); show('no', false);
      if (!mine) { say('Жду «Старт»…'); continue; }
      cfg = { token, chat: m.chat.id, bot };
      try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {}
      screen(); say('Готово, можно делать кружки.');
      return;
    }
  }
}

$('reset').onclick = () => {
  if (busy) return;
  if ($('reset').dataset.sure !== '1') { $('reset').dataset.sure = '1'; $('reset').textContent = 'Точно отключить? Нажмите ещё раз'; return; }
  try { localStorage.removeItem(KEY); } catch {}
  location.reload();
};

const video = $('preview');
const parts = d => d <= 60 ? 1 : Math.min(MAX, Math.ceil(d / PART));
const place = () => { video.style.objectPosition = `${pos.x * 100}% ${pos.y * 100}%`; };

$('file').onchange = () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (!f) return;
  file = f; pos = { x: .5, y: .5 }; place();
  if (url) URL.revokeObjectURL(url);
  video.src = url = URL.createObjectURL(f);
  video.play().catch(() => {});
  show('open', false); show('edit', false); say('Открываю видео…');
};
video.onloadedmetadata = () => {
  const n = parts(video.duration), long = video.duration > PART * MAX;
  $('info').textContent = (video.videoWidth === video.videoHeight ? '' : 'Подвиньте видео пальцем, чтобы выбрать кадр. ') +
    (n > 1 ? `Видео длиннее минуты, кружков будет ${n}${long ? ' (дальше не поместится)' : ''}.` : '');
  $('send').textContent = n > 1 ? 'Сделать кружки' : 'Сделать кружок';
  $('picktext').textContent = 'Выбрать другое видео'; $('pick').style.cssText = 'background:var(--field);color:var(--ink)';
  show('edit'); say('');
};
video.onerror = () => { if (video.src) say('Не получилось открыть это видео.', true); };

let drag = null;
$('stage').onpointerdown = e => { if (!busy) { drag = { x: e.clientX, y: e.clientY, p: { ...pos } }; $('stage').setPointerCapture(e.pointerId); } };
$('stage').onpointermove = e => {
  if (!drag) return;
  const box = $('stage').clientWidth, s = box / Math.min(video.videoWidth, video.videoHeight);
  const over = { x: video.videoWidth * s - box, y: video.videoHeight * s - box };
  const move = (a, d) => over[a] > 1 ? Math.min(1, Math.max(0, drag.p[a] - d / over[a])) : .5;
  pos = { x: move('x', e.clientX - drag.x), y: move('y', e.clientY - drag.y) };
  place();
};
$('stage').onpointerup = $('stage').onpointercancel = () => { drag = null; };

async function convert(f, start, end, onProgress) {
  const M = Mediabunny;
  const input = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS });
  const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
  const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
  const c = await M.Conversion.init({
    input, output, showWarnings: false, tags: {}, trim: { start, end },
    video: (t, n) => n > 1 ? { discard: true } : {
      crop: { left: Math.round((w - side) * pos.x), top: Math.round((h - side) * pos.y), width: side, height: side },
      width: SIZE, height: SIZE, fit: 'fill', frameRate: 30, codec: 'avc', bitrate: 1100000,
      allowTransformationMetadata: false, forceTranscode: true },
    audio: (t, n) => n > 1 ? { discard: true } : { codec: 'aac', bitrate: 96000 },
  });
  const lost = c.discardedTracks.filter(d => d.reason !== 'discarded_by_user');
  if (!c.isValid || lost.some(d => d.track.type === 'video')) throw new Error('Телефон не смог обработать это видео. Попробуйте обновить iOS или выбрать другое.');
  c.onProgress = onProgress;
  await c.execute();
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), mute: lost.some(d => d.track.type === 'audio') };
}

$('send').onclick = async () => {
  if (busy || !file) return;
  if (!('VideoEncoder' in window)) return say('Для работы нужна iOS 16.4 или новее.', true);
  busy = true; $('send').disabled = $('file').disabled = true; show('pick', false); show('open', false); show('bar'); $('bar').value = 0;
  let lock, done = 0, mute = false;
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  const total = video.duration, n = parts(total);
  video.pause();
  try {
    for (let i = 0; i < n; i++) {
      const start = i * PART, end = n === 1 ? total : Math.min(total, start + PART);
      if (i && end - start < 1) break;
      const of = n > 1 ? ` ${i + 1} из ${n}` : '';
      say(`Делаю кружок${of}. Не закрывайте страницу.`);
      const r = await convert(file, start, end, p => { $('bar').value = (i + p * .9) / n; });
      mute ||= r.mute;
      say(`Отправляю кружок${of}…`);
      await api(cfg.token, 'sendVideoNote', { chat_id: cfg.chat, duration: Math.max(1, Math.floor(end - start)), length: SIZE, video_note: r.blob });
      done++; $('bar').value = (i + 1) / n;
    }
    say((done > 1 ? `Готово, кружков: ${done}. Они` : 'Готово. Кружок') + ' в чате с ботом, оттуда можно переслать куда угодно.' + (mute ? ' Звук этого видео телефон обработать не смог.' : ''));
    show('open');
  } catch (e) {
    say((done ? `Отправлено кружков: ${done}. ` : '') + (e?.message || 'Не получилось, попробуйте ещё раз.'), true);
  }
  lock?.release().catch(() => {});
  busy = false; $('send').disabled = $('file').disabled = false; show('pick'); show('bar', false);
  video.play().catch(() => {});
};

screen();
}
