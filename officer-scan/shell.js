/* App shell: mounts the prototype, handles the NFC launch and a hidden demo-scenario switch. */
(function () {
  'use strict';
  const SCENARIOS = window.__SCENARIOS__;
  const KEY = 'officer-scan-scenario';
  let scenario;
  try { scenario = localStorage.getItem(KEY); } catch (e) { scenario = null; }
  if (SCENARIOS.indexOf(scenario) < 0) scenario = window.__DEFAULT_SCENARIO__;

  const comp = DCLite.mount({
    root: document.getElementById('app'),
    template: document.getElementById('dc-template'),
    Component: window.Component,
    props: { scenario: scenario, offline: false, tapToContinue: true }
  });

  // Tag tapped: start from a clean report and run the scan straight away.
  function scanFromTag() {
    comp.setState(comp.fresh(), function () {
      const v = comp.renderVals();
      if (typeof v.startScan === 'function') v.startScan();
    });
  }

  // Capacitor: the iOS Shortcut opens officerscan://scan
  const C = window.Capacitor;
  let AppPlugin = null;
  if (C) AppPlugin = (C.Plugins && C.Plugins.App) || (typeof C.registerPlugin === 'function' ? C.registerPlugin('App') : null);
  if (AppPlugin) {
    AppPlugin.addListener('appUrlOpen', function (data) {
      if (data && /scan/i.test(data.url || '')) scanFromTag();
    });
    if (typeof AppPlugin.getLaunchUrl === 'function') {
      AppPlugin.getLaunchUrl().then(function (r) {
        if (r && /scan/i.test(r.url || '')) scanFromTag();
      }).catch(function () {});
    }
  }
  // In a browser: index.html#scan does the same.
  if (/scan/i.test(location.hash)) scanFromTag();

  // The loading screen waits for a tap anywhere, then shows the result.
  document.addEventListener('click', function (e) {
    if (comp.state.screen !== 'scanning') return;
    if (e.target.closest && e.target.closest('footer, header button, [role=menu]')) return;
    const v = comp.renderVals();
    if (typeof v.finishScan === 'function') v.finishScan();
  });

  // Hidden demo switch: tap the screen title three times to cycle the scenario.
  const toast = document.getElementById('demo-toast');
  let taps = 0, tapTimer = null, toastTimer = null;
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('on'); }, 1800);
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('header h1')) return;
    taps++;
    clearTimeout(tapTimer);
    tapTimer = setTimeout(function () { taps = 0; }, 700);
    if (taps < 3) return;
    taps = 0;
    scenario = SCENARIOS[(SCENARIOS.indexOf(scenario) + 1) % SCENARIOS.length];
    try { localStorage.setItem(KEY, scenario); } catch (err) { /* storage off */ }
    comp.setState(comp.fresh());
    DCLite.setProps({ scenario: scenario });
    showToast('Demo vehicle: ' + scenario);
  });
})();
