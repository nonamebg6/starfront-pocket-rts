const S = '#14111f';

export const ICONS = Object.freeze({
  // Resources & HUD
  minerals: `<polygon points="12,2 20,8 17,21 7,21 4,8" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="12,2 20,8 12,13 4,8" fill="#bae6fd" stroke="${S}" stroke-width="1.5" stroke-linejoin="round"/><line x1="12" y1="13" x2="12" y2="21" stroke="${S}" stroke-width="1.5"/>`,
  gas: `<path d="M9 3h6v4l4 8a3 3 0 0 1-2.7 4.3H7.7A3 3 0 0 1 5 15l4-8V3z" fill="#a3e635" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="2" width="8" height="3" rx="1" fill="#e2e8f0" stroke="${S}" stroke-width="1.8"/><circle cx="10.5" cy="14" r="1.4" fill="#ffffff"/><circle cx="14" cy="16" r="1" fill="#ffffff"/>`,
  supply: `<path d="M3 11L12 3l9 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9z" fill="#fde047" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M9 21v-6h6v6" fill="#0ea5e9" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/>`,
  energy: `<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  clock: `<circle cx="12" cy="12" r="9" fill="#fef08a" stroke="${S}" stroke-width="2"/><polyline points="12,7 12,12 16,14" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  sound_on: `<polygon points="4,9 9,9 15,4 15,20 9,15 4,15" fill="#bae6fd" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M18 8.5a5 5 0 0 1 0 7" fill="none" stroke="${S}" stroke-width="2" stroke-linecap="round"/><path d="M20.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,
  sound_off: `<polygon points="4,9 9,9 14,4 14,20 9,15 4,15" fill="#cbd5e1" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><line x1="17" y1="9" x2="22" y2="15" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/><line x1="22" y1="9" x2="17" y2="15" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/>`,
  pause: `<rect x="5" y="4" width="5" height="16" rx="1.5" fill="#facc15" stroke="${S}" stroke-width="2"/><rect x="14" y="4" width="5" height="16" rx="1.5" fill="#facc15" stroke="${S}" stroke-width="2"/>`,
  play: `<polygon points="6,4 20,12 6,20" fill="#84cc16" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  close: `<line x1="6" y1="6" x2="18" y2="18" stroke="${S}" stroke-width="2.8" stroke-linecap="round"/><line x1="18" y1="6" x2="6" y2="18" stroke="${S}" stroke-width="2.8" stroke-linecap="round"/>`,
  check: `<polyline points="4,12 10,18 20,6" fill="none" stroke="${S}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  skip: `<polygon points="4,5 13,12 4,19" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="16" y="5" width="3.5" height="14" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="1.8"/>`,
  pin: `<circle cx="12" cy="9" r="5" fill="#38bdf8" stroke="${S}" stroke-width="2"/><polygon points="9,13 15,13 12,22" fill="#fb7185" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/>`,
  rally: `<line x1="6" y1="3" x2="6" y2="21" stroke="${S}" stroke-width="2.4" stroke-linecap="round"/><polygon points="6,4 20,8 6,13" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  salvage: `<polyline points="7,6 12,3 17,6" fill="none" stroke="#84cc16" stroke-width="2.4" stroke-linecap="round"/><path d="M5 10l-2 5 5 3M19 10l2 5-5 3M9 19h6" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  rematch: `<path d="M4 12a8 8 0 0 1 13.7-5.7L20 8.5M20 4v4.5h-4.5" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 12a8 8 0 0 1-13.7 5.7L4 15.5M4 20v-4.5h4.5" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  trophy: `<path d="M7 4h10v6a5 5 0 0 1-10 0V4z" fill="#facc15" stroke="${S}" stroke-width="2"/><path d="M7 6H4a2 2 0 0 0 0 4h3M17 6h3a2 2 0 0 1 0 4h-3" fill="none" stroke="${S}" stroke-width="2"/><rect x="10.5" y="15" width="3" height="3" fill="#eab308" stroke="${S}" stroke-width="1.8"/><rect x="7" y="18" width="10" height="3" rx="1" fill="#eab308" stroke="${S}" stroke-width="2"/>`,
  defeat: `<polygon points="12,2 15,8 22,9 17,14 18,21 12,18 6,21 7,14 2,9 9,8" fill="#fb7185" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="#fef08a" stroke="${S}" stroke-width="1.6"/>`,
  skull: `<circle cx="12" cy="10" r="6.5" fill="#e2e8f0" stroke="${S}" stroke-width="2"/><rect x="8.5" y="15.5" width="7" height="4" rx="1" fill="#e2e8f0" stroke="${S}" stroke-width="2"/><circle cx="9.8" cy="10" r="1.4" fill="${S}"/><circle cx="14.2" cy="10" r="1.4" fill="${S}"/>`,
  guide: `<path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2V5z" fill="#bae6fd" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2V5z" fill="#fef08a" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  quit: `<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5" fill="#ffffff" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="14,7.5 19.5,12 14,16.5" fill="none" stroke="${S}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><line x1="9" y1="12" x2="19" y2="12" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,
  surrender: `<line x1="6" y1="3" x2="6" y2="21" stroke="${S}" stroke-width="2.4" stroke-linecap="round"/><path d="M6 4h12l-2.5 4.2L18 12.5H6z" fill="#ffffff" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  hourglass: `<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9h10c0-5-5-6-5-9s5-4 5-9H7z" fill="#fde047" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  cancel: `<circle cx="12" cy="12" r="9" fill="#fb7185" stroke="${S}" stroke-width="2"/><line x1="8" y1="8" x2="16" y2="16" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/><line x1="16" y1="8" x2="8" y2="16" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/>`,
  settings: `<circle cx="12" cy="12" r="3.2" fill="#fef08a" stroke="${S}" stroke-width="2"/><path d="M19.4 13.5a7.7 7.7 0 0 0 .1-3l2-1.4-2-3.4-2.3.8a7.4 7.4 0 0 0-2.5-1.5L14.2 2.5h-4.4l-.5 2.5a7.4 7.4 0 0 0-2.5 1.5l-2.3-.8-2 3.4 2 1.4a7.7 7.7 0 0 0 0 3l-2 1.4 2 3.4 2.3-.8a7.4 7.4 0 0 0 2.5 1.5l.5 2.5h4.4l.5-2.5a7.4 7.4 0 0 0 2.5-1.5l2.3.8 2-3.4-2-1.4z" fill="none" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  chevron_left: `<polyline points="15,5 8,12 15,19" fill="none" stroke="${S}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  chevron_right: `<polyline points="9,5 16,12 9,19" fill="none" stroke="${S}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  shuffle: `<polyline points="16,3 21,3 21,8" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="4" y1="20" x2="21" y2="3" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><polyline points="21,16 21,21 16,21" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><line x1="15" y1="15" x2="21" y2="21" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><line x1="4" y1="4" x2="9" y2="9" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/>`,

  // Modes, Tabs & Filters
  mode_ai: `<rect x="5" y="7" width="14" height="12" rx="3" fill="#38bdf8" stroke="${S}" stroke-width="2"/><line x1="12" y1="3" x2="12" y2="7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="3" r="1.5" fill="#facc15" stroke="${S}" stroke-width="1.4"/><circle cx="9.5" cy="12" r="1.6" fill="#ffffff"/><circle cx="14.5" cy="12" r="1.6" fill="#ffffff"/><line x1="9" y1="15.5" x2="15" y2="15.5" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`,
  mode_mp: `<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  mode_tutorial: `<polygon points="12,4 2,9 12,14 22,9" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M6 11.5v5c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5v-5" fill="#bae6fd" stroke="${S}" stroke-width="2"/><line x1="20" y1="10" x2="20" y2="17" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,
  mode_test: `<path d="M9 3h6v4l4 8a3 3 0 0 1-2.7 4.3H7.7A3 3 0 0 1 5 15l4-8V3z" fill="#a3e635" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="8" y="2" width="8" height="3" rx="1" fill="#e2e8f0" stroke="${S}" stroke-width="1.8"/>`,
  tab_base: `<rect x="4" y="9" width="16" height="12" rx="2" fill="#cbd5e1" stroke="${S}" stroke-width="2"/><polygon points="2,10 12,3 22,10" fill="#fb923c" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9" y="14" width="6" height="7" fill="#38bdf8" stroke="${S}" stroke-width="1.8"/>`,
  tab_army: `<path d="M4 20l11-11M13 6l5-2-2 5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><line x1="5" y1="15" x2="9" y2="19" stroke="#facc15" stroke-width="2.6" stroke-linecap="round"/><path d="M20 20L9 9M11 6L6 4l2 5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  cat_base: `<path d="M3 11L12 3l9 8v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9z" fill="#7dd3fc" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9" y="14" width="6" height="7" fill="#fde047" stroke="${S}" stroke-width="1.8"/>`,
  cat_military: `<path d="M4 20l11-11M13 6l5-2-2 5" fill="none" stroke="${S}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 20L9 9M11 6L6 4l2 5" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  cat_science: `<circle cx="12" cy="12" r="3" fill="#a855f7" stroke="${S}" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(35 12 12)" fill="none" stroke="${S}" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-35 12 12)" fill="none" stroke="${S}" stroke-width="1.8"/>`,
  cat_defense: `<path d="M12 3l7 3v5.5c0 4.8-3 8.4-7 9.8-4-1.4-7-5-7-9.8V6l7-3z" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M12 6.5v11M8.5 11.5h7" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,

  // Factions
  vanguard: `<polygon points="12,2 17,9 17,17 12,21 7,17 7,9" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="7,12 3,17 7,17" fill="#fb7185" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/><polygon points="17,12 21,17 17,17" fill="#fb7185" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.2" fill="#fef08a" stroke="${S}" stroke-width="1.5"/>`,
  swarm: `<path d="M12 4c5 0 8 4 8 9 0 4-3 7-8 7s-8-3-8-7c0-5 3-9 8-9z" fill="#a855f7" stroke="${S}" stroke-width="2"/><path d="M5 8L3 4M19 8l2-4" stroke="#84cc16" stroke-width="2.2" stroke-linecap="round"/><circle cx="9.2" cy="11.5" r="1.8" fill="#a3e635" stroke="${S}" stroke-width="1.2"/><circle cx="14.8" cy="11.5" r="1.8" fill="#a3e635" stroke="${S}" stroke-width="1.2"/><path d="M9 16l3-1.5 3 1.5" fill="none" stroke="#fef08a" stroke-width="1.8" stroke-linecap="round"/>`,
  lotus: `<path d="M12 3c3 4 4 8 0 13-4-5-3-9 0-13z" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M12 16C7 15 4 12 3 8c4 1 7 3 9 8z" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M12 16c5-1 8-4 9-8-4 1-7 3-9 8z" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="17.5" r="2.2" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,

  // Vanguard Buildings
  cc: `<rect x="4" y="8" width="16" height="12" rx="2" fill="#cbd5e1" stroke="${S}" stroke-width="2"/><rect x="8" y="4" width="8" height="5" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="2"/><rect x="9" y="13" width="6" height="7" fill="#0284c7" stroke="${S}" stroke-width="1.8"/>`,
  depot: `<rect x="4" y="7" width="16" height="13" rx="2" fill="#facc15" stroke="${S}" stroke-width="2"/><line x1="4" y1="13" x2="20" y2="13" stroke="${S}" stroke-width="2"/><line x1="12" y1="7" x2="12" y2="20" stroke="${S}" stroke-width="1.8"/>`,
  refinery: `<rect x="5" y="10" width="14" height="10" rx="2" fill="#94a3b8" stroke="${S}" stroke-width="2"/><rect x="7" y="4" width="4" height="7" fill="#a3e635" stroke="${S}" stroke-width="1.8"/><rect x="13" y="6" width="4" height="5" fill="#38bdf8" stroke="${S}" stroke-width="1.8"/>`,
  barracks: `<rect x="3" y="9" width="18" height="11" rx="2" fill="#64748b" stroke="${S}" stroke-width="2"/><polygon points="2,10 12,4 22,10" fill="#ef4444" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9" y="13" width="6" height="7" fill="#facc15" stroke="${S}" stroke-width="1.8"/>`,
  techlab: `<rect x="4" y="11" width="16" height="9" rx="2" fill="#bae6fd" stroke="${S}" stroke-width="2"/><path d="M7 11a5 5 0 0 1 10 0" fill="#8b5cf6" stroke="${S}" stroke-width="2"/><circle cx="12" cy="8" r="1.8" fill="#fef08a"/>`,
  factory: `<rect x="3" y="10" width="18" height="10" rx="1.5" fill="#94a3b8" stroke="${S}" stroke-width="2"/><polygon points="3,10 8,5 8,10 13,5 13,10 21,10" fill="#fb923c" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="15" y="3" width="4" height="7" fill="#64748b" stroke="${S}" stroke-width="1.8"/>`,
  starport: `<polygon points="12,3 20,10 18,20 6,20 4,10" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="12,6 15,14 9,14" fill="#fef08a" stroke="${S}" stroke-width="1.6" stroke-linejoin="round"/>`,
  turret: `<rect x="6" y="15" width="12" height="5" rx="1.5" fill="#64748b" stroke="${S}" stroke-width="2"/><circle cx="12" cy="11" r="5" fill="#fb923c" stroke="${S}" stroke-width="2"/><line x1="12" y1="9" x2="21" y2="6" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,

  // Swarm Buildings
  hatchery: `<path d="M3 16c0-6 4-11 9-11s9 5 9 11c0 3-3 5-9 5s-9-2-9-5z" fill="#a855f7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="14" r="4" fill="#a3e635" stroke="${S}" stroke-width="1.8"/>`,
  biopod: `<ellipse cx="12" cy="13" rx="8" ry="7" fill="#c084fc" stroke="${S}" stroke-width="2"/><ellipse cx="12" cy="11" rx="4" ry="3.2" fill="#bef264" stroke="${S}" stroke-width="1.6"/>`,
  extractor: `<path d="M5 17c0-6 3-11 7-11s7 5 7 11H5z" fill="#7e22ce" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#84cc16" stroke="${S}" stroke-width="1.8"/>`,
  pool: `<ellipse cx="12" cy="14" rx="9" ry="6" fill="#7e22ce" stroke="${S}" stroke-width="2"/><ellipse cx="12" cy="14" rx="5.5" ry="3.2" fill="#84cc16" stroke="${S}" stroke-width="1.6"/>`,
  evo: `<path d="M5 18c0-7 3-13 7-13s7 6 7 13H5z" fill="#9333ea" stroke="${S}" stroke-width="2"/><circle cx="9" cy="13" r="1.8" fill="#facc15"/><circle cx="15" cy="13" r="1.8" fill="#facc15"/><circle cx="12" cy="9" r="1.6" fill="#a3e635"/>`,
  warren: `<path d="M4 19c1-7 4-12 8-12s7 5 8 12H4z" fill="#6b21a8" stroke="${S}" stroke-width="2"/><path d="M8 19v-5a4 4 0 0 1 8 0v5" fill="#14111f"/><circle cx="12" cy="9" r="2" fill="#facc15"/>`,
  hydraden: `<path d="M4 19L8 6l4 5 4-6 4 14H4z" fill="#9333ea" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="15" r="2.2" fill="#a3e635"/>`,
  spire: `<polygon points="12,2 17,19 7,19" fill="#a855f7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><path d="M7 14l-3 5M17 14l3 5" stroke="#84cc16" stroke-width="2.2" stroke-linecap="round"/>`,
  spore: `<path d="M9 20l1-7h4l1 7H9z" fill="#c084fc" stroke="${S}" stroke-width="2"/><path d="M4 13c0-5 3.6-8 8-8s8 3 8 8H4z" fill="#84cc16" stroke="${S}" stroke-width="2"/><circle cx="9" cy="9.5" r="1.3" fill="#fef08a"/><circle cx="15" cy="10" r="1.3" fill="#fef08a"/>`,

  // Lotus Covenant Buildings
  monastery: `<rect x="4" y="12" width="16" height="8" rx="1.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="2,13 12,5 22,13" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="16" r="2.5" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
  shrine: `<polygon points="12,3 19,12 12,21 5,12" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.2" fill="#f5cba7" stroke="${S}" stroke-width="1.6"/>`,
  chiwell: `<ellipse cx="12" cy="15" rx="8" ry="5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="9" r="4" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="9" r="1.4" fill="#ffffff"/>`,
  sanctum: `<rect x="4" y="10" width="16" height="10" rx="2" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="3,11 12,4 21,11" fill="#f472b6" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9.5" y="13" width="5" height="7" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
  meditation: `<circle cx="12" cy="14" r="6.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="12,3 15.5,10 8.5,10" fill="#ff2e93" stroke="${S}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="14" r="2" fill="#ff2e93"/>`,
  astralhall: `<polygon points="12,3 20,9 18,20 6,20 4,9" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="4" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/>`,
  pagoda: `<polygon points="4,18 20,18 17,13 7,13" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="6,13 18,13 15,8 9,8" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="9,8 15,8 12,3" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  obelisk: `<polygon points="12,2 16,18 8,18" fill="#f5cba7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="9" r="2.6" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/><rect x="6" y="18" width="12" height="3" rx="1" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/>`,

  // Vanguard Units
  scv: `<rect x="6" y="7" width="12" height="10" rx="3" fill="#facc15" stroke="${S}" stroke-width="2"/><path d="M6 12H3v4M18 12h3v4" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><rect x="8.5" y="9" width="7" height="4" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="1.5"/>`,
  marine: `<circle cx="12" cy="11" r="7" fill="#38bdf8" stroke="${S}" stroke-width="2"/><rect x="8" y="8.5" width="8" height="4" rx="1.5" fill="#fef08a" stroke="${S}" stroke-width="1.6"/><line x1="16" y1="14" x2="21" y2="12" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,
  medic: `<circle cx="12" cy="12" r="8" fill="#ffffff" stroke="${S}" stroke-width="2"/><path d="M12 7v10M7 12h10" stroke="#ef4444" stroke-width="3" stroke-linecap="round"/>`,
  tank: `<rect x="4" y="10" width="16" height="9" rx="2.5" fill="#64748b" stroke="${S}" stroke-width="2"/><rect x="8" y="6" width="8" height="6" rx="1.5" fill="#38bdf8" stroke="${S}" stroke-width="2"/><line x1="16" y1="8.5" x2="22" y2="7" stroke="${S}" stroke-width="2.6" stroke-linecap="round"/>`,
  wraith: `<polygon points="12,3 21,17 12,14 3,17" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><polygon points="12,7 14,12 10,12" fill="#fef08a" stroke="${S}" stroke-width="1.4"/>`,
  battlecruiser: `<polygon points="12,2 19,8 17,20 7,20 5,8" fill="#94a3b8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><rect x="9.5" y="7" width="5" height="9" rx="1" fill="#38bdf8" stroke="${S}" stroke-width="1.6"/>`,

  // Swarm Units
  drone: `<ellipse cx="12" cy="12" rx="7" ry="6" fill="#a855f7" stroke="${S}" stroke-width="2"/><circle cx="10" cy="11" r="1.4" fill="#a3e635"/><circle cx="14" cy="11" r="1.4" fill="#a3e635"/><path d="M7 16l-2 3M17 16l2 3" stroke="${S}" stroke-width="2" stroke-linecap="round"/>`,
  bugling: `<ellipse cx="12" cy="13" rx="6.5" ry="5" fill="#a3e635" stroke="${S}" stroke-width="2"/><path d="M7 9L4 5M17 9l3-4" stroke="#7e22ce" stroke-width="2.2" stroke-linecap="round"/><circle cx="10" cy="12" r="1.3" fill="${S}"/><circle cx="14" cy="12" r="1.3" fill="${S}"/>`,
  roach: `<ellipse cx="12" cy="13" rx="7.5" ry="6" fill="#7e22ce" stroke="${S}" stroke-width="2"/><path d="M6 11h12" stroke="#a3e635" stroke-width="2"/><circle cx="9.5" cy="9.5" r="1.3" fill="#facc15"/><circle cx="14.5" cy="9.5" r="1.3" fill="#facc15"/>`,
  hydralisk: `<path d="M8 20c0-6 1-11 4-15 3 4 4 9 4 15H8z" fill="#a855f7" stroke="${S}" stroke-width="2"/><path d="M6 10l3 2M18 10l-3 2" stroke="#a3e635" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="9" r="1.5" fill="#fef08a"/>`,
  mutalisk: `<path d="M2 10c4-4 7-3 10 2 3-5 6-6 10-2-3 4-6 5-10 4-4 1-7 0-10-4z" fill="#a855f7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="14" r="3" fill="#84cc16" stroke="${S}" stroke-width="1.8"/>`,
  ultralisk: `<rect x="6" y="7" width="12" height="12" rx="4" fill="#7e22ce" stroke="${S}" stroke-width="2"/><path d="M6 12L2 6l4 2M18 12l4-6-4 2" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="10" cy="11" r="1.3" fill="#ef4444"/><circle cx="14" cy="11" r="1.3" fill="#ef4444"/>`,

  // Lotus Covenant Units
  initiate: `<circle cx="12" cy="10" r="5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M6 20c0-4 2.5-6 6-6s6 2 6 6H6z" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="9.5" r="1.3" fill="#ff2e93"/>`,
  acolyte: `<circle cx="12" cy="8.5" r="4.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M5 19c1-4 3.5-6 7-6s6 2 7 6H5z" fill="#ff2e93" stroke="${S}" stroke-width="2"/><path d="M4 12l4 2M20 12l-4 2" stroke="#ff2e93" stroke-width="2.4" stroke-linecap="round"/>`,
  channeler: `<circle cx="12" cy="9" r="4.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polygon points="6,20 12,12 18,20" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="19" cy="8" r="2.4" fill="#ff2e93" stroke="${S}" stroke-width="1.6"/>`,
  sage: `<circle cx="12" cy="9" r="5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M4 18c2-4 5-6 8-6s6 2 8 6" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="16" r="3" fill="#f9a8d4" stroke="${S}" stroke-width="1.6"/>`,
  skymonk: `<circle cx="12" cy="9" r="4.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><path d="M3 13c3-2 6-1 9 2 3-3 6-4 9-2-3 4-6 5-9 4-3 1-6 0-9-4z" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  avatar: `<polygon points="12,2 19,10 15,21 9,21 5,10" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="10" r="4" fill="#f5cba7" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="10" r="1.6" fill="#ffffff"/>`,

  // Commander Powers, Unit Abilities & Tech Upgrades
  scanner_sweep: `<circle cx="12" cy="12" r="8" fill="none" stroke="#38bdf8" stroke-width="2.2"/><circle cx="12" cy="12" r="4" fill="none" stroke="${S}" stroke-width="1.8"/><line x1="12" y1="12" x2="18" y2="6" stroke="#facc15" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="12" r="2" fill="${S}"/>`,
  mule_drop: `<rect x="6" y="6" width="12" height="12" rx="3" fill="#fb923c" stroke="${S}" stroke-width="2"/><circle cx="9.5" cy="11" r="1.5" fill="#bae6fd"/><circle cx="14.5" cy="11" r="1.5" fill="#bae6fd"/><line x1="9" y1="14.5" x2="15" y2="14.5" stroke="${S}" stroke-width="1.8" stroke-linecap="round"/>`,
  watcher_spore: `<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z" fill="#e9d5ff" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#84cc16" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="12" r="1.3" fill="${S}"/>`,
  swarm_frenzy: `<path d="M13 2L6 13h5l-1 9 8-11h-5l0-9z" fill="#c084fc" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  stimpack: `<line x1="6" y1="18" x2="18" y2="6" stroke="${S}" stroke-width="3" stroke-linecap="round"/><rect x="9" y="8" width="7" height="5" transform="rotate(-45 12 12)" fill="#fb7185" stroke="${S}" stroke-width="1.8"/>`,
  siege_toggle: `<circle cx="12" cy="12" r="7" fill="none" stroke="${S}" stroke-width="2"/><line x1="12" y1="2" x2="12" y2="22" stroke="#ef4444" stroke-width="1.8"/><line x1="2" y1="12" x2="22" y2="12" stroke="#ef4444" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2" fill="#facc15" stroke="${S}" stroke-width="1.5"/>`,
  yamato: `<circle cx="13" cy="11" r="6" fill="#fb923c" stroke="${S}" stroke-width="2"/><circle cx="13" cy="11" r="2.6" fill="#fef08a"/><path d="M4 20l5-5M3 15l4-4" stroke="#facc15" stroke-width="2.2" stroke-linecap="round"/>`,
  tunnel_regen: `<ellipse cx="12" cy="17" rx="8" ry="3.5" fill="#7e22ce" stroke="${S}" stroke-width="2"/><path d="M12 5v8M8 9h8" stroke="#22c55e" stroke-width="2.6" stroke-linecap="round"/>`,
  frenzy_roar: `<polygon points="12,3 15,8 21,7 17,12 20,17 14,16 12,21 10,16 4,17 7,12 3,7 9,8" fill="#fb7185" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  gauss_weapons: `<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  combat_shields: `<path d="M12 3l7 3v5.5c0 4.8-3 8.4-7 9.8-4-1.4-7-5-7-9.8V6l7-3z" fill="#38bdf8" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  siege_calibrators: `<circle cx="12" cy="12" r="7" fill="#fef08a" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="#ef4444" stroke="${S}" stroke-width="1.5"/>`,
  razor_claws: `<path d="M5 18C6 10 11 5 19 4c-2 6-5 11-11 14H5z" fill="#facc15" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  acid_spines: `<polygon points="12,2 16,13 12,21 8,13" fill="#a3e635" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  carapace_armor: `<path d="M12 3l7 3v5.5c0 4.8-3 8.4-7 9.8-4-1.4-7-5-7-9.8V6l7-3z" fill="#a855f7" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  third_eye: `<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z" fill="#f5cba7" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="3.5" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="12" r="1.3" fill="#ffffff"/>`,
  chrono_meditation: `<circle cx="12" cy="12" r="8.5" fill="#f5cba7" stroke="${S}" stroke-width="2"/><polyline points="12,6.5 12,12 16.5,14" fill="none" stroke="#ff2e93" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  chi_blink: `<polygon points="13,2 5,13 11,13 10,22 19,10 13,10" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/>`,
  astral_storm: `<circle cx="12" cy="12" r="8" fill="#ff2e93" stroke="${S}" stroke-width="2"/><path d="M8 12a4 4 0 0 1 8 0M12 6v12" stroke="#f5cba7" stroke-width="2" stroke-linecap="round"/>`,
  focused_chi: `<circle cx="12" cy="12" r="6" fill="#ff2e93" stroke="${S}" stroke-width="2"/><circle cx="12" cy="12" r="2.4" fill="#f5cba7"/>`,
  harmonic_barrier: `<path d="M12 3l7 3v5.5c0 4.8-3 8.4-7 9.8-4-1.4-7-5-7-9.8V6l7-3z" fill="#ff2e93" stroke="${S}" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="11.5" r="2.4" fill="#f5cba7"/>`,
  astral_resonance: `<circle cx="12" cy="12" r="3" fill="#ff2e93" stroke="${S}" stroke-width="1.8"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="#f5cba7" stroke-width="2" stroke-dasharray="3 2"/>`,
});

export function renderIcon(key, className = '') {
  const body = typeof key === 'string' && Object.hasOwn(ICONS, key) ? ICONS[key] : ICONS.tab_army;
  const safeClass = String(className || '').replace(/[^a-zA-Z0-9 _-]/g, '').trim();
  const cls = safeClass ? `ui-ico ${safeClass}` : 'ui-ico';
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

export function renderCostHtml(mineralCost, gasCost = 0) {
  const safeMin = Math.round(Number(mineralCost) || 0);
  const safeGas = Math.round(Number(gasCost) || 0);
  const m = `<span class="cost-item">${renderIcon('minerals', 'ico-sm')}<span>${safeMin}</span></span>`;
  const g = safeGas > 0
    ? `<span class="cost-item">${renderIcon('gas', 'ico-sm')}<span>${safeGas}</span></span>`
    : '';
  return `<span class="cost-row">${m}${g}</span>`;
}

export function hydrateStaticIcons(root = document) {
  if (!root?.querySelectorAll) return;
  root.querySelectorAll('[data-ico]').forEach((el) => {
    const key = el.dataset.ico;
    const extraCls = el.dataset.icoClass || '';
    if (key) {
      el.innerHTML = renderIcon(key, extraCls);
    }
  });
}
