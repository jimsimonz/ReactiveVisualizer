// Google Analytics, only for those who say yes to it: until then nothing of Google's is fetched and no cookie is set.
// Only on the real site (Site/domain), never on a copy opened from a folder.
{
const ID = 'G-3J1DV3X1G9', KEY = 'analytics', DAYS = 180, at = id => document.getElementById(id);
let on = false, fetched = false;
function gtag() { (window.dataLayer ??= []).push(arguments); } // Google's own reads `arguments` and nothing else
// '1' or '0', and when: after DAYS it is asked again. Null: not asked yet, or too long ago.
const said = () => { try { const [what, when] = (localStorage.getItem(KEY) ?? '').split(' '); return what && Date.now() - when < DAYS * 864e5 ? what : null; } catch { return null; } };
// Only the address they were set for clears them, and they used to be for all of aliveintech.com.
function clear() {
  const names = document.cookie.split('; ').map(c => c.split('=')[0]).filter(n => n === '_ga' || n === `_ga_${ID.slice(2)}`), parts = location.hostname.split('.');
  for (const name of names) for (const where of ['', ...parts.slice(0, -1).map((_, i) => `; domain=${parts.slice(i).join('.')}`)]) document.cookie = `${name}=; path=/; max-age=0${where}`;
}
function turn(yes) {
  on = yes; window[`ga-disable-${ID}`] = !yes;
  if (!yes) return clear();
  if (fetched) return; fetched = true;
  gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  // By 'set': given to 'config', Google took no notice, and kept them for 400 days and for all of aliveintech.com.
  gtag('set', { cookie_domain: location.hostname, cookie_expires: DAYS * 86400, cookie_update: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  gtag('js', new Date()); gtag('config', ID);
  const s = document.createElement('script'); s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`; document.head.append(s);
}
// Something that happened, for those who said yes. Never the name of anyone's track.
window.PVtell = (what, more) => { if (on) gtag('event', what, more); };

if (location.origin + '/' === document.querySelector('meta[property="og:url"]').content) {
  const show = asking => { at('ask').hidden = !asking; at('counted').hidden = asking; at('counted').textContent = `Google Analytics is ${on ? 'on' : 'off'}. Change`; };
  const answer = yes => { try { localStorage.setItem(KEY, `${yes ? 1 : 0} ${Date.now()}`); } catch {} turn(yes); show(false); }; // (not allowed to keep it: asked again next time)
  at('count-yes').onclick = () => answer(true); at('count-no').onclick = () => answer(false); at('counted').onclick = () => { show(true); at('count-yes').focus(); };
  const was = said(); turn(was === '1'); show(was === null);
}
document.addEventListener('click', e => {
  const file = e.target.closest('a[href*="/releases/download/"]')?.href.split('/').pop();
  if (file) window.PVtell('installer_download', { system: file.endsWith('.exe') ? 'windows' : 'mac', installer: file });
});
}
