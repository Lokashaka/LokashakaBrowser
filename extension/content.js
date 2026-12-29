// Karakter Lokashaka di halaman web: jalan di dasar layar, duduk di mini browser, bereaksi ke kejadian browser,
// bisa dielus (klik kepala) atau dicolek (klik badan), dan bisa ditarik ke mana saja: kalau diangkat dia
// bergelantungan; dilepas di atas bilah (kotak pencarian, tombol, menu) atau di tepi atas halaman dia menggantung
// di sana sampai capek; dilepas di tempat kosong dia jatuh.
(async () => {
  if (window.top !== window || window.__lokashakaPet) return;
  window.__lokashakaPet = true;

  const CHAR = await chrome.runtime.sendMessage({ cmd: 'char' }).catch(() => null);
  if (!CHAR) return;
  const [CW, CH] = CHAR.cell;
  const S = CHAR.states;
  const DEFAULTS = { active: null, mode: 'auto', scale: 0.7, disabledSites: [], mute: false, language: 'en' };
  // tingkah random saat santai (pose yang belum ada otomatis pakai pose pengganti)
  const IDLE_MOVES = ['waving', 'stretching', 'stretching', 'drinking', 'jumping'];
  const GRAVITY = 2600; // px/detik²
  const HANG_EDGE = 90; // dilepas dengan tangan setinggi ini dari atas = menggantung di tepi atas halaman

  // ---------- DOM (shadow root tertutup supaya CSS halaman tidak mengganggu) ----------
  const host = document.createElement('lokashaka-pet');
  host.style.cssText = 'all:initial;position:fixed;left:0;right:0;bottom:0;height:0;z-index:2147483646;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
  :host { all: initial; }
  * { box-sizing: border-box; font-family: "Segoe UI", system-ui, sans-serif; }
  canvas { position: absolute; bottom: 0; }
  #pet { pointer-events: auto; cursor: pointer; touch-action: none; }
  #pet.dragging { cursor: grabbing; }
  #box { pointer-events: auto; cursor: pointer; }
  #bubble { position: absolute; max-width: 240px; padding: 7px 11px; border-radius: 12px; background: #ffffff;
    border: 1.5px solid #a8853f; color: #0b1a45; font-size: 12.5px; line-height: 1.38;
    box-shadow: 0 2px 10px rgba(11,26,69,.28); word-wrap: break-word; pointer-events: none; }
  #bubble::after { content: ""; position: absolute; left: var(--tail, 50%); bottom: -7px; width: 10px; height: 10px;
    background: #ffffff; border-right: 1.5px solid #a8853f; border-bottom: 1.5px solid #a8853f;
    transform: translateX(-50%) rotate(45deg); }
  #bubble[hidden] { display: none; }
`);
  root.adoptedStyleSheets = [sheet];
  root.innerHTML = '<canvas id="box"></canvas><canvas id="pet"></canvas><div id="bubble" hidden></div>';
  const $ = (id) => root.getElementById(id);
  const petCanvas = $('pet');
  const boxCanvas = $('box');
  const bubble = $('bubble');
  const pctx = petCanvas.getContext('2d');
  const bctx = boxCanvas.getContext('2d');

  let img = null; // spritesheet
  let rows = 0;
  let W = 0, H = 0, box = null, shown = false, scale = 0.7;

  const pet = { x: 0, targetX: null, dragDir: 'running-right', sitUntil: 0, oneshot: null, loops: 0, shown: null,
    frame: 0, acc: 0, drawn: '' };
  const flags = { sleeping: false };
  // di udara: top = posisi atas kanvas di viewport; mode 'held' (dipegang), 'hang' (menggantung), 'fall' (jatuh)
  let air = null;
  let liftedSaidAt = -Infinity;
  const mouse = { x: 0, y: 0, movedAt: 0 };
  let dragging = false;
  let press = null;
  let bubbleTimer = null, nextIdea = performance.now() + 5000;

  // ---------- ukuran ----------
  function layout() {
    const dpr = window.devicePixelRatio || 1;
    H = Math.round(CH * scale);
    W = Math.round(CW * scale);
    petCanvas.width = Math.round(W * dpr);
    petCanvas.height = Math.round(H * dpr);
    petCanvas.style.width = `${W}px`;
    petCanvas.style.height = `${H}px`;
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bw = Math.round(W * 0.66);
    const bh = Math.round(H * 0.3);
    box = { w: bw, h: bh, x: window.innerWidth - 18 - bw / 2 };
    boxCanvas.width = Math.round(bw * dpr);
    boxCanvas.height = Math.round(bh * dpr);
    boxCanvas.style.width = `${bw}px`;
    boxCanvas.style.height = `${bh}px`;
    boxCanvas.style.left = `${box.x - bw / 2}px`;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBox();
    pet.x = Math.min(Math.max(pet.x || box.x - bw - W / 2, W / 2), window.innerWidth - W / 2);
    pet.drawn = '';
  }

  function drawBox() {
    // mini jendela browser tempat karakter duduk
    const { w, h } = box;
    bctx.clearRect(0, 0, w, h);
    bctx.fillStyle = '#eef0f7';
    bctx.strokeStyle = '#0b1a45';
    bctx.lineWidth = 1.5;
    bctx.beginPath();
    bctx.roundRect(1, 1, w - 2, h - 1, 7);
    bctx.fill();
    bctx.stroke();
    bctx.fillStyle = '#0b1a45';
    bctx.beginPath();
    bctx.roundRect(1, 1, w - 2, h * 0.32, [7, 7, 0, 0]);
    bctx.fill();
    for (const [i, c] of ['#ff6b6b', '#ffd166', '#06d6a0'].entries()) {
      bctx.fillStyle = c;
      bctx.beginPath();
      bctx.arc(8 + i * 7, h * 0.16 + 1, 2.2, 0, Math.PI * 2);
      bctx.fill();
    }
    bctx.fillStyle = '#ffffff';
    bctx.beginPath();
    bctx.roundRect(31, h * 0.08, w - 38, h * 0.17, 3);
    bctx.fill();
    bctx.fillStyle = '#a8853f';
    for (let i = 0; i < 3; i++) bctx.fillRect(8, h * (0.45 + i * 0.16), (w - 16) * [0.8, 0.55, 0.68][i], 2);
  }

  // ---------- state ----------
  const resolve = (name) => {
    while (S[name].row >= rows) name = S[name].fallback || 'idle';
    return name;
  };
  const seated = (name) => 'seat' in S[resolve(name)];
  const atBox = () => Math.abs(pet.x - box.x) < 2;

  function wanted() {
    if (flags.sleeping) return 'sleeping';
    if (performance.now() < pet.sitUntil) return 'sitting';
    return 'idle';
  }

  function baseState() {
    if (air) return 'hanging';
    let name = wanted();
    if (seated(name) && !atBox()) {
      pet.targetX = box.x; // jalan dulu ke mini browser
      name = 'idle';
    }
    if (dragging) return pet.dragDir;
    if (pet.targetX !== null) {
      if (Math.abs(pet.targetX - pet.x) < 2) {
        pet.x = pet.targetX;
        pet.targetX = null;
      } else {
        return pet.targetX > pet.x ? 'running-right' : 'running-left';
      }
    }
    return name;
  }

  function play(name, loops = 1) {
    pet.oneshot = name;
    pet.loops = loops;
    pet.shown = null;
  }

  function idea(now) {
    if (now < nextIdea) return;
    nextIdea = now + 9000 + Math.random() * 14000;
    if (air || pet.oneshot || pet.targetX !== null || dragging || wanted() !== 'idle') return;
    const r = Math.random();
    if (r < 0.35) pet.targetX = W / 2 + Math.random() * Math.max(1, box.x - box.w - W);
    else if (r < 0.65) pet.sitUntil = now + 20000 + Math.random() * 25000;
    else if (r < 0.85) play(IDLE_MOVES[Math.floor(Math.random() * IDLE_MOVES.length)]);
  }

  function lookIndex(name) {
    if (name !== 'idle' || performance.now() - mouse.movedAt > 2500) return null;
    const dx = mouse.x - pet.x;
    const dy = mouse.y - (window.innerHeight - H * 0.72);
    if (Math.hypot(dx, dy) < W * 0.35) return null;
    return Math.round((((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360) / 22.5) % 16;
  }

  // ---------- gambar ----------
  // baju lain (baris xm-* = Natal, bt-* = batik); pose tanpa versi baju itu tetap pakai baju biasa
  const ALT = { idle: 'idle', waving: 'waving', 'running-right': 'running-right', 'running-left': 'running-left',
    shy: 'shy', sitting: 'sitting', headpat: 'headpat', jumping: 'waving', success: 'waving',
    stretching: 'waving', waiting: 'idle', review: 'idle', lonely: 'idle', sulking: 'idle' };
  const PREFIX = { natal: 'xm-', batik: 'bt-' };
  let outfit = 'normal';
  const wear = (name) => {
    const alt = PREFIX[outfit] + ALT[name];
    return S[alt] && S[alt].row < rows ? alt : name;
  };

  function draw() {
    const name = pet.shown;
    const s = S[wear(name)];
    let row = s.row;
    let col = pet.frame % s.frames;
    const look = wear(name) === name ? lookIndex(name) : null;
    if (look !== null) {
      row = CHAR.look_rows[Math.floor(look / 8)];
      col = look % 8;
    }
    const base = 'seat' in s ? box.h : 0;
    const bottom = air ? window.innerHeight - air.top - H : base - (1 - (s.seat ?? CHAR.feet)) * H;
    const key = `${row},${col},${Math.round(pet.x)},${Math.round(bottom)}`;
    if (key !== pet.drawn) {
      pet.drawn = key;
      petCanvas.style.left = `${pet.x - W / 2}px`;
      petCanvas.style.bottom = `${bottom}px`;
      pctx.clearRect(0, 0, W, H);
      pctx.imageSmoothingQuality = 'high';
      pctx.drawImage(img, col * CW, row * CH, CW, CH, 0, 0, W, H);
    }
    placeBubble(bottom + H);
  }

  function placeBubble(topFromBottom) {
    if (bubble.hidden) return;
    const bw = bubble.offsetWidth;
    const left = Math.min(Math.max(6, pet.x - bw / 2), window.innerWidth - bw - 6);
    bubble.style.left = `${left}px`;
    // menggantung di tepi atas: gelembung jangan sampai keluar layar
    const maxBottom = window.innerHeight - bubble.offsetHeight - 8;
    bubble.style.bottom = `${Math.min(topFromBottom - H * 0.04 + 12, maxBottom)}px`;
    bubble.style.setProperty('--tail', `${Math.min(Math.max(14, pet.x - left), bw - 14)}px`);
  }

  // ---------- loop ----------
  let last = performance.now();
  let running = false;
  function loop(now) {
    if (!shown) {
      running = false;
      return;
    }
    const dt = Math.min(100, now - last);
    last = now;
    idea(now);
    if (air) airStep(now, dt); // sebelum memilih pose: mendarat bisa memicu reaksi baru
    const name = resolve(pet.oneshot || baseState());
    if (name !== pet.shown) {
      pet.shown = name;
      pet.frame = 0;
      pet.acc = 0;
    }
    if (name.startsWith('running-') && pet.targetX !== null && !dragging) {
      const step = (H * 0.45 * dt) / 1000;
      pet.x += name === 'running-right' ? Math.min(step, pet.targetX - pet.x) : -Math.min(step, pet.x - pet.targetX);
    }
    pet.acc += dt;
    while (pet.acc >= S[name].ms) {
      pet.acc -= S[name].ms;
      pet.frame++;
      if (pet.frame >= S[name].frames) {
        pet.frame = 0;
        if (pet.oneshot && --pet.loops <= 0) pet.oneshot = null;
      }
    }
    draw();
    requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  }

  // ---------- gelembung & reaksi ----------
  let english = true; // bahasa dipilih di popup (default English)
  const linesFor = (kind) => (english && CHAR.linesEn?.[kind]) || CHAR.reactions[kind]?.lines || [];
  let muted = false; // mode diam (popup atau aplikasi desktop): pose tetap, tanpa balon ucapan
  function say(text) {
    if (muted) return;
    bubble.textContent = text;
    bubble.hidden = false;
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => (bubble.hidden = true), Math.min(Math.max(4000 + text.length * 60, 5000), 20000));
  }

  function react(kind, ev = {}) {
    const r = CHAR.reactions[kind];
    if (!r) return;
    const fields = english ? { command: 'The command', file: 'The file', host: 'The site' }
      : { command: 'Perintahnya', file: 'Filenya', host: 'Situsnya' };
    for (const [k, v] of Object.entries(ev)) {
      if (k === 'type' || v === null || typeof v === 'object') continue;
      const line = String(v).split('\n')[0];
      fields[k] = line.length > 40 ? `${line.slice(0, 37)}…` : line;
    }
    const lines = linesFor(kind);
    const text = lines[Math.floor(Math.random() * lines.length)];
    say(text.replace(/\{(\w+)\}/g, (_, k) => fields[k] ?? ''));
    play(r.state, 2); // kalau lagi duduk, setelah reaksi dia duduk lagi
  }

  function onEvent(ev) {
    if (ev.type === 'sleep') {
      flags.sleeping = true;
      return;
    }
    const wasSleeping = flags.sleeping;
    flags.sleeping = false;
    if (ev.type !== 'wake' || wasSleeping) react(ev.type, ev);
  }

  // ---------- input pengguna ----------
  const groundTop = () => window.innerHeight - CHAR.feet * H; // posisi atas kanvas saat berdiri di dasar
  const gripOffset = () => (S.hanging?.hang ?? 0.04) * H; // jarak genggaman tangan dari atas kanvas

  // elemen berbentuk bilah di bawah kursor yang bisa dijadikan pegangan (tangan di tepi bawahnya)
  function ledgeAt(x, y) {
    for (const hit of document.elementsFromPoint(x, y)) {
      if (hit === host) continue;
      for (let el = hit; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
        const r = el.getBoundingClientRect();
        if (r.width >= 100 && r.width <= window.innerWidth * 0.95 && r.height >= 20 && r.height <= 160
            && r.bottom > gripOffset() && r.bottom < groundTop() - H * 0.3) return el;
      }
      return null; // cuma elemen paling atas (beserta induknya) yang dihitung
    }
    return null;
  }

  function airStep(now, dt) {
    if (air.mode === 'hang' && air.ledge) {
      // ikut elemen yang dipegang saat halaman di-scroll; jatuh kalau elemennya hilang/keluar layar
      const r = air.ledge.isConnected ? air.ledge.getBoundingClientRect() : null;
      if (!r || r.width === 0 || r.bottom < 0 || r.bottom > groundTop()) return drop();
      air.top = r.bottom - gripOffset();
      pet.x = Math.min(Math.max(r.left + air.frac * r.width, W / 2), window.innerWidth - W / 2);
    }
    if (air.mode === 'hang' && now >= air.until) {
      if (!air.warned) {
        air.warned = true;
        react('hang-tired');
        air.until = now + 1500;
      } else {
        drop();
      }
    } else if (air.mode === 'fall') {
      air.vy += (GRAVITY * dt) / 1000;
      air.top += (air.vy * dt) / 1000;
      if (air.top >= groundTop()) land();
    }
  }

  // duduk di mini browser: dia jalan ke sana sendiri kalau belum di situ
  function sit(say_ = true) {
    flags.sleeping = false;
    pet.oneshot = null;
    pet.sitUntil = performance.now() + 180000 + Math.random() * 180000;
    if (say_) {
      const lines = linesFor('sit');
      if (lines.length) say(lines[Math.floor(Math.random() * lines.length)]);
    }
  }
  const overBox = () => Math.abs(pet.x - box.x) < box.w * 0.7;

  function drop() {
    air = { mode: 'fall', top: air.top, vy: 0, from: air.top };
    pet.oneshot = null;
  }

  function land() {
    const height = groundTop() - air.from;
    air = null;
    if (overBox()) {
      pet.x = box.x; // jatuh tepat di mini browser: langsung duduk
      sit();
    } else if (height > H * 1.2) {
      react('dropped'); // jatuh dari tinggi: komentar
    }
  }

  petCanvas.addEventListener('pointerdown', (e) => {
    const top = air ? air.top : groundTop();
    press = { x: e.clientX, y: e.clientY, petX: pet.x, top, headClick: e.offsetY < H * 0.32, lifted: !!air };
    petCanvas.setPointerCapture(e.pointerId);
  });
  petCanvas.addEventListener('pointermove', (e) => {
    if (!press) return;
    if (!dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) {
      dragging = true;
      petCanvas.classList.add('dragging');
      pet.oneshot = null;
      pet.sitUntil = 0;
      flags.sleeping = false;
    }
    if (!dragging) return;
    const nx = Math.min(Math.max(press.petX + e.clientX - press.x, W / 2), window.innerWidth - W / 2);
    if (Math.abs(nx - pet.x) >= 1) pet.dragDir = nx > pet.x ? 'running-right' : 'running-left';
    pet.targetX = null;
    if (!press.lifted && press.y - e.clientY > H * 0.25) {
      press.lifted = true; // diangkat: mulai bergelantungan
      if (performance.now() - liftedSaidAt > 20000) {
        liftedSaidAt = performance.now();
        react('lifted');
        pet.oneshot = null; // pose tetap gelantungan, cuma gelembungnya
      }
    }
    if (press.lifted) {
      // tangan karakter menempel di kursor
      pet.x = Math.min(Math.max(e.clientX, W / 2), window.innerWidth - W / 2);
      const top = Math.max(-gripOffset(), e.clientY - gripOffset());
      if (top >= groundTop()) {
        press.lifted = false; // diturunkan lagi ke dasar
        air = null;
      } else {
        air = { mode: 'held', top };
      }
    } else {
      pet.x = nx;
    }
  });
  petCanvas.addEventListener('pointerup', () => {
    if (!dragging && press) {
      if (air?.mode === 'hang') {
        drop(); // diklik saat menggantung: lepas pegangan
      } else if (!air) {
        flags.sleeping = false;
        react(press.headClick ? 'headpat' : 'poke'); // klik kepala = dielus, klik badan = dicolek
      }
    } else if (air?.mode === 'held') {
      const gripY = air.top + gripOffset();
      const ledge = ledgeAt(pet.x, gripY);
      if (ledge) {
        // pegangan di tepi bawah kotak pencarian / tombol / menu
        const r = ledge.getBoundingClientRect();
        air = { mode: 'hang', top: r.bottom - gripOffset(), ledge, frac: (pet.x - r.left) / r.width,
          until: performance.now() + 9000 + Math.random() * 8000 };
      } else if (gripY <= HANG_EDGE) {
        // dilepas dekat tepi atas (bilah pencarian): pegangan di sana sebentar
        air = { mode: 'hang', top: Math.max(0, air.top), until: performance.now() + 7000 + Math.random() * 6000 };
      } else {
        drop();
      }
    } else if (dragging && !air && overBox()) {
      pet.x = box.x; // ditaruh di mini browser: duduk
      sit();
    }
    dragging = false;
    press = null;
    petCanvas.classList.remove('dragging');
  });
  boxCanvas.addEventListener('click', () => sit()); // klik mini browser: suruh duduk
  document.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.movedAt = performance.now();
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (!shown) return;
    layout();
    if (air) air.top = Math.min(air.top, groundTop());
  });

  // ---------- tampil / sembunyi ----------
  let settled = false; // tampilan awal saat halaman dimuat tidak perlu melambai
  async function refreshVisibility() {
    // halaman hanya melihat "view" dari background: token dan email tidak pernah sampai ke sini
    const { view = null, desktopAlive = false, desktopFollowsChrome = false, desktopMute = false, chromeFocused = false } =
      await chrome.storage.session.get(['view', 'desktopAlive', 'desktopFollowsChrome', 'desktopMute', 'chromeFocused'])
        .catch(() => ({}));
    const local = { ...DEFAULTS, ...(view || {}) };
    outfit = local.outfit;
    muted = local.mute || (desktopAlive && desktopMute);
    english = local.language === 'en';
    if (muted) bubble.hidden = true;
    // hanya karakter yang dimiliki dan dinyalakan. auto: tampil kalau aplikasi desktop mati,
    // atau karakternya sedang "pindah" ke sini karena browser jadi jendela aktif
    const visible = local.active === CHAR.id && !local.disabledSites.includes(location.host)
      && (local.mode === 'page' || (local.mode === 'auto' && (!desktopAlive || (desktopFollowsChrome && chromeFocused))));
    if (local.scale !== scale) {
      scale = local.scale;
      if (shown) layout();
    }
    if (visible === shown) return;
    shown = visible;
    if (visible) {
      if (!host.isConnected) document.documentElement.appendChild(host);
      host.style.display = 'block';
      layout();
      start();
      if (settled && !document.hidden) play('waving'); // pindah dari desktop ke sini: melambai
    } else {
      host.style.display = 'none';
    }
  }
  chrome.storage.onChanged.addListener(() => refreshVisibility());

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.cmd === 'event' && shown) onEvent(msg.event);
  });

  // URL chrome-extension:// dikecualikan dari CSP halaman, jadi aman juga di situs dengan CSP ketat
  img = new Image();
  const loaded = await new Promise((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = chrome.runtime.getURL(CHAR.sheet);
  });
  if (!loaded) return;
  rows = Math.floor(img.height / CH);
  await refreshVisibility();
  settled = true;
  const { event } = (await chrome.runtime.sendMessage({ cmd: 'ready' }).catch(() => null)) || {};
  if (event && shown) onEvent(event);
})();
