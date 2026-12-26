(function initLoadingTips(global) {
  const LOADING_TIPS = [
    'Tip: Capture the center Watchtower to spot enemy pushes early.',
    'Tip: Build extra workers early so your Minerals & Gas never stall.',
    'Tip: Tap Army -> 50% Split to flank or defend two lanes at once.',
    'Tip: Use Commander Powers in the top bar to scout Fog of War or boost output.',
    'Tip: Expand to the Gold mineral patch when your main base fills up.',
    'Tip: Open Settings to toggle Fullscreen Mode so the battlefield fills your screen.',
    'Tip: Playing in a browser? Add a Home Screen shortcut for quick, fullscreen-style play.',
  ];

  function pickRandomLoadingTip(excludeTip = '') {
    const pool =
      LOADING_TIPS.length > 1 && excludeTip
        ? LOADING_TIPS.filter((tip) => tip !== excludeTip)
        : LOADING_TIPS;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  global.__STARFRONT_LOADING_TIPS__ = {
    tips: LOADING_TIPS,
    pickRandomLoadingTip,
  };

  const el = global.document?.getElementById('loading-tip');
  if (el && !el.textContent) {
    el.textContent = pickRandomLoadingTip();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
