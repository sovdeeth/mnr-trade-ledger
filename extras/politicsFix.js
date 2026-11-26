// Politics page fix for Marque & Reprisal (separate from the Trade Ledger; build with --with=politics-fix).
// A voyage starts with the Burgundian Netherlands holding the Imperial crown. If the player conquers that
// faction out of existence, the game never vacates the office and the Politics page fails to build.
// This vacates it the way the game does when an Emperor dies with no King of the Romans: it records the
// vacancy and calls an election among the surviving candidates.
(() => {
  "use strict";
  function vacateFallenEmperor() {
    const m = gameState?.relations?.imperial, fallen = gameState?.memory?.conquest?.collapsedFactionIds;
    if (!m || !Array.isArray(fallen) || m.emperorOfficeVacant || !fallen.includes(m.emperorFactionId)) return;
    const now = Math.floor(weatherClockMinutes);
    m.emperorOfficeVacant = true;
    recordHistory(m, freezeEvent({ kind: "imperial-vacancy", simMinute: now, previousEmperorFactionId: m.emperorFactionId, previousEmperorRulerId: m.emperorRulerId, previousEmperorRulerName: m.emperorRulerName, source: "ruler-succession" }));
    const candidateFactionIds = SUCCESSION_ELECTION_CANDIDATE_IDS.filter(id => !fallen.includes(id));
    if (m.pendingElection === null && candidateFactionIds.length >= 2)
      conveneImperialElection(m, { office: IMPERIAL_ELECTION_OFFICE_EMPEROR, candidateFactionIds, convenedMinute: now, electionMinute: now + IMPERIAL_SUCCESSION_ELECTION_DELAY_DAYS * 24 * 60, source: "imperial-vacancy" });
    console.log(`[PoliticsFix] The Imperial crown fell vacant with the house of ${m.emperorFactionId}.`);
    setTimeout(() => { try { saveVoyageNow("imperial crown fell vacant"); } catch {} }, 0);
  }
  // Check every 2 seconds, and just before the Politics page is built. The game's variables
  // do not exist yet when this file loads, so reading them throws until a game is running.
  let hooked = false;
  setInterval(() => {
    try {
      if (!gameState?.relations) return;
      if (!hooked) {
        hooked = true;
        const orig = buildPoliticsView;
        buildPoliticsView = function () { try { vacateFallenEmperor(); } catch (e) { console.warn("[PoliticsFix]", e); } return orig.apply(this, arguments); };
      }
      vacateFallenEmperor();
    } catch {}
  }, 2000);
})();
