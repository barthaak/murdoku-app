// The dialogs for the settings, the API key and the profiles.
import { esc } from './board.js';
import { testApiKey, maxScanCost } from './scanner.js';
import { t } from './i18n.js';
import { modal, h, toast, ic } from './ui.js';
import { saveSettings, profileList, activeProfile, setActiveProfile, saveProfile, newProfile, deleteProfile } from './storage.js';
import { syncNow, syncMeta, resetSync, hostSyncs, hostCheck, syncAvailable, onSyncState } from './sync.js';
import { settings, applySettings } from './state.js';
import { route } from './nav.js';

// ---------------- settings ----------------
export function openSettings(after, { focusKey = false, focusSync = false } = {}) {
  const m = modal(`<div class="modal-head"><h3>${t('settings')}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body settings-form">
      <label class="row"><span>${t('language')}</span><select name="lang"><option value="nl">Nederlands</option><option value="en">English</option></select></label>
      <label class="chk"><input type="checkbox" name="dark"> ${t('darkMode')}</label>
      <label class="chk"><input type="checkbox" name="autoX"> <span>${t('autoX')}<small>${t('autoXSub')}</small></span></label>
      <label class="chk"><input type="checkbox" name="preventX"> ${t('preventX')}</label>
      <label class="chk"><input type="checkbox" name="showTimer"> ${t('showTimer')}</label>
      <hr>
      <label class="row"><span>${t('scanVia')}</span><select name="scanMethod"><option value="app">🆓 ${t('viaApp')}</option><option value="api">⚡ ${t('viaApi')}</option><option value="ask">${t('viaAsk')}</option></select></label>
      <small class="muted viacost"></small>
      <label>${t('apiKey')}<span class="row"><input type="password" name="apiKey" autocomplete="off" placeholder="sk-ant-..." style="flex:1"><button type="button" class="btn small showkey">👁</button><button type="button" class="btn small testkey">${t('testKey')}</button></span></label>
      <small class="keyres"></small>
      <small class="muted">${t('apiKeySub')}</small>
      <label class="row"><span>${t('model')}</span><select name="model">
        <option value="claude-opus-5-5">Claude Opus 5.5</option><option value="claude-fable-5-2">Claude Fable 5.2</option><option value="claude-sonnet-5-5">Claude Sonnet 5.5</option></select></label>
      <label class="row"><span>${t('scanEffort')}</span><select name="scanEffort"><option value="low">${t('effortLow')}</option><option value="medium">${t('effortMedium')}</option><option value="high">${t('effortHigh')}</option></select></label>
      <hr>
      <label><span class="synctitle">${t('syncToken')}</span><span class="row"><input type="password" name="gistToken" autocomplete="off" placeholder="ghp_... / github_pat_..." style="flex:1"><button type="button" class="btn small syncnow">⟳ ${t('syncNow')}</button></span></label>
      <small class="syncres"></small>
      <small class="muted syncsub">${t('syncSub')}</small>
    </div>
    <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary save">${t('save')}</button></div>`);
  const f = m.el;
  for (const k of ['lang', 'model', 'apiKey', 'gistToken']) f.querySelector(`[name=${k}]`).value = settings[k] || '';
  const syncRes = f.querySelector('.syncres');
  const showSync = () => {
    const meta = syncMeta();
    syncRes.className = `syncres ${meta.error ? 'bad' : 'good'}`;
    // (the website syncs through the site, which keeps the token: no token field there)
    const viaSite = hostSyncs();
    syncRes.textContent = !settings.gistToken && !viaSite ? '' : meta.error ? t('syncFail', `${meta.errorAt ? new Date(meta.errorAt).toLocaleTimeString() + ' – ' : ''}${meta.error}`)
      : meta.lastSync ? t(viaSite ? 'syncOkSite' : 'syncOk', new Date(meta.lastSync).toLocaleString()) : viaSite ? t('syncViaSite') : '';
  };
  // on the website with sync through the site there is no token to enter: only the button and how the sync is doing
  const tokIn = f.querySelector('[name=gistToken]');
  const siteMode = () => {
    const site = hostSyncs();
    tokIn.hidden = site;
    f.querySelector('.synctitle').textContent = t(site ? 'syncTitle' : 'syncToken');
    f.querySelector('.syncsub').textContent = t(site ? 'syncSubSite' : 'syncSub');
    showSync();
  };
  siteMode();
  if (!window.Capacitor?.isNativePlatform?.()) hostCheck().then(siteMode);
  const useToken = (token) => {
    if (token !== settings.gistToken) resetSync(); // other token, maybe other account: look the gist up again
    settings.gistToken = token;
    saveSettings(settings);
  };
  f.querySelector('.syncnow').addEventListener('click', async (e) => {
    const token = hostSyncs() ? settings.gistToken : f.querySelector('[name=gistToken]').value.trim();
    // (no token: ask the site again, the token may just have been removed here or set at the site)
    if (!token && !(await hostCheck())) { syncRes.className = 'syncres bad'; syncRes.textContent = t('syncNeedToken'); return; }
    useToken(token);
    e.target.disabled = true;
    syncRes.className = 'syncres';
    syncRes.textContent = t('syncBusy');
    await syncNow().catch(() => {});
    e.target.disabled = false;
    showSync();
  });
  f.querySelector('[name=scanEffort]').value = settings.scanEffort || 'medium';
  f.querySelector('[name=scanMethod]').value = settings.scanMethod === 'app' || settings.scanMethod === 'api' ? settings.scanMethod : 'ask';
  // what an API scan can cost at most, with the model and scanning level chosen here
  const viaCost = () => {
    f.querySelector('.viacost').textContent = t('viaCostNote', `$${maxScanCost({ model: f.querySelector('[name=model]').value, effort: f.querySelector('[name=scanEffort]').value, imageCount: 2 }).toFixed(2)}`);
  };
  for (const k of ['model', 'scanEffort']) f.querySelector(`[name=${k}]`).addEventListener('change', viaCost);
  viaCost();
  for (const k of ['dark', 'autoX', 'preventX', 'showTimer']) f.querySelector(`[name=${k}]`).checked = !!settings[k];
  if (focusSync) {
    const gi = f.querySelector('[name=gistToken]');
    gi.closest('label').classList.add('focus-key');
    setTimeout(() => { gi.scrollIntoView({ block: 'center' }); gi.focus(); }, 50);
  }
  if (focusKey) {
    const ki = f.querySelector('[name=apiKey]');
    ki.closest('label').classList.add('focus-key');
    setTimeout(() => { ki.scrollIntoView({ block: 'center' }); ki.focus(); }, 50);
  }
  f.querySelector('.showkey').addEventListener('click', () => { const i = f.querySelector('[name=apiKey]'); i.type = i.type === 'password' ? 'text' : 'password'; });
  f.querySelector('.testkey').addEventListener('click', () => runKeyTest(f.querySelector('[name=apiKey]').value.trim(), f.querySelector('[name=model]').value, f.querySelector('.keyres')));
  f.querySelector('.save').addEventListener('click', () => {
    const langChanged = f.querySelector('[name=lang]').value !== settings.lang;
    for (const k of ['lang', 'model', 'scanEffort', 'scanMethod']) settings[k] = f.querySelector(`[name=${k}]`).value;
    settings.apiKey = f.querySelector('[name=apiKey]').value.trim();
    const token = hostSyncs() ? settings.gistToken : f.querySelector('[name=gistToken]').value.trim();
    const newToken = token !== settings.gistToken;
    useToken(token);
    if (newToken && token) syncNow().catch(() => {});
    else if (newToken) hostCheck().then((ok) => ok && syncNow()).catch(() => {});
    for (const k of ['dark', 'autoX', 'preventX', 'showTimer']) settings[k] = f.querySelector(`[name=${k}]`).checked;
    applySettings();
    m.close();
    if (langChanged) route();
    else after?.();
    document.querySelector('.timer')?.toggleAttribute('hidden', !settings.showTimer);
  });
}

// ---------------- API key ----------------
async function runKeyTest(key, model, out) {
  if (!key) { out.textContent = t('needKey'); out.className = 'keyres bad'; return false; }
  out.textContent = t('keyTesting');
  out.className = 'keyres';
  try {
    await testApiKey(key, model);
    out.textContent = t('keyOk');
    out.className = 'keyres ok';
    return true;
  } catch (e) {
    out.textContent = e.status === 401 ? t('keyBad') : `${t('keyErr')}: ${e.message || e}`;
    out.className = 'keyres bad';
    return false;
  }
}

// Scanning needs an Anthropic API key, but only on the device that scans (someone who only scans on the phone
// doesn't need one on the laptop). So it isn't asked for up front: only when a scan starts, with a pointer to
// the settings, where it is entered.
// onFree: offers the free route instead; onCancel: called when the dialog closes without it.
export function requireKey(onFree = null, onCancel = null) {
  if (settings.apiKey) return true;
  const m = modal(`<div class="modal-head"><h3>🔑 ${t('keyNeededTitle')}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body"><p>${t('keyNeededBody')}</p><p class="muted"><small>${t('keyWhy')}</small></p>
      ${onFree ? `<p>${t('keyOrFree')}</p>` : ''}</div>
    <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button>${onFree ? `<button class="btn free">🆓 ${t('freeScanBtn')}</button>` : ''}<button class="btn primary toset">⚙ ${t('keyGoSettings')}</button></div>`, { onClose: () => { if (!freed) onCancel?.(); } });
  let freed = false;
  m.el.querySelector('.free')?.addEventListener('click', () => { freed = true; m.close(); onFree(); });
  m.el.querySelector('.toset').addEventListener('click', () => {
    m.close();
    openSettings(() => { if (settings.apiKey) toast(`🔑 ${t('keySet')}`); }, { focusKey: true });
  });
  return false;
}

// ---------------- profiles ----------------
// Everyone shares the puzzles; each profile has its own progress. The choice is per device, the list is synced.
// first: a new device (browser or app) where no profile was chosen yet: "who is playing?", and a choice is needed
// (no closing without one). The list follows the profiles that arrive through the sync meanwhile.
let profilesRedraw = null;
export const redrawProfiles = () => profilesRedraw?.();
export function openProfiles({ first = false } = {}) {
  let offSync = null;
  const m = modal(`<div class="modal-head"><h3>👤 ${t(first ? 'whoPlays' : 'profiles')}</h3>${first ? '' : `<button class="x" data-close>${ic('close')}</button>`}</div>
    <div class="modal-body"><p class="muted">${t(first ? 'whoPlaysHelp' : 'profilesHelp')}</p>${first ? '<div class="syncnote"></div>' : ''}<div class="plist"></div>
      <div class="row padd"><input class="pname" maxlength="30" placeholder="${t('profileName')}">
        <button class="btn primary add">+ ${t('profileAdd')}</button></div></div>
    ${first ? '' : `<div class="modal-foot"><button class="btn" data-close>${t('close')}</button></div>`}`, {
    sticky: first,
    onClose: () => { profilesRedraw = null; offSync?.(); if (first || !location.hash.split('/')[1]) route(); },
  });
  const listEl = m.el.querySelector('.plist');
  const draw = () => {
    const me = first ? null : activeProfile()?.id; // (a first choice marks none as current)
    const all = profileList();
    listEl.innerHTML = '';
    for (const pr of all) {
      const row = h(`<div class="prow ${pr.id === me ? 'on' : ''}">
        <button class="pick">${pr.id === me ? '✔' : '👤'} <b>${esc(pr.name)}</b></button>
        ${first ? '' : `<button class="iconbtn ren" title="${t('rename')}" aria-label="${t('rename')}">✏️</button>
        <button class="iconbtn del" title="${t('delete')}" aria-label="${t('delete')}" ${all.length < 2 ? 'disabled' : ''}>🗑</button>`}</div>`);
      row.querySelector('.pick').addEventListener('click', () => {
        setActiveProfile(pr.id);
        m.close();
        toast(t('profileNow', pr.name));
      });
      if (first) { listEl.appendChild(row); continue; } // (a first choice: only choosing)
      row.querySelector('.ren').addEventListener('click', () => {
        const name = prompt(t('profileName'), pr.name)?.trim();
        if (name && name !== pr.name) { saveProfile({ ...pr, name }); draw(); }
      });
      row.querySelector('.del').addEventListener('click', () => {
        if (all.length < 2 || !confirm(t('profileDelConfirm', pr.name))) return;
        deleteProfile(pr.id);
        draw();
      });
      listEl.appendChild(row);
    }
  };
  const inp = m.el.querySelector('.pname');
  const add = () => {
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    setActiveProfile(newProfile(name).id);
    m.close();
    toast(t('profileNow', name));
  };
  m.el.querySelector('.add').addEventListener('click', add);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  draw();
  profilesRedraw = draw;
  // A new device: is the sync on here? If not, the player's profiles from other devices can't show up, and a profile
  // made now is a separate one until the sync is on (then one with the same name is joined, see sync.js). So say so,
  // with a way to set it up first. While the first sync runs, the profiles are on their way: say that too.
  if (first) {
    const note = m.el.querySelector('.syncnote');
    const show = (state) => {
      if (!syncAvailable()) {
        note.innerHTML = `<p class="warn">${t('firstNoSync')}</p><button class="btn small syncset">⚙ ${t('firstSyncSet')}</button>`;
        note.querySelector('.syncset').addEventListener('click', () => openSettings(() => {
          hostCheck().finally(() => { if (syncAvailable()) syncNow().catch(() => {}); show(); });
        }, { focusSync: true }));
      } else note.innerHTML = state === 'busy' && !profileList().length ? `<p class="muted">${t('firstSyncing')}</p>` : '';
    };
    offSync = onSyncState(show);
    hostCheck().finally(() => show());
  }
}
