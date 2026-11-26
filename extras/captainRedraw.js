// Captain redraws for Marque & Reprisal (separate from the Trade Ledger; build with --with=captain-redraw).
// The game allows one redraw, from a six-card deck dealt once. Here every redraw deals a fresh deck around
// the pair on screen, so the button never runs out, and dropdowns over the cards filter the new captains
// by start area, ship, skill and sex.
(() => {
  "use strict";
  const warn = (...a) => console.warn("[CaptainRedraw]", ...a);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  {
    const style = document.createElement("style");
    style.textContent = `
@font-face{font-family:"TLGalmuri";src:url("assets/fonts/Galmuri11.woff2") format("woff2");}
#tl-redraw{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483600;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;justify-content:center;max-width:calc(100vw - 32px);padding:6px 12px;background:#efe1bd;color:#3a2a18;border:2px solid #6b4a2b;font:13px "TLGalmuri",monospace}
#tl-redraw[hidden]{display:none}
#tl-redraw select{font:inherit;color:inherit;background:#fbf3dc;border:1px solid #6b4a2b;margin-left:4px}
#tl-redraw .tl-rn:empty{display:none}
#tl-redraw .tl-rn{color:#8a2a1a}
`;
    (document.head || document.documentElement).appendChild(style);
  }
  const REDRAW_KEY = "marque-and-reprisal.trade-ledger.redraw";
  const AREA_LABELS = { "northern-europe": "Northern Europe", mediterranean: "Mediterranean", india: "India and the Gulf", "east-asia": "East Asia", "southeast-asia": "Southeast Asia" };
  const MATCH_BUDGET = 8000;   // captains generated per redraw before giving up on the filter
  const redrawPick = (() => { try { const v = JSON.parse(localStorage.getItem(REDRAW_KEY) || "{}"); return { area: v.area || "", ship: v.ship || "", skill: v.skill || "", sex: v.sex || "" }; } catch { return { area: "", ship: "", skill: "", sex: "" }; } })();
  let redrawNote = "";
  function starterShipSlugs() {
    const out = new Set([FUSTA_SLUG, "felucca", "fishing-lugger", JAPANESE_SEKIBUNE_SLUG, JAPANESE_KOBAYA_SLUG, JAPANESE_UMI_BUNE_SLUG, JOSEON_HYEOPSEON_SLUG]);
    for (const m of [PLAYER_STARTER_SHIPS, PLAYER_WHALING_STARTER_SHIPS, PLAYER_ARMED_STARTER_SHIPS, PLAYER_MEDIUM_COMBAT_STARTER_SHIPS]) for (const v of Object.values(m)) out.add(v);
    out.add("xebec");
    return [...out].map(slug => { let label = slug; try { label = shipLabelForSlug(slug); } catch {} return { slug, label }; }).sort((a, b) => a.label.localeCompare(b.label));
  }
  function captainSkills() {
    try { return CHARACTER_SKILLS.filter(k => k.assignable !== false).map(k => ({ id: k.id, label: k.label || k.name || k.id })).sort((a, b) => a.label.localeCompare(b.label)); } catch { return []; }
  }
  function choiceMatches(choice) {
    const ch = choice.profile.character;
    if (redrawPick.area && choice.profile.startArea !== redrawPick.area) return false;
    if (redrawPick.sex && (ch.sex || ch.gender) !== redrawPick.sex) return false;
    if (redrawPick.skill && !(ch.skillIds || []).includes(redrawPick.skill)) return false;
    if (redrawPick.ship) { try { if (startingShipSlugForCaptainChoice(choice) !== redrawPick.ship) return false; } catch { return false; } }
    return true;
  }
  function dealCaptainDeck() {
    const ports = newVoyageStartPorts, portWeights = npcFleetOriginWeightsForPorts(ports);
    const make = () => { const identityKey = randomPlayerCharacterIdentitySeed(); return { identityKey, profile: generatePlayerStartingProfile({ identityKey, ports, portWeights, manifest: characterPortraitManifest, usedNames: new Set() }) }; };
    const filtered = !!(redrawPick.area || redrawPick.ship || redrawPick.skill || redrawPick.sex);
    let deck;
    if (!filtered) deck = createCaptainCandidateDeck(newVoyageCaptainChoices, make);
    else {
      // the game's deck also bars the portraits and home ports of the pair on screen,
      // which can leave a narrow filter with nothing to draw; only identities must differ here
      const ids = new Set(newVoyageCaptainChoices.map(c => c.profile.character.id)), keys = new Set(newVoyageCaptainChoices.map(c => c.identityKey));
      const found = [], spare = [];
      for (let n = 0; n < MATCH_BUDGET && found.length < 4; n++) {
        const c = make(), id = c.profile.character.id;
        if (ids.has(id) || keys.has(c.identityKey)) continue;
        if (choiceMatches(c)) { found.push(Object.freeze(c)); ids.add(id); keys.add(c.identityKey); }
        else if (spare.length < 4) { spare.push(Object.freeze(c)); ids.add(id); keys.add(c.identityKey); }
      }
      deck = Object.freeze([...newVoyageCaptainChoices, ...found, ...spare].slice(0, 6));
      if (deck.length !== 6) throw new Error("could not deal six captains");
    }
    const onScreen = new Set(newVoyageCaptainChoices.map(c => c.profile.character.id));
    const fresh = deck.filter(c => !onScreen.has(c.profile.character.id)), hits = fresh.filter(choiceMatches).length;
    redrawNote = !filtered || hits >= 2 ? "" : hits === 0 ? "No captains match. This draw ignores the filter." : "Only one new captain matches.";
    newVoyageCaptainDeck = deck;
    return !filtered || hits >= 2;
  }
  {
    // pick matching captains first when the game draws two from the deck
    const origReplace = replacementCaptainChoices;
    replacementCaptainChoices = function (choices, deck, randomValue) {
      const picked = origReplace.apply(this, arguments);
      try {
        if (!(redrawPick.area || redrawPick.ship || redrawPick.skill || redrawPick.sex)) return picked;
        const gone = new Set(choices.map(c => c.profile.character.id));
        const pool = deck.filter(c => !gone.has(c.profile.character.id));
        const good = pool.filter(choiceMatches), rest = pool.filter(c => !good.includes(c));
        const out = [];
        for (const src of [good, rest]) while (out.length < 2 && src.length) {
          // prefer a second card that does not share the first one's portrait or home port
          let pool2 = src;
          if (out.length === 1) { const a = out[0].profile; const differ = src.filter(c => c.profile.character.sourceId !== a.character.sourceId && c.profile.homePort.cityId !== a.homePort.cityId); if (differ.length) pool2 = differ; }
          const pick = pool2[Math.floor(randomValue() * pool2.length)];
          out.push(pick); src.splice(src.indexOf(pick), 1);
        }
        return out.length === 2 ? Object.freeze(out) : picked;
      } catch { return picked; }
    };
    const origPrepare = prepareCaptainRedraw;
    prepareCaptainRedraw = function (selection) {
      try { if (selection?.view?.kind === "redraw-confirm" && newVoyageCaptainChoices.length === 2) for (let tries = 0; tries < 3 && !dealCaptainDeck(); tries++); } catch (e) { warn("captain redraw", e); }
      return origPrepare.apply(this, arguments);
    };
    const origFinish = finishCaptainRedraw;
    finishCaptainRedraw = function (selection) {
      const r = origFinish.apply(this, arguments);
      try { if (selection?.view?.kind === "choices" && captainRedraw?.kind === "spent") { captainRedraw = { kind: "available" }; dirty = true; } } catch (e) { warn("captain redraw", e); }
      return r;
    };
  }
  // the two dropdowns, shown over the captain cards
  let redrawBox = null;
  function redrawControls() {
    let sel = null; try { sel = rootSession.startMenu?.captainSelection; } catch {}
    const show = !!sel && (!sel.draw || sel.draw.sequence?.phase === "complete") && ["choices", "redraw-confirm"].includes(sel.view?.kind);
    if (!show) { if (redrawBox) redrawBox.hidden = true; return; }
    if (!redrawBox) {
      redrawBox = document.createElement("div"); redrawBox.id = "tl-redraw";
      const ships = starterShipSlugs();
      redrawBox.innerHTML = `<label>Start in <select data-k="area"><option value="">anywhere</option>${Object.entries(AREA_LABELS).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>` +
        `<label>Ship <select data-k="ship"><option value="">any</option>${ships.map(s => `<option value="${esc(s.slug)}">${esc(s.label)}</option>`).join("")}</select></label>` +
        `<label>Skill <select data-k="skill"><option value="">any</option>${captainSkills().map(k => `<option value="${esc(k.id)}">${esc(k.label)}</option>`).join("")}</select></label>` +
        `<label>Captain <select data-k="sex"><option value="">any</option><option value="female">woman</option><option value="male">man</option></select></label><span class="tl-rn"></span>`;
      for (const s of redrawBox.querySelectorAll("select")) {
        s.value = redrawPick[s.dataset.k];
        s.addEventListener("change", () => { redrawPick[s.dataset.k] = s.value; redrawNote = ""; try { localStorage.setItem(REDRAW_KEY, JSON.stringify(redrawPick)); } catch {} s.blur(); });
        for (const t of ["keydown", "keyup"]) s.addEventListener(t, e => e.stopPropagation());
      }
      for (const t of ["pointerdown", "mousedown", "click"]) redrawBox.addEventListener(t, e => e.stopPropagation());
      document.body.appendChild(redrawBox);
    }
    redrawBox.hidden = false;
    redrawBox.querySelector(".tl-rn").textContent = redrawNote;
  }
  setInterval(() => { try { redrawControls(); } catch {} }, 250);
})();
