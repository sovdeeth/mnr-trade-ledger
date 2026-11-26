// Sail keys for Marque & Reprisal (separate from the Trade Ledger; build with --with=sail-keys).
// With relative controls, W sets more sail and S less, one step at a time, without wrapping round.
// Not on oared ships, where W and S row, nor with absolute controls, where they steer north and south.
(() => {
  "use strict";
  const SAIL_ORDER = ["furled", "reefed", "full"];
  window.addEventListener("keydown", e => {
    if (e.code !== "KeyW" && e.code !== "KeyS") return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""))) return;
    try {
      const key = keyActionForEvent(keyBindings, e);
      if (key !== KEY_ACTION.STEER_UP && key !== KEY_ACTION.STEER_DOWN) return;
      if (optionsMenu.controlScheme !== CONTROL_SCHEME_RELATIVE) return;
      if (shipCanUseOars(currentPlayerEffectiveShipStats())) return;
      const control = playerSailControl({ source: "sailing" });
      if (!control || control.anchored) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      const i = SAIL_ORDER.indexOf(control.setting), up = e.code === "KeyW";
      if (i < 0 || (up && i === SAIL_ORDER.length - 1) || (!up && i === 0)) return;
      cyclePlayerSails({ source: "sailing", direction: up ? -1 : 1 }); // the game's order is full, reefed, furled: +1 is less sail
    } catch (err) { console.warn("[SailKeys]", err); }
  }, true);
})();
