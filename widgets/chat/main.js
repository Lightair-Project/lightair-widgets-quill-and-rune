// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Quill & Rune's theme and runes, shared by every widget in the pack.
var QR = (function () {
  var root = document.documentElement;
  var PARCH = { vellum: '#E9D9B4', aged: '#D8BF8C', ash: '#D6D0C0' };
  function theme(f) {
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--rune', /^#[0-9a-f]{3,8}$/i.test(String(f.rune || '').trim()) ? f.rune.trim() : '#6FD3C2');
    set('--parch', PARCH[String(f.parchment || 'vellum').toLowerCase()] || PARCH.vellum);
    set('--po', String(Math.max(0.6, Math.min(1, (+f.plateOpacity || 100) / 100))));
    set('--s', String(Math.max(0.8, Math.min(1.3, (+f.textSize || 100) / 100))));
  }
  Kit.onFields(theme);

  // runes: one stroke drawing per kind, on a 24 x 32 board
  var runes = {
    follow: 'M6 2V30 M6 2 L18 9 L6 16',
    sub: 'M6 2V30 M6 10 L18 3 M6 18 L18 11',
    paid: 'M5 4 L19 28 M19 4 L5 28',
    cheer: 'M16 3 L8 14 L16 18 L8 29',
    raid: 'M6 2V30 M6 5 L18 11 M6 13 L18 19',
    redeem: 'M12 2 L20 16 L12 30 L4 16Z M12 9V23'
  };
  function rune(kind) { return runes[kind] || runes.follow; }
  function runeSvg(kind) { return '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="' + rune(kind) + '"/></svg>'; }
  // role badges (gold, inked), on a 20 x 20 board
  var badges = {
    host: 'M3 15 L2 6 L7 10 L10 4 L13 10 L18 6 L17 15Z',
    mod: 'M10 2 L17 5 V10 C17 14 14 17 10 18 C6 17 3 14 3 10 V5Z',
    vip: 'M5 3 H15 L18 8 L10 18 L2 8Z',
    sub: 'M10 2 L12.4 7.4 L18 8 L13.8 12 L15 18 L10 15 L5 18 L6.2 12 L2 8 L7.6 7.4Z'
  };
  function badgePath(b) { return badges[b] || ''; }
  // a name with its first letter as a decorated initial
  function cap(text, cls) {
    var chars = Array.from(String(text || ''));
    if (!chars.length) return '';
    return '<span class="' + (cls || 'cap') + '">' + Kit.esc(chars[0].toUpperCase()) + '</span>' + Kit.esc(chars.slice(1).join(''));
  }
  // ink colours for names, readable on parchment, the same for the same name
  var inks = ['#1F5F5B', '#8E2B2B', '#5A3A8A', '#7A4A10', '#2B4F8A'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return inks[h % inks.length];
  }
  // what an event did, under the name: "followed", "pledged, 7 months", "sent $25.00" ...
  function deed(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'joined the party';
      case 'sub': return a ? 'pledged, ' + a : 'pledged';
      case 'paid': return 'sent ' + a;
      case 'cheer': return 'cheered ' + a;
      case 'raid': return 'raided with ' + ((e.kind && e.kind.viewers) || 0);
      case 'redeem': return 'claimed ' + (e.headline || e.text || 'a reward');
      default: return '';
    }
  }
  return { rune: rune, runeSvg: runeSvg, badgePath: badgePath, cap: cap, nameColour: nameColour, deed: deed };
})();

// Quill & Rune chat: each message on its own scrap of parchment, newest at the bottom.
var list = document.getElementById('list');
var entries = [];
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
function row(e, f) {
  var d = document.createElement('div');
  d.className = 'plate cm';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var b = Kit.badge(e), icons = '';
  if (f.showPlatform !== false && e.platform) icons += '<img class="pf" alt="" src="' + Kit.icon(e.platform) + '">';
  if (f.showBadges !== false && b) icons += '<svg class="bd" viewBox="0 0 20 20" aria-label="' + b + '" role="img"><path d="' + QR.badgePath(b) + '"/></svg>';
  var colour = f.ownColours && e.user.color ? Kit.esc(e.user.color) : QR.nameColour(Kit.name(e));
  d.innerHTML = '<div class="bg"></div><div class="in">' + icons + '<b style="color:' + colour + '">' + Kit.esc(Kit.name(e)) + '</b><span class="mute">: </span>' + Kit.message(e, '1.25em') + '</div>';
  return d;
}
function redraw() {
  var f = Kit.fields(), max = Math.max(1, +f.maxMessages || 7);
  var visible = entries.filter(function (x) { return shown(x.e, f); }).slice(-max);
  list.innerHTML = '';
  visible.forEach(function (x) {
    x.el = row(x.e, f);
    list.appendChild(x.el);
  });
}
function add(e, animate) {
  if (Kit.kind(e) !== 'message' || !e.user) return;
  var item = { e: e, el: null };
  entries.push(item);
  if (entries.length > 40) entries.shift();
  var f = Kit.fields();
  if (shown(e, f)) {
    var d = row(e, f);
    item.el = d;
    if (animate) d.classList.add('new');
    list.appendChild(d);
    if (animate) requestAnimationFrame(function () { requestAnimationFrame(function () { d.classList.remove('new'); }); });
    var max = Math.max(1, +f.maxMessages || 7);
    while (list.children.length > max) list.removeChild(list.firstChild);
  }
  var life = +f.lifetime || 0;
  if (life > 0) setTimeout(function () {
    entries = entries.filter(function (x) { return x !== item; });
    if (item.el && item.el.parentNode) {
      item.el.classList.add('gone');
      var el = item.el;
      setTimeout(function () { el.remove(); }, 450);
    }
  }, life * 1000);
}
function remove(e) {
  var k = e.kind || {};
  entries = entries.filter(function (x) {
    var hit = (k.native_id && (x.e.native_id || x.e.id) === k.native_id) || (k.user_id && x.e.user && x.e.user.id === k.user_id);
    if (hit && x.el) x.el.remove();
    return !hit;
  });
}
lightair.on('load', function (api) {
  entries = [];
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
Kit.onFields(redraw);
