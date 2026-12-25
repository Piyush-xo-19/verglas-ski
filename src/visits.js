// Counts visits on the live site only (Vercel Web Analytics, no cookies). Room codes are cut from the address, and automatic tests are left out.
if (location.hostname === 'verglas-ski.vercel.app' && !navigator.webdriver) {
  window.va = (...a) => { (window.vaq ||= []).push(a); };
  window.va('beforeSend', e => ({ ...e, url: e.url.split(/[?#]/)[0] }));
  const s = document.createElement('script'); s.defer = true; s.src = '/_vercel/insights/script.js'; document.head.append(s);
}
