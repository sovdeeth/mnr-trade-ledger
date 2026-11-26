// Trade Ledger mod for Marque & Reprisal. build.mjs puts this file at the start of the game's
// bundle (src/bootstrap.js), so names like gameState or quoteTransactionAtStock are the game's own
// top-level variables and functions; build.mjs checks they all exist. The game's `let` variables
// are not set up yet when this loads, so game state is only touched once a voyage runs (netTick).
(() => {
  "use strict";
  const MOD = "TradeLedger";
  const VERSION = "1.5.0";
  const MINUTES_PER_DAY = 1440;
  const today = () => Math.floor(nowMinute() / MINUTES_PER_DAY);

  const log = (...a) => console.log(`[${MOD}]`, ...a);
  const warn = (...a) => console.warn(`[${MOD}]`, ...a);

  // ===== Game access helpers =====
  function gameReady() {
    try {
      return !!(gameState && gameState.memory && worldEconomy && worldEconomy.portStates && Array.isArray(portCities) && portCities.length);
    } catch { return false; }
  }
  const nowMinute = () => Math.floor(weatherClockMinutes || 0);
  const portName = p => { try { return cityLabelText2(p); } catch { return p.city || p.cityId; } };
  const portState = p => worldEconomy.portStates.get(p.portId ?? p.cityId) ?? (() => { try { return requiredPortState(worldEconomy, p); } catch { return null; } })();

  function allPorts() {
    let list;
    try { list = playerAccessiblePortCities(); } catch { list = portCities.filter(p => !p.isPirateHideout); }
    return list.filter(p => { try { return !citySiteIsRuined(p) && portState(p); } catch { return false; } });
  }

  // the goods worth trading, worked out once (again only if the game replaces its list)
  let tradeGoodsList = null, tradeGoodsOf = null;
  const tradeGoods = () => {
    if (tradeGoodsOf !== TRADE_GOODS) { tradeGoodsOf = TRADE_GOODS; tradeGoodsList = TRADE_GOODS.filter(g => g.sellable !== false && g.id !== FRESH_WATER_GOOD_ID && g.id !== HARDTACK_GOOD_ID); }
    return tradeGoodsList;
  };
  // each good's position in TRADE_GOODS, which is how snapshots store stocks
  const goodIndex = new Map();
  const gIdx = g => { let i = goodIndex.get(g.id); if (i === undefined) { i = TRADE_GOODS.indexOf(g); goodIndex.set(g.id, i); } return i; };

  let portIndex = null, portIndexOf = null;
  const portById = id => {
    if (portIndexOf !== portCities) { portIndexOf = portCities; portIndex = new Map(portCities.map(p => [p.cityId, p])); }
    return portIndex.get(id) ?? null;
  };
  const nameOf = id => { const p = portById(id); return p ? portName(p) : id; };

  // sailing distance in km by the game's own routes (null if there is no route), cached
  const distCache = new Map();
  function sailKm(a, b) {
    if (a.cityId === b.cityId) return 0;
    const key = a.cityId < b.cityId ? a.cityId + "|" + b.cityId : b.cityId + "|" + a.cityId;
    let d = distCache.get(key);
    if (d === undefined) {
      try { d = sailingDistanceBetweenPorts(a, b); } catch { d = null; }
      if (d !== null && !Number.isFinite(d)) d = null;
      distCache.set(key, d);
    }
    return d;
  }
  // great-circle distance padded for coasts: quick, for ranking many pairs and for how far news carries
  const roughKm = (a, b) => { try { return greatCircleDistanceKm(a, b) * 1.3; } catch { return 0; } };

  function dockedPort() {
    try {
      if (dialogueState && dialogueState.kind === "port" && dialogueState.cityId) return portById(dialogueState.cityId);
    } catch {}
    return null;
  }

  // the port we are docked in, or else the nearest one (with its distance in km)
  function nearestPort(ports) {
    const docked = dockedPort();
    if (docked) return { port: docked, docked: true };
    try {
      const pos = ship && ship.position;
      if (pos && pos.length >= 3) {
        const n = Math.hypot(pos[0], pos[1], pos[2]) || 1;
        let best = null, bestDot = -2;
        for (const p of ports) {
          if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
          const v = latLonToDirection4(p.lat, p.lon);
          const dot = (v[0] * pos[0] + v[1] * pos[1] + v[2] * pos[2]) / n;
          if (dot > bestDot) { bestDot = dot; best = p; }
        }
        if (best) return { port: best, docked: false, km: Math.acos(Math.max(-1, Math.min(1, bestDot))) * 6371 };
      }
    } catch {}
    return null;
  }
  const playerPlace = () => { try { return nearestPort(allPorts())?.port ?? null; } catch { return null; } };

  // Coarse sea regions from coordinates (the game has no region field on ports).
  function regionOf(p) {
    const lat = p.lat, lon = p.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "Unknown";
    if (lon >= -6 && lon <= 42 && lat >= 30 && lat <= 47) return lon > 27 && lat > 40.5 ? "Black Sea" : "Mediterranean";
    if (lon >= -30 && lon <= 45 && lat > 47) return lon > 10 && lat > 53 ? "Baltic & Scandinavia" : "Northern Europe";
    if (lon >= -30 && lon < -6 && lat >= 30) return "Atlantic Europe";
    if (lon >= -6 && lon <= 2 && lat > 35 && lat <= 47) return "Atlantic Europe";
    if (lon >= -30 && lon <= 20 && lat < 30 && lat > -40) return "West Africa";
    if (lon > 20 && lon <= 75 && lat < 30 && lat > -40) return lat > 12 && lon > 32 ? "Arabia & Persia" : "East Africa";
    if (lon > 42 && lon <= 75 && lat >= 30) return "Arabia & Persia";
    if (lon > 75 && lon <= 100 && lat > -15) return "India & Bay of Bengal";
    if (lon > 95 && lon <= 155 && lat <= 20) return "Southeast Asia";
    if (lon > 100 && lat > 20) return lon > 128 ? "Japan & Korea" : "China";
    if (lon < -30 && lon > -100 && lat >= 8 && lat <= 32) return "Caribbean & Gulf";
    if (lon < -30 && lat > 32) return "North America";
    if (lon < -30 && lat < 8) return "South America";
    if (lon < -100 || lon > 155) return "Pacific";
    return "Other";
  }

  // ===== Market snapshots =====
  // A report keeps each good's stock and the port's specie; prices are rebuilt from them with the game's own curve.
  function takeSnapshot(p) {
    const st = portState(p);
    if (!st) return null;
    const stocks = new Float32Array(TRADE_GOODS.length);
    TRADE_GOODS.forEach((g, i) => { const s = st.goods.get(g.id); stocks[i] = s ? s.stock : 0; });
    let mult = 1;
    try { mult = speciePriceMultiplier(st); } catch {}
    return { t: nowMinute(), mult, specie: st.specie, stocks, yard: yardListings(p) };
  }

  // ===== How far news of a market carries =====
  // Sailors talk about everything in a market close by, but far away they only
  // mention what would make the listener money: in Paris, a captain back from
  // Calcutta talks of the ginger there, which Paris pays well for, and not of
  // the price of fish. So when a report is told at a port, each good in it is
  // kept only if a typical load carried between the two ports (either way)
  // would earn enough to be worth the distance. Distances are great-circle,
  // padded for coasts, as news also travels overland.
  const REACH_NEAR_KM = 2500;      // everything about a market is talked of this far
  const REACH_KM_PER_DB = 10;      // and each doubloon a load would earn carries a good's news further
  const YARD_REACH_KM = 3000, MASTERWORK_REACH_KM = 6000;
  const TALK_PURSE = 3000;         // what a typical merchant would spend on one good
  const TALK_HOLD = 60;            // and how much of it his hold takes
  const TALK_SHARE = 0.6;          // prices move against a buyer as he buys
  // the price of one unit of each good bought from (buy) and sold to (sell) a market at these stocks; NaN if not traded
  function unitPrices(st, stockOf, mult) {
    const n = TRADE_GOODS.length, buy = new Float32Array(n).fill(NaN), sell = new Float32Array(n).fill(NaN), stocks = new Float32Array(n);
    for (const g of tradeGoods()) {
      const i = gIdx(g), stock = stockOf(g); stocks[i] = stock;
      try {
        const gs = st.goods.get(g.id);
        if (gs && stock >= 1 && portGoodIsListedForSale(st, g, { ...gs, stock })) { const b = quoteTransactionAtStock(st, g, stock, 1, -1, "buyPrice", mult); if (b > 0) buy[i] = b; }
      } catch {}
      try { const s = quoteTransactionAtStock(st, g, stock, 1, 1, "sellPrice", mult); if (s > 0) sell[i] = s; } catch {}
    }
    return { buy, sell, stocks };
  }
  // prices in a report, as the market stood then (worked out once per report, not saved)
  function reportPrices(root, p) {
    if (root.px !== undefined) return root.px;
    const st = portState(p); if (!st) return root.px = null;
    return root.px = unitPrices(st, g => root.stocks[gIdx(g)], root.mult);
  }
  // prices in the market where the news is being told, as they stand today
  const livePriceCache = new Map();
  function livePrices(p) {
    const day = today(), c = livePriceCache.get(p.cityId);
    if (c && c.day === day) return c.px;
    const st = portState(p); if (!st) return null;
    let mult = 1; try { mult = speciePriceMultiplier(st); } catch {}
    const px = unitPrices(st, g => st.goods.get(g.id)?.stock ?? 0, mult);
    livePriceCache.set(p.cityId, { day, px });
    return px;
  }
  // what a typical load of good g would earn between the report's market (r) and the listener's (l), either way
  function talkProfit(g, r, l) {
    const i = gIdx(g), size = g.unitSize || 1;
    let best = 0;
    const bR = r.buy[i], sR = r.sell[i], bL = l.buy[i], sL = l.sell[i];
    if (bR > 0 && sL > bR) best = Math.max(best, (sL - bR) * Math.min(TALK_HOLD / size, r.stocks[i], TALK_PURSE / bR));
    if (bL > 0 && sR > bL) best = Math.max(best, (sR - bL) * Math.min(TALK_HOLD / size, l.stocks[i], TALK_PURSE / bL));
    return best * TALK_SHARE;
  }
  const rootOf = snap => snap.root || snap;
  const knowsIdx = (snap, i) => !snap.known || snap.known[i] === 1;
  // The report as it would be told at port `at`: only the goods whose news carries that far.
  // Returns the entry itself, a trimmed copy, or null when nothing of it would be mentioned there.
  function trimFor(e, cityId, at) {
    const snap = e.snap, root = rootOf(snap);
    if (!at || cityId === at.cityId) return e;
    const p = portById(cityId); if (!p) return e;
    const km = roughKm(p, at);
    if (km <= REACH_NEAR_KM) return e; // nearby
    const r = reportPrices(root, p), l = livePrices(at);
    if (!r || !l) return e;
    const need = (km - REACH_NEAR_KM) / REACH_KM_PER_DB; // what a load must earn to be worth telling of this far away
    const known = new Uint8Array(TRADE_GOODS.length); let kept = 0, all = true;
    for (const g of tradeGoods()) {
      const i = gIdx(g);
      if (!knowsIdx(snap, i)) continue;
      if (talkProfit(g, r, l) >= need) { known[i] = 1; kept++; } else all = false; // mark goods profitable enough to share
    }
    const yard = snap.yard && snap.yard.length && km <= (snap.yard.some(x => x[2]) ? MASTERWORK_REACH_KM : YARD_REACH_KM) ? snap.yard : null;
    if (!kept && !yard) return null;
    if (all && yard === snap.yard) return e;
    return { t: e.t, snap: trimmedSnap(root, known, yard) };
  }
  // trimmed copies of one report are shared, so the save stays small
  function trimmedSnap(root, known, yard) {
    const key = known.join("") + (yard ? "y" : "");
    root.trims ??= new Map();
    let s = root.trims.get(key);
    if (!s) { s = { t: root.t, mult: root.mult, specie: root.specie, stocks: root.stocks, yard, known, root }; root.trims.set(key, s); }
    return s;
  }
  // ===== Hubs: the great trading cities pass on far more of the news they hear =====
  // From the game's own population scale for each market (0.45 for a village,
  // about 2 for Venice, 4 for Beijing), on a log scale, with a little weight on
  // how full its treasury is. 0 is a quiet harbour, 1 a great hub.
  const HUB_POP_LO = 0.45, HUB_POP_HI = 4;
  const hubCache = new Map();
  function hubOf(p) {
    if (!p) return 0.5;
    const day = today(), c = hubCache.get(p.cityId);
    if (c && c.day === day) return c.hub;
    let hub = 0.5;
    try {
      const st = portState(p);
      if (st && Number.isFinite(st.populationScale)) {
        const size = Math.max(0, Math.min(1, Math.log(st.populationScale / HUB_POP_LO) / Math.log(HUB_POP_HI / HUB_POP_LO)));
        const purse = st.targetSpecie > 0 ? Math.max(0, Math.min(1, (st.specie / st.targetSpecie - 0.65) / 0.85)) : 0.5;
        hub = 0.8 * size + 0.2 * purse;
      }
    } catch {}
    hubCache.set(p.cityId, { day, hub });
    return hub;
  }
  const passShare = p => 0.3 + 0.7 * hubOf(p);     // share of a place's news a departing carrier takes with it
  const askShare = p => 0.7 + 0.6 * hubOf(p);      // and how much more (or less) the captain hears there for asking

  // Towns on the game's land roads, by map tile: ports by their own holder, inland towns as relays ("t:").
  let portByTile = null, portByTileOf = null;
  function townAtTile(tileId) {
    if (portByTileOf !== portCities) { portByTileOf = portCities; portByTile = new Map(); for (const p of portCities) if (!portByTile.has(p.tileId)) portByTile.set(p.tileId, p); }
    const port = portByTile.get(tileId);
    if (port) return portState(port) ? { id: "p:" + port.cityId, place: port } : null;
    let city = null; try { city = landTradeSystem?.cityByTileId?.get(tileId) ?? null; } catch {}
    return city && Number.isFinite(city.lat) && portState(city) ? { id: "t:" + city.cityId, place: city } : null;
  }
  const holderPort = hid => hid.startsWith("p:") ? portById(hid.slice(2)) : null;

  // ===== Shipyards and smiths =====
  // ships for sale at a port's shipyard: [label, price, masterwork, expires minute]
  function yardListings(p) {
    try {
      if (!worldEconomyHasShipyardPort(worldEconomy, p)) return null;
      return shipyardListings(shipyardAtPort(worldEconomy.shipyards, p)).slice(0, 4)
        .map(l => [l.shipLabel || "ship", Math.round(l.price), l.masterwork ? 1 : 0, l.expiresMinute ?? null]);
    } catch { return null; }
  }
  // smiths who are specialists in a kind of equipment, as found by the captain
  const SMITH_KINDS = () => [[EQUIPMENT_STOCK_CANNON, "cannon"], [EQUIPMENT_STOCK_FISHING_NET, "fishing nets"], [EQUIPMENT_STOCK_WHALE_HARPOON, "whale harpoons"]];
  function noteSmith(p) {
    if (!p || Net.smiths.has(p.cityId)) return;
    const kinds = [];
    try { for (const [k, w] of SMITH_KINDS()) if (equipmentSpecialistAtPort(p, k)) kinds.push(w); } catch (e) { warn("smith specialty", e); return; }
    Net.smiths.set(p.cityId, kinds);
    Net.dirty = true;
  }

  // ===== Market views: a port's market as the captain knows it =====
  // With no snapshot, the live market. With one, the market as it stood in that
  // report, priced by the game's own curve at the remembered stocks.
  function makeView(p, snap) {
    const st = portState(p);
    if (!st) return null;
    const live = !snap;
    const stockOf = g => live ? (st.goods.get(g.id)?.stock ?? 0) : snap.stocks[gIdx(g)];
    const mult = live ? undefined : snap.mult;
    const specie = live ? st.specie : snap.specie;
    // running totals of a sale, unit by unit, as the game's repeatedPortPurchaseTotals works them out
    const runs = new Map();
    const saleRun = (g, m, q) => {
      const key = g.id + "|" + m;
      let r = runs.get(key);
      if (!r) { let minted = false; try { minted = portMintsGood(st, g); } catch {} r = { tot: [0], sp: specie, minted, s0: stockOf(g) }; runs.set(key, r); }
      while (r.tot.length <= q) {
        const i = r.tot.length - 1, prev = r.tot[i];
        // once the port's purse is empty it cannot pay for more
        if (!r.minted && r.sp <= 0) { r.tot.push(prev + 1e9); continue; }
        const unit = applyTransactionPriceMultiplier(quoteTransactionAtStock(st, g, r.s0 + i, 1, 1, "sellPrice", speciePriceMultiplierAtSpecie(st, r.sp)), m);
        r.sp = r.minted ? r.sp + Math.max(1, Math.round(unit * MINT_FEE_RATE)) : Math.max(0, r.sp - unit);
        r.tot.push(prev + unit);
      }
      return r;
    };
    // a report that only reached us in part says nothing of the other goods
    const knows = g => live || knowsIdx(snap, gIdx(g));
    return {
      port: p, st, live, t: live ? nowMinute() : snap.t, knows,
      stock(g) { return !knows(g) ? 0 : g.alwaysAvailable ? 999 : Math.max(0, Math.floor(stockOf(g))); },
      listed(g) {
        const s = st.goods.get(g.id);
        if (!s || !knows(g)) return false;
        try { return portGoodIsListedForSale(st, g, live ? s : { ...s, stock: stockOf(g) }); } catch { return false; }
      },
      // what the player pays to buy q units here
      buyCost(g, q, m) { return applyTransactionPriceMultiplier(quoteTransactionAtStock(st, g, stockOf(g), q, -1, "buyPrice", mult ?? speciePriceMultiplier(st)), m); },
      // What the player receives for selling q units here. Like the game's sell screen, each unit is priced
      // at the stock so far, and every coin the port pays out leaves it poorer, which lowers its prices.
      saleValue(g, q, m) {
        if (q <= 0 || !knows(g)) return 0;
        if (!Number.isFinite(specie)) return applyTransactionPriceMultiplier(quoteTransactionAtStock(st, g, stockOf(g), q, 1, "sellPrice", mult ?? speciePriceMultiplier(st)), m);
        return saleRun(g, m, q).tot[q];
      },
    };
  }

  // ===== Rumour network =====
  // Every port, NPC ship, land cart, inland town and the captain is a "holder"
  // of market news, keyed "p:<cityId>", "s:<shipId>", "c:<cartId>", "t:<cityId>" and "me":
  //   holder: Map<cityId, { t: minute observed, snap: snapshot }>
  // A port always knows its own market. When a ship or cart arrives somewhere,
  // carrier and place exchange news (newest report per port wins), and the
  // carrier moves on with the merged news. The captain hears news only by asking.
  const Net = {
    seed: null, holders: new Map(), shipSeen: new Map(), cartSeen: new Map(),
    dirty: false, lastTick: 0, loaded: false, loading: null, lastSave: 0, lastDock: null,
    // the captain's own notebook: where each port's news came from, and a log of gossip heard
    meSrc: new Map(),   // cityId -> { k: "port"|"ship"|"self"|"home", n: place or captain, s: ship type, m: minute heard }
    gossip: [],         // [{ m, k, n, s, at, ports: [cityId...] , fresh: [cityId...] }]
    pins: [],           // pinned reckonings, newest first
    marks: new Map(),   // chart pin id -> what the captain marked it for ("sell iron")
    smiths: new Map(),  // cityId -> specialties of the smith there, once the captain has visited him
  };
  const GOSSIP_LOG_MAX = 80;
  const holder = id => { let h = Net.holders.get(id); if (!h) { h = new Map(); Net.holders.set(id, h); } return h; };
  // news the captain holds, newest first
  const freshestFirst = ids => [...ids].sort((a, b) => holder("me").get(b).t - holder("me").get(a).t);

  // a line in the Gossip heard log; talk in the same place on the same day adds to the same line
  function logGossip(entry, gained, always = false) {
    if (!gained.length && !always) return;
    const fresh = freshestFirst(gained).slice(0, 4);
    const last = Net.gossip[0];
    // keep adding to the same entry while still in the same port / talking to the same ship
    if (last && last.k === entry.k && last.key === entry.key && nowMinute() - last.m < MINUTES_PER_DAY) {
      last.ports = [...new Set([...last.ports, ...gained])]; last.fresh = [...new Set([...fresh, ...last.fresh])].slice(0, 4);
    } else {
      Net.gossip.unshift({ ...entry, m: nowMinute(), ports: gained, fresh });
      if (Net.gossip.length > GOSSIP_LOG_MAX) Net.gossip.length = GOSSIP_LOG_MAX;
    }
    Net.dirty = true;
  }

  function hailedShipInfo(shipId) {
    let s = null, name = null, type = null;
    try { s = npcSeaRoutes?.shipById?.get(shipId) ?? null; } catch {}
    try { name = npcShipCaptains?.get(shipId)?.name ?? s?.captainName ?? null; } catch {}
    try { if (s?.slug) type = shipLabelForProse(s.slug); } catch {}
    return { s, name, type };
  }
  // a port's report on its own market, refreshed at most every 4 hours
  function observeSelf(p) {
    const h = holder("p:" + p.cityId);
    const cur = h.get(p.cityId);
    const now = nowMinute();
    if (cur && Math.floor(cur.t / MINUTES_PER_DAY) === Math.floor(now / MINUTES_PER_DAY) && now - cur.t < 240) return cur;
    const snap = takeSnapshot(p);
    if (!snap) return null;
    const e = { t: now, snap };
    h.set(p.cityId, e);
    Net.dirty = true;
    return e;
  }
  // Newest report of each port wins, as it would be told at port `at`. Returns the cityIds that changed.
  // With share < 1, only that share of the reports is passed on (the port's own market always is).
  function mergeInto(dst, src, at, share = 1) {
    const changed = [];
    for (const [id, e0] of src) {
      const d = dst.get(id); if (d && d.t >= e0.t) continue;
      if (share < 1 && id !== at?.cityId && Math.random() > share) continue;
      const e = trimFor(e0, id, at); if (!e) continue;
      dst.set(id, e); changed.push(id);
    }
    return changed;
  }
  // A ship or cart (carrier) arriving at a port or town (place): it hears what is talked of there, and tells all it carries.
  // A great port is full of talk, so a carrier leaves it with more of the news than it would leave a quiet harbour with.
  function exchange(carrierId, placeId, at) {
    const a = holder(carrierId), b = holder(placeId);
    const heard = mergeInto(a, b, at, passShare(at)).length, told = mergeInto(b, a, at).length;
    if (heard || told) Net.dirty = true;
  }

  // A new voyage: each port knows its region, with older news from further away.
  const SEED_RADIUS_KM = 3500, SEED_KM_PER_DAY = 160; // how far, and how fast, the starting news is taken to have spread
  function seedNetwork(ports) {
    log("seeding rumour network for", ports.length, "ports");
    const now = nowMinute();
    const selfE = new Map();
    for (const p of ports) { const e = observeSelf(p); if (e) selfE.set(p.cityId, e); }
    for (const p of ports) {
      const h = holder("p:" + p.cityId);
      for (const q of ports) {
        if (q === p) continue;
        const km = sailKm(p, q);
        if (km === null || km > SEED_RADIUS_KM) continue;
        const e = selfE.get(q.cityId); if (!e) continue;
        const ageMin = Math.round((km / SEED_KM_PER_DAY) * MINUTES_PER_DAY * (1 + Math.random()));
        const told = trimFor({ t: now - ageMin, snap: e.snap }, q.cityId, p);
        if (told) h.set(q.cityId, told);
      }
    }
    // the captain starts out with some of the talk in their home port, as if they had asked at the inn before sailing
    try {
      const homeId = gameState.playerCharacter?.homePortCityId || gameState.playerCharacter?.originPortCityId;
      const home = homeId && portById(homeId);
      if (home && Net.holders.has("p:" + homeId)) {
        const gained = sampleNews("p:" + homeId, home, "home", 1, { k: "home", n: portName(home) });
        logGossip({ k: "home", key: homeId, n: portName(home) }, gained);
      }
    } catch {}
    Net.dirty = true;
  }

  function netTick() {
    if (!gameReady()) return;
    const seed = String(gameState.voyageSeed ?? "default");
    if (Net.seed !== seed) { switchVoyage(seed); return; }
    if (!Net.loaded) return;
    const now = nowMinute();
    const paused = now === Net.lastTick; // the clock stops in menus and conversations
    // loading an older save of this voyage: forget news from "the future"
    if (now < Net.lastTick - 60) for (const h of Net.holders.values()) for (const [id, e] of h) if (e.t > now) h.delete(id);
    Net.lastTick = now;
    installHooks();
    // NPC ship arrivals
    let ships = [];
    try { ships = npcSeaRoutes?.ships ?? []; } catch {}
    const alive = new Set();
    if (!paused) for (const s of ships) {
      if (!s || s.id === undefined) continue;
      const sid = "s:" + s.id; alive.add(sid);
      const portId = s.currentPort?.cityId; if (!portId) continue;
      const sig = portId + "#" + (s.portVisits ?? 0);
      const prev = Net.shipSeen.get(sid);
      if (prev === sig) continue;
      Net.shipSeen.set(sid, sig);
      if (prev === undefined && Net.holders.has(sid)) continue; // restored from save, mid-voyage
      const p = portById(portId); if (!p || !portState(p)) continue;
      observeSelf(p);
      exchange(sid, "p:" + portId, p);
    }
    // now and then, forget ships that have left the game
    if (!paused && Math.random() < 0.05) for (const id of [...Net.holders.keys()]) if (id.startsWith("s:") && !alive.has(id)) { Net.holders.delete(id); Net.shipSeen.delete(id); }
    // land carts carry news along the roads between towns, as merchants' couriers did.
    // A cart that sets out again has arrived where it now starts from.
    let carts = [];
    try { carts = landTradeSystem?.carts ?? []; } catch {}
    if (!paused) for (const c of carts) {
      if (!c || c.id === undefined) continue;
      const cid = "c:" + c.id, sig = c.originTileId + "#" + Math.round(c.departureMinute);
      const prev = Net.cartSeen.get(cid);
      if (prev === sig) continue;
      Net.cartSeen.set(cid, sig);
      if (prev === undefined && Net.holders.has(cid)) continue; // restored from save, on the road
      const town = townAtTile(c.originTileId); if (!town) continue;
      if (town.id.startsWith("p:")) observeSelf(town.place);
      exchange(cid, town.id, town.place);
    }
    // the player hears the news of the port they are docked in
    const d = dockedPort();
    if (d && portState(d)) {
      const own = observeSelf(d);
      // news of other ports is only gathered by asking at the market or inn (or by the crew, if enabled)
      if (opts.crewNews && dialogueState?.kind === "port") { try { crewAskNews(dialogueState, d); } catch (e) { warn("crew news", e); } }
      if (own) { holder("me").set(d.cityId, own); Net.meSrc.set(d.cityId, { k: "self", n: portName(d), m: now }); }
      if (Net.lastDock !== d.cityId) { Net.lastDock = d.cityId; Net.lastSave = 0; } // persist promptly after a port visit
    } else Net.lastDock = null;
    if (Net.dirty && performance.now() - Net.lastSave > 30000) saveNetwork();
  }

  // Replace the game functions the mod extends. The game's own variables only exist once
  // its code has run, so this waits for the first tick of a running voyage, then runs once.
  let hooked = false;
  function installHooks() {
    if (hooked) return;
    hooked = true;
    for (const [what, install] of [["hail menu", installHailOption], ["port news", installPortNewsOptions], ["captain menu tab", installCaptainTab],
      ["trade marks", installMarkLabels]]) {
      try { install(); } catch (e) { warn(what, e); }
    }
  }

  // --- persistence (IndexedDB, keyed by voyage seed) -------------------------
  const DB_NAME = "mnr-trade-ledger", STORE = "rumours", META = "meta", KEEP_VOYAGES = 6;
  let dbPromise = null;
  function db() {
    return dbPromise ??= new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 2);
      r.onupgradeneeded = () => { for (const s of [STORE, META]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => res(r.result); r.onerror = () => { dbPromise = null; rej(r.error); };
    });
  }
  async function idb(mode, fn, stores = STORE) {
    const d = await db();
    return new Promise((res, rej) => { const tx = d.transaction(stores, mode); const req = fn(Array.isArray(stores) ? stores.map(s => tx.objectStore(s)) : tx.objectStore(stores)); tx.oncomplete = () => res(req?.result); tx.onerror = () => rej(tx.error); });
  }
  // keep only the most recently played voyages (the title-screen backdrop world is a voyage too)
  async function pruneVoyages() {
    const d = await db();
    const metas = await new Promise((res, rej) => { const out = []; const tx = d.transaction(META, "readonly"); const c = tx.objectStore(META).openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } }; tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error); });
    const old = metas.sort((a, b) => b[1] - a[1]).slice(KEEP_VOYAGES);
    if (old.length) await idb("readwrite", ([s, m]) => { for (const [k] of old) { s.delete(k); m.delete(k); } }, [STORE, META]);
  }
  // v2: a report heard far away is saved as the full report it came from plus the goods it mentions.
  function serialize() {
    const snaps = new Map(); const snapList = [];
    const rid = s => { let i = snaps.get(s); if (i === undefined) { i = snapList.length; snaps.set(s, i); snapList.push([s.t, s.mult, s.specie, Array.from(s.stocks, v => Math.round(v * 10) / 10), s.yard ?? null]); } return i; };
    const trims = new Map(); const trimList = [];
    const sid = s => {
      if (!s.root) return rid(s);
      let i = trims.get(s);
      if (i === undefined) { i = trimList.length; trims.set(s, i); const k = []; s.known.forEach((v, j) => { if (v) k.push(j); }); trimList.push([rid(s.root), k, s.yard ? 1 : 0]); }
      return -1 - i;
    };
    const holders = {};
    for (const [hid, h] of Net.holders) { const arr = []; for (const [cid, e] of h) arr.push([cid, e.t, sid(e.snap)]); holders[hid] = arr; }
    return { v: 2, goods: TRADE_GOODS.map(g => g.id), snaps: snapList, trims: trimList, holders, lastTick: Net.lastTick, meSrc: [...Net.meSrc], gossip: Net.gossip, smiths: [...Net.smiths], marks: [...Net.marks], pins: Net.pins };
  }
  function deserialize(data) {
    Net.holders.clear();
    if (!data || (data.v !== 1 && data.v !== 2)) return false;
    const idx = data.goods.map(id => TRADE_GOODS.findIndex(g => g.id === id));
    const snaps = data.snaps.map(([t, mult, specie, st, yard]) => { const stocks = new Float32Array(TRADE_GOODS.length); st.forEach((v, i) => { if (idx[i] >= 0) stocks[idx[i]] = v; }); return { t, mult, specie, stocks, yard: Array.isArray(yard) ? yard : null }; });
    const trims = (Array.isArray(data.trims) ? data.trims : []).map(([ri, k, y]) => {
      const root = snaps[ri], known = new Uint8Array(TRADE_GOODS.length);
      for (const j of k) if (idx[j] >= 0) known[idx[j]] = 1;
      return trimmedSnap(root, known, y ? root.yard : null);
    });
    for (const [hid, arr] of Object.entries(data.holders)) { const h = new Map(); for (const [cid, t, si] of arr) { const snap = si < 0 ? trims[-1 - si] : snaps[si]; if (snap) h.set(cid, { t, snap }); } Net.holders.set(hid, h); }
    const list = a => Array.isArray(a) ? a : [];
    Net.lastTick = data.lastTick || 0;
    Net.meSrc = new Map(list(data.meSrc));
    Net.gossip = list(data.gossip);
    Net.smiths = new Map(list(data.smiths));
    Net.marks = new Map(list(data.marks));
    Net.pins = list(data.pins);
    if (data.v === 1) trimHeldNews(); // saved before news had a reach
    return true;
  }
  // Trim every holder's news to what would have reached it (used once on saves from before news had a reach).
  // Ports and ships keep what is told where they are; the captain keeps what is told where each report was heard.
  function trimHeldNews() {
    let shipAt = new Map();
    try { for (const s of npcSeaRoutes?.ships ?? []) if (s?.currentPort?.cityId) shipAt.set("s:" + s.id, portById(s.currentPort.cityId)); } catch {}
    const byName = new Map(portCities.map(p => [portName(p), p]));
    const here = playerPlace();
    let before = 0, after = 0;
    for (const [hid, h] of Net.holders) {
      const at = hid === "me" ? null : holderPort(hid) ?? shipAt.get(hid) ?? null;
      if (hid !== "me" && !at) continue;
      for (const [cid, e] of [...h]) {
        before++;
        let place = at;
        if (hid === "me") {
          const s = Net.meSrc.get(cid);
          if (s?.k === "self") { after++; continue; }
          place = (s && (s.k === "port" || s.k === "home") && byName.get(s.n)) || here;
        }
        const t = trimFor(e, cid, place);
        if (t) { h.set(cid, t); after++; } else h.delete(cid);
      }
    }
    log(`news trimmed to its reach: kept ${after} of ${before} reports`);
    Net.dirty = true;
  }
  async function saveNetwork() {
    if (!Net.seed || !Net.loaded) return;
    Net.lastSave = performance.now(); Net.dirty = false;
    try { const data = serialize(), seed = Net.seed; await idb("readwrite", ([s, m]) => { s.put(data, seed); m.put(Date.now(), seed); }, [STORE, META]); await pruneVoyages(); }
    catch (e) { warn("could not save rumour network", e); }
  }
  function switchVoyage(seed) {
    if (Net.loading) return;
    if (Net.seed && Net.loaded && Net.dirty) saveNetwork();
    Net.seed = seed; Net.loaded = false; Net.holders.clear(); Net.shipSeen.clear(); Net.cartSeen.clear(); Net.meSrc = new Map(); Net.gossip = []; Net.smiths = new Map(); Net.marks = new Map(); Net.pins = [];
    Net.loading = idb("readonly", s => s.get(seed)).catch(() => null).then(data => {
      if (Net.seed !== seed) return;
      // a build made with --reset-news starts the first saved voyage it loads over, once, as if it had just begun
      let reset = false;
      try {
        const token = window.__TRADE_LEDGER_RESET__;
        if (token && data && localStorage.getItem("trade-ledger-reset") !== token) { localStorage.setItem("trade-ledger-reset", token); reset = true; log("news reset: starting this voyage's news over"); }
      } catch {}
      if (reset || !deserialize(data)) { seedNetwork(allPorts()); if (reset) { Net.dirty = true; Net.lastSave = 0; } }
      Net.loaded = true; Net.loading = null;
      log("rumour network ready:", Net.holders.size, "holders");
    }).catch(e => { warn("rumour network failed", e); Net.loading = null; });
  }
  window.addEventListener("beforeunload", () => { if (Net.dirty) saveNetwork(); });

  // ===== Markets as the captain knows them =====
  // Map<cityId, view>: the live market where we are docked, and the captain's latest report on every other port.
  function knownMarkets(ports) {
    const views = new Map(), me = holder("me"), d = dockedPort();
    for (const p of ports) {
      if (d && d.cityId === p.cityId) { const v = makeView(p, null); if (v) views.set(p.cityId, v); continue; }
      const e = me.get(p.cityId); if (!e) continue;
      const v = makeView(p, e.snap); if (v) { v.t = e.t; v.snap = e.snap; views.set(p.cityId, v); }
    }
    return views;
  }

  // Everything the Reckoning page needs: known markets, where we are, the hold, the purse and trade terms.
  let adviceCache = null; // { key, advice }: see buildContext
  function buildContext(ports) {
    const now = nowMinute();
    const views = knownMarkets(ports);
    const here = nearestPort(allPorts());
    let hold;
    try { hold = Math.max(0, Math.floor(cargoFree(gameState))); } catch { hold = Math.max(0, Math.floor(gameState.cargoCapacity ?? 0)); }
    const holdTotal = Math.max(0, Math.floor(gameState.cargoCapacity ?? hold));
    const purse = Math.max(0, Math.floor(gameState.doubloons ?? 0));
    const goodIds = tradeGoods().map(g => g.id);
    const known = ports.filter(p => views.has(p.cityId));
    // The game's trade terms for every known port are slow to work out (about 50 ms for 300 ports) and change
    // only with standing, wars and laws, so they are kept while the notebook stays open, for the rest of the day.
    const adviceKey = today() + "|" + known.map(p => p.cityId).join(",");
    let advice = adviceCache?.key === adviceKey ? new Map(adviceCache.advice) : null;
    if (!advice) {
      try { advice = playerTradeAdviceByCity(gameState, known, { goodIds, simMinute: now }); adviceCache = { key: adviceKey, advice: new Map(advice) }; }
      catch (e) { warn("trade advice failed", e); advice = new Map(); }
    }
    if (here?.docked && views.has(here.port.cityId)) {
      try { advice.set(here.port.cityId, { allowed: true, termsByGoodId: playerTradeTermsForGoods(gameState, here.port, goodIds, { simMinute: now }) }); } catch {}
    }
    const termsFor = (p, g) => { const a = advice.get(p.cityId); if (!a || !a.allowed) return null; const t = a.termsByGoodId.get(g.id); return t && t.allowed ? t : null; };
    return { now, views, here, hold, holdTotal, purse, known, termsFor };
  }

  // a typical price for each good: the median over the known markets (with at least 3 reports)
  const unitBuy = (v, g) => { try { return v.listed(g) && v.stock(g) >= 1 ? v.buyCost(g, 1, 1) : null; } catch { return null; } };
  const unitSell = (v, g) => { try { return v.saleValue(g, 1, 1); } catch { return null; } };
  function typicalPrices(views) {
    const median = a => { if (a.length < 3) return null; a.sort((x, y) => x - y); return a[a.length >> 1]; };
    const buy = new Map(), sell = new Map();
    for (const g of tradeGoods()) {
      const bs = [], ss = [];
      for (const v of views.values()) { const b = unitBuy(v, g); if (b) bs.push(b); const s = unitSell(v, g); if (s) ss.push(s); }
      buy.set(g.id, median(bs)); sell.set(g.id, median(ss));
    }
    return { buy, sell };
  }
  // what a market sells cheaply and pays well for, against those typical prices, most notable first
  function notableGoods(v, typical) {
    const cheap = [], dear = [];
    for (const g of tradeGoods()) {
      const b = unitBuy(v, g), mb = typical.buy.get(g.id); if (b && mb && b <= mb * 0.75) cheap.push([b / mb, g.label.toLowerCase()]);
      const s = unitSell(v, g), ms = typical.sell.get(g.id); if (s && ms && s >= ms * 1.3) dear.push([ms / s, g.label.toLowerCase()]);
    }
    const names = list => list.sort((a, b) => a[0] - b[0]).map(x => x[1]);
    return { cheap: names(cheap), dear: names(dear) };
  }

  let toastBox = null;
  function toast(text) {
    if (!toastBox) {
      toastBox = document.createElement("div"); toastBox.id = "tl-toasts"; document.body.appendChild(toastBox);
    }
    const el = document.createElement("div"); el.className = "tl-toast"; el.textContent = "★ " + text; el.title = "Open the notebook";
    el.addEventListener("pointerdown", e => { e.stopPropagation(); el.remove(); openView(true); });
    toastBox.appendChild(el);
    setTimeout(() => el.remove(), 12000);
  }

  // ===== UI basics: settings, formatting, styles =====
  const prefsKey = "mnr-trade-ledger-prefs";
  const defaults = { newsYield: "normal", crewNews: false };
  let opts = { ...defaults };
  try { Object.assign(opts, JSON.parse(localStorage.getItem(prefsKey) || "{}")); } catch {}
  const savePrefs = () => { try { localStorage.setItem(prefsKey, JSON.stringify(opts)); } catch {} };

  const esc = s => escapeHtml(s);
  const fmt = (v, d = 0) => v === null || v === undefined ? "—" : Number(v).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

  // styles for notices (the notebook's own are in nbCss)
  function css() {
    return `
@font-face{font-family:"TLGalmuri";src:url("assets/fonts/Galmuri11.woff2") format("woff2");}
#tl-toasts{position:fixed;right:16px;bottom:16px;z-index:2147483600;display:flex;flex-direction:column;gap:8px;max-width:min(460px,90vw)}
.tl-toast{background:#2a2117;color:#ffe7a6;border:2px solid #f3c86b;padding:8px 12px;font:13px/1.35 "TLGalmuri",ui-monospace,monospace;box-shadow:0 6px 20px #000a;cursor:pointer}
`;
  }

  // ===== The Captain's Notebook: the rumour network told in the captain's own words =====
  let nb = null, nbTab = "reckoning", nbPortFilter = { region: "*", search: "" };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  // "the 19th of May, 1522", from the game's own calendar
  function dateWords(m) {
    try { const { day, month, year } = gameCalendarDateAtMinute(m); return `the ${ordinal(day)} of ${MONTHS[month - 1]}, ${year}`; }
    catch { return `day ${Math.floor(m / MINUTES_PER_DAY)}`; }
  }
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const listWords = arr => arr.length <= 1 ? (arr[0] ?? "") : arr.length === 2 ? arr.join(" and ") : arr.slice(0, -1).join(", ") + ", and " + arr.at(-1);
  const pick = (arr, seed) => arr[Math.abs([...String(seed)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % arr.length];
  const money = v => `${fmt(Math.round(v))} doubloons`;

  // how old a report is, in the plain phrasing the game uses
  function ageWords(days) {
    if (days < 1) return "from today";
    if (days < 2) return "a day old";
    if (days < 7) return `${Math.round(days)} days old`;
    if (days < 30) { const w = Math.round(days / 7); return w > 1 ? `${w} weeks old` : "a week old"; }
    const m = Math.round(days / 30.4); return m > 1 ? `${m} months old` : "a month old";
  }
  // the tag on a report: [words, css class]
  const freshness = days => days < 7 ? ["Fresh", "nb-fresh"] : days < 30 ? ["Weeks old", "nb-weeks"] : days < 90 ? ["Old", "nb-old"] : ["Stale", "nb-stale"];

  // where the captain heard about a port's market, as a full sentence
  function sourceWords(cityId) {
    const s = Net.meSrc.get(cityId);
    if (!s) return "";
    if (s.k === "self") return "I saw that market myself.";
    if (s.k === "ship") return `Captain ${s.n} of the ${s.s} told me.`;
    return s.k === "home" ? `Heard in ${s.n} before we sailed.` : `Heard in ${s.n}.`;
  }

  const bearingWord = (a, b) => { try { return compassDirectionBetween(a, b); } catch { return "open sea"; } }; // "northeast"
  // "according to talk in Malacca on 2 MAR 1522"
  function rumourWords(cityId, ageDays) {
    if (!Number.isFinite(ageDays) || ageDays < 0.01) return "as the market here shows today";
    const date = dateWords(nowMinute() - ageDays * MINUTES_PER_DAY);
    const s = Net.meSrc.get(cityId);
    if (!s) return `according to a report from ${date}`;
    if (s.k === "self") return `as I saw myself on ${date}`;
    if (s.k === "ship") return `according to Captain ${s.n} of the ${s.s} on ${date}`;
    return `according to talk in ${s.n} on ${date}`;
  }
  const pronoun = label => /s$/i.test(label) ? "them" : "it";

  // Where to sell what is already in the hold, judged against what it cost.
  function heldCargo() {
    let reserved = {};
    try { reserved = activeQuestCargoReservedQuantities(gameState, { currentMinute: nowMinute() }) || {}; } catch {}
    const out = [];
    for (const g of tradeGoods()) {
      const held = gameState.cargo?.[g.id] || 0;
      if (held < 1) continue;
      let q = held; try { q = removablePlayerCargo(gameState, g.id); } catch {}
      q = Math.floor(q - (reserved[g.id] || 0));
      if (q < 1) continue;
      let cost = null; try { const b = cargoCostBasis(gameState, g.id); if (b.known) cost = b.average; } catch {}
      out.push({ g, q, cost });
    }
    return out;
  }
  // ===== Reckoning helpers: wording and the hold briefs (amounts are loose on purpose: rumours are not ledgers) =====
  const MARGIN = 1.1;          // a sale must beat the cost by a tenth to count as a good price
  const DEPTH_CAP = 150;       // never count more than this many sales at one port
  const MAX_SAIL_KM = 12000;   // markets further than this are left out
  const COAST_KM = 700;        // ports this close to a coast's best buyer are counted with it
  const DIST_SCALE = 1500;     // profit is weighed against distance, as the game's own trade tips do

  // one, a couple (2-3), a few (4-5), a handful (6-10), a dozen (11-16), one to two dozen (17-25), a few dozen
  const countWords = n => n <= 1 ? "one" : n <= 3 ? "a couple" : n <= 5 ? "a few" : n <= 10 ? "a handful" : n <= 16 ? "a dozen" : n <= 25 ? "one to two dozen" : "a few dozen";
  const roundMoney = v => money(v >= 100 ? Math.round(v / 10) * 10 : Math.max(1, Math.round(v)));
  const roundKm = km => km < 500 ? Math.max(50, Math.round(km / 50) * 50) : km < 3000 ? Math.round(km / 100) * 100 : Math.round(km / 500) * 500;
  // "about 1,200 km to the northeast"
  function distWords(from, to) {
    if (!from || from.cityId === to.cityId) return "here";
    const km = sailKm(from, to); if (km === null) return "";
    if (km < 40) return "close by";
    return `about ${fmt(roundKm(km))} km to the ${bearingWord(from, to)}`;
  }
  // "by reports 2 weeks old", "by reports between a week and a month old"
  function ageSpan(ages) {
    const lo = Math.min(...ages), hi = Math.max(...ages);
    const a = ageWords(lo), b = ageWords(hi);
    if (hi < 1) return "by today's reports";
    if (a === b || lo < 1 && hi < 2 || hi >= 7 && hi - lo < 7) return `by reports ${b.startsWith("a ") ? `about ${b}` : b}`;
    const ma = /^(\d+) (\w+) old$/.exec(a), mb = /^(\d+) (\w+) old$/.exec(b);
    if (ma && mb && ma[2] === mb[2]) return `by reports between ${ma[1]} and ${mb[1]} ${mb[2]} old`;
    return `by reports between ${a.replace(/ old$/, "").replace(/^from /, "")} and ${b}`;
  }
  let heldCache = null; // the hold, read once per page
  const heldOf = goodId => { heldCache ??= new Map(heldCargo().map(h => [h.g.id, h.q])); return heldCache.get(goodId) || 0; };

  // one market as a buyer of a good: what it pays for the first unit, under the captain's trade terms there
  function buyerAt(ctx, p, g) {
    const v = ctx.views.get(p.cityId), t = ctx.termsFor(p, g); if (!v || !t) return null;
    let first; try { first = v.saleValue(g, 1, t.saleMultiplier); } catch { return null; }
    if (!(first > 0)) return null;
    return { p, v, m: t.saleMultiplier, first, age: (ctx.now - v.t) / MINUTES_PER_DAY, illicit: !!t.illicit };
  }
  // every known market's offer for one good, worked out once per page
  const buyersOf = (ctx, g) => {
    const m = ctx.buyerTabs ??= new Map();
    if (!m.has(g.id)) m.set(g.id, ctx.known.map(p => buyerAt(ctx, p, g)).filter(Boolean));
    return m.get(g.id);
  };
  // how many sales at a market fetch at least `floor` apiece, sale by sale as the game prices them
  function salesAbove(b, g, floor) {
    if (b.first < floor) return { n: 0, value: 0 };
    if (!b.units) {
      b.units = []; b.tot = [0]; let prev = 0;
      try {
        for (let n = 0; n < DEPTH_CAP; n++) {
          const tot = b.v.saleValue(g, n + 1, b.m), unit = tot - prev;
          if (!(unit > 0) || unit > 1e8) break; // the port's purse is empty
          b.units.push(unit); b.tot.push(tot); prev = tot;
        }
      } catch {}
    }
    let lo = 0, hi = b.units.length; // prices only fall as we sell, so search for the first sale below the floor
    while (lo < hi) { const mid = (lo + hi) >> 1; if (b.units[mid] >= floor) lo = mid + 1; else hi = mid; }
    return { n: lo, value: b.tot[lo] };
  }
  // the markets that would pay a good price over `cost`, weighed by distance from `from`
  function appetite(g, buyers, cost, from) {
    const floor = Math.max(1, cost * MARGIN), list = [];
    for (const b of buyers) {
      const km = from ? sailKm(from, b.p) : 0;
      if (km === null || km > MAX_SAIL_KM) continue;
      const s = salesAbove(b, g, floor); if (s.n < 1) continue;
      const profit = s.value - cost * s.n;
      if (profit <= 0) continue;
      list.push({ ...b, n: s.n, value: s.value, profit, km, score: profit / (1 + km / DIST_SCALE) });
    }
    return list.sort((a, b) => b.score - a.score);
  }
  // Group buyers into stretches of coast: same waters and country, within COAST_KM of the stretch's lead.
  // `list` comes in order of preference, and each stretch is led by its first buyer: { lead, ms: members }.
  const areaKey = p => regionOf(p) + "|" + (p.country ?? "");
  function coastsOf(list, maxPorts = Infinity) {
    const byArea = new Map();
    for (const b of list) { const k = areaKey(b.p); (byArea.get(k) ?? byArea.set(k, []).get(k)).push(b); }
    const out = [];
    for (const group of byArea.values()) {
      const used = new Set();
      for (const lead of group) {
        if (used.has(lead.p.cityId)) continue;
        const ms = group.filter(b => !used.has(b.p.cityId) && roughKm(lead.p, b.p) <= COAST_KM).slice(0, maxPorts);
        ms.forEach(b => used.add(b.p.cityId));
        out.push({ lead, ms });
      }
    }
    return out;
  }
  // the coasts that would take a good we carry, with totals, best first
  function holdCoasts(app) {
    const sum = (ms, k) => ms.reduce((s, b) => s + b[k], 0);
    return coastsOf(app).map(({ lead, ms }) => ({ lead, ms: ms.sort((a, b) => b.n - a.n || b.first - a.first), n: sum(ms, "n"), profit: sum(ms, "profit"), score: sum(ms, "score") }))
      .sort((a, b) => b.score - a.score);
  }
  const theName = n => /^(United|Netherlands|Philippines|Low Countries|Papal|Ottoman|Holy)/.test(n) || /s$/.test(n) && !/Seas?$/.test(n) ? `the ${n}` : n;
  const countryOf = p => theName(p.country || regionOf(p));

  // "Cologne would take a dozen, Bremen a handful, and the rest of that coast a couple more"
  function amountWords(c) {
    const named = c.ms.slice(0, 3), rest = c.ms.slice(3).reduce((s, b) => s + b.n, 0);
    const parts = named.map((b, i) => i === 0 ? `${portName(b.p)} would take ${countWords(b.n)}` : `${portName(b.p)} ${countWords(b.n)}`);
    if (rest > 0) parts.push(`the rest of that coast ${countWords(rest)} more`);
    return listWords(parts);
  }
  // the opening of the main market's paragraph, varied a little so the notebook does not read like a form
  function demandOpening(c, g, isHere) {
    const where = isHere ? "here" : c.ms.length === 1 ? `in ${portName(c.lead.p)}` : `along the coast of ${countryOf(c.lead.p)}`;
    const good = g.label.toLowerCase(), seed = g.id + c.lead.p.cityId;
    if (c.n >= 26) return pick([`Demand is high ${where}`, `There is a hungry market for ${good} ${where}`, `${good[0].toUpperCase() + good.slice(1)} is wanted badly ${where}`], seed);
    if (c.n >= 6) return pick([`Demand is steady ${where}`, `There is fair demand for ${good} ${where}`, `Demand is moderate ${where}`], seed);
    return pick([`There is a little demand ${where}`, `Demand is thin ${where}`], seed);
  }
  // the main market as one paragraph
  function mainMarket(c, g, from) {
    const best = c.lead, isHere = !!from && from.cityId === best.p.cityId;
    const at = isHere ? "" : ` (${distWords(from, best.p)})`;
    const lines = [];
    lines.push(c.ms.length === 1
      ? `${demandOpening(c, g, isHere)}, paying about ${fmt(best.first)}${at}.`
      : `${demandOpening(c, g, isHere)}, with ${portName(best.p)} paying the best at about ${fmt(best.first)}${at}.`);
    lines.push(c.ms.length === 1
      ? `${isHere ? "This market" : portName(best.p)} would take ${countWords(c.n)} before the price sags, ${ageSpan([best.age])}.`
      : `${cap(amountWords(c))} before the price sags, ${ageSpan(c.ms.map(b => b.age))}.`);
    lines.push(recoveryLine(best, g));
    return lines;
  }
  // the next best market as one paragraph
  function secondMarket(cs, from) {
    const main = cs[0], c = cs[1];
    if (!c || c.score < main.score * 0.3) return null;
    const who = c.ms.length === 1 ? portName(c.lead.p) : `${portName(c.lead.p)} and the rest of ${countryOf(c.lead.p) === countryOf(main.lead.p) ? "that coast" : countryOf(c.lead.p)}`;
    return [`As a secondary market, ${who} would also buy ${countWords(c.n)} at about ${fmt(c.lead.first)}${from && from.cityId !== c.lead.p.cityId ? ` (${distWords(from, c.lead.p)})` : ""}.`];
  }
  // how fast the best buyer uses the good up, so demand returns
  function recoveryLine(best, g) {
    try {
      const gs = portState(best.p)?.goods.get(g.id);
      const week = Math.max(0, (gs?.consumptionPerDay || 0) - (gs?.productionPerDay || 0)) * 7;
      if (week < 0.75) return null;
      return `${portName(best.p)} goes through ${week < 1.5 ? "about one" : countWords(Math.round(week))} a week, so the demand comes back.`;
    } catch { return null; }
  }
  // profit from the best k sales across a coast, the dearest buyers first
  function loadProfit(main, cost, k, skip = 0) {
    const floor = cost * MARGIN, units = [];
    for (const b of main.ms) for (const u of b.units || []) { if (u < floor) break; units.push(u); }
    units.sort((a, b) => b - a);
    let p = 0; for (let i = skip; i < Math.min(skip + k, units.length); i++) p += units[i] - cost;
    return p;
  }
  // A brief is a list of paragraphs, each an array of sentences (null sentences are dropped).
  // Buttons are kept as plain specs so a pinned brief can rebuild them.
  const chartBtn = cityId => ({ t: "chart", c: cityId });
  const markBtn = (cityId, goodId, kind) => ({ t: "mark", c: cityId, g: goodId, k: kind });
  const btnHtml = b => b.t === "chart" ? `<button data-nb="chart" data-c="${esc(b.c)}">Show ${esc(nameOf(b.c))} on chart</button>`
    : b.t === "mark" ? `<button data-nb="mark" data-c="${esc(b.c)}" data-g="${esc(b.g)}" data-k="${esc(b.k)}">Mark ${esc(nameOf(b.c))} to ${esc(b.k)}</button>`
    : b.t === "pin" ? `<button data-nb="pin" data-key="${esc(b.key)}">${b.on ? "Unpin" : "Pin this reckoning"}</button>` : "";
  const parasHtml = paras => paras.filter(p => p && p.some(Boolean)).map(p => `<p>${p.filter(Boolean).map(esc).join(" ")}</p>`).join("");
  const tagHtml = tag => tag ? `<span class="nb-tag ${tag[1]}">${esc(tag[0])}</span> ` : "";
  const briefShown = new Map(); // key -> the brief as last written, ready to pin
  function briefCard(g, tagAge, paras, buttons, cls = "", tag = null, profit = null) {
    const [fw, fc] = freshness(tagAge);
    const key = [g.id, cls.trim() || "trade", ...buttons.filter(b => b.t === "mark").map(b => b.k + ":" + b.c)].join("|");
    const clean = paras.filter(p => p && p.some(Boolean)).map(p => p.filter(Boolean));
    briefShown.set(key, { key, goodId: g.id, label: g.label, paras: clean, buttons, tag, ...(profit !== null ? { profit: Math.round(profit) } : {}) });
    const pinned = Net.pins.some(p => p.key === key);
    const btns = [...buttons, { t: "pin", key, on: pinned }];
    return `<article class="nb-entry${cls}${tag ? " " + tag[1] : ""}${pinned ? " nb-pinned" : ""}"><h3>${esc(g.label)} ${tagHtml(tag)}<span class="nb-tag ${fc}">${fw}</span>${pinned ? ` <span class="nb-tag nb-pin">Pinned</span>` : ""}</h3>${parasHtml(clean)}<div class="nb-actions">${btns.map(btnHtml).join("")}</div></article>`;
  }
  // ===== Pinned reckonings: a brief saved as written, kept per voyage =====
  const MAX_PINS = 12;
  function togglePin(key) {
    const i = Net.pins.findIndex(p => p.key === key);
    if (i >= 0) Net.pins.splice(i, 1);
    else {
      const b = briefShown.get(key); if (!b) return false;
      Net.pins.unshift({ ...b, m: Math.floor(nowMinute()) });
      if (Net.pins.length > MAX_PINS) Net.pins.length = MAX_PINS;
    }
    Net.dirty = true; Net.lastSave = 0;
    return true;
  }
  // What a pinned trade from its seller to its buyer's coast would profit now (null for a pin that is not a trade)
  function pinWorth(ctx, pin) {
    if (!pin.key.startsWith(pin.goodId + "|trade|")) return null;
    const buy = pin.buttons?.find(b => b.t === "mark" && b.k === "buy"), sell = pin.buttons?.find(b => b.t === "mark" && b.k === "sell");
    if (!buy || !sell) return null;
    const g = tradeGoods().find(x => x.id === pin.goodId), s = portById(buy.c), to = sell.c;
    if (!g || !s) return null;
    const coast = coastsOf(buyersOf(ctx, g).sort((a, b) => b.first - a.first), 6).find(c => c.ms.some(b => b.p.cityId === to));
    const plan = coast ? bestPlan(ctx, g, [s], [coast], p => p.profit) : null;
    return { g, s, to, profit: plan?.profit ?? 0 };
  }
  // a pinned trade is spoiled when it would now make little, or less than half what it promised when pinned
  const spoiled = (w, was) => w && (w.profit < MIN_PROFIT || was > 0 && w.profit < was / 2);
  function renderPins(ctx) {
    if (!Net.pins.length) return "";
    const parts = [`<h2>Pinned reckonings</h2>`];
    for (const pin of Net.pins) {
      let g = null; try { g = tradeGoodById(pin.goodId); } catch {}
      const label = pin.label ?? g?.label ?? pin.goodId;
      const age = (nowMinute() - pin.m) / MINUTES_PER_DAY;
      const now = [age < 1 ? `Written today, ${dateWords(pin.m)}.` : `Written on ${dateWords(pin.m)}, ${ageWords(age).replace(/ old$/, " ago")}.`];
      const held = g ? heldOf(g.id) : 0;
      if (g) now.push(held > 0 ? `We carry ${fmt(held)} ${label.toLowerCase()} now.` : `We carry none now.`);
      try { if (ctx && spoiled(pinWorth(ctx, pin), pin.profit ?? 0)) now.push(`By later news, this trade is no longer worth it.`); } catch (e) { warn("pinned trade", e); }
      parts.push(`<article class="nb-entry nb-pinned"><h3>${esc(label)} ${tagHtml(pin.tag)}<span class="nb-tag nb-pin">Pinned</span></h3><p class="nb-pin-note">${esc(now.join(" "))}</p>${parasHtml(pin.paras)}<div class="nb-actions">${[...pin.buttons, { t: "pin", key: pin.key, on: true }].map(btnHtml).join("")}</div></article>`);
    }
    return parts.join("");
  }
  const warnLines = (best, ...ages) => [best.illicit ? `The trade is prohibited in ${portName(best.p)}. We would be smuggling.` : null, Math.max(...ages) > 60 ? `The news is old, and prices may have changed.` : null];

  // a good we already carry
  function holdBrief(ctx, { g, q, cost }, P, docked) {
    const buyers = buyersOf(ctx, g); if (!buyers.length) return null;
    const firsts = buyers.map(b => b.first).sort((a, b) => a - b);
    const ref = cost ?? firsts[firsts.length >> 1] * 0.6 / MARGIN; // with no known cost, count sales near a typical price
    const app = appetite(g, buyers, ref, P);
    const good = g.label.toLowerCase(), them = pronoun(g.label);
    const carry = [`We carry ${fmt(q)} ${good}${cost >= 0.5 ? `, bought at about ${fmt(cost)} apiece` : ""}.`];
    if (docked) { const local = buyers.find(b => b.p.cityId === P.cityId); if (local) carry.push(`This market would pay about ${fmt(local.first)} apiece.`); }
    if (!app.length) return { html: briefCard(g, 0, [carry, [cost !== null ? `I know of no market that pays more than we paid.` : `I know of no market that pays a good price for ${them}.`]], [], " nb-cargo") };
    const cs = holdCoasts(app), main = cs[0], best = main.lead;
    const market = mainMarket(main, g, P);
    const sellable = cs.slice(0, 2).reduce((s, c) => s + c.n, 0);
    if (main.n >= q) market.push(`Between them they would take all we carry${cost !== null ? `, which would profit about ${roundMoney(loadProfit(main, cost, q))}` : ""}.`);
    else if (sellable >= q) market.push(`They would not take all of it, so the rest would need a second market.`);
    else market.push(`They would take only ${countWords(sellable)} of ours at a good price. The rest would sell for less.`);
    const buttons = best.p.cityId === P.cityId && docked ? [] : [chartBtn(best.p.cityId), markBtn(best.p.cityId, g.id, "sell")];
    return { html: briefCard(g, best.age, [carry, market, secondMarket(cs, P), warnLines(best, best.age)], buttons, " nb-cargo") };
  }

  // ===== Trade plans: a load bought at one port, sold unit by unit along one coast =====
  const AREA_KM = 600;          // ports this close count as the same waters
  const MIN_PROFIT = 10;        // a plan worth less than this is not mentioned
  const PER_SECTION = 6;
  const RARITY = [[400, "Rare opportunity", "nb-rare"], [150, "Uncommon opportunity", "nb-uncommon"], [0, "Common opportunity", "nb-common"]];
  const rarityOf = profit => RARITY.find(r => profit >= r[0]);
  // known ports within AREA_KM of a port, by sailing distance
  const watersAround = (ctx, P) => !P ? [] : ctx.known.filter(p => p.cityId === P.cityId || roughKm(P, p) <= AREA_KM * 1.5 && (sailKm(P, p) ?? 1e9) <= AREA_KM);
  // a plan's profit weighed against the sail from P to the seller and on to the buyer
  const tripScore = (P, scale) => plan => plan.profit / (1 + (roughKm(P, plan.run.s) + roughKm(plan.run.s, plan.take[0].p)) / scale);

  // the cost of each unit bought at s, in order, worked out only as far as asked
  function buyRun(ctx, s, g) {
    const runs = ctx.buyRuns ??= new Map(), key = s.cityId + "|" + g.id;
    if (runs.has(key)) return runs.get(key);
    let run = null;
    const v = ctx.views.get(s.cityId), t = ctx.termsFor(s, g);
    if (v && t && v.listed(g) && v.stock(g) >= 1) {
      const max = Math.min(v.stock(g), DEPTH_CAP), tots = [0];
      const unit = i => {
        while (tots.length <= i + 1 && tots.length <= max) { let tot; try { tot = v.buyCost(g, tots.length, t.purchaseMultiplier); } catch { return null; } tots.push(tot); }
        return i + 1 < tots.length ? tots[i + 1] - tots[i] : null;
      };
      const first = unit(0);
      if (first > 0) run = { s, v, stock: v.stock(g), unit, first, age: (ctx.now - v.t) / MINUTES_PER_DAY, illicit: !!t.illicit };
    }
    runs.set(key, run);
    return run;
  }
  // what the (i+1)th unit sold to buyer b fetches; 0 once the port's purse is empty
  const sellUnit = (b, g, i) => { try { const u = b.v.saleValue(g, i + 1, b.m) - b.v.saleValue(g, i, b.m); return u > 0 && u < 1e8 ? u : 0; } catch { return 0; } };

  // the best load from run's port to these buyers, the dearest buyer taking each next unit
  function planLoad(ctx, g, run, buyers) {
    const room = Math.floor(ctx.holdTotal / (g.unitSize || 1)), took = buyers.map(() => 0);
    let n = 0, cost = 0, value = 0, why = "market";
    for (;;) {
      if (n >= room) { why = "hold"; break; }
      const c = run.unit(n); if (c === null) { why = "stock"; break; }
      if (cost + c > ctx.purse) { why = "purse"; break; }
      let bi = -1, bs = 0;
      for (let i = 0; i < buyers.length; i++) { const u = sellUnit(buyers[i], g, took[i]); if (u > bs) { bs = u; bi = i; } }
      if (bi < 0 || bs < c * MARGIN) break;
      took[bi]++; n++; cost += c; value += bs;
    }
    if (!n) return null;
    const take = buyers.map((b, i) => ({ ...b, n: took[i] })).filter(b => b.n > 0).sort((a, b) => b.n - a.n || b.first - a.first);
    return { g, run, n, cost, value, profit: value - cost, why, last: run.unit(n - 1), take };
  }
  // The most any load from run's port to these buyers could earn: n units each sold at the dearest price any of
  // them pays within its first `most` sales, less what the first n units cost. Prices are rounded, so they can
  // zigzag; this uses the actual prices and assumes nothing about which way they move.
  function buyerPeak(b, g, k) {
    const pk = b.peaks ??= [0]; // pk[i]: dearest of the buyer's first i sales
    while (pk.length <= k) { const i = pk.length - 1, u = sellUnit(b, g, i); pk.push(Math.max(pk[i], u)); if (!(u > 0)) { while (pk.length <= k) pk.push(pk[i + 1]); } }
    return pk[k];
  }
  function loadBound(ctx, g, run, buyers, most) {
    const peak = Math.max(...buyers.map(b => buyerPeak(b, g, most)));
    let cost = 0, bound = 0;
    for (let n = 1; n <= most; n++) {
      const c = run.unit(n - 1); if (c === null) break;
      cost += c; if (cost > ctx.purse) break;
      bound = Math.max(bound, n * peak - cost);
    }
    return bound;
  }
  // the best plan for one good from any of these sources to any of these coasts
  function bestPlan(ctx, g, sources, coasts, score) {
    if (!coasts.length) return null;
    const top = Math.max(...coasts.map(c => c.lead.first));
    let best = null;
    const room = Math.floor(ctx.holdTotal / (g.unitSize || 1));
    for (const s of sources) {
      const run = buyRun(ctx, s, g); if (!run || run.first * MARGIN > top) continue;
      const most = Math.min(room, run.stock, DEPTH_CAP);
      for (const c of coasts) {
        if (c.lead.first < run.first * MARGIN) continue;
        const ms = c.ms.filter(b => b.p.cityId !== s.cityId); if (!ms.length) continue;
        // Skip the full plan when even the best case cannot beat the best plan so far.
        const bound = loadBound(ctx, g, run, ms, most);
        // (a score never exceeds the profit, so the distances are only worked out when the profit alone could win)
        if (bound < MIN_PROFIT || best && (bound <= best.score || Math.max(...ms.map(b => score({ profit: bound, run, take: [b] }))) <= best.score)) continue;
        const plan = planLoad(ctx, g, run, ms); if (!plan || plan.profit < MIN_PROFIT) continue;
        plan.score = score(plan);
        if (!best || plan.score > best.score) best = plan;
      }
    }
    return best;
  }
  const planKey = p => p.g.id + "|" + p.take[0].p.cityId; // the same good to the same buyer is the same trade

  // a plan as a brief
  function planBrief(ctx, plan, from, docked) {
    const { g, run, n, cost, profit, why, take } = plan, s = run.s, sName = portName(s), good = g.label.toLowerCase(), lead = take[0];
    const atHere = from && from.cityId === s.cityId, size = g.unitSize || 1;
    const rising = plan.last > run.first * 1.1 ? `, rising to about ${fmt(plan.last)} as we buy` : "";
    const supply = [`${atHere ? (docked ? "The market here" : sName) : `${sName}${from ? `, ${distWords(from, s)},` : ""}`} sells ${good} for about ${fmt(run.first)}${rising}, with ${countWords(run.stock)} in stock, ${rumourWords(s.cityId, run.age)}.`];
    if (size > 1) supply.push(`Each takes ${size} cargo spaces.`);
    const held = heldOf(g.id); if (held > 0) supply.push(`We already carry ${fmt(held)}.`);
    const dw = distWords(s, lead.p), where = dw === "close by" ? "close by" : `${dw} of ${sName}`;
    const buyersLine = take.length === 1
      ? `${portName(lead.p)}, ${where}, would take ${countWords(lead.n)} at about ${fmt(lead.first)} before the price sags too far, ${ageSpan([lead.age])}.`
      : `The buyers are along the coast of ${countryOf(lead.p)}, ${where}. ${cap(listWords(take.slice(0, 3).map((b, i) => i === 0 ? `${portName(b.p)} would take ${countWords(b.n)} at about ${fmt(b.first)}` : `${portName(b.p)} ${countWords(b.n)}`)))}, ${ageSpan(take.map(b => b.age))}.`;
    const load = [`A load of ${countWords(n)} would cost about ${roundMoney(cost)} and profit about ${roundMoney(profit)}.`];
    if (why === "hold") load.push(`That fills the hold.`);
    else if (why === "purse") load.push(`That is all the purse covers.`);
    else if (why === "stock") load.push(`That is all ${atHere && docked ? "this market" : sName} has.`);
    else load.push(`More would not sell for enough.`);
    const room = Math.floor(ctx.hold / size); if (room < n) load.push(room < 1 ? `The hold is full now.` : `The hold has room for ${fmt(room)} of them now.`);
    const illicit = take.find(b => b.illicit);
    const warn2 = [run.illicit ? `Buying it in ${sName} is prohibited.` : null, illicit ? `The trade is prohibited in ${portName(illicit.p)}. We would be smuggling.` : null,
      Math.max(run.age, ...take.map(b => b.age)) > 60 ? `The news is old, and prices may have changed.` : null];
    const r = rarityOf(profit);
    return briefCard(g, Math.max(run.age, lead.age), [supply, [buyersLine], load, warn2], [chartBtn(s.cityId), markBtn(s.cityId, g.id, "buy"), markBtn(lead.p.cityId, g.id, "sell")], "", [r[1], r[2]], profit);
  }
  // the best few plans, at most one per good
  function planSection(ctx, sources, buyerFilter, score, skip = new Set()) {
    const plans = [];
    for (const g of tradeGoods()) {
      try {
        const coasts = coastsOf(buyersOf(ctx, g).filter(buyerFilter).sort((a, b) => b.first - a.first), 6);
        const p = bestPlan(ctx, g, sources, coasts, score);
        if (p && !skip.has(planKey(p))) plans.push(p);
      } catch (e) { warn("trade plan", e); }
    }
    return plans.sort((a, b) => b.score - a.score).slice(0, PER_SECTION);
  }

  // ===== Bound for: trades towards a port already on the chart waypoints (no free search) =====
  let boundFor = null;
  function boundDestinations(exceptId) {
    const out = new Map();
    const nav = gameState?.memory?.navigation; if (!nav) return [];
    for (const w of nav.customWaypoints || []) if (w.target?.kind === "city" && !out.has(w.target.cityId)) out.set(w.target.cityId, Net.marks.has(w.id) ? "trade mark" : "chart pin");
    for (const w of nav.optionalWaypoints || []) if (w.destinationCityId && !out.has(w.destinationCityId)) out.set(w.destinationCityId, "waypoint");
    try {
      for (const e of navigationMenuEntries()) {
        if (e.optionalWaypointId) continue;
        const p = portCities.find(x => portName(x) === e.destinationName);
        if (p && !out.has(p.cityId)) out.set(p.cityId, "quest");
      }
    } catch {}
    return [...out].map(([id, why]) => ({ p: portById(id), why })).filter(x => x.p && x.p.cityId !== exceptId);
  }
  function renderBoundFor(ctx, P, docked, home) {
    const list = boundDestinations(docked ? P.cityId : null);
    const parts = [`<h2>Bound for</h2>`];
    if (!list.length) { parts.push(`<p class="nb-empty">Mark a port on the chart, or take on a quest, and I can reckon what to carry there.</p>`); return parts.join(""); }
    if (!list.some(x => x.p.cityId === boundFor)) boundFor = list[0].p.cityId;
    parts.push(`<div class="nb-filter"><select data-nbb="bound">${list.map(x => `<option value="${esc(x.p.cityId)}"${x.p.cityId === boundFor ? " selected" : ""}>${esc(portName(x.p))} (${esc(x.why)})</option>`).join("")}</select><span>Ports on the chart's waypoints</span></div>`);
    try {
      const D = portById(boundFor), name = portName(D), there = watersAround(ctx, D);
      const lead = [`${name} lies ${distWords(P, D)}.`];
      if (!there.length) {
        lead.push(`I have no word of the markets in those waters. Ask for news, or hail ships that have been that way.`);
        parts.push(`<p class="nb-lead">${esc(lead.join(" "))}</p>`); return parts.join("");
      }
      lead.push(`I have news of ${there.length === 1 ? "one market" : `${there.length} markets`} within about ${fmt(AREA_KM)} km of it, ${ageSpan(there.map(p => (ctx.now - ctx.views.get(p.cityId).t) / MINUTES_PER_DAY))}.`);
      parts.push(`<p class="nb-lead">${esc(lead.join(" "))}</p>`);
      const thereIds = new Set(there.map(p => p.cityId)), homeIds = new Set(home.map(p => p.cityId));
      const out = planSection(ctx, home, b => thereIds.has(b.p.cityId), p => p.profit).slice(0, 4);
      if (out.length) for (const p of out) parts.push(planBrief(ctx, p, P, docked));
      else parts.push(`<p class="nb-empty">Nothing sold in these waters fetches a good price around ${esc(name)}, by my news.</p>`);
      // what we already carry that those waters want
      const fromHold = [];
      for (const h of heldCargo()) {
        let best = null;
        for (const p of there) { const b = buyerAt(ctx, p, h.g); if (b && (!best || b.first > best.first)) best = b; }
        if (!best || h.cost !== null && best.first < h.cost * MARGIN) continue;
        fromHold.push(`${portName(best.p)} would pay about ${fmt(best.first)} for our ${h.g.label.toLowerCase()}${h.cost >= 0.5 ? `, which cost us about ${fmt(h.cost)}` : ""}`);
      }
      if (fromHold.length) parts.push(`<p class="nb-lead">${esc(`From what we carry, ${listWords(fromHold.slice(0, 3))}.`)}</p>`);
      const back = planSection(ctx, there, b => homeIds.has(b.p.cityId), p => p.profit).slice(0, 2);
      if (back.length) { parts.push(`<h4 class="nb-band">For the way back</h4>`); for (const p of back) parts.push(planBrief(ctx, p, D, false)); }
    } catch (e) { warn("bound brief", e); }
    return parts.join("");
  }

  // ===== The Reckoning page =====
  function renderReckoning() {
    heldCache = null;
    try { pruneMarks(); } catch {}
    const ctx = buildContext(allPorts());
    const here = ctx.here, P = here?.port ?? null, docked = !!here?.docked;
    const parts = [];
    const where = !here ? "At sea." : docked ? `In port at ${portName(P)}.` : `At sea, ${fmt(here.km)} km from ${portName(P)}.`;
    parts.push(`<p class="nb-lead">${esc(`${where} My purse holds ${money(ctx.purse)} and the hold has ${fmt(ctx.hold)} free cargo spaces of ${fmt(ctx.holdTotal)}. I have reports on ${ctx.known.length} markets.`)}</p>`);
    parts.push(renderPins(ctx));
    if (ctx.known.length < 2) { parts.push(`<p class="nb-empty">I have few reports on other markets. Ask for news at markets and inns, or hail other captains.</p>`); return parts.join(""); }
    const home = watersAround(ctx, P), homeIds = new Set(home.map(p => p.cityId));
    if (P) parts.push(renderBoundFor(ctx, P, docked, home));
    // what we carry
    const held = heldCargo();
    if (held.length && P) {
      parts.push(`<h2>In our hold</h2>`);
      for (const h of held) { try { const b = holdBrief(ctx, h, P, docked); if (b) parts.push(b.html); } catch (e) { warn("hold brief", e); } }
    }
    // from these waters to others
    const shown = new Set();
    if (home.length) {
      parts.push(`<h2>From these waters</h2>`, `<p class="nb-lead">${esc(`Goods sold within about ${fmt(AREA_KM)} km of ${portName(P)}.`)}</p>`);
      const out = planSection(ctx, home, b => !homeIds.has(b.p.cityId), tripScore(P, DIST_SCALE));
      if (out.length) for (const p of out) { parts.push(planBrief(ctx, p, P, docked)); shown.add(planKey(p)); }
      else parts.push(`<p class="nb-empty">Nothing sold in these waters fetches a good price anywhere I have news of.</p>`);
    }
    // between other waters
    const away = ctx.known.filter(p => !homeIds.has(p.cityId) && roughKm(P, p) <= MAX_SAIL_KM);
    parts.push(`<h2>Further afield</h2>`, `<p class="nb-lead">The strongest trades I have heard of between other waters.</p>`);
    const far = planSection(ctx, away, () => true, tripScore(P, DIST_SCALE * 2), shown);
    if (far.length) for (const p of far) parts.push(planBrief(ctx, p, P, false));
    else parts.push(`<p class="nb-empty">Nothing I know of is worth the trip.</p>`);
    return parts.join("");
  }

  // ===== Trade marks: labelled game chart pins, and Show on chart =====
  function markPort(cityId, goodId, kind) {
    const p = portById(cityId); let g = null; try { g = tradeGoodById(goodId); } catch {}
    if (!p || !g || !gameReady()) return "fail";
    try {
      const id = "chart:tl-" + Math.random().toString(36).slice(2, 10);
      const wp = addCustomNavigationWaypoint(gameState, id, { kind: "city", cityId: p.cityId });
      if (!wp) return "full";
      const label = `${kind} ${g.label.toLowerCase()}`;
      const labels = Net.marks.get(wp.id) || [];
      if (!labels.includes(label)) labels.push(label);
      Net.marks.set(wp.id, labels); Net.dirty = true; Net.lastSave = 0;
      dirty = true;
      try { saveVoyageNow("placed chart waypoint"); } catch {}
      return "ok";
    } catch (e) { warn("could not mark port", e); return "fail"; }
  }
  // label the mod's pins in the Waypoints tab and the arrow tooltip ("Rouen: buy sailcloth")
  function installMarkLabels() {
    const orig = customNavigationMenuEntries;
    customNavigationMenuEntries = function () {
      const entries = orig.apply(this, arguments);
      try {
        if (!Net.marks.size) return entries;
        return entries.map(e => { const l = Net.marks.get(e.id); return l ? { ...e, destinationName: `${e.destinationName}: ${l.join(", ")}`, reasonText: "Trade notebook" } : e; });
      } catch { return entries; }
    };
  }
  // forget the purpose of pins the captain has removed from the chart
  function pruneMarks() {
    if (!Net.marks.size || !gameState?.memory?.navigation) return;
    const live = new Set(gameState.memory.navigation.customWaypoints.map(w => w.id));
    for (const id of Net.marks.keys()) if (!live.has(id)) { Net.marks.delete(id); Net.dirty = true; }
  }

  // open the Captain's Chart centred on a port
  function showOnChart(cityId) {
    const p = portById(cityId); if (!p) return false;
    try {
      if (tabOpen) setTabOpen(false); else if (nb && !nb.hidden) toggleNotebook(false);
      if (!captainMenu.isOpen) openCaptainMenu();
      if (!captainMenu.isOpen) return false;
      activateCaptainMenuSelection(CAPTAIN_MENU_ACTIONS.findIndex(a => a.id === "map"));
      captainMenu.mapZoomIndex = Math.min(1, CAPTAIN_CHART_ZOOM_LEVELS.length - 1);
      captainMenu.mapCenterX = minimap.tileProjectedX[p.tileId];
      captainMenu.mapCenterY = minimap.tileProjectedY[p.tileId];
      dirty = true;
      return true;
    } catch (e) { warn("show on chart", e); return false; }
  }

  // ===== The Gossip heard page, with the news settings =====
  function gossipText(e) {
    const names = (e.fresh || []).map(nameOf);
    const n = e.ports.length;
    const count = `${n} port${n === 1 ? "" : "s"}`;
    const freshest = names.length ? `, the freshest from ${listWords(names.slice(0, 3))}` : "";
    if (e.k === "ship") return `Hailed Captain ${e.n}'s ${e.s}${e.at ? ` near ${e.at}` : ""}. ${n ? `She had news of ${count}${freshest}.` : "She had no news I had not already heard."}`;
    if (e.k === "home") return `Before we sailed from ${e.n}, I heard news of ${count}${freshest}.`;
    const who = e.who || pick(["Merchants on the quay", "Traders at the market", "The harbormaster's clerks", "Sailors in the tavern", "A chandler at the waterfront"], e.key + e.m);
    return `In ${e.n}: ${who} ${n ? `had news of ${count}${freshest}` : "had no news I had not already heard"}.`;
  }
  function newsSettings() {
    const y = opts.newsYield || "normal";
    return `<div class="nb-filter nb-settings">News per ask: <select data-nbs="newsYield">${[["sparse", "Sparse"], ["normal", "Normal"], ["generous", "Generous"]].map(([v, l]) => `<option value="${v}"${v === y ? " selected" : ""}>${l}</option>`).join("")}</select>
<label title="The crew gather a smaller share of news by themselves whenever you put into port"><input type="checkbox" data-nbs="crewNews"${opts.crewNews ? " checked" : ""}> Have crew members ask for news</label><button data-nbact="forget-old" title="Forget market reports older than ${FORGET_DAYS} days, and gossip heard more than ${FORGET_DAYS} days ago">Forget news older than ${FORGET_DAYS} days</button></div>`;
  }
  // Clear the captain's own old news. Ports and ships keep theirs, so it can be heard again.
  const FORGET_DAYS = 30;
  function oldNews(days = FORGET_DAYS) {
    const cut = nowMinute() - days * MINUTES_PER_DAY, keep = dockedPort()?.cityId;
    const ports = [...holder("me")].filter(([id, e]) => id !== keep && e.t < cut).map(([id]) => id);
    return { cut, ports, gossip: Net.gossip.filter(e => e.m < cut).length };
  }
  function forgetOldNews(days = FORGET_DAYS) {
    const { cut, ports, gossip } = oldNews(days);
    const me = holder("me");
    for (const id of ports) { me.delete(id); Net.meSrc.delete(id); }
    Net.gossip = Net.gossip.filter(e => e.m >= cut);
    Net.dirty = true; Net.lastSave = 0;
    saveNetwork();
    return { ports: ports.length, gossip };
  }
  function renderGossip() {
    if (!Net.gossip.length) return newsSettings() + `<p class="nb-empty">No news recorded yet. Ask for news at a market or inn, or hail a ship.</p>`;
    let lastDate = null;
    return newsSettings() + Net.gossip.map(e => {
      const d = cap(dateWords(e.m));
      const head = d !== lastDate ? `<div class="nb-date">${esc(d)}</div>` : "";
      lastDate = d;
      return `${head}<p class="nb-gossip nb-k-${e.k}">${esc(gossipText(e))}</p>`;
    }).join("");
  }

  // ===== The Ports known page =====
  const article = w => /^[aeiou]/i.test(w) ? "an" : "a";
  function smithLine(p) {
    const kinds = Net.smiths.get(p.cityId);
    if (!kinds?.length) return "";
    return `<br><span class="nb-smith">${esc(`The smith here is a specialist in ${listWords(kinds)}.`)}</span>`;
  }
  function yardLine(yard, live, now) {
    if (!yard) return "";
    if (!yard.length) return `<br><span class="nb-yard">${live ? "The shipyard has no ships for sale." : "The shipyard had no ships for sale."}</span>`;
    const ships = yard.map(([label, price, mw]) => { const l = (mw ? "masterwork " : "") + label; return `${article(l)} ${l} for ${fmt(price)} doubloons`; });
    const gone = !live && yard.every(l => l[3] !== null && l[3] < now);
    const text = `The shipyard ${live ? "is" : "was"} selling ${listWords(ships)}${gone ? `, but ${yard.length > 1 ? "they" : "she"} may be sold by now` : ""}.`;
    return `<br><span class="nb-yard">${esc(text)}</span>`;
  }
  // "Only talk of its ginger and pepper reached me." for a report heard far from its port
  function partWords(v) {
    const known = v?.snap?.known; if (!known) return "";
    const goods = tradeGoods().filter(g => known[gIdx(g)] === 1).map(g => g.label.toLowerCase());
    const yard = v.snap.yard?.length ? "shipyard" : null;
    if (!goods.length) return yard ? "Only talk of its shipyard reached me." : "";
    const shown = goods.length > 4 ? [...goods.slice(0, 4), `${goods.length - 4} other goods`] : goods;
    return `Only talk of its ${listWords(yard ? [...shown, "shipyard"] : shown)} reached me.`;
  }
  function renderPorts() {
    const ports = allPorts();
    const views = knownMarkets(ports);
    const now = nowMinute();
    const typical = typicalPrices(views);
    const regions = [...new Set(ports.filter(p => views.has(p.cityId)).map(regionOf))].sort();
    const q = nbPortFilter.search.toLowerCase();
    const here = dockedPort();
    const yardOf = p => here?.cityId === p.cityId ? yardListings(p) : holder("me").get(p.cityId)?.snap?.yard ?? null;
    // goods a search matches come first, so a match past the fourth still shows
    const notable = new Map(), hit = x => q && x.includes(q);
    const notableOf = p => {
      if (!notable.has(p.cityId)) {
        const { cheap, dear } = notableGoods(views.get(p.cityId), typical);
        const first = l => [...l.filter(hit), ...l.filter(x => !hit(x))];
        notable.set(p.cityId, { cheap: first(cheap), dear: first(dear) });
      }
      return notable.get(p.cityId);
    };
    const extras = p => { const n = notableOf(p); return [...(Net.smiths.get(p.cityId) || []), ...(yardOf(p) || []).map(l => l[0]), ...n.cheap, ...n.dear, partWords(views.get(p.cityId))].join(" ").toLowerCase(); };
    const list = ports.filter(p => views.has(p.cityId) && (nbPortFilter.region === "*" || regionOf(p) === nbPortFilter.region) && (!q || portName(p).toLowerCase().includes(q) || (p.country ?? "").toLowerCase().includes(q) || extras(p).includes(q)))
      .sort((a, b) => regionOf(a).localeCompare(regionOf(b)) || portName(a).localeCompare(portName(b)));
    const head = `<div class="nb-filter"><select data-nbf="region"><option value="*">All waters</option>${regions.map(r => `<option${r === nbPortFilter.region ? " selected" : ""}>${esc(r)}</option>`).join("")}</select><input data-nbf="search" placeholder="Find a port or good…" value="${esc(nbPortFilter.search)}"><span>Reports on ${views.size} of ${ports.length} markets</span></div>`;
    if (!list.length) return head + `<p class="nb-empty">I have no report on such a port.</p>`;
    let region = null;
    return head + list.map(p => {
      const v = views.get(p.cityId), age = (now - v.t) / MINUTES_PER_DAY;
      const { cheap, dear } = notableOf(p);
      const r = regionOf(p);
      const rh = r !== region ? `<h2>${esc(r)}</h2>` : ""; region = r;
      const src = sourceWords(p.cityId);
      const [fw, fc] = freshness(age);
      const part = partWords(v);
      return `${rh}<div class="nb-port"><b>${esc(portName(p))}</b> <span class="nb-tag ${fc}">${fw}</span><br>
<span class="nb-meta">${esc(`Report ${ageWords(age)}.${src ? " " + src : ""}${part ? " " + part : ""}`)}</span><br>
${cheap.length ? `<span>Sells cheaply: ${esc(listWords(cheap.slice(0, 4)))}.</span> ` : ""}${dear.length ? `<span>Pays a good price for ${esc(listWords(dear.slice(0, 4)))}.</span>` : ""}${!cheap.length && !dear.length ? `<span class="nb-meta">Nothing unusual.</span>` : ""}${smithLine(p)}${yardLine(yardOf(p), here?.cityId === p.cityId, now)}</div>`;
    }).join("");
  }

  // ===== The notebook window: tabs, clicks, settings =====
  // colours and fonts follow the game's captain menu: paper, ink, chart green, Silkscreen labels; body text in the game's own readable font
  function nbCss() {
    return `
@font-face{font-family:"TLAtkinson";src:url("assets/fonts/accessible/AtkinsonHyperlegibleNext.woff2") format("woff2");}
#nb-root{--paper:#ead8b2;--paper2:#e2cda2;--inset:#d6bd8f;--sel:#fbb954;--ink:#2f241c;--muted:#715033;--green:#547e64;
  position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(880px,96vw);height:min(92vh,900px);z-index:2147483000;display:flex;flex-direction:column;
  background:var(--paper);color:var(--ink);border:2px solid var(--ink);box-shadow:0 0 0 3px var(--paper),0 0 0 5px var(--ink),0 14px 40px #000b;
  font:15px/1.5 "TLAtkinson","Atkinson Hyperlegible Next","Noto Sans",system-ui,sans-serif}
#nb-root.nb-docked{transform:none;box-shadow:none;border:none;z-index:2147482000}
#nb-root.nb-docked [data-nbact="close"]{display:none}
#nb-root[hidden]{display:none}
#nb-root *{box-sizing:border-box}
#nb-head{display:flex;align-items:center;gap:10px;padding:8px 14px 6px;border-bottom:1px solid var(--muted)}
#nb-head h1{margin:0;font:normal 16px/1 "Silkscreen",monospace;text-transform:uppercase;letter-spacing:1px;color:var(--ink)}
#nb-head .nb-when{flex:1;color:var(--muted);font-size:13px}
#nb-root button,#nb-root select{font:normal 11px/1.2 "Silkscreen",monospace;text-transform:uppercase;letter-spacing:.5px;color:var(--ink);background:var(--inset);border:1px solid var(--muted);padding:5px 9px;cursor:pointer;border-radius:0}
#nb-root input{font:inherit;font-size:14px;color:var(--ink);background:var(--paper2);border:1px solid var(--muted);padding:3px 8px;border-radius:0}
#nb-root button:hover,#nb-root select:hover{background:var(--sel);border-color:var(--ink)}
#nb-tabs{display:flex;gap:4px;padding:8px 14px 0;border-bottom:1px solid var(--muted)}
#nb-tabs button{margin-bottom:-1px}
#nb-tabs button.on{background:var(--paper);border-color:var(--muted);border-bottom-color:var(--paper)}
#nb-body{flex:1;overflow:auto;padding:10px 18px 16px;scrollbar-color:var(--muted) var(--paper2)}
#nb-body h2{font:normal 13px/1.2 "Silkscreen",monospace;text-transform:uppercase;letter-spacing:1px;color:var(--ink);margin:18px 0 6px;padding-bottom:3px;border-bottom:1px solid var(--muted)}
#nb-body .nb-lead{margin:4px 0 8px;color:var(--muted)}
#nb-body .nb-empty{font-style:italic;color:var(--muted)}
.nb-entry{margin:8px 0 12px;padding:8px 12px;background:var(--paper2);border:1px solid var(--inset);border-left:3px solid var(--green)}
.nb-entry h3{margin:0 0 4px;font-size:15px;font-weight:bold;color:var(--ink)}
.nb-entry .nb-route{color:var(--muted);font-weight:normal}
.nb-entry p{margin:0 0 8px}
.nb-actions{display:flex;gap:6px;flex-wrap:wrap}
.nb-entry.nb-pinned{border-left-color:var(--sel)}
.nb-entry.nb-bound{border-left-color:var(--muted)}
.nb-band{font:normal 10px/1.4 "Silkscreen",monospace;text-transform:uppercase;letter-spacing:.5px;color:var(--muted);margin:12px 0 4px}
.nb-tag.nb-pin{color:var(--muted);background:var(--sel)}
.nb-pin-note{font-style:italic;color:var(--muted)}
.nb-tag{font:normal 9px/1.4 "Silkscreen",monospace;text-transform:uppercase;padding:0 5px;border:1px solid currentColor;white-space:nowrap;vertical-align:2px}
.nb-tag.nb-rare{color:#fff;background:#7a3f8f;border-color:#7a3f8f}.nb-tag.nb-uncommon{color:#2f5f8f}.nb-tag.nb-common{color:var(--muted)}
.nb-entry.nb-rare{border-left-color:#7a3f8f}.nb-entry.nb-uncommon{border-left-color:#2f5f8f}.nb-entry.nb-common{border-left-color:var(--muted)}
.nb-fresh{color:#3e6e4c}.nb-weeks{color:#86650f}.nb-old{color:#a4561d}.nb-stale{color:#9b2f25}
.nb-date{margin:14px 0 2px;font:normal 11px/1.4 "Silkscreen",monospace;text-transform:uppercase;letter-spacing:1px;color:var(--green)}
.nb-gossip{margin:2px 0 6px 12px}
.nb-k-ship::before{content:"⚓ ";color:var(--green)}.nb-k-port::before,.nb-k-home::before{content:"✎ ";color:var(--green)}
.nb-port{margin:6px 0 10px}
.nb-meta{color:var(--muted);font-size:13px}
.nb-smith,.nb-yard{font-style:italic}
.nb-filter{display:flex;gap:8px;align-items:center;flex-wrap:wrap;color:var(--muted)}
.nb-filter label{display:flex;gap:4px;align-items:center}
.nb-filter input{cursor:text}
#nb-foot{padding:5px 14px;border-top:1px solid var(--muted);color:var(--muted);font-size:12px}
`;
  }

  function buildNotebook() {
    nb =document.createElement("div"); nb.id = "nb-root"; nb.hidden = true;
    nb.innerHTML = `<div id="nb-head"><h1>Trade notebook</h1><span class="nb-when"></span><button data-nbact="close" title="Close (Esc)">✕</button></div>
<div id="nb-tabs"><button data-tab="reckoning">Reckoning</button><button data-tab="gossip">Gossip heard</button><button data-tab="ports">Ports known</button></div>
<div id="nb-body"></div>
<div id="nb-foot">Ask for news at markets and inns, or hail other captains.</div>`;
    document.body.appendChild(nb);
    for (const type of ["keydown", "keyup", "keypress", "wheel", "pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "click", "contextmenu", "touchstart", "touchmove", "touchend"]) {
      nb.addEventListener(type, e => { if (type === "keydown" && e.key === "Escape") return; e.stopPropagation(); });
    }
    nb.addEventListener("click", e => {
      const t = e.target.closest("[data-tab],[data-nbact],[data-nb]");
      if (!t) return;
      if (t.dataset.tab) { nbTab = t.dataset.tab; renderNotebook(); return; }
      if (t.dataset.nbact === "close") return openView(false);
      if (t.dataset.nbact === "forget-old") {
        const o = oldNews();
        if (!o.ports.length && !o.gossip) { t.textContent = "Nothing that old to forget"; return; }
        if (!t.dataset.armed) { t.dataset.armed = "1"; t.textContent = `Sure? Forget ${o.ports.length} reports${o.gossip ? ` and ${o.gossip} gossip` : ""}`; return; }
        const r = forgetOldNews(); renderNotebook(); toast(`Forgot ${r.ports} old report${r.ports === 1 ? "" : "s"} and ${r.gossip} old gossip entr${r.gossip === 1 ? "y" : "ies"}.`); return;
      }
      const act = t.dataset.nb;
      if (act === "chart") { showOnChart(t.dataset.c); return; }
      if (act === "pin") { if (togglePin(t.dataset.key)) renderNotebook(); return; }
      if (act === "mark") { const r = markPort(t.dataset.c, t.dataset.g, t.dataset.k); t.textContent = r === "ok" ? `Marked ${nameOf(t.dataset.c)}` : r === "full" ? "The chart has no room for more marks" : "Could not mark that port"; return; }
    });
    const onFilter = e => { const k = e.target.dataset.nbf; if (!k) return; nbPortFilter[k] = e.target.value; clearTimeout(onFilter.t); onFilter.t = setTimeout(() => { const pos = e.target.selectionStart; renderNotebook(); const el = nb.querySelector(`[data-nbf="${k}"]`); if (el && k === "search") { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} } }, k === "search" ? 250 : 0); };
    nb.addEventListener("input", onFilter); nb.addEventListener("change", onFilter);
    nb.addEventListener("change", e => { if (e.target.dataset?.nbb) { boundFor = e.target.value; renderNotebook(); } });
    nb.addEventListener("change", e => { const k = e.target.dataset?.nbs; if (!k) return; opts[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; savePrefs(); });
  }

  function renderNotebook() {
    if (!nb || nb.hidden) return;
    nb.querySelectorAll("#nb-tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === nbTab));
    const body = nb.querySelector("#nb-body");
    if (!gameReady()) { body.innerHTML = `<p class="nb-empty">Begin or continue a voyage to use the notebook.</p>`; return; }
    if (!Net.loaded) { body.innerHTML = `<p class="nb-empty">Reading the notebook…</p>`; netTick(); setTimeout(renderNotebook, 400); return; }
    nb.querySelector(".nb-when").textContent = cap(dateWords(nowMinute()));
    const scroll = body.scrollTop;
    try { body.innerHTML = nbTab === "gossip" ? renderGossip() : nbTab === "ports" ? renderPorts() : renderReckoning(); }
    catch (e) { warn(e); body.innerHTML = `<p class="nb-empty">The notebook could not be read: ${esc(e.message)}</p>`; }
    body.scrollTop = scroll;
  }

  function toggleNotebook(force) {
    if (!nb) buildNotebook();
    const show = force ?? nb.hidden;
    if (show && nb.hidden) adviceCache = null; // fresh trade terms each time the notebook is opened
    nb.hidden = !show;
    if (show) renderNotebook();
  }

  // ===== Gathering news: a sampled share of what a port or ship knows, on request =====
  const NEWS_YIELD = { sparse: 0.15, normal: 0.3, generous: 0.5 };
  const ROUND_COST = 10;
  // mult: share of the yield; ageHalf: days for a report's weight to halve; kmScale: how strongly nearby ports are favoured
  const NEWS_PLACES = {
    market: { mult: 0.8, max: 12, ageHalf: 20, kmScale: 1500 },
    inn: { mult: 1.2, max: 12, ageHalf: 60, kmScale: 6000 },
    round: { mult: 2.4, max: 20, ageHalf: 60, kmScale: 6000 },
    crew: { mult: 0.5, max: 8, ageHalf: 40, kmScale: 3000 },
    home: { mult: 1.2, max: 15, ageHalf: 60, kmScale: 3000 }, // what the captain heard before sailing
    ship: { mult: 0.6, max: 10, ageHalf: 40, kmScale: 4000 },
  };
  // how much news each of the game's standing bands yields
  const STANDING_YIELD = { Hostile: 0.25, Angry: 0.5, Cold: 0.75, Indifferent: 1, Warm: 1.1, Favored: 1.3, Trusted: 1.6 };
  function standingFor(factionId) {
    try {
      const { label } = playerStandingForReputation(factionReputation(gameState, factionId));
      return { mult: STANDING_YIELD[label] ?? 1, label };
    } catch { return { mult: 1, label: null }; }
  }
  const portStanding = p => { try { return standingFor(tradeReputationFactionId(p)); } catch { return { mult: 1, label: null }; } };
  const standingWords = st => st.mult <= 0.5 ? "Few here will talk to you. " : st.mult < 1 ? "The locals are wary of you. " : st.mult >= 1.5 ? "The locals speak freely with a trusted captain. " : "";

  // Take a weighted random sample of reports from a holder: fresher, closer and new-to-me reports are likelier.
  function sampleNews(srcId, origin, placeKey, standingMult, via) {
    const place = NEWS_PLACES[placeKey];
    const src = holder(srcId), me = holder("me"), now = nowMinute();
    const cands = [];
    for (const [id, e0] of src) {
      const d = me.get(id);
      if (d && d.t >= e0.t) continue;
      const e = trimFor(e0, id, origin); if (!e) continue;
      const age = Math.max(0, (now - e.t) / MINUTES_PER_DAY);
      const p = origin ? portById(id) : null;
      const km = p ? sailKm(origin, p) : null;
      const w = Math.pow(0.5, age / place.ageHalf) * (km === null ? 0.5 : 1 / (1 + km / place.kmScale)) * (d ? 0.5 : 1);
      if (w > 0) cands.push({ id, e, key: Math.pow(Math.random(), 1 / w) });
    }
    // a great port has more talk in it than a quiet harbour (ships carry their own share)
    const hub = srcId.startsWith("p:") ? askShare(portById(srcId.slice(2))) : 1;
    const frac = (NEWS_YIELD[opts.newsYield] ?? NEWS_YIELD.normal) * place.mult * standingMult * hub;
    const k = Math.min(cands.length, Math.max(standingMult < 0.5 ? 1 : 2, Math.min(place.max, Math.round(src.size * frac))));
    cands.sort((a, b) => b.key - a.key);
    const gained = [];
    for (const c of cands.slice(0, k)) { me.set(c.id, c.e); Net.meSrc.set(c.id, { ...via, m: now }); gained.push(c.id); }
    mergeInto(src, me, origin); // news travels both ways
    Net.dirty = true;
    return gained;
  }
  const freshestNames = gained => freshestFirst(gained).slice(0, 3).map(nameOf);

  // Is the news worth acting on? The trades from these waters worth listing, by good and buyer.
  function homeTrades() {
    const m = new Map();
    try {
      const ctx = buildContext(allPorts()), P = ctx.here?.port ?? null;
      const home = watersAround(ctx, P), ids = new Set(home.map(p => p.cityId));
      if (home.length) for (const p of planSection(ctx, home, b => !ids.has(b.p.cityId), tripScore(P, DIST_SCALE))) m.set(planKey(p), p);
    } catch (e) { warn("trades from these waters", e); }
    return m;
  }
  // Where the trades stand before news is heard: these waters' trades, and what each pinned trade would profit
  function tradesNow() {
    let ctx = null; try { ctx = buildContext(allPorts()); } catch {}
    const pins = new Map();
    if (ctx) for (const pin of Net.pins) { try { const w = pinWorth(ctx, pin); if (w) pins.set(pin.key, w); } catch {} }
    return { home: homeTrades(), pins };
  }
  // A trade the news just heard spoiled: a pin first, else one of these waters' trades that lost half its profit
  function spoiledTrade(before, gained, after) {
    const heard = new Set(gained);
    const touched = (s, to) => heard.has(s) || heard.has(to);
    let ctx = null; try { ctx = buildContext(allPorts()); } catch { return null; }
    for (const pin of Net.pins) {
      const was = before.pins.get(pin.key); if (!was || spoiled(was, pin.profit ?? 0)) continue;
      const w = pinWorth(ctx, pin);
      if (spoiled(w, Math.max(pin.profit ?? 0, was.profit)) && touched(w.s.cityId, w.to)) return { pinned: true, g: w.g, s: w.s, to: w.to };
    }
    for (const [k, p] of before.home) {
      const now = after.get(k);
      if (now && now.profit >= p.profit / 2) continue;
      if (touched(p.run.s.cityId, p.take[0].p.cityId)) return { pinned: false, g: p.g, s: p.run.s, to: p.take[0].p.cityId };
    }
    return null;
  }
  // what the news means for our trades, added to the reply: a new trade (with the chime), or none, and any trade it spoiled
  function newsVerdict(before, gained, here) {
    if (!gained.length) return "";
    const after = homeTrades();
    return tradeWords(newTrade(before, gained, after), here) + spoiledWords(spoiledTrade(before, gained, after));
  }
  // " By this news, our pinned salt trade from Lisbon to Bremen is no longer worth it."
  const spoiledWords = x => x ? ` By this news, ${x.pinned ? "our pinned" : "the"} ${x.g.label.toLowerCase()} trade from ${portName(x.s)} to ${nameOf(x.to)} is no longer worth it.` : "";
  // The best trade the news just heard opened up: a good new to the list, or a quarter more profit in it, resting on a report just heard.
  function newTrade(before, gained, after) {
    if (!gained.length) return null;
    const heard = new Set(gained), was = new Map([...before.home.values()].map(p => [p.g.id, p.profit])); let best = null;
    for (const p of after.values()) {
      const old = was.get(p.g.id);
      if (old !== undefined && p.profit < old * 1.25) continue;
      if (!heard.has(p.run.s.cityId) && !p.take.some(b => heard.has(b.p.cityId))) continue;
      if (!best || p.score > best.score) best = p;
    }
    return best;
  }
  // " Word is that Bergen sells naval stores cheaply, and Bremen pays well for them.", or that none of it helps
  function tradeWords(found, here) {
    if (!found) return " None of it points to a good trade.";
    const good = found.g.label.toLowerCase(), lead = found.take[0].p, them = /s$/.test(good) ? "them" : "it";
    const buyer = found.take.length > 1 ? `the coast of ${countryOf(lead)}` : portName(lead);
    try { playDiscoverySuccessSound(); } catch {}
    return found.run.s.cityId === here?.cityId
      ? ` ${cap(good)} bought here would sell well in ${buyer}.`
      : ` Word is that ${portName(found.run.s)} sells ${good} cheaply, and ${buyer} pays well for ${them}.`;
  }

  // Asking at the market ("market"), at the inn ("inn"), or buying a round there ("round"), once per visit.
  // Returns what is said in reply, or null when there is nothing to say.
  function askPortNews(session, city2, place) {
    const p = portById(city2.cityId); if (!p) return;
    session.tradeLedgerAsked ||= {};
    if (session.tradeLedgerAsked[place]) return null;
    observeSelf(p);
    if (place === "round") {
      if ((gameState.doubloons ?? 0) < ROUND_COST) return null;
      const me = holder("me"); let fresh = 0;
      for (const [id, e] of holder("p:" + p.cityId)) { const d = me.get(id); if (!d || d.t < e.t) fresh++; }
      if (!fresh) return "The sailors have nothing new to tell, so you keep your coin.";
      gameState.doubloons -= ROUND_COST;
      try { recordLedgerEntry(gameState, city2, { simMinute: Math.floor(nowMinute()) }, { kind: "expense", description: "A round at the inn", goodId: null, quantity: 0, amount: -ROUND_COST, costBasis: null, pnl: null }); } catch (e) { warn("ledger entry", e); }
    }
    session.tradeLedgerAsked[place] = true;
    const st = portStanding(p);
    const before = tradesNow();
    const gained = sampleNews("p:" + p.cityId, p, place, st.mult, { k: "port", n: portName(p) });
    const tip = () => newsVerdict(before, gained, p);
    const who = place === "market" ? "Merchants at the market" : place === "round" ? "Sailors at the inn, over a round" : "Sailors at the inn";
    logGossip({ k: "port", key: p.cityId + "|" + place, n: portName(p), who }, gained, true);
    const n = gained.length, ports = `${n} port${n === 1 ? "" : "s"}`;
    const heard = n ? `${ports}; the freshest is from ${listWords(freshestNames(gained))}.` : null;
    Net.lastSave = 0;
    if (nb && !nb.hidden) renderNotebook();
    if (place === "market") {
      // spoken by the merchant, after the trade advice
      const lead = st.mult <= 0.5 ? "I will say little more to a captain of your reputation. " : st.mult < 1 ? "Forgive my caution, Captain. " : st.mult >= 1.5 ? "For a trusted captain, I will share what I know. " : "";
      return lead + (n ? `I also have news of ${heard}` : "I have no other news you have not heard.") + tip();
    }
    const h = hubOf(p), hubWords = h >= 0.55 ? "Ships from every coast put in here, and the inn is full of their talk. " : h <= 0.15 ? "Little news reaches a harbour this quiet. " : "";
    return standingWords(st) + hubWords + (place === "round"
        ? (n ? `The round loosens tongues. The sailors have news of ${heard}` : "The round is welcome, but the talk is all news you have heard.")
        : (n ? `The sailors have news of ${heard}` : "The talk here is all news you have already heard.")) + tip();
  }

  // the crew gather some news on their own when "Have crew members ask for news" is on
  function crewAskNews(session, p) {
    session.tradeLedgerAsked ||= {};
    if (session.tradeLedgerAsked.crew) return;
    session.tradeLedgerAsked.crew = true;
    const gained = sampleNews("p:" + p.cityId, p, "crew", portStanding(p).mult, { k: "port", n: portName(p) });
    logGossip({ k: "port", key: p.cityId + "|crew", n: portName(p), who: "The crew" }, gained, true);
    if (gained.length) toast(`The crew brought back news of ${gained.length} port${gained.length === 1 ? "" : "s"} from ${portName(p)}.`);
  }

  const ASK_ACTION = "trade-ledger-ask-news";
  // the inn's two options, the market's "News" button, and the smith visit that notes a specialist
  function installPortNewsOptions() {
    const origView = portDialogueView, origSelect = selectPortDialogueAction, origModes = marketModeOptions;
    // widen the market header's trade-help button so "News" fits (the game sizes it for "?")
    try {
      MARKET_HELP_BUTTON_WIDTH = 40;
      MARKET_UTILITY_SPAN = MARKET_PRICE_BUTTON_WIDTH + MARKET_HELP_BUTTON_WIDTH + MARKET_HEADER_GAP * 2;
      MARKET_HEADER_WIDTH = MARKET_MODE_SWITCH_WIDTH + MARKET_UTILITY_SPAN;
    } catch (e) { warn("market header width", e); }
    marketModeOptions = function () {
      const options = origModes.apply(this, arguments);
      try { return options.map(o => o?.action?.type === "open-market-trade-help" ? { ...o, label: "News", detail: "Trade advice and news" } : o); }
      catch (e) { warn("market news button", e); return options; }
    };
    portDialogueView = function (session) {
      const view = origView.apply(this, arguments);
      try {
        const asked = session.tradeLedgerAsked || {};
        const extra = [];
        const done = { disabled: true, disabledReason: "You have heard all the talk here for now." };
        if (/^equipment/.test(session.nodeId || "")) noteSmith(portById(session.cityId));
        if (session.nodeId === "inn-drink") {
          extra.push(option3("Listen to sailors' talk", { type: ASK_ACTION, place: "inn" }, { iconId: "action:talk", ...(asked.inn ? done : {}) }));
          extra.push(option3(`Buy a round  ${ROUND_COST} db`, { type: ASK_ACTION, place: "round" }, { iconId: "action:buy",
            ...(asked.round ? { disabled: true, disabledReason: "You have already bought a round here." }
              : (gameState.doubloons ?? 0) < ROUND_COST ? { disabled: true, disabledReason: "You cannot afford a round." } : {}) }));
        }
        if (session.nodeId === "market-trade-help" && session.tradeLedgerMarketNews) {
          return { ...view, text: `${view.text}
${session.tradeLedgerMarketNews}` };
        }
        if (extra.length) {
          const options = [...view.options];
          let at = options.length; while (at > 0 && options[at - 1].placement === "port-exit") at--;
          options.splice(at, 0, ...extra);
          return { ...view, options };
        }
      } catch (e) { warn("port news option", e); }
      return view;
    };
    selectPortDialogueAction = function (session, city2, gameState2, economy, portCities2, option4) {
      if (option4?.action?.type === ASK_ACTION) {
        if (option4.disabled) { session.feedback = option4.disabledReason; return { closed: false }; }
        try { const reply = askPortNews(session, city2, option4.action.place); if (reply) session.feedback = reply; } catch (e) { warn("asking for news", e); }
        return { closed: false };
      }
      const result = origSelect.apply(this, arguments);
      // the market "News" button: the merchant gives the trade advice, then the news (once per visit)
      if (option4?.action?.type === "open-market-trade-help" && !session.tradeLedgerAsked?.market) {
        try { session.tradeLedgerMarketNews = askPortNews(session, city2, "market"); } catch (e) { warn("market news", e); }
      }
      return result;
    };
  }

  // ===== "Exchange trade news" in the hail menu of ships at sea =====
  const NEWS_ACTION = "trade-ledger-exchange-news", NEWS_NODE = "trade-ledger-news";
  function exchangeTradeNews(session, ship2) {
    const shipId = session.npcShipId ?? ship2.id;
    const sid = "s:" + shipId;
    const info = hailedShipInfo(shipId);
    const s = info.s || ship2;
    // a ship not yet tracked carries what was known in the port she last left
    if (!Net.holders.has(sid) && s?.currentPort?.cityId) mergeInto(holder(sid), holder("p:" + s.currentPort.cityId), portById(s.currentPort.cityId));
    const theirs = holder(sid), mine = holder("me");
    let shared = 0; for (const [id, e] of mine) { const d = theirs.get(id); if (!d || d.t < e.t) shared++; }
    const via = { k: "ship", n: info.name || "a passing captain", s: info.type || "ship" };
    let shipFaction = null; try { shipFaction = s?.factionId ?? null; } catch {}
    const near = playerPlace();
    const before = tradesNow();
    const gained = sampleNews(sid, near, "ship", standingFor(shipFaction).mult, via);
    logGossip({ k: "ship", key: String(shipId), n: via.n, s: via.s, at: near ? portName(near) : null }, gained, true);
    Net.lastSave = 0;
    let text;
    if (!gained.length) text = "I have no news you have not already heard, Captain.";
    else {
      const n = gained.length;
      text = `Gladly, Captain. I have news of ${n} port${n === 1 ? "" : "s"}; the freshest is from ${listWords(freshestNames(gained))}.` + newsVerdict(before, gained, null);
    }
    session.tradeLedgerNews = { text, feedback: shared ? `You shared news of ${shared} port${shared === 1 ? "" : "s"}.` : null };
    session.nodeId = NEWS_NODE; session.selectedIndex = 0;
    if (nb && !nb.hidden) renderNotebook();
  }
  // "Exchange trade news" in the hail menu, and the page that shows the captain's reply
  function installHailOption() {
    const origView = shipDialogueView, origSelect = selectShipDialogueOption;
    shipDialogueView = function (session, ship2, gameState2, context) {
      if (session?.nodeId === NEWS_NODE) {
        session.nodeId = "root";
        let base; try { base = origView.apply(this, arguments); } finally { session.nodeId = NEWS_NODE; }
        const news = session.tradeLedgerNews || { text: "", feedback: null };
        return { ...base, expressionId: "attentive", text: news.text, feedback: news.feedback, feedbackTone: undefined, options: [option3("Fair winds", { type: "close" })] };
      }
      const view = origView.apply(this, arguments);
      try {
        const role = ship2?.roleLabel || "Merchant";
        if (session?.nodeId === "root" && !session.hostileHail && !session.attackReason && role !== "Pirate" && Array.isArray(view.options) && view.options.some(o => o?.action?.type === "close")) {
          const options = [...view.options];
          options.splice(1, 0, option3("Exchange trade news", { type: NEWS_ACTION }, { iconId: "action:talk" }));
          return { ...view, options };
        }
      } catch (e) { warn("hail option", e); }
      return view;
    };
    selectShipDialogueOption = function (session, ship2, optionIndex = session.selectedIndex, gameState2 = null) {
      try {
        const selected = shipDialogueView(session, ship2, gameState2).options[optionIndex];
        if (selected?.action?.type === NEWS_ACTION) { exchangeTradeNews(session, ship2); return { closed: false, action: null }; }
      } catch (e) { warn("trade news exchange", e); }
      return origSelect.apply(this, arguments);
    };
  }

  // ===== The notebook as a tab of the game's own captain menu (the top-right button) =====
  const TAB_ID = "trade-notebook";
  let tabOpen = false, dockRaf = 0;
  function installCaptainTab() {
    const actions = [...CAPTAIN_MENU_ACTIONS];
    const nav = actions.findIndex(a => a.id === "navigation");
    actions.splice(nav >= 0 ? nav + 1 : actions.length - 1, 0, Object.freeze({ id: TAB_ID, labelText: "Trade notebook", iconId: "action:letter" }));
    CAPTAIN_MENU_ACTIONS = Object.freeze(actions);
    CAPTAIN_MENU_RETURN_INDEX = CAPTAIN_MENU_ACTIONS.length;
    CAPTAIN_MENU_CONTROL_COUNT = CAPTAIN_MENU_ACTIONS.length + 1;
    // In a wide window the game stacks the tabs down a side rail and wants each at least 20px tall (a fixed number
    // in captainNotebookLayout). On the game's 256px-high canvas its own 10 tabs fill that exactly, so any added tab
    // fails. Lay the rail out with shorter tabs instead; if other mods add so many that even 12px will not fit,
    // use the game's own bottom tab row. This works for any number of added tabs, from this mod or others.
    const origLayout = captainNotebookLayout;
    captainNotebookLayout = function (args) {
      try { return origLayout.apply(this, arguments); }
      catch (e) {
        if (!/too short for \d+ tabs/.test(e?.message || "")) throw e;
        const { panel, actionCount, desiredRailWidth } = args;
        const railWidth = Math.max(78, Math.min(desiredRailWidth, Math.min(panel.w - 104, Math.floor(panel.w * 0.46))));
        const tabHeight = Math.floor((panel.h - 12 - (actionCount - 1) - 2 - 14) / actionCount);
        if (tabHeight < 12) return origLayout.call(this, { ...args, placement: "bottom" });
        return Object.freeze({
          placement: "side", tabHeight,
          rail: Object.freeze({ x: panel.x, y: panel.y, w: railWidth, h: panel.h }),
          page: Object.freeze({ x: panel.x + railWidth, y: panel.y, w: panel.w - railWidth, h: panel.h }),
          tabs: Object.freeze(Array.from({ length: actionCount }, (_, i) => Object.freeze({ x: panel.x + 4, y: panel.y + 6 + i * (tabHeight + 1), w: railWidth - 3, h: tabHeight }))),
          status: Object.freeze({ x: panel.x + 4, y: panel.y + panel.h - 6 - 14, w: railWidth - 8, h: 14 }),
        });
      }
    };
    const origActive = captainNotebookActiveActionId, origClosePages = closeCaptainNotebookPages, origActivate = activateCaptainMenuSelection;
    captainNotebookActiveActionId = function () { return tabOpen && captainMenu.isOpen ? TAB_ID : origActive.apply(this, arguments); };
    closeCaptainNotebookPages = function () { setTabOpen(false); return origClosePages.apply(this, arguments); };
    activateCaptainMenuSelection = function (index) {
      if (CAPTAIN_MENU_ACTIONS[index]?.id !== TAB_ID) return origActivate.apply(this, arguments);
      closeCaptainNotebookPages();
      captainMenu.mapEdit = { kind: "browse" }; captainMenu.selectedIndex = index; captainMenu.focusRegion = "page";
      setTabOpen(true);
      dirty = true;
      return true;
    };
  }
  function setTabOpen(open) {
    if (open === tabOpen && (!open || (nb && !nb.hidden))) return;
    tabOpen = open;
    if (open) {
      adviceCache = null; // fresh trade terms each time the notebook is opened
      if (!nb) buildNotebook();
      nb.classList.add("nb-docked");
      dockNotebook();
      nb.hidden = false;
      renderNotebook();
      cancelAnimationFrame(dockRaf);
      const follow = () => { if (!tabOpen) return; if (!captainMenu.isOpen) { setTabOpen(false); return; } dockNotebook(); dockRaf = requestAnimationFrame(follow); };
      dockRaf = requestAnimationFrame(follow);
    } else {
      cancelAnimationFrame(dockRaf);
      if (nb && nb.classList.contains("nb-docked")) { nb.hidden = true; nb.classList.remove("nb-docked"); nb.removeAttribute("style"); }
    }
  }
  // lay the notebook over the page area of the captain menu (runs every frame while open, so it
  // only works out the menu's layout and moves the notebook when the window or the menu changes)
  let dockKey = "";
  function dockNotebook() {
    try {
      const r = canvas.getBoundingClientRect();
      const frameKey = `${SCREEN_W}x${SCREEN_H}|${optionsMenu.isOpen && optionsMenu.view}|${CAPTAIN_MENU_ACTIONS.length}`;
      const key = `${frameKey}|${r.left},${r.top},${r.width},${r.height}`;
      if (key === dockKey && nb.style.width) return;
      dockKey = key;
      const page = captainNotebookFrame().notebook.page;
      const sx = r.width / SCREEN_W, sy = r.height / SCREEN_H, inset = 3;
      Object.assign(nb.style, { left: `${r.left + (page.x + inset) * sx}px`, top: `${r.top + (page.y + inset) * sy}px`, width: `${(page.w - inset * 2) * sx}px`, height: `${(page.h - inset * 2) * sy}px` });
    } catch (e) { warn("docking notebook", e); }
  }
  // open the notebook tab of the captain menu; false if the menu cannot be opened now
  function openNotebookTab() {
    try {
      if (!captainMenu.isOpen) openCaptainMenu();
      if (!captainMenu.isOpen) return false;
      activateCaptainMenuSelection(CAPTAIN_MENU_ACTIONS.findIndex(a => a.id === TAB_ID));
      return tabOpen;
    } catch (e) { warn("opening notebook tab", e); return false; }
  }

  const activeOpen = () => !!(nb && !nb.hidden);
  function openView(force) {
    const open = activeOpen();
    const show = force ?? !open;
    if (!show) {
      if (tabOpen) { try { closeCaptainNotebook(); } catch { setTabOpen(false); } }
      if (nb && !nb.hidden) toggleNotebook(false); return;
    }
    if (!openNotebookTab()) toggleNotebook(true);
  }

  // ===== Notebook key: a "Trade notebook" row in the game's Options > Key mapping =====
  // The game only accepts saved key bindings that match its own list of actions exactly, so the
  // notebook's key is kept in the mod's own storage and left out of what the game saves. That way
  // removing the mod never breaks the game's bindings.
  const NB_ACTION = "trade-notebook", NB_KEYS = "mnr-trade-ledger-keys", NB_DEFAULT = ["KeyT", null];
  let gameKeyCatalog = null; // the game's own [definitions, by id], while ours is in use
  function addNotebookAction() {
    gameKeyCatalog = [KEY_ACTION_DEFINITIONS, KEY_ACTION_BY_ID];
    const defs = [...KEY_ACTION_DEFINITIONS], at = defs.findIndex(d => d.id === KEY_ACTION.POLITICS);
    defs.splice(at < 0 ? defs.length : at + 1, 0, action(NB_ACTION, "TRADE NOTEBOOK", NB_DEFAULT));
    KEY_ACTION_DEFINITIONS = Object.freeze(defs);
    KEY_ACTION_BY_ID = new Map(defs.map(d => [d.id, d]));
  }
  function withGameCatalog(fn) {
    const ours = [KEY_ACTION_DEFINITIONS, KEY_ACTION_BY_ID];
    [KEY_ACTION_DEFINITIONS, KEY_ACTION_BY_ID] = gameKeyCatalog;
    try { return fn(); } finally { [KEY_ACTION_DEFINITIONS, KEY_ACTION_BY_ID] = ours; }
  }
  // These are game function declarations, so they can be replaced now, before the game boots.
  {
    const origLoad = loadKeyBindings, origSave = saveKeyBindings, origText = uiText;
    loadKeyBindings = function () {
      const base = origLoad.apply(this, arguments); // the game's own bindings, checked against its own list
      try {
        addNotebookAction();
        let mine = NB_DEFAULT;
        try { const v = JSON.parse(localStorage.getItem(NB_KEYS)); if (Array.isArray(v) && v.length === 2) mine = v; } catch {}
        const taken = new Set(Object.values(base.actions).flat());
        return validateKeyBindings({ version: base.version, actions: { ...base.actions, [NB_ACTION]: mine.map(k => k && !taken.has(k) ? k : null) } });
      } catch (e) {
        warn("notebook key", e);
        if (gameKeyCatalog) { [KEY_ACTION_DEFINITIONS, KEY_ACTION_BY_ID] = gameKeyCatalog; gameKeyCatalog = null; }
        return base;
      }
    };
    saveKeyBindings = function (storage, bindings) {
      const mine = bindings?.actions?.[NB_ACTION];
      if (!gameKeyCatalog || !mine) return origSave.apply(this, arguments);
      try { localStorage.setItem(NB_KEYS, JSON.stringify(mine)); } catch {}
      const { [NB_ACTION]: _, ...actions } = bindings.actions;
      return withGameCatalog(() => origSave.call(this, storage, { ...bindings, actions }));
    };
    uiText = function (key) { return key === `options.keyMapping.action.${NB_ACTION}` ? "TRADE NOTEBOOK" : origText.apply(this, arguments); };
  }
  window.addEventListener("keydown", e => {
    if (activeOpen() && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); openView(false); return; }
    if (!gameKeyCatalog || e.repeat) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""))) return;
    try {
      if (optionsMenu.isOpen || !gameReady() || keyActionForEvent(keyBindings, e) !== NB_ACTION) return;
      // like the game's own menu keys: only while sailing a voyage (not on the title screen), or to close it again
      if (!activeOpen() && !captainMenu.isOpen && !captainMenuButtonIsAvailable()) return;
      e.preventDefault(); e.stopImmediatePropagation();
      openView();
    } catch {}
  }, true);

  // ===== Start-up and debug handle =====
  { const style = document.createElement("style"); style.textContent = css() + nbCss(); (document.head || document.documentElement).appendChild(style); }
  setInterval(() => { try { netTick(); } catch (e) { warn("network tick", e); } }, 2000);
  window.__TRADE_LEDGER__ = { version: VERSION, Net, openView, news: { Net, hubOf, townAtTile, trimFor, talkProfit, reportPrices, livePrices, serialize, deserialize, trimHeldNews, knownMarkets, allPorts, portById, roughKm } };
  log(`v${VERSION} loaded`);
})();
