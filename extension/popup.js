// Lokashaka toolbar popup: sign in, switch characters on or off, and settings.
// hidden: not on sale yet, so it only appears for accounts that already own it (all seven characters are on sale now)
const CHARACTERS = [{ id: 'nina', name: 'Nina' }, { id: 'wulan', name: 'Wulan' }, { id: 'putri', name: 'Putri' }, { id: 'mika', name: 'Mika' }, { id: 'sena', name: 'Sena' }, { id: 'reza', name: 'Reza' }, { id: 'adit', name: 'Adit' }];
const DEFAULTS = { mode: 'auto', scale: 0.7, disabledSites: [], reactions: true, mute: false, language: 'en', power: true, character: 'auto', outfit: '', natal: false };
const BATIK = ['nina', 'wulan', 'putri', 'mika', 'sena', 'reza'];
const CHRISTMAS = ['mika'];
const $ = (id) => document.getElementById(id);

const TEXT = {
  en: {
    email: 'Email', password: 'Password', signin: 'Sign in', create: 'Create account', forgot: 'Forgot password?',
    signout: 'Sign out', where: 'Show on', where_auto: 'Automatic', where_page: 'Web pages', where_desktop: 'Desktop app only',
    on_site: 'Active on', this_page: 'this page', size: 'Size', small: 'Small', medium: 'Medium', large: 'Large',
    reactions: 'Browser reactions', quiet: 'Quiet mode (poses only)', language: 'Language', owned: 'Owned', get: 'Get',
    locked: 'Not owned yet', not_signed: 'Sign in to bring your characters here', offline: "Can't reach lokashaka.id. Check your connection.",
    desktop_on: 'Desktop app is running', outfit: 'Outfit', outfit_normal: 'Everyday', outfit_batik: 'Batik', outfit_natal: 'Christmas', power: 'Lokashaka in this browser', power_on: 'On',
    power_off: 'Off: no character and no reactions here', character: 'Character',
    char_auto: 'Automatic (follow desktop app)', showing: 'Showing here',
  },
  id: {
    email: 'Email', password: 'Kata sandi', signin: 'Masuk', create: 'Buat akun', forgot: 'Lupa kata sandi?',
    signout: 'Keluar', where: 'Tampil di', where_auto: 'Otomatis', where_page: 'Halaman web', where_desktop: 'Hanya aplikasi desktop',
    on_site: 'Aktif di', this_page: 'halaman ini', size: 'Ukuran', small: 'Kecil', medium: 'Sedang', large: 'Besar',
    reactions: 'Reaksi browser', quiet: 'Mode diam (cuma gaya)', language: 'Bahasa', owned: 'Dimiliki', get: 'Dapatkan',
    locked: 'Belum dimiliki', not_signed: 'Masuk untuk membawa karaktermu ke sini', offline: 'Tidak bisa terhubung ke lokashaka.id. Cek koneksimu.',
    desktop_on: 'Aplikasi desktop menyala', outfit: 'Baju', outfit_normal: 'Sehari-hari', outfit_batik: 'Batik', outfit_natal: 'Natal', power: 'Lokashaka di browser ini', power_on: 'Nyala',
    power_off: 'Mati: tidak ada karakter dan reaksi di sini', character: 'Karakter',
    char_auto: 'Otomatis (ikut aplikasi desktop)', showing: 'Tampil di sini',
  },
};

let lang = 'en';
let active = null; // character the extension is showing now (published by the background)
const t = (key) => TEXT[lang][key] ?? key;

function translate() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((el) => {
    el.textContent = t(el.dataset.t);
  });
}

async function currentSite() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    return /^https?:/.test(tab?.url) ? new URL(tab.url).host : '';
  } catch {
    return '';
  }
}

function renderCharacters(acc, s) {
  const box = $('characters');
  box.replaceChildren();
  const ownedList = CHARACTERS.filter((c) => (acc.owned || []).includes(c.id));
  const select = $('character');
  select.replaceChildren(new Option(t('char_auto'), 'auto'), ...ownedList.map((c) => new Option(c.name, c.id)));
  select.value = ownedList.some((c) => c.id === s.character) ? s.character : 'auto';
  $('character-row').hidden = ownedList.length < 2; // nothing to choose with a single character
  for (const c of CHARACTERS) {
    const owned = (acc.owned || []).includes(c.id);
    if (c.hidden && !owned) continue;
    const row = document.createElement('div');
    row.className = 'char';
    const img = document.createElement('img');
    img.src = `characters/${c.id}/avatar.webp`;
    img.alt = '';
    const info = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = c.name;
    const note = document.createElement('small');
    const showing = owned && (select.value === c.id || (select.value === 'auto' && c.id === active));
    if (showing) row.classList.add('active');
    note.textContent = showing ? `${t('owned')} · ${t('showing')}` : owned ? t('owned') : t('locked');
    info.append(name, note);
    row.append(img, info);
    if (owned) { // tap a character to show it here
      row.classList.add('pick');
      row.tabIndex = 0;
      row.title = t('showing');
      const pick = async () => {
        await chrome.storage.local.set({ character: c.id });
        setTimeout(render, 150);
      };
      row.addEventListener('click', pick);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    } else {
      const link = document.createElement('a');
      link.className = 'get';
      link.href = `https://lokashaka.id/characters/${c.id}`;
      link.target = '_blank';
      link.textContent = t('get');
      row.append(link);
    }
    box.append(row);
  }
}

/** Only the outfits the character showing now really has. */
function renderOutfits(s) {
  const list = ['normal', ...(BATIK.includes(active) ? ['batik'] : []), ...(CHRISTMAS.includes(active) ? ['natal'] : [])];
  const chosen = s.outfit || (s.natal ? 'natal' : 'normal');
  $('outfit').replaceChildren(...list.map((o) => new Option(t(`outfit_${o}`), o)));
  $('outfit').value = list.includes(chosen) ? chosen : 'normal';
  $('outfit-row').hidden = list.length < 2;
}

async function render() {
  const s = { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
  const acc = await chrome.storage.local.get(['token', 'email', 'owned']);
  lang = s.language === 'id' ? 'id' : 'en';
  translate();
  $('signin').hidden = !!acc.token;
  $('main').hidden = !acc.token;
  $('status').textContent = acc.token ? acc.email : t('not_signed');
  if (!acc.token) return;

  const { view } = await chrome.storage.session.get('view').catch(() => ({}));
  active = view?.active ?? null;
  $('power').checked = s.power;
  $('power-note').textContent = s.power ? t('power_on') : t('power_off');
  $('settings').hidden = !s.power;
  renderCharacters(acc, s);
  const site = await currentSite();
  $('mode').value = s.mode;
  $('scale').value = String(s.scale);
  $('reactions').checked = s.reactions;
  $('mute').checked = s.mute;
  $('language').value = lang;
  renderOutfits(s);
  $('site').textContent = site || t('this_page');
  $('site-on').checked = !s.disabledSites.includes(site);
  $('site-on').disabled = !site;
  $('site-on').onchange = async () => {
    const { disabledSites = [] } = await chrome.storage.local.get('disabledSites');
    const next = disabledSites.filter((h) => h !== site);
    if (!$('site-on').checked) next.push(site);
    chrome.storage.local.set({ disabledSites: next });
  };
}

$('signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('signin-btn');
  btn.disabled = true;
  $('error').hidden = true;
  const res = await chrome.runtime.sendMessage({ cmd: 'signin', email: $('email').value.trim(), password: $('password').value })
    .catch(() => ({ ok: false, offline: true }));
  btn.disabled = false;
  $('password').value = '';
  if (!res.ok) {
    $('error').textContent = res.offline ? t('offline') : res.error;
    $('error').hidden = false;
    return;
  }
  render();
});

$('signout').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ cmd: 'signout' });
  render();
});
$('power').addEventListener('change', async () => {
  await chrome.storage.local.set({ power: $('power').checked });
  render();
});
$('character').addEventListener('change', async () => {
  await chrome.storage.local.set({ character: $('character').value });
  setTimeout(render, 150); // the background publishes the new active character first
});
$('mode').addEventListener('change', () => chrome.storage.local.set({ mode: $('mode').value }));
$('scale').addEventListener('change', () => chrome.storage.local.set({ scale: Number($('scale').value) }));
$('reactions').addEventListener('change', () => chrome.storage.local.set({ reactions: $('reactions').checked }));
$('mute').addEventListener('change', () => chrome.storage.local.set({ mute: $('mute').checked }));
$('outfit').addEventListener('change', () => chrome.storage.local.set({ outfit: $('outfit').value }));
$('language').addEventListener('change', async () => {
  await chrome.storage.local.set({ language: $('language').value });
  render();
});

render();
// licenses bought or redeemed since the last check show up as soon as the popup opens
chrome.runtime.sendMessage({ cmd: 'refresh' }).then(render).catch(() => {});
