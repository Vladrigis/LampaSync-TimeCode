/* Lampa Timecode Sync 0.1.1 (ES5) */
(function () {
  'use strict';
  if (window.tcsync_loaded) return;
  window.tcsync_loaded = true;

  var DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbxtIqTEPL1SH8z_Liqlg60rEZRwv5kyzWgt3UbqXFpVYy5iCLPjTiMaqyr4LmZMkz3opg/exec';
  var busy = false, applying = false;

  function read(name) { return Lampa.Storage.get(name, '{}') || {}; }

  function onUpdate(e) {
    var d = e && e.data, r = d && d.road;
    if (applying || !r || !d.hash) return;
    var pending = read('tcsync_pending');
    pending[d.hash] = { h: String(d.hash), t: r.time || 0, d: r.duration || 0, p: r.percent || 0, at: Date.now() };
    Lampa.Storage.set('tcsync_pending', pending);
  }

  function apply(items) {
    var pending = read('tcsync_pending');
    applying = true;
    try {
      for (var i = 0; i < items.length; i++) {
        var x = items[i];
        if (pending[x.h]) continue;
        Lampa.Timeline.update({ hash: x.h, time: x.t, duration: x.d, percent: x.p, received: true });
      }
    } finally { applying = false; }
  }

  function playing() {
    return !!(Lampa.Player.opened && Lampa.Player.opened());
  }

  function sync() {
    var url = String(Lampa.Storage.get('tcsync_url', '') || '').trim() || DEFAULT_URL;
    var key = String(Lampa.Storage.get('tcsync_key', '') || '').trim();
    if (busy || !url || !key) return;

    var pending = read('tcsync_pending'), items = [], h;
    for (h in pending) { if (items.length < 200) items.push(pending[h]); }

    // смена адреса означает новую базу: читаем с нуля
    var since = Lampa.Storage.get('tcsync_src', '') === url ? Number(Lampa.Storage.get('tcsync_rev', 0)) || 0 : 0;

    var xhr = new XMLHttpRequest();
    busy = true;
    function done() { busy = false; }
    xhr.open('POST', url, true);
    xhr.timeout = 20000;
    xhr.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');
    xhr.onerror = xhr.ontimeout = xhr.onabort = done;
    xhr.onload = function () {
      done();
      var res;
      try { res = JSON.parse(xhr.responseText); } catch (e) { return console.log('TCSync', 'bad response'); }
      if (!res || !res.ok) return console.log('TCSync', res && res.error);

      var now = read('tcsync_pending');
      for (var i = 0; i < items.length; i++) {
        var s = items[i];
        if (now[s.h] && now[s.h].at === s.at) delete now[s.h];
      }
      Lampa.Storage.set('tcsync_pending', now);

      // во время просмотра чужие позиции не применяем, заберём позже
      if (playing()) return;
      try {
        apply(res.items || []);
        Lampa.Storage.set('tcsync_rev', res.rev);
        Lampa.Storage.set('tcsync_src', url);
      } catch (e) { console.log('TCSync', e.message); }
    };
    xhr.send(JSON.stringify({ key: key, since: since, now: Date.now(), items: items }));
  }

  function settings() {
    Lampa.SettingsApi.addComponent({
      component: 'tcsync',
      name: 'Синхронизация тайм-кодов',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>'
    });
    [['tcsync_url', 'Свой адрес скрипта (можно не заполнять)'], ['tcsync_key', 'Секретный ключ']].forEach(function (f) {
      Lampa.SettingsApi.addParam({
        component: 'tcsync',
        param: { name: f[0], type: 'input', values: '', 'default': '' },
        field: { name: f[1] },
        onChange: function () { setTimeout(sync, 500); }
      });
    });
  }

  function start() {
    settings();
    Lampa.Timeline.listener.follow('update', onUpdate);
    Lampa.Player.listener.follow('destroy', function () { setTimeout(sync, 1500); });
    setInterval(sync, 60000);
    sync();
  }

  if (window.appready) start();
  else Lampa.Listener.follow('app', function (e) { if (e.type === 'ready') start(); });
})();
