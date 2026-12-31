/*!
 * OPERAN booking pop-up. Paste once on the operator's website:
 *   <script src="https://operan.io/embed.js" async></script>
 *   (or, Nautium-branded: <script src="https://book.nautium.app/embed.js" async></script>)
 * Then any link to an Operan booking page opens in a pop-up over the site:
 *   <a href="https://operan.io/r/BUSINESS/BOAT">Book now</a>   → that boat
 *   <a href="https://operan.io/r/BUSINESS">Book now</a>        → all boats
 * Links on book.nautium.app work the same and open the pop-up on that domain.
 * Optional: data-operan-lang="es" on the link (or <html lang="es">) for Spanish.
 */
(function () {
  if (window.__operanEmbed) return;
  window.__operanEmbed = true;

  // Booking hosts we open in the pop-up. The pop-up loads from the same host as the link,
  // so Nautium Bookings links (book.nautium.app) stay Nautium-branded.
  var HOSTS = ['operan.io', 'www.operan.io', 'book.nautium.app'];
  var ORIGINS = HOSTS.map(function (h) { return 'https://' + h; });
  // Default host (used by data-operan buttons and OperanBooking.open): the host this script was loaded from.
  var ORIGIN = 'https://operan.io';
  try {
    var me = document.currentScript && new URL(document.currentScript.src);
    if (me && HOSTS.indexOf(me.hostname) !== -1) ORIGIN = 'https://' + me.hostname;
  } catch (e) { /* keep operan.io */ }
  var overlay = null;
  var lastFocus = null;

  function langFor(el) {
    var l = (el && el.getAttribute('data-operan-lang')) || document.documentElement.lang || '';
    l = l.toLowerCase();
    return l.indexOf('es') === 0 ? 'es' : l.indexOf('en') === 0 ? 'en' : '';
  }

  // operan.io/r/{business}[/{boat}] or operan.io/booking/{business}/{boat}
  function parse(href) {
    try {
      var u = new URL(href, window.location.href);
      if (HOSTS.indexOf(u.hostname) === -1 && u.origin !== ORIGIN) return null;
      var p = u.pathname.split('/').filter(Boolean);
      if ((p[0] === 'r' || p[0] === 'booking') && p[1]) return { business: p[1], boat: p[2] || null, origin: u.origin.replace('://www.', '://'), location: u.searchParams.get('location') || '' };
    } catch (e) { /* not a URL */ }
    return null;
  }

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.documentElement.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function open(target, lang) {
    close();
    lastFocus = document.activeElement;
    var path = target.boat
      ? '/booking/' + encodeURIComponent(target.business) + '/' + encodeURIComponent(target.boat)
      : '/r/' + encodeURIComponent(target.business);
    var src = (target.origin || ORIGIN) + path + '?embed=1&popup=1' + (lang ? '&lang=' + lang : '') + (target.location && !target.boat ? '&location=' + encodeURIComponent(target.location) : '');

    overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', lang === 'es' ? 'Reservar' : 'Book');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:24px;';

    var panel = document.createElement('div');
    var mobile = window.innerWidth < 640;
    panel.style.cssText = mobile
      ? 'position:relative;width:100%;height:100%;background:#fff;border-radius:0;overflow:hidden;'
      : 'position:relative;width:100%;max-width:980px;height:min(92vh,900px);background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);';
    if (mobile) overlay.style.padding = '0';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', lang === 'es' ? 'Cerrar' : 'Close');
    btn.innerHTML = '&times;';
    btn.style.cssText = 'position:absolute;top:8px;right:8px;z-index:2;width:34px;height:34px;border:0;border-radius:999px;background:rgba(15,23,42,.75);color:#fff;font-size:22px;line-height:34px;cursor:pointer;';
    btn.onclick = close;

    var frame = document.createElement('iframe');
    frame.src = src;
    frame.title = lang === 'es' ? 'Reservar' : 'Book';
    frame.allow = 'payment';
    frame.style.cssText = 'width:100%;height:100%;border:0;display:block;';

    panel.appendChild(btn);
    panel.appendChild(frame);
    overlay.appendChild(panel);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
    document.documentElement.style.overflow = 'hidden';
    btn.focus();
  }

  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var a = e.target.closest ? e.target.closest('a[href], [data-operan]') : null;
    if (!a) return;
    var target = a.hasAttribute('data-operan')
      ? parse(ORIGIN + '/r/' + a.getAttribute('data-operan'))
      : parse(a.getAttribute('href'));
    if (!target) return;
    e.preventDefault();
    open(target, langFor(a));
  }, true);

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  window.addEventListener('message', function (e) {
    if (ORIGINS.indexOf(e.origin) === -1 || !e.data || e.data.source !== 'operan-embed') return;
    if (e.data.type === 'OPERAN_EMBED_CLOSE') close();
  });

  window.OperanBooking = { open: function (business, boat, lang) { open({ business: business, boat: boat || null, origin: ORIGIN }, lang || ''); }, close: close };
})();
