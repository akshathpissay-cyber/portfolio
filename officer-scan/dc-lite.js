/* dc-lite: renders the prototype's template + logic class outside the design canvas. */
(function () {
  'use strict';

  window.DCLogic = class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(patch, cb) {
      const next = typeof patch === 'function' ? patch(this.state, this.props) : patch;
      this.state = Object.assign({}, this.state, next);
      schedule(cb);
    }
    forceUpdate(cb) { schedule(cb); }
  };

  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  const WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  const BOOL_ATTRS = { disabled: 1, readonly: 1, checked: 1, selected: 1, hidden: 1 };

  function lookup(scopes, path) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    if (/^'.*'$/.test(path) || /^".*"$/.test(path)) return path.slice(1, -1);
    const parts = path.split('.');
    let v;
    let found = false;
    for (let i = scopes.length - 1; i >= 0; i--) {
      const s = scopes[i];
      if (s && Object.prototype.hasOwnProperty.call(s, parts[0])) { v = s[parts[0]]; found = true; break; }
    }
    if (!found) return undefined;
    for (let k = 1; k < parts.length; k++) {
      if (v == null) return undefined;
      v = v[parts[k]];
    }
    return v;
  }
  const interp = (str, scopes) => str.replace(HOLE, (m, p) => { const v = lookup(scopes, p); return v == null ? '' : String(v); });

  function build(node, scopes, out) {
    if (node.nodeType === 3) {
      const t = node.nodeValue;
      out.appendChild(document.createTextNode(t.indexOf('{{') >= 0 ? interp(t, scopes) : t));
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.localName;
    if (tag === 'sc-if') {
      const m = (node.getAttribute('value') || '').match(WHOLE);
      if (m && lookup(scopes, m[1])) node.childNodes.forEach((c) => build(c, scopes, out));
      return;
    }
    if (tag === 'sc-for') {
      const m = (node.getAttribute('list') || '').match(WHOLE);
      const list = (m && lookup(scopes, m[1])) || [];
      const as = node.getAttribute('as') || 'item';
      list.forEach((item, i) => {
        const s = scopes.concat([{ [as]: item, $index: i }]);
        node.childNodes.forEach((c) => build(c, s, out));
      });
      return;
    }
    const el = node.namespaceURI === 'http://www.w3.org/1999/xhtml'
      ? document.createElement(tag)
      : document.createElementNS(node.namespaceURI, node.tagName);
    let pendingValue;
    let hasValue = false;
    for (const a of Array.from(node.attributes)) {
      const name = a.name;
      if (name.indexOf('hint-') === 0) continue;
      const w = a.value.match(WHOLE);
      if (name.length > 2 && name.indexOf('on') === 0 && w) {
        const fn = lookup(scopes, w[1]);
        if (typeof fn === 'function') {
          const ev = name === 'onchange' ? 'input' : name.slice(2);
          el.addEventListener(ev, fn);
        }
        continue;
      }
      if (w) {
        const v = lookup(scopes, w[1]);
        if (name === 'value') { pendingValue = v; hasValue = true; continue; }
        if (BOOL_ATTRS[name]) { if (v) el.setAttribute(name, ''); continue; }
        if (v === true || v === false) {
          if (name.indexOf('aria-') === 0) el.setAttribute(name, String(v));
          else if (v) el.setAttribute(name, '');
          continue;
        }
        if (v == null) continue;
        el.setAttribute(name, String(v));
        continue;
      }
      if (name === 'value') { pendingValue = a.value.indexOf('{{') >= 0 ? interp(a.value, scopes) : a.value; hasValue = true; continue; }
      el.setAttribute(name, a.value.indexOf('{{') >= 0 ? interp(a.value, scopes) : a.value);
    }
    const kids = node.localName === 'template' ? node.content.childNodes : node.childNodes;
    kids.forEach((c) => build(c, scopes, el));
    if (hasValue) {
      const val = pendingValue == null ? '' : String(pendingValue);
      if (tag === 'textarea') el.textContent = val;
      else el.setAttribute('value', val);
      el.__dcValue = val;
    }
    out.appendChild(el);
  }

  let root, tplRoot, comp, scheduled = false, pendingCbs = [], lastScreen = null, settleTimer = null;

  function schedule(cb) {
    if (cb) pendingCbs.push(cb);
    if (scheduled) return;
    scheduled = true;
    Promise.resolve().then(() => {
      scheduled = false;
      render();
      const cbs = pendingCbs; pendingCbs = [];
      cbs.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    });
  }

  function render() {
    const active = document.activeElement;
    const focusId = active && root.contains(active) ? active.id : null;
    let selStart = null, selEnd = null;
    if (focusId && typeof active.selectionStart === 'number') { selStart = active.selectionStart; selEnd = active.selectionEnd; }
    const screen = comp.state && comp.state.screen;
    const oldMain = root.querySelector('main');
    const keepScroll = screen === lastScreen && oldMain ? oldMain.scrollTop : 0;

    const vals = comp.renderVals();
    const frag = document.createDocumentFragment();
    tplRoot.childNodes.forEach((c) => build(c, [vals], frag));
    root.replaceChildren(frag);
    root.querySelectorAll('input, textarea').forEach((el) => { if (el.__dcValue !== undefined) el.value = el.__dcValue; });

    const main = root.querySelector('main');
    if (main) main.scrollTop = keepScroll;
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) {
        el.focus({ preventScroll: true });
        if (selStart !== null && typeof el.setSelectionRange === 'function') {
          try { el.setSelectionRange(Math.min(selStart, el.value.length), Math.min(selEnd, el.value.length)); } catch (e) { /* not a text field */ }
        }
      }
    }
    // Entrance animations play once per screen, not on every keystroke.
    if (screen !== lastScreen) {
      root.classList.remove('dc-settled');
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => root.classList.add('dc-settled'), 700);
      lastScreen = screen;
    }
  }

  window.DCLite = {
    mount(opts) {
      root = opts.root;
      tplRoot = opts.template.content;
      comp = new opts.Component(opts.props || {});
      render();
      return comp;
    },
    setProps(patch) { comp.props = Object.assign({}, comp.props, patch); render(); },
    get component() { return comp; }
  };
})();
