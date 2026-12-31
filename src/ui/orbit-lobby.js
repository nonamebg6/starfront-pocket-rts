import {
  FACTION_META,
  FACTION_ORDER,
  MAP_META,
  MAP_ORDER,
  OPPONENT_ORDER,
  TUTORIAL_META,
  TUTORIAL_ORDER,
  renderPlanetHtml,
  renderWarshipHtml,
} from './orbit-art.js';
import { renderQrSvg } from './qr-code.js';

const DIFF_ORDER = ['recruit', 'veteran', 'commander', 'grandmaster'];
const DIFF_LABELS = {
  recruit: 'RECRUIT',
  veteran: 'VETERAN',
  commander: 'COMMANDER',
  grandmaster: 'GM',
};

const STYLE_ORDER = ['random', 'faction', 'aggressive', 'balanced', 'macro', 'tech', 'turtle'];
const STYLE_LABELS = {
  random: 'RANDOM',
  faction: 'BY RACE',
  aggressive: 'RUSHER',
  balanced: 'TACTICIAN',
  macro: 'EXPAND',
  tech: 'TECH',
  turtle: 'FORTRESS',
};

const REDUCED_MOTION = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function $(id) {
  return document.getElementById(id);
}

function getActiveDataset(container, selector, attr, fallback) {
  const active = container?.querySelector(`${selector}.active`);
  return active?.dataset?.[attr] || fallback;
}

function triggerProxy(container, selector) {
  const btn = container?.querySelector(selector);
  if (btn) btn.click();
}

// Preload core lobby warship & arena sprites (defer tutorial chapter planets until Tutorial mode)
function preloadAndDecodeSprites() {
  const urls = new Set([
    ...Object.values(FACTION_META).map((m) => m.src),
    ...Object.values(MAP_META).map((m) => m.src),
    '/assets/lobby/ship-1v1.png',
  ]);
  for (const src of urls) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    img.decode?.().catch(() => {});
  }
}

// GPU-only Web Animations API helper (zero forced reflow / offsetWidth)
function playGpuTransition(el, fromTransform, duration = 240) {
  if (!el || REDUCED_MOTION() || typeof el.animate !== 'function') return;
  el.getAnimations?.().forEach((a) => a.cancel());
  el.animate(
    [
      { opacity: 0.28, transform: fromTransform },
      { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
    ],
    {
      duration,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'none',
    }
  );
}

function recoverImageEl(img) {
  if (!img) return;
  const origSrc = img.dataset.starfrontSrc || img.getAttribute('src');
  if (!origSrc) return;
  if (!img.dataset.starfrontSrc) {
    img.dataset.starfrontSrc = origSrc;
  }
  if (img.complete && img.naturalWidth === 0) {
    const now = Date.now();
    const lastRetry = Number(img.dataset.starfrontRetryAt || 0);
    if (now - lastRetry < 1000) return;
    img.dataset.starfrontRetryAt = String(now);
    img.removeAttribute('src');
    requestAnimationFrame(() => {
      if (!img.getAttribute('src')) {
        img.setAttribute('src', origSrc);
      }
    });
  } else if (img.complete && img.naturalWidth > 0) {
    img.decode?.().catch(() => {});
  }
}

// Reuse a single persistent DOM node map per slot so swapping never destroys/re-decodes <img> tags
function createSpriteSwapper(slotEl, keys, buildHtml) {
  const nodes = new Map();
  if (slotEl) {
    slotEl.innerHTML = '';
    for (const key of keys) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'width:100%;height:100%;display:none;align-items:center;justify-content:center;';
      wrap.innerHTML = buildHtml(key);
      const img = wrap.querySelector('img');
      if (img) {
        const origSrc = img.getAttribute('src');
        if (origSrc) img.dataset.starfrontSrc = origSrc;
      }
      slotEl.appendChild(wrap);
      nodes.set(key, wrap);
    }
  }
  let currentKey = null;
  return {
    show(key, fromTransform, duration) {
      if (currentKey === key) return false;
      if (currentKey && nodes.has(currentKey)) {
        nodes.get(currentKey).style.display = 'none';
      }
      const nextNode = nodes.get(key) || nodes.values().next().value;
      if (nextNode) {
        nextNode.style.display = 'flex';
        recoverImageEl(nextNode.querySelector('img'));
        if (currentKey !== null && fromTransform) {
          playGpuTransition(nextNode, fromTransform, duration);
        }
      }
      currentKey = key;
      return true;
    },
    recoverAll() {
      for (const wrap of nodes.values()) {
        wrap.getAnimations?.().forEach((a) => a.cancel());
        recoverImageEl(wrap.querySelector('img'));
      }
    },
  };
}

function bindSwipe(
  targetEl,
  { onPrev, onNext, canSwipe = null, threshold = 24, diagonal = false, isolate = false, dragEl = null, maxDrag = 22 }
) {
  if (!targetEl) return;
  let startX = null;
  let startY = null;
  let activePointerId = null;
  let pendingX = 0;
  let pendingY = 0;
  let rafId = null;

  const flushDrag = () => {
    rafId = null;
    if (!dragEl || startX === null) return;
    dragEl.style.transform = `translate3d(${pendingX}px, ${pendingY}px, 0)`;
  };

  const releaseDrag = (didSwipe) => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (!dragEl) return;
    if (didSwipe || REDUCED_MOTION()) {
      dragEl.style.transition = '';
      dragEl.style.transform = 'translate3d(0, 0, 0)';
    } else {
      dragEl.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      dragEl.style.transform = 'translate3d(0, 0, 0)';
    }
  };

  const reset = (didSwipe = false) => {
    startX = null;
    startY = null;
    activePointerId = null;
    releaseDrag(didSwipe);
  };

  targetEl.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target.closest('button, input')) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      if (canSwipe && !canSwipe()) return;
      if (isolate) e.stopPropagation();
      startX = e.clientX;
      startY = e.clientY;
      activePointerId = e.pointerId;
      try {
        targetEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture failures
      }
      if (dragEl) {
        dragEl.style.transition = 'none';
      }
    },
    { passive: true }
  );

  targetEl.addEventListener(
    'pointermove',
    (e) => {
      if (startX === null || e.pointerId !== activePointerId) return;
      if (isolate) e.stopPropagation();
      if (!dragEl) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (diagonal) {
        pendingX = Math.max(-maxDrag, Math.min(maxDrag, dx * 0.28));
        pendingY = Math.max(-maxDrag, Math.min(maxDrag, dy * 0.22));
      } else {
        pendingX = Math.max(-maxDrag, Math.min(maxDrag, dx * 0.32));
        pendingY = 0;
      }
      if (rafId === null) {
        rafId = requestAnimationFrame(flushDrag);
      }
    },
    { passive: true }
  );

  targetEl.addEventListener(
    'pointerup',
    (e) => {
      if (startX === null || e.pointerId !== activePointerId) return;
      if (isolate) e.stopPropagation();
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      try {
        if (targetEl.hasPointerCapture(e.pointerId)) {
          targetEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      const delta = diagonal ? dx * 0.85 - dy * 0.55 : dx;
      const didSwipe = Math.abs(delta) >= threshold;
      reset(didSwipe);

      if (!didSwipe) return;
      if (delta < 0) onNext?.();
      else onPrev?.();
    },
    { passive: true }
  );

  targetEl.addEventListener('pointercancel', () => reset(false), { passive: true });
  targetEl.addEventListener('lostpointercapture', () => {
    if (startX !== null) reset(false);
  }, { passive: true });
}

function initOrbitLobby() {
  const lobbyEl = $('lobby-screen');
  if (!lobbyEl) return;

  preloadAndDecodeSprites();

  const playerCards = $('player-faction-cards');
  const aiPills = $('ai-faction-pills');
  const arenaCards = $('arena-cards');
  const aiDiffPills = $('ai-diff-pills');
  const aiStylePills = $('ai-style-pills');
  const mpPanel = $('mp-panel');
  const mpRoomBox = $('mp-room-box');
  const inputRoomCode = $('input-room-code');
  const btnMpJoinProxy = $('btn-mp-join');
  const btnCopyCode = $('orbit-btn-copy-code');
  const btnQrCode = $('orbit-btn-qr-code');
  const qrOverlay = $('orbit-qr-overlay');
  const qrFrame = $('orbit-qr-frame');
  const qrCodeBadge = $('orbit-qr-code-badge');
  const qrLocalNote = $('orbit-qr-local-note');
  const mpRoomCodeEl = $('mp-room-code');
  const mpCopiedBadge = $('orbit-room-copied');
  const btnLaunchBattle = $('btn-launch-battle');

  const btnModeAi = $('btn-mode-ai');
  const btnModeMp = $('btn-mode-mp');
  const btnModeTutorial = $('btn-mode-tutorial');
  const btnModeTest = $('btn-mode-test');

  const playerShipDock = $('player-ship-dock');
  const playerShipName = $('player-ship-name');
  const playerShipViewport = $('player-ship-viewport');
  const playerShipSlot = $('player-ship-slot');
  const playerRaceHint = $('player-race-hint');
  const btnPlayerPrev = $('btn-player-ship-prev');
  const btnPlayerNext = $('btn-player-ship-next');

  const enemyShipDock = $('opponent-ship-dock');
  const enemyRoleTag = $('enemy-role-tag');
  const enemyShipName = $('enemy-ship-name');
  const enemyShipViewport = $('enemy-ship-viewport');
  const enemyShipSlot = $('enemy-ship-slot');
  const btnEnemyPrev = $('btn-enemy-ship-prev');
  const btnEnemyNext = $('btn-enemy-ship-next');

  const planetOrbitZone = $('planet-orbit-zone');
  const planetActiveArt = $('planet-active-art');
  const planetActiveSlot = $('planet-active-slot');
  const planetActiveName = $('planet-active-name');
  const planetTutDoneBadge = $('planet-tut-done-badge');
  const planetDots = $('orbit-map-dots');
  const peekPrevArt = $('planet-peek-prev-art');
  const peekNextArt = $('planet-peek-next-art');
  const btnPeekPrev = $('btn-planet-peek-prev');
  const btnPeekNext = $('btn-planet-peek-next');
  const btnPlanetPrev = $('btn-planet-prev');
  const btnPlanetNext = $('btn-planet-next');

  const diffRoller = $('diff-roller');
  const diffRollerVal = $('diff-roller-val');
  const btnDiffPrev = $('btn-diff-prev');
  const btnDiffNext = $('btn-diff-next');

  const styleRoller = $('style-roller');
  const styleRollerVal = $('style-roller-val');
  const btnStylePrev = $('btn-style-prev');
  const btnStyleNext = $('btn-style-next');

  const academyProgress = $('orbit-academy-progress');
  const tutBriefEl = $('orbit-tut-brief');
  const tutList = $('tutorial-part-list');
  const guideModal = $('guide-modal');
  const guideModalTitle = $('guide-modal-title');
  const guideBody = $('guide-body');

  // Pre-mounted GPU sprite swappers for ALL ships, arena planets, AND 7 tutorial chapter planets
  const ALL_ORBIT_KEYS = [...MAP_ORDER, ...TUTORIAL_ORDER];
  const playerSwapper = createSpriteSwapper(playerShipSlot, FACTION_ORDER, renderWarshipHtml);
  const enemySwapper = createSpriteSwapper(
    enemyShipSlot,
    [...OPPONENT_ORDER, 'cloaked'],
    renderWarshipHtml
  );
  const planetSwapper = createSpriteSwapper(planetActiveSlot, ALL_ORBIT_KEYS, (id) =>
    renderPlanetHtml(id, false)
  );
  const peekPrevSwapper = createSpriteSwapper(peekPrevArt, ALL_ORBIT_KEYS, (id) =>
    renderPlanetHtml(id, true)
  );
  const peekNextSwapper = createSpriteSwapper(peekNextArt, ALL_ORBIT_KEYS, (id) =>
    renderPlanetHtml(id, true)
  );

  let lastOrbitKey = null;
  let lastDiff = null;
  let lastStyle = null;
  let pendingOrbitDir = null;
  let pendingPlayerDir = 1;
  let pendingEnemyDir = 1;

  function getMode() {
    if (btnModeMp?.classList.contains('active')) return 'mp';
    if (btnModeTutorial?.classList.contains('active')) return 'tutorial';
    if (btnModeTest?.classList.contains('active')) return 'test';
    return 'ai';
  }

  function canPickPlayerFaction() {
    if (getMode() !== 'tutorial') return true;
    const activeTutId = getActiveDataset(tutList, '[data-tut-part]', 'tutPart', 'part0_orientation');
    return Boolean(TUTORIAL_META[activeTutId]?.allowPlayerFactionSelect);
  }

  function isTutPartCompleted(partId) {
    const badge = document.getElementById(`tut-done-${partId}`);
    return Boolean(badge && !badge.classList.contains('hidden'));
  }

  let lastDotsSig = '';
  function renderOrbitDots(order, activeId, isTut) {
    if (!planetDots) return;
    const sig = `${isTut ? 't' : 'm'}:${activeId}:${order.map((id) => (isTut && isTutPartCompleted(id) ? '1' : '0')).join('')}`;
    if (sig === lastDotsSig) return;
    lastDotsSig = sig;
    planetDots.innerHTML = order
      .map((id) => {
        const cls = ['orbit-dot'];
        if (isTut && isTutPartCompleted(id)) cls.push('done');
        if (id === activeId) cls.push('active');
        return `<span class="${cls.join(' ')}"></span>`;
      })
      .join('');
  }

  let qrActivePointerId = null;
  let qrKeyboardHeld = false;
  let lastQrUrl = '';

  function getShareableRoomCode() {
    const isRoomActive = Boolean(mpRoomBox && !mpRoomBox.classList.contains('hidden'));
    if (!isRoomActive) return '';
    const raw = (mpRoomCodeEl?.textContent || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.length !== 4 || raw === 'AUTO') return '';
    return raw;
  }

  function buildRoomInviteUrl(code) {
    try {
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('room', code);
      return url.toString();
    } catch {
      return `${window.location.origin}/?room=${code}`;
    }
  }

  function showQrPopup() {
    const code = getShareableRoomCode();
    if (!code || !qrOverlay || !qrFrame) return;
    const inviteUrl = buildRoomInviteUrl(code);
    if (inviteUrl !== lastQrUrl) {
      qrFrame.innerHTML = renderQrSvg(inviteUrl, { margin: 3 });
      lastQrUrl = inviteUrl;
    }
    if (qrCodeBadge) qrCodeBadge.textContent = code;
    if (qrLocalNote) {
      const host = window.location?.hostname || '';
      const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
      qrLocalNote.classList.toggle('hidden', !isLocal);
    }
    btnQrCode?.classList.add('is-holding');
    qrOverlay.classList.remove('hidden');
  }

  let observer = null;

  function hideQrPopup() {
    qrActivePointerId = null;
    qrKeyboardHeld = false;
    if (btnQrCode?.classList.contains('is-holding')) {
      btnQrCode.classList.remove('is-holding');
    }
    if (qrOverlay && !qrOverlay.classList.contains('hidden')) {
      qrOverlay.classList.add('hidden');
    }
  }

  function syncVisuals() {
    if (lobbyEl.classList.contains('hidden')) {
      hideQrPopup();
      observer?.takeRecords();
      return;
    }
    const mode = getMode();
    const isMp = mode === 'mp';
    const isTut = mode === 'tutorial';
    const isRoomActive = Boolean(mpRoomBox && !mpRoomBox.classList.contains('hidden'));
    const shareableCode = getShareableRoomCode();

    lobbyEl.dataset.orbitMode = mode;
    mpPanel?.classList.toggle('is-room-active', isRoomActive);
    const shouldHideQrBtn = !shareableCode;
    if (btnQrCode && btnQrCode.classList.contains('hidden') !== shouldHideQrBtn) {
      btnQrCode.classList.toggle('hidden', shouldHideQrBtn);
    }
    if (!shareableCode) {
      hideQrPopup();
    }

    const activeTutId = getActiveDataset(tutList, '[data-tut-part]', 'tutPart', 'part0_orientation');
    const tutMeta = TUTORIAL_META[activeTutId] || TUTORIAL_META.part0_orientation;
    const tutDone = isTutPartCompleted(activeTutId);

    // 1. Player Warship (Top-Left) — locked to chapter faction on drills, unlocked with hint on Part 7 Solo Battle!
    const allowPlayerRacePick = !isTut || Boolean(tutMeta.allowPlayerFactionSelect);
    const showRacePickHint = isTut && Boolean(tutMeta.allowPlayerFactionSelect);
    const playerFaction = allowPlayerRacePick
      ? getActiveDataset(playerCards, '[data-faction]', 'faction', 'vanguard')
      : tutMeta.faction;
    lobbyEl.dataset.playerFaction = playerFaction;
    playerShipDock?.classList.toggle('is-locked', !allowPlayerRacePick);
    playerShipDock?.classList.toggle('is-choose-race', showRacePickHint);
    playerRaceHint?.classList.toggle('hidden', !showRacePickHint);
    const pMeta = FACTION_META[playerFaction] || FACTION_META.vanguard;
    if (playerShipName) playerShipName.textContent = pMeta.short;
    const pFromX = pendingPlayerDir > 0 ? 22 : -22;
    playerSwapper.show(playerFaction, `translate3d(${pFromX}px, 0, 0) scale(0.93)`, 220);

    // 2. Opponent Starship (Bottom-Right) — auto-shows chapter drill opponent & locks arrows in Tutorial mode
    const aiFaction = getActiveDataset(aiPills, '[data-ai-faction]', 'aiFaction', 'random');
    const enemyKey = isMp ? 'cloaked' : isTut ? tutMeta.enemyFaction : aiFaction;
    enemyShipDock?.classList.toggle('is-cloaked', isMp);
    enemyShipDock?.classList.toggle('is-scanning', isMp && isRoomActive);
    enemyShipDock?.classList.toggle('is-locked', isTut);

    if (isMp) {
      if (enemyRoleTag) enemyRoleTag.textContent = '1v1';
      if (enemyShipName) {
        enemyShipName.textContent = isRoomActive ? 'SCANNING...' : 'MYSTERY FOE';
      }
    } else if (isTut) {
      const eMeta = FACTION_META[tutMeta.enemyFaction] || FACTION_META.swarm;
      if (enemyRoleTag) enemyRoleTag.textContent = tutMeta.enemyTag || 'DRILL';
      if (enemyShipName) enemyShipName.textContent = eMeta.short;
    } else {
      const eMeta = FACTION_META[aiFaction] || FACTION_META.random;
      if (enemyRoleTag) enemyRoleTag.textContent = mode === 'test' ? 'SIM' : 'BOT';
      if (enemyShipName) enemyShipName.textContent = eMeta.short;
    }

    const eFromX = pendingEnemyDir > 0 ? 22 : -22;
    enemySwapper.show(enemyKey, `translate3d(${eFromX}px, 0, 0) scale(0.93)`, 220);

    // 3. Solar System Planet Orbit (Maps in Battle modes, 7 Chapters in Tutorial mode)
    const order = isTut ? TUTORIAL_ORDER : MAP_ORDER;
    const activeOrbitId = isTut
      ? activeTutId
      : getActiveDataset(arenaCards, '[data-map]', 'map', 'twin_bridges');
    lobbyEl.dataset.activeMap = activeOrbitId;

    const orbitIdx = Math.max(0, order.indexOf(activeOrbitId));
    const prevOrbitId = order[(orbitIdx - 1 + order.length) % order.length];
    const nextOrbitId = order[(orbitIdx + 1) % order.length];
    const metaMap = isTut ? TUTORIAL_META : MAP_META;
    const activeMeta = metaMap[activeOrbitId] || (isTut ? TUTORIAL_META.part0_orientation : MAP_META.twin_bridges);

    if (planetActiveName) planetActiveName.textContent = activeMeta.name.toUpperCase();
    planetTutDoneBadge?.classList.toggle('hidden', !(isTut && tutDone));

    if (lastOrbitKey !== activeOrbitId) {
      const orbitFrom =
        pendingOrbitDir === 'prev'
          ? 'translate3d(-40px, 28px, 0) scale(0.78)'
          : 'translate3d(40px, -28px, 0) scale(0.78)';
      planetSwapper.show(activeOrbitId, lastOrbitKey !== null ? orbitFrom : null, 270);
      peekPrevSwapper.show(prevOrbitId, null, 0);
      peekNextSwapper.show(nextOrbitId, null, 0);
      const itemLabel = isTut ? 'chapter' : 'arena';
      if (btnPeekPrev) {
        btnPeekPrev.setAttribute('aria-label', `Switch ${itemLabel} to ${metaMap[prevOrbitId]?.name || prevOrbitId}`);
      }
      if (btnPeekNext) {
        btnPeekNext.setAttribute('aria-label', `Switch ${itemLabel} to ${metaMap[nextOrbitId]?.name || nextOrbitId}`);
      }
      lastOrbitKey = activeOrbitId;
      pendingOrbitDir = null;
    }
    renderOrbitDots(order, activeOrbitId, isTut);

    // 4. Bot Level & Style Rollers
    const diff = getActiveDataset(aiDiffPills, '[data-diff]', 'diff', 'veteran');
    if (diffRollerVal && lastDiff !== diff) {
      diffRollerVal.textContent = DIFF_LABELS[diff] || diff.toUpperCase();
      if (lastDiff !== null) playGpuTransition(diffRollerVal, 'translate3d(0, 0, 0) scale(0.9)', 170);
      lastDiff = diff;
    }

    const style = getActiveDataset(aiStylePills, '[data-ai-style]', 'aiStyle', 'random');
    if (styleRollerVal && lastStyle !== style) {
      styleRollerVal.textContent = STYLE_LABELS[style] || style.toUpperCase();
      if (lastStyle !== null) playGpuTransition(styleRollerVal, 'translate3d(0, 0, 0) scale(0.9)', 170);
      lastStyle = style;
    }

    // 5. Tutorial Chapter Brief Bar (inside unified bottom console)
    if (isTut) {
      const total = TUTORIAL_ORDER.length;
      const doneCount = TUTORIAL_ORDER.filter(isTutPartCompleted).length;
      if (academyProgress) {
        academyProgress.textContent = tutDone ? `✓ DONE · ${doneCount}/${total}` : `${doneCount} / ${total}`;
        academyProgress.classList.toggle('is-done', tutDone);
      }
      if (tutBriefEl) {
        tutBriefEl.textContent = tutMeta.summary;
      }
    }

    // 6. Sync 1v1 Launch CTA when a 4-letter Room Code is typed
    syncMpLaunchLabel();
    observer?.takeRecords();
  }

  function syncMpLaunchLabel() {
    if (!btnLaunchBattle || getMode() !== 'mp') return;
    const isRoomActive = Boolean(mpRoomBox && !mpRoomBox.classList.contains('hidden'));
    if (isRoomActive || btnLaunchBattle.disabled) return;
    const code = (inputRoomCode?.value || '').trim().toUpperCase();
    const labelSpan = btnLaunchBattle.querySelector('span:last-child');
    if (!labelSpan) return;
    labelSpan.textContent = code.length === 4 ? `JOIN ROOM ${code}!` : 'QUICK MATCH!';
  }

  let copyResetTimer = null;
  btnCopyCode?.addEventListener('click', async () => {
    const code = mpRoomCodeEl?.textContent?.trim();
    if (!code || code === '----') return;
    try {
      await navigator.clipboard?.writeText(code);
    } catch {
      // Ignore clipboard permission errors in restricted contexts
    }
    btnCopyCode.classList.add('is-copied');
    mpRoomCodeEl?.classList.add('hidden');
    mpCopiedBadge?.classList.remove('hidden');
    if (copyResetTimer) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      btnCopyCode.classList.remove('is-copied');
      mpCopiedBadge?.classList.add('hidden');
      mpRoomCodeEl?.classList.remove('hidden');
    }, 1200);
  });

  // Press-and-hold QR invite button: show while finger/mouse is held down, close immediately on release
  btnQrCode?.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!getShareableRoomCode()) return;
    e.preventDefault();
    qrActivePointerId = e.pointerId;
    showQrPopup();
  });
  btnQrCode?.addEventListener('contextmenu', (e) => e.preventDefault());
  btnQrCode?.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      if (!getShareableRoomCode()) return;
      e.preventDefault();
      qrKeyboardHeld = true;
      showQrPopup();
    }
  });
  btnQrCode?.addEventListener('keyup', (e) => {
    if (qrKeyboardHeld && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) {
      hideQrPopup();
    }
  });
  btnQrCode?.addEventListener('blur', () => {
    if (qrKeyboardHeld) hideQrPopup();
  });

  window.addEventListener(
    'pointerup',
    (e) => {
      if (qrActivePointerId !== null && e.pointerId === qrActivePointerId) {
        hideQrPopup();
      }
    },
    { passive: true }
  );
  window.addEventListener(
    'pointercancel',
    (e) => {
      if (qrActivePointerId !== null && e.pointerId === qrActivePointerId) {
        hideQrPopup();
      }
    },
    { passive: true }
  );
  window.addEventListener(
    'touchend',
    (e) => {
      if (qrActivePointerId !== null && e.touches.length === 0) {
        hideQrPopup();
      }
    },
    { passive: true }
  );
  window.addEventListener(
    'touchcancel',
    () => {
      if (qrActivePointerId !== null) hideQrPopup();
    },
    { passive: true }
  );
  window.addEventListener('blur', () => {
    if (qrActivePointerId !== null || qrKeyboardHeld) hideQrPopup();
  });
  const recoverLobbyVisuals = () => {
    playerSwapper.recoverAll();
    enemySwapper.recoverAll();
    planetSwapper.recoverAll();
    peekPrevSwapper.recoverAll();
    peekNextSwapper.recoverAll();
    lobbyEl.querySelectorAll('img').forEach(recoverImageEl);
    syncVisuals();
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (qrActivePointerId !== null || qrKeyboardHeld) {
        hideQrPopup();
      }
    } else {
      recoverLobbyVisuals();
    }
  });
  window.addEventListener('pageshow', () => {
    recoverLobbyVisuals();
  });
  window.addEventListener('online', () => {
    recoverLobbyVisuals();
  });

  inputRoomCode?.addEventListener('input', () => {
    syncMpLaunchLabel();
  });

  inputRoomCode?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      btnMpJoinProxy?.click();
    }
  });

  // In 1v1 Live, if a 4-letter room code is typed and user taps Launch, join that room instead of Quick Match
  btnLaunchBattle?.addEventListener(
    'click',
    (e) => {
      if (getMode() !== 'mp') return;
      const isRoomActive = Boolean(mpRoomBox && !mpRoomBox.classList.contains('hidden'));
      if (isRoomActive) return;
      const code = (inputRoomCode?.value || '').trim().toUpperCase();
      if (code.length === 4) {
        e.preventDefault();
        e.stopImmediatePropagation();
        btnMpJoinProxy?.click();
      }
    },
    true
  );

  function stepPlayerFaction(delta) {
    if (!canPickPlayerFaction()) return;
    pendingPlayerDir = delta;
    const current = getActiveDataset(playerCards, '[data-faction]', 'faction', 'vanguard');
    const idx = Math.max(0, FACTION_ORDER.indexOf(current));
    const nextId = FACTION_ORDER[(idx + delta + FACTION_ORDER.length) % FACTION_ORDER.length];
    triggerProxy(playerCards, `[data-faction="${nextId}"]`);
  }

  function stepEnemyFaction(delta) {
    const mode = getMode();
    if (mode === 'mp' || mode === 'tutorial') return;
    pendingEnemyDir = delta;
    const current = getActiveDataset(aiPills, '[data-ai-faction]', 'aiFaction', 'random');
    const idx = Math.max(0, OPPONENT_ORDER.indexOf(current));
    const nextId = OPPONENT_ORDER[(idx + delta + OPPONENT_ORDER.length) % OPPONENT_ORDER.length];
    triggerProxy(aiPills, `[data-ai-faction="${nextId}"]`);
  }

  function stepPlanet(delta) {
    pendingOrbitDir = delta > 0 ? 'next' : 'prev';
    if (getMode() === 'tutorial') {
      pendingPlayerDir = delta;
      pendingEnemyDir = delta;
      const current = getActiveDataset(tutList, '[data-tut-part]', 'tutPart', 'part0_orientation');
      const idx = Math.max(0, TUTORIAL_ORDER.indexOf(current));
      const nextId = TUTORIAL_ORDER[(idx + delta + TUTORIAL_ORDER.length) % TUTORIAL_ORDER.length];
      triggerProxy(tutList, `[data-tut-part="${nextId}"]`);
      return;
    }
    const current = getActiveDataset(arenaCards, '[data-map]', 'map', 'twin_bridges');
    const idx = Math.max(0, MAP_ORDER.indexOf(current));
    const nextId = MAP_ORDER[(idx + delta + MAP_ORDER.length) % MAP_ORDER.length];
    triggerProxy(arenaCards, `[data-map="${nextId}"]`);
  }

  function stepDiff(delta) {
    const current = getActiveDataset(aiDiffPills, '[data-diff]', 'diff', 'veteran');
    const idx = Math.max(0, DIFF_ORDER.indexOf(current));
    const nextId = DIFF_ORDER[(idx + delta + DIFF_ORDER.length) % DIFF_ORDER.length];
    triggerProxy(aiDiffPills, `[data-diff="${nextId}"]`);
  }

  function stepStyle(delta) {
    const current = getActiveDataset(aiStylePills, '[data-ai-style]', 'aiStyle', 'random');
    const idx = Math.max(0, STYLE_ORDER.indexOf(current));
    const nextId = STYLE_ORDER[(idx + delta + STYLE_ORDER.length) % STYLE_ORDER.length];
    triggerProxy(aiStylePills, `[data-ai-style="${nextId}"]`);
  }

  btnPlayerPrev?.addEventListener('click', () => stepPlayerFaction(-1));
  btnPlayerNext?.addEventListener('click', () => stepPlayerFaction(1));
  btnEnemyPrev?.addEventListener('click', () => stepEnemyFaction(-1));
  btnEnemyNext?.addEventListener('click', () => stepEnemyFaction(1));
  btnPlanetPrev?.addEventListener('click', () => stepPlanet(-1));
  btnPeekPrev?.addEventListener('click', () => stepPlanet(-1));
  btnPlanetNext?.addEventListener('click', () => stepPlanet(1));
  btnPeekNext?.addEventListener('click', () => stepPlanet(1));
  btnDiffPrev?.addEventListener('click', () => stepDiff(-1));
  btnDiffNext?.addEventListener('click', () => stepDiff(1));
  btnStylePrev?.addEventListener('click', () => stepStyle(-1));
  btnStyleNext?.addEventListener('click', () => stepStyle(1));

  // Pointer-captured swipes on isolated drag wrappers (never fighting idle float!)
  bindSwipe(playerShipDock, {
    onPrev: () => stepPlayerFaction(-1),
    onNext: () => stepPlayerFaction(1),
    canSwipe: () => canPickPlayerFaction(),
    threshold: 22,
    diagonal: false,
    isolate: true,
    dragEl: playerShipViewport,
    maxDrag: 26,
  });

  bindSwipe(enemyShipDock, {
    onPrev: () => stepEnemyFaction(-1),
    onNext: () => stepEnemyFaction(1),
    canSwipe: () => {
      const m = getMode();
      return m !== 'mp' && m !== 'tutorial';
    },
    threshold: 22,
    diagonal: false,
    isolate: true,
    dragEl: enemyShipViewport,
    maxDrag: 26,
  });

  bindSwipe(planetOrbitZone, {
    onPrev: () => stepPlanet(-1),
    onNext: () => stepPlanet(1),
    threshold: 30,
    diagonal: true,
    isolate: false,
    dragEl: planetActiveArt,
    maxDrag: 24,
  });

  bindSwipe(diffRoller, {
    onPrev: () => stepDiff(-1),
    onNext: () => stepDiff(1),
    threshold: 20,
    diagonal: false,
    isolate: true,
    dragEl: diffRollerVal,
    maxDrag: 12,
  });

  bindSwipe(styleRoller, {
    onPrev: () => stepStyle(-1),
    onNext: () => stepStyle(1),
    threshold: 20,
    diagonal: false,
    isolate: true,
    dragEl: styleRollerVal,
    maxDrag: 12,
  });

  // Settings & Tech Modal polish: land on Settings (no How to Play), clean title, and live slider fill tracks
  function syncSettingsSliderFills() {
    if (!guideBody) return;
    guideBody.querySelectorAll('.settings-slider').forEach((slider) => {
      const min = Number(slider.min || 0);
      const max = Number(slider.max || 100);
      const val = Number(slider.value || 0);
      const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
      slider.style.setProperty('--pct', `${pct}%`);
    });
  }

  function syncGuideModalPolish() {
    if (!guideModal || guideModal.classList.contains('hidden')) return;
    const titleSpan = guideModalTitle?.querySelector('span:last-child');
    if (titleSpan && /HOW TO PLAY/i.test(titleSpan.textContent || '')) {
      titleSpan.textContent = 'SETTINGS & TECH';
    }
    syncSettingsSliderFills();
  }

  guideBody?.addEventListener('input', (e) => {
    if (e.target?.classList?.contains('settings-slider')) {
      syncSettingsSliderFills();
    }
  });

  if (guideModal) {
    const guideObserver = new MutationObserver(() => syncGuideModalPolish());
    guideObserver.observe(guideModal, { attributes: true, attributeFilter: ['class'] });
  }
  if (guideBody) {
    const guideBodyObserver = new MutationObserver(() => syncSettingsSliderFills());
    guideBodyObserver.observe(guideBody, { childList: true });
  }

  observer = new MutationObserver(() => syncVisuals());
  observer.observe(lobbyEl, { attributes: true, attributeFilter: ['class'] });
  if (mpRoomBox) {
    observer.observe(mpRoomBox, { attributes: true, attributeFilter: ['class'] });
  }
  [
    playerCards,
    aiPills,
    arenaCards,
    aiDiffPills,
    aiStylePills,
    tutList,
    btnModeAi,
    btnModeMp,
    btnModeTutorial,
    btnModeTest,
  ].forEach((node) => {
    if (node) {
      observer.observe(node, { attributes: true, subtree: true, attributeFilter: ['class'] });
    }
  });

  if (mpRoomCodeEl) {
    observer.observe(mpRoomCodeEl, { childList: true, characterData: true, subtree: true });
  }

  syncVisuals();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOrbitLobby);
  } else {
    initOrbitLobby();
  }
}
