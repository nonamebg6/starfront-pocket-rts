(function (global) {
  'use strict';

  const S = '#14111f';

  const ICONS = Object.freeze({
    minerals: `<polygon points="12,2 20,8 17,21 7,21 4,8" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="12,2 20,8 12,13 4,8" fill="#bae6fd" stroke="${S}" stroke-width="1.5" stroke-linejoin="round"/><line x1="12" y1="13" x2="12" y2="21" stroke="${S}" stroke-width="1.5"/>`,
    gas: `<path d="M9 3h6v4l4 8a3 3 0 0 1-2.7 4.3H7.7A3 3 0 0 1 5 15l4-8V3z" fill="#a3e635" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="2" width="8" height="3" rx="1" fill="#e2e8f0" stroke="${S}" stroke-width="1.8"/><circle cx="10.5" cy="14" r="1.4" fill="#ffffff"/><circle cx="14" cy="16" r="1" fill="#ffffff"/>`,
    energy: `<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    clock: `<circle cx="12" cy="12" r="9" fill="#fef08a" stroke="${S}" stroke-width="2"/><polyline points="12,7 12,12 16,14" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
    sound_on: `<polygon points="4,9 9,9 15,4 15,20 9,15 4,15" fill="#bae6fd" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M18 8.5a5 5 0 0 1 0 7" fill="none" stroke="${S}" stroke-width="2" stroke-linecap="round"/><path d="M20.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,
    sound_off: `<polygon points="4,9 9,9 14,4 14,20 9,15 4,15" fill="#cbd5e1" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><line x1="17" y1="9" x2="22" y2="15" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/><line x1="22" y1="9" x2="17" y2="15" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/>`,
    play: `<polygon points="6,4 20,12 6,20" fill="#84cc16" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    close: `<line x1="6" y1="6" x2="18" y2="18" stroke="${S}" stroke-width="2.8" stroke-linecap="round"/><line x1="18" y1="6" x2="6" y2="18" stroke="${S}" stroke-width="2.8" stroke-linecap="round"/>`,
    check: `<polyline points="4,12 10,18 20,6" fill="none" stroke="${S}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    pin: `<circle cx="12" cy="9" r="5" fill="#38bdf8" stroke="${S}" stroke-width="2"/><polygon points="9,13 15,13 12,22" fill="#fb7185" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/>`,
    trophy: `<path d="M7 4h10v6a5 5 0 0 1-10 0V4z" fill="#facc15" stroke="${S}" stroke-width="2"/><path d="M7 6H4a2 2 0 0 0 0 4h3M17 6h3a2 2 0 0 1 0 4h-3" fill="none" stroke="${S}" stroke-width="2"/><rect x="10.5" y="15" width="3" height="3" fill="#eab308" stroke="${S}" stroke-width="1.8"/><rect x="7" y="18" width="10" height="3" rx="1" fill="#eab308" stroke="${S}" stroke-width="2"/>`,
    guide: `<path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2V5z" fill="#bae6fd" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2V5z" fill="#fef08a" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    hourglass: `<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9h10c0-5-5-6-5-9s5-4 5-9H7z" fill="#fde047" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    settings: `<circle cx="12" cy="12" r="3.2" fill="#fef08a" stroke="${S}" stroke-width="2"/><path d="M19.4 13.5a7.7 7.7 0 0 0 .1-3l2-1.4-2-3.4-2.3.8a7.4 7.4 0 0 0-2.5-1.5L14.2 2.5h-4.4l-.5 2.5a7.4 7.4 0 0 0-2.5 1.5l-2.3-.8-2 3.4 2 1.4a7.7 7.7 0 0 0 0 3l-2 1.4 2 3.4 2.3-.8a7.4 7.4 0 0 0 2.5 1.5l.5 2.5h4.4l.5-2.5a7.4 7.4 0 0 0 2.5-1.5l2.3.8 2-3.4-2-1.4z" fill="none" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    chevron_left: `<polyline points="15,5 8,12 15,19" fill="none" stroke="${S}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    chevron_right: `<polyline points="9,5 16,12 9,19" fill="none" stroke="${S}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    shuffle: `<polyline points="16,3 21,3 21,8" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="4" y1="20" x2="21" y2="3" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><polyline points="21,16 21,21 16,21" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="15" y1="15" x2="21" y2="21" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><line x1="4" y1="4" x2="9" y2="9" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/>`,
    mode_ai: `<rect x="5" y="7" width="14" height="12" rx="3" fill="#38bdf8" stroke="${S}" stroke-width="2"/><line x1="12" y1="3" x2="12" y2="7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="3" r="1.5" fill="#facc15" stroke="${S}" stroke-width="1.4"/><circle cx="9.5" cy="12" r="1.6" fill="#ffffff"/><circle cx="14.5" cy="12" r="1.6" fill="#ffffff"/><line x1="9" y1="15.5" x2="15" y2="15.5" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`,
    mode_mp: `<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    mode_tutorial: `<polygon points="12,4 2,9 12,14 22,9" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M6 11.5v5c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5v-5" fill="#bae6fd" stroke="${S}" stroke-width="2"/><line x1="20" y1="10" x2="20" y2="17" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,
    mode_test: `<path d="M9 3h6v4l4 8a3 3 0 0 1-2.7 4.3H7.7A3 3 0 0 1 5 15l4-8V3z" fill="#a3e635" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="2" width="8" height="3" rx="1" fill="#e2e8f0" stroke="${S}" stroke-width="1.8"/>`,
    tab_army: `<path d="M4 20l11-11M13 6l5-2-2 5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><line x1="5" y1="15" x2="9" y2="19" stroke="#facc15" stroke-width="2.6" stroke-linecap="round"/><path d="M20 20L9 9M11 6L6 4l2 5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    cat_base: `<path d="M3 11L12 3l9 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9z" fill="#7dd3fc" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9" y="14" width="6" height="7" fill="#fde047" stroke="${S}" stroke-width="1.8"/>`,
    cat_science: `<circle cx="12" cy="12" r="3" fill="#a855f7" stroke="${S}" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(35 12 12)" fill="none" stroke="${S}" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-35 12 12)" fill="none" stroke="${S}" stroke-width="1.8"/>`,
    vanguard: `<polygon points="12,2 17,9 17,17 12,21 7,17 7,9" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="7,12 3,17 7,17" fill="#fb7185" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/><polygon points="17,12 21,17 17,17" fill="#fb7185" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.2" fill="#fef08a" stroke="${S}" stroke-width="1.5"/>`,
    swarm: `<path d="M12 4c5 0 8 4 8 9 0 4-3 7-8 7s-8-3-8-7c0-5 3-9 8-9z" fill="#a855f7" stroke="${S}" stroke-width="2"/><path d="M5 8L3 4M19 8l2-4" stroke="#84cc16" stroke-width="2.2" stroke-linecap="round"/><circle cx="9.2" cy="11.5" r="1.8" fill="#a3e635" stroke="${S}" stroke-width="1.2"/><circle cx="14.8" cy="11.5" r="1.8" fill="#a3e635" stroke="${S}" stroke-width="1.2"/><path d="M9 16l3-1.5 3 1.5" fill="none" stroke="#fef08a" stroke-width="1.8" stroke-linecap="round"/>`,
    lotus: `<path d="M12 3c3 4 4 8 0 13-4-5-3-9 0-13z" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M12 16C7 15 4 12 3 8c4 1 7 3 9 8z" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M12 16c5-1 8-4 9-8-4 1-7 3-9 8z" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="17.5" r="2.2" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
    // Tech Tree icons
    cc: `<rect x="4" y="8" width="16" height="12" rx="2" fill="#cbd5e1" stroke="${S}" stroke-width="2"/><rect x="8" y="4" width="8" height="5" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="2"/><rect x="9" y="13" width="6" height="7" fill="#0284c7" stroke="${S}" stroke-width="1.8"/>`,
    depot: `<rect x="4" y="7" width="16" height="13" rx="2" fill="#facc15" stroke="${S}" stroke-width="2"/><line x1="4" y1="13" x2="20" y2="13" stroke="${S}" stroke-width="2"/><line x1="12" y1="7" x2="12" y2="20" stroke="${S}" stroke-width="1.8"/>`,
    refinery: `<rect x="5" y="10" width="14" height="10" rx="2" fill="#94a3b8" stroke="${S}" stroke-width="2"/><rect x="7" y="4" width="4" height="7" fill="#a3e635" stroke="${S}" stroke-width="1.8"/><rect x="13" y="6" width="4" height="5" fill="#38bdf8" stroke="${S}" stroke-width="1.8"/>`,
    barracks: `<rect x="3" y="9" width="18" height="11" rx="2" fill="#64748b" stroke="${S}" stroke-width="2"/><polygon points="2,10 12,4 22,10" fill="#ef4444" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9" y="13" width="6" height="7" fill="#facc15" stroke="${S}" stroke-width="1.8"/>`,
    techlab: `<rect x="4" y="11" width="16" height="9" rx="2" fill="#bae6fd" stroke="${S}" stroke-width="2"/><path d="M7 11a5 5 0 0 1 10 0" fill="#8b5cf6" stroke="${S}" stroke-width="2"/><circle cx="12" cy="8" r="1.8" fill="#fef08a"/>`,
    factory: `<rect x="3" y="10" width="18" height="10" rx="1.5" fill="#94a3b8" stroke="${S}" stroke-width="2"/><polygon points="3,10 8,5 8,10 13,5 13,10 21,10" fill="#fb923c" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="15" y="3" width="4" height="7" fill="#64748b" stroke="${S}" stroke-width="1.8"/>`,
    starport: `<polygon points="12,3 20,10 18,20 6,20 4,10" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="12,6 15,14 9,14" fill="#fef08a" stroke="${S}" stroke-width="1.6" stroke-linejoin="round"/>`,
    turret: `<rect x="6" y="15" width="12" height="5" rx="1.5" fill="#64748b" stroke="${S}" stroke-width="2"/><circle cx="12" cy="11" r="5" fill="#fb923c" stroke="${S}" stroke-width="2"/><line x1="12" y1="9" x2="21" y2="6" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,
    scv: `<rect x="6" y="7" width="12" height="10" rx="3" fill="#facc15" stroke="${S}" stroke-width="2"/><path d="M6 12H3v4M18 12h3v4" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><rect x="8.5" y="9" width="7" height="4" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="1.5"/>`,
    marine: `<circle cx="12" cy="11" r="7" fill="#38bdf8" stroke="${S}" stroke-width="2"/><rect x="8" y="8.5" width="8" height="4" rx="1.5" fill="#fef08a" stroke="${S}" stroke-width="1.6"/><line x1="16" y1="14" x2="21" y2="12" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,
    medic: `<circle cx="12" cy="12" r="8" fill="#ffffff" stroke="${S}" stroke-width="2"/><path d="M12 7v10M7 12h10" stroke="#ef4444" stroke-width="3" stroke-linecap="round"/>`,
    tank: `<rect x="4" y="10" width="16" height="9" rx="2.5" fill="#64748b" stroke="${S}" stroke-width="2"/><rect x="8" y="6" width="8" height="6" rx="1.5" fill="#38bdf8" stroke="${S}" stroke-width="2"/><line x1="16" y1="8.5" x2="22" y2="7" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,
    wraith: `<polygon points="12,3 21,17 12,14 3,17" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="12,7 14,12 10,12" fill="#fef08a" stroke="${S}" stroke-width="1.4"/>`,
    battlecruiser: `<polygon points="12,2 19,8 17,20 7,20 5,8" fill="#94a3b8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9.5" y="7" width="5" height="9" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="1.6"/>`,
    hatchery: `<path d="M3 16c0-6 4-11 9-11s9 5 9 11c0 3-3 5-9 5s-9-2-9-5z" fill="#a855f7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="14" r="4" fill="#a3e635" stroke="${S}" stroke-width="1.8"/>`,
    biopod: `<ellipse cx="12" cy="13" rx="8" ry="7" fill="#c084fc" stroke="${S}" stroke-width="2"/><ellipse cx="12" cy="11" rx="4" ry="3.2" fill="#bef264" stroke="${S}" stroke-width="1.6"/>`,
    extractor: `<path d="M5 17c0-6 3-11 7-11s7 5 7 11H5z" fill="#7e22ce" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#84cc16" stroke="${S}" stroke-width="1.8"/>`,
    pool: `<ellipse cx="12" cy="14" rx="9" ry="6" fill="#7e22ce" stroke="${S}" stroke-width="2"/><ellipse cx="12" cy="14" rx="5.5" ry="3.2" fill="#84cc16" stroke="${S}" stroke-width="1.6"/>`,
    evo: `<path d="M5 18c0-7 3-13 7-13s7 6 7 13H5z" fill="#9333ea" stroke="${S}" stroke-width="2"/><circle cx="9" cy="13" r="1.8" fill="#facc15"/><circle cx="15" cy="13" r="1.8" fill="#facc15"/><circle cx="12" cy="9" r="1.6" fill="#a3e635"/>`,
    warren: `<path d="M4 19c1-7 4-12 8-12s7 5 8 12H4z" fill="#6b21a8" stroke="${S}" stroke-width="2"/><path d="M8 19v-5a4 4 0 0 1 8 0v5" fill="#14111f"/><circle cx="12" cy="9" r="2" fill="#facc15"/>`,
    hydraden: `<path d="M4 19L8 6l4 5 4-6 4 14H4z" fill="#9333ea" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="15" r="2.2" fill="#a3e635"/>`,
    spire: `<polygon points="12,2 17,19 7,19" fill="#a855f7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M7 14l-3 5M17 14l3 5" stroke="#84cc16" stroke-width="2.2" stroke-linecap="round"/>`,
    spore: `<path d="M9 20l1-7h4l1 7H9z" fill="#c084fc" stroke="${S}" stroke-width="2"/><path d="M4 13c0-5 3.6-8 8-8s8 3 8 8H4z" fill="#84cc16" stroke="${S}" stroke-width="2"/><circle cx="9" cy="9.5" r="1.3" fill="#fef08a"/><circle cx="15" cy="10" r="1.3" fill="#fef08a"/>`,
    drone: `<ellipse cx="12" cy="12" rx="7" ry="6" fill="#a855f7" stroke="${S}" stroke-width="2"/><circle cx="10" cy="11" r="1.4" fill="#a3e635"/><circle cx="14" cy="11" r="1.4" fill="#a3e635"/><path d="M7 16l-2 3M17 16l2 3" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,
    bugling: `<ellipse cx="12" cy="13" rx="6.5" ry="5" fill="#a3e635" stroke="${S}" stroke-width="2"/><path d="M7 9L4 5M17 9l3-4" stroke="#7e22ce" stroke-width="2.2" stroke-linecap="round"/><circle cx="10" cy="12" r="1.3" fill="${S}"/><circle cx="14" cy="12" r="1.3" fill="${S}"/>`,
    roach: `<ellipse cx="12" cy="13" rx="7.5" ry="6" fill="#7e22ce" stroke="${S}" stroke-width="2"/><path d="M6 11h12" stroke="#a3e635" stroke-width="2"/><circle cx="9.5" cy="9.5" r="1.3" fill="#facc15"/><circle cx="14.5" cy="9.5" r="1.3" fill="#facc15"/>`,
    hydralisk: `<path d="M8 20c0-6 1-11 4-15 3 4 4 9 4 15H8z" fill="#a855f7" stroke="${S}" stroke-width="2"/><path d="M6 10l3 2M18 10l-3 2" stroke="#a3e635" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="9" r="1.5" fill="#fef08a"/>`,
    mutalisk: `<path d="M2 10c4-4 7-3 10 2 3-5 6-6 10-2-3 4-6 5-10 4-4 1-7 0-10-4z" fill="#a855f7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="14" r="3" fill="#84cc16" stroke="${S}" stroke-width="1.8"/>`,
    ultralisk: `<rect x="6" y="7" width="12" height="12" rx="4" fill="#7e22ce" stroke="${S}" stroke-width="2"/><path d="M6 12L2 6l4 2M18 12l4-6-4 2" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="10" cy="11" r="1.3" fill="#ef4444"/><circle cx="14" cy="11" r="1.3" fill="#ef4444"/>`,
    monastery: `<rect x="4" y="12" width="16" height="8" rx="1.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="2,13 12,5 22,13" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="16" r="2.5" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
    shrine: `<polygon points="12,3 19,12 12,21 5,12" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="#f5cba7" stroke="${S}" stroke-width="1.6"/>`,
    chiwell: `<ellipse cx="12" cy="15" rx="8" ry="5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="9" r="4" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="9" r="1.4" fill="#ffffff"/>`,
    sanctum: `<rect x="4" y="10" width="16" height="10" rx="2" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="3,11 12,4 21,11" fill="#f472b6" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9.5" y="13" width="5" height="7" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
    meditation: `<circle cx="12" cy="14" r="6.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="12,3 15.5,10 8.5,10" fill="#ff2e93" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="14" r="2" fill="#ff2e93"/>`,
    astralhall: `<polygon points="12,3 20,9 18,20 6,20 4,9" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="4" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/>`,
    pagoda: `<polygon points="4,18 20,18 17,13 7,13" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="6,13 18,13 15,8 9,8" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="9,8 15,8 12,3" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    obelisk: `<polygon points="12,2 16,18 8,18" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="9" r="2.6" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/><rect x="6" y="18" width="12" height="3" rx="1" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/>`,
    initiate: `<circle cx="12" cy="10" r="5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M6 20c0-4 2.5-6 6-6s6 2 6 6H6z" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="9.5" r="1.3" fill="#ff2e93"/>`,
    acolyte: `<circle cx="12" cy="8.5" r="4.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M5 19c1-4 3.5-6 7-6s6 2 7 6H5z" fill="#ff2e93" stroke="${S}" stroke-width="2"/><path d="M4 12l4 2M20 12l-4 2" stroke="#ff2e93" stroke-width="2.4" stroke-linecap="round"/>`,
    channeler: `<circle cx="12" cy="9" r="4.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="6,20 12,12 18,20" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="19" cy="8" r="2.4" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
    sage: `<circle cx="12" cy="9" r="5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M4 18c2-4 5-6 8-6s6 2 8 6" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="16" r="3" fill="#f9a8d4" stroke="${S}" stroke-width="1.6"/>`,
    skymonk: `<circle cx="12" cy="9" r="4.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M3 13c3-2 6-1 9 2 3-3 6-4 9-2-3 4-6 5-9 4-3 1-6 0-9-4z" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    avatar: `<polygon points="12,2 19,10 15,21 9,21 5,10" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="10" r="4" fill="#f5cba7" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="10" r="1.6" fill="#ffffff"/>`,
    scanner_sweep: `<circle cx="12" cy="12" r="8" fill="none" stroke="#38bdf8" stroke-width="2.2"/><circle cx="12" cy="12" r="4" fill="none" stroke="${S}" stroke-width="1.8"/><line x1="12" y1="12" x2="18" y2="6" stroke="#facc15" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="12" r="2" fill="${S}"/>`,
    mule_drop: `<rect x="6" y="6" width="12" height="12" rx="3" fill="#fb923c" stroke="${S}" stroke-width="2"/><circle cx="9.5" cy="11" r="1.5" fill="#bae6fd"/><circle cx="14.5" cy="11" r="1.5" fill="#bae6fd"/><line x1="9" y1="14.5" x2="15" y2="14.5" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`,
    watcher_spore: `<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z" fill="#e9d5ff" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#84cc16" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="12" r="1.3" fill="${S}"/>`,
    swarm_frenzy: `<path d="M13 2L6 13h5l-1 9 8-11h-5l0-9z" fill="#c084fc" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
    third_eye: `<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z" fill="#f5cba7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="12" r="1.3" fill="#ffffff"/>`,
    chrono_meditation: `<circle cx="12" cy="12" r="8.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polyline points="12,6.5 12,12 16.5,14" fill="none" stroke="#ff2e93" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  });

  function renderIcon(key, className) {
    const body = Object.prototype.hasOwnProperty.call(ICONS, key) ? ICONS[key] : ICONS.tab_army;
    const cls = className ? `ui-ico ${className}` : 'ui-ico';
    return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  }

  function hydrateIcons(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-ico]').forEach((el) => {
      const key = el.getAttribute('data-ico');
      const cls = el.getAttribute('data-ico-class') || '';
      if (key) el.innerHTML = renderIcon(key, cls);
    });
  }

  // Signature Starfront Space-Helmet Brand Crest (matching assets/icon.svg)
  function renderBrandCrest() {
    return `
      <svg viewBox="0 0 120 120" class="brand-crest-svg" aria-hidden="true">
        <defs>
          <clipPath id="crestBgClip"><rect x="6" y="6" width="108" height="108" rx="26"/></clipPath>
          <clipPath id="crestVisorClip"><path d="M 38 56 C 38 45 48 40 60 40 C 72 40 82 45 82 56 C 82 69 75 76 60 76 C 45 76 38 69 38 56 Z"/></clipPath>
        </defs>
        <rect x="6" y="6" width="108" height="108" rx="26" fill="#2563eb"/>
        <path d="M 6 6 H 114 V 54 Q 60 43 6 58 Z" fill="#38bdf8" clip-path="url(#crestBgClip)"/>
        <rect x="6" y="6" width="108" height="108" rx="26" fill="none" stroke="${S}" stroke-width="6"/>
        <polygon points="60,12 67,27 84,22 80,38 96,42 86,55 99,66 82,72 86,88 70,85 60,100 50,85 34,88 38,72 21,66 34,55 24,42 40,38 36,22 53,27"
                 fill="#facc15" stroke="${S}" stroke-width="4" stroke-linejoin="round"/>
        <path d="M 32 64 C 32 42 44 30 60 30 C 76 30 88 42 88 64 L 83 84 C 83 89 77 92 60 92 C 43 92 37 89 37 84 Z"
              fill="#f8fafc" stroke="${S}" stroke-width="5" stroke-linejoin="round"/>
        <rect x="25" y="56" width="10" height="22" rx="5" fill="#22d3ee" stroke="${S}" stroke-width="4"/>
        <rect x="85" y="56" width="10" height="22" rx="5" fill="#22d3ee" stroke="${S}" stroke-width="4"/>
        <path d="M 54 32 L 60 18 L 66 32 Z" fill="#ef4444" stroke="${S}" stroke-width="4" stroke-linejoin="round"/>
        <path d="M 38 56 C 38 45 48 40 60 40 C 72 40 82 45 82 56 C 82 69 75 76 60 76 C 45 76 38 69 38 56 Z" fill="#facc15"/>
        <path d="M 38 61 Q 60 69 82 58 L 82 78 H 38 Z" fill="#f97316" clip-path="url(#crestVisorClip)"/>
        <path d="M 38 56 C 38 45 48 40 60 40 C 72 40 82 45 82 56 C 82 69 75 76 60 76 C 45 76 38 69 38 56 Z" fill="none" stroke="${S}" stroke-width="4.2"/>
        <path d="M 45 51 C 47 45 54 43 60 44 C 54 47 50 51 48 57 Z" fill="#ffffff" opacity="0.9"/>
        <rect x="49" y="80" width="22" height="7" rx="3.5" fill="#84cc16" stroke="${S}" stroke-width="3"/>
      </svg>
    `;
  }

  // ==================== HERO FACTION PORTRAITS (GENERATED CEL-SHADED ART) ====================
  const HERO_DIORAMAS = Object.freeze({
    vanguard: `
      <div class="hero-card hero-card-vanguard diorama-breathe">
        <img class="hero-card-img" src="./assets/hero-vanguard.jpg" alt="Terran Vanguard Commander" draggable="false" />
        <span class="hero-card-sheen" aria-hidden="true"></span>
      </div>
    `,
    swarm: `
      <div class="hero-card hero-card-swarm diorama-breathe">
        <img class="hero-card-img" src="./assets/hero-swarm.jpg" alt="Kryll Swarm Brood Champion" draggable="false" />
        <span class="hero-card-sheen" aria-hidden="true"></span>
      </div>
    `,
    lotus: `
      <div class="hero-card hero-card-lotus diorama-levitate">
        <img class="hero-card-img" src="./assets/hero-lotus.jpg" alt="Lotus Covenant Astral Monk" draggable="false" />
        <span class="hero-card-sheen" aria-hidden="true"></span>
      </div>
    `,

    random: `
      <svg viewBox="0 0 280 240" class="diorama-svg diorama-random" aria-hidden="true">
        <!-- Orbiting Tri-Faction Track -->
        <g class="diorama-orbit-slow" transform-origin="140 116">
          <circle cx="140" cy="116" r="78" fill="none" stroke="#facc15" stroke-width="3.5" stroke-dasharray="14 10" opacity="0.72"/>
          <!-- Orbiting Vanguard Token -->
          <g transform="translate(116, 16)">
            <circle cx="24" cy="24" r="22" fill="#38bdf8" stroke="${S}" stroke-width="4"/>
            <polygon points="24,10 31,20 31,32 24,37 17,32 17,20" fill="#fef08a" stroke="${S}" stroke-width="2.5" stroke-linejoin="round"/>
          </g>
          <!-- Orbiting Swarm Token -->
          <g transform="translate(38, 142)">
            <circle cx="24" cy="24" r="22" fill="#a855f7" stroke="${S}" stroke-width="4"/>
            <circle cx="18" cy="22" r="4" fill="#a3e635" stroke="${S}" stroke-width="2"/>
            <circle cx="30" cy="22" r="4" fill="#a3e635" stroke="${S}" stroke-width="2"/>
            <path d="M 17 31 Q 24 27 31 31" fill="none" stroke="#fef08a" stroke-width="2.8" stroke-linecap="round"/>
          </g>
          <!-- Orbiting Lotus Token -->
          <g transform="translate(194, 142)">
            <circle cx="24" cy="24" r="22" fill="#ff2e93" stroke="${S}" stroke-width="4"/>
            <path d="M 24 10 C 29 17 30 24 24 33 C 18 24 19 17 24 10 Z" fill="#f5cba7" stroke="${S}" stroke-width="2.5" stroke-linejoin="round"/>
          </g>
        </g>

        <!-- Giant Comic Starburst -->
        <polygon points="140,34 156,66 192,58 182,92 214,108 186,132 204,164 168,162 158,196 140,170 122,196 112,162 76,164 94,132 66,108 98,92 88,58 124,66"
                 fill="#fb923c" stroke="${S}" stroke-width="4.5" stroke-linejoin="round"/>

        <!-- Center Golden Mystery Core -->
        <g class="diorama-breathe">
          <rect x="96" y="72" width="88" height="88" rx="24" fill="#facc15" stroke="${S}" stroke-width="5.5"/>
          <path d="M 104 82 H 176 Q 140 94 104 82 Z" fill="#fef9c3" opacity="0.8"/>
          <path d="M 124 104 C 124 92 132 86 142 86 C 153 86 160 93 160 103 C 160 112 153 116 146 121 C 143 123 142 125 142 130"
                fill="none" stroke="${S}" stroke-width="10" stroke-linecap="round"/>
          <circle cx="142" cy="144" r="6.5" fill="${S}"/>
        </g>
      </svg>
    `,
  });

  // ==================== ILLUSTRATED CARTOON MINI-MAPS ====================
  const MAP_THUMBS = Object.freeze({
    twin_bridges: `
      <svg viewBox="0 0 120 76" class="map-thumb-svg" aria-hidden="true">
        <rect x="0" y="0" width="120" height="76" fill="#4ade80"/>
        <!-- Grass Cel Stripes -->
        <rect x="0" y="0" width="120" height="22" fill="#22c55e" opacity="0.55"/>
        <rect x="0" y="54" width="120" height="22" fill="#22c55e" opacity="0.55"/>
        <!-- Sky-River Chasm -->
        <rect x="0" y="30" width="120" height="16" fill="#0284c7" stroke="${S}" stroke-width="2.5"/>
        <path d="M 6 38 H 24 M 44 36 H 60 M 82 40 H 104" stroke="#7dd3fc" stroke-width="2.5" stroke-linecap="round"/>
        <!-- Twin Yellow Choke Bridges -->
        <rect x="16" y="27" width="22" height="22" rx="3" fill="#facc15" stroke="${S}" stroke-width="2.5"/>
        <rect x="82" y="27" width="22" height="22" rx="3" fill="#facc15" stroke="${S}" stroke-width="2.5"/>
        <!-- Central Watchtower Ford -->
        <circle cx="60" cy="38" r="8" fill="#fef08a" stroke="${S}" stroke-width="2.5"/>
        <circle cx="60" cy="38" r="3" fill="#38bdf8"/>
        <!-- Flank Gold Crystals -->
        <polygon points="8,49 12,53 8,57 4,53" fill="#facc15" stroke="${S}" stroke-width="1.5"/>
        <polygon points="112,20 116,24 112,28 108,24" fill="#facc15" stroke="${S}" stroke-width="1.5"/>
        <!-- Top & Bottom HQs -->
        <rect x="52" y="6" width="16" height="11" rx="3" fill="#fb7185" stroke="${S}" stroke-width="2.2"/>
        <rect x="52" y="59" width="16" height="11" rx="3" fill="#38bdf8" stroke="${S}" stroke-width="2.2"/>
      </svg>
    `,
    volcano_basin: `
      <svg viewBox="0 0 120 76" class="map-thumb-svg" aria-hidden="true">
        <rect x="0" y="0" width="120" height="76" fill="#fb923c"/>
        <rect x="0" y="0" width="120" height="20" fill="#ea580c" opacity="0.45"/>
        <rect x="0" y="56" width="120" height="20" fill="#ea580c" opacity="0.45"/>
        <!-- Bubbling Magma Trench -->
        <rect x="0" y="30" width="120" height="16" fill="#dc2626" stroke="${S}" stroke-width="2.5"/>
        <circle cx="40" cy="38" r="3.5" fill="#facc15"/>
        <circle cx="78" cy="36" r="3" fill="#fef08a"/>
        <!-- Outer Magma Flank Bridges -->
        <rect x="6" y="27" width="20" height="22" rx="3" fill="#eab308" stroke="${S}" stroke-width="2.5"/>
        <rect x="94" y="27" width="20" height="22" rx="3" fill="#eab308" stroke="${S}" stroke-width="2.5"/>
        <!-- Chunky Basalt Pillars -->
        <rect x="33" y="16" width="12" height="9" rx="2" fill="#475569" stroke="${S}" stroke-width="2"/>
        <rect x="75" y="16" width="12" height="9" rx="2" fill="#475569" stroke="${S}" stroke-width="2"/>
        <rect x="33" y="51" width="12" height="9" rx="2" fill="#475569" stroke="${S}" stroke-width="2"/>
        <rect x="75" y="51" width="12" height="9" rx="2" fill="#475569" stroke="${S}" stroke-width="2"/>
        <!-- Watchtower -->
        <circle cx="60" cy="38" r="8" fill="#fef08a" stroke="${S}" stroke-width="2.5"/>
        <circle cx="60" cy="38" r="3" fill="#ef4444"/>
        <!-- HQs -->
        <rect x="52" y="5" width="16" height="11" rx="3" fill="#fb7185" stroke="${S}" stroke-width="2.2"/>
        <rect x="52" y="60" width="16" height="11" rx="3" fill="#38bdf8" stroke="${S}" stroke-width="2.2"/>
      </svg>
    `,
    astro_deck: `
      <svg viewBox="0 0 120 76" class="map-thumb-svg" aria-hidden="true">
        <rect x="0" y="0" width="120" height="76" fill="#3b82f6"/>
        <!-- Deck Grid Lines -->
        <path d="M 30 0 V 76 M 90 0 V 76" stroke="#1e3a8a" stroke-width="1.5" opacity="0.45"/>
        <!-- Deep Space Void Chasm -->
        <rect x="0" y="30" width="120" height="16" fill="#1e1038" stroke="${S}" stroke-width="2.5"/>
        <circle cx="44" cy="36" r="1.6" fill="#fef08a"/>
        <circle cx="78" cy="40" r="1.8" fill="#c084fc"/>
        <circle cx="110" cy="37" r="1.4" fill="#ffffff"/>
        <!-- Neon Sky-Bridges -->
        <rect x="12" y="27" width="24" height="22" rx="3" fill="#22d3ee" stroke="${S}" stroke-width="2.5"/>
        <line x1="16" y1="38" x2="32" y2="38" stroke="#facc15" stroke-width="2.5" stroke-linecap="round"/>
        <rect x="84" y="27" width="24" height="22" rx="3" fill="#22d3ee" stroke="${S}" stroke-width="2.5"/>
        <line x1="88" y1="38" x2="104" y2="38" stroke="#facc15" stroke-width="2.5" stroke-linecap="round"/>
        <!-- Purple Crystal Obstacles -->
        <polygon points="44,20 50,14 56,20 50,26" fill="#a855f7" stroke="${S}" stroke-width="2"/>
        <polygon points="64,56 70,50 76,56 70,62" fill="#a855f7" stroke="${S}" stroke-width="2"/>
        <!-- Central Orbital Spire -->
        <circle cx="60" cy="38" r="8" fill="#e9d5ff" stroke="${S}" stroke-width="2.5"/>
        <circle cx="60" cy="38" r="3" fill="#22d3ee"/>
        <!-- HQs -->
        <rect x="52" y="5" width="16" height="11" rx="3" fill="#fb7185" stroke="${S}" stroke-width="2.2"/>
        <rect x="52" y="60" width="16" height="11" rx="3" fill="#38bdf8" stroke="${S}" stroke-width="2.2"/>
      </svg>
    `,
    random: `
      <svg viewBox="0 0 120 76" class="map-thumb-svg" aria-hidden="true">
        <polygon points="0,0 44,0 32,76 0,76" fill="#4ade80"/>
        <polygon points="44,0 84,0 72,76 32,76" fill="#fb923c"/>
        <polygon points="84,0 120,0 120,76 72,76" fill="#6366f1"/>
        <line x1="44" y1="0" x2="32" y2="76" stroke="${S}" stroke-width="2.5"/>
        <line x1="84" y1="0" x2="72" y2="76" stroke="${S}" stroke-width="2.5"/>
        <!-- Center Shuffle Medallion -->
        <circle cx="60" cy="38" r="17" fill="#facc15" stroke="${S}" stroke-width="3"/>
        <g transform="translate(48, 26)">
          ${ICONS.shuffle}
        </g>
      </svg>
    `,
  });

  global.StarfrontArt = Object.freeze({
    ICONS,
    renderIcon,
    hydrateIcons,
    renderBrandCrest,
    HERO_DIORAMAS,
    MAP_THUMBS,
  });
})(window);
