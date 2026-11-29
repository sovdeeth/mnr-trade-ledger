#!/usr/bin/env node
// Trade Ledger build / installer for Marque & Reprisal.
//
//   node build.mjs                 build the Mods-menu overlay pack and install it in the Mods folder
//   node build.mjs --patch         patch the installed game directly (keeps your normal saves & achievements)
//   node build.mjs --unpatch       restore the original game bundle after --patch
//   node build.mjs --check         only verify that this game build is compatible
//
// Options: --game="<path to Marque & Reprisal folder>"  --mods="<mods folder>"  --out=<dir>
//          --with=sail-keys,politics-fix,captain-redraw   also add these small fixes from extras/
//          --reset-news   the first saved voyage loaded with this build starts its news over, once
//          --bundle=<file>   write the patched game bundle there instead (for testing), touching nothing else

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as acorn from "acorn";

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.length ? v.join("=") : true]; }));
const GAME = args.game || "E:\\SteamLibrary\\steamapps\\common\\Marque & Reprisal";
const DIST = join(GAME, "resources", "dist");
const BUNDLE = join(DIST, "src", "bootstrap.js");
const BACKUP = BUNDLE + ".tradeledger-backup";
const MODS = args.mods || join(process.env.APPDATA || join(process.env.HOME || "", ".config"), "marque-and-reprisal-steam-host", "mods");
const PACK_ID = "tradeledger.ledger";
const PACK_VERSION = JSON.parse(readFileSync(join(here, "package.json"), "utf8")).version;
const MARKER = "/* TRADE-LEDGER-MOD */", END_MARKER = "/* END-TRADE-LEDGER-MOD */";

// Game identifiers the mod relies on. If an update renames any, the build stops here.
const REQUIRED = [
  "gameState", "worldEconomy", "weatherClockMinutes", "ship", "dialogueState", "npcSeaRoutes", "portCities",
  "TRADE_GOODS", "FRESH_WATER_GOOD_ID", "HARDTACK_GOOD_ID",
  "playerAccessiblePortCities", "playDiscoverySuccessSound", "citySiteIsRuined", "cityLabelText2", "requiredPortState", "sailingDistanceBetweenPorts",
  "quoteTransactionAtStock", "applyTransactionPriceMultiplier", "speciePriceMultiplier", "speciePriceMultiplierAtSpecie", "MINT_FEE_RATE", "portGoodIsListedForSale",
  "portMintsGood", "playerTradeAdviceByCity", "playerTradeTermsForGoods", "latLonToDirection4", "cargoFree", "tradeGoodById", "saveVoyageNow",
  // show on chart
  "minimap", "CAPTAIN_CHART_ZOOM_LEVELS",
  // trade marks and Bound for
  "addCustomNavigationWaypoint", "customNavigationMenuEntries", "navigationMenuEntries",
  // captain's notebook
  "greatCircleDistanceKm", "compassDirectionBetween", "playerStandingForReputation", "escapeHtml", "gameCalendarDateAtMinute", "shipLabelForProse", "npcShipCaptains",
  // hail menu option and held cargo
  "shipDialogueView", "selectShipDialogueOption", "option3", "cargoCostBasis", "removablePlayerCargo", "activeQuestCargoReservedQuantities",
  // asking for news in port, standing
  "portDialogueView", "selectPortDialogueAction", "marketModeOptions", "factionReputation", "tradeReputationFactionId", "recordLedgerEntry",
  // a wider market News button
  "MARKET_HELP_BUTTON_WIDTH", "MARKET_UTILITY_SPAN", "MARKET_PRICE_BUTTON_WIDTH", "MARKET_HEADER_GAP",
  // ports page: smiths and shipyards
  "worldEconomyHasShipyardPort", "shipyardListings", "shipyardAtPort", "equipmentSpecialistAtPort", "EQUIPMENT_STOCK_CANNON", "EQUIPMENT_STOCK_FISHING_NET", "EQUIPMENT_STOCK_WHALE_HARPOON",
  // notebook tab in the captain menu
  "captainMenu", "CAPTAIN_MENU_ACTIONS", "CAPTAIN_MENU_RETURN_INDEX", "CAPTAIN_MENU_CONTROL_COUNT", "captainNotebookActiveActionId", "closeCaptainNotebookPages",
  "activateCaptainMenuSelection", "captainNotebookFrame", "captainNotebookLayout", "openCaptainMenu", "closeCaptainNotebook", "canvas", "SCREEN_W", "SCREEN_H", "dirty",
  // the notebook key in Options > Key mapping
  "keyActionForEvent", "keyBindings", "KEY_ACTION", "KEY_ACTION_DEFINITIONS", "KEY_ACTION_BY_ID", "action", "loadKeyBindings", "saveKeyBindings", "validateKeyBindings", "uiText", "optionsMenu", "captainMenuButtonIsAvailable",
  // news carried by land carts
  "landTradeSystem",
];
// Small fixes kept apart from the Trade Ledger, added only with --with=<name>,<name>.
const EXTRAS = {
  "sail-keys": { file: "sailKeys.js", required: ["keyActionForEvent", "keyBindings", "KEY_ACTION", "optionsMenu", "CONTROL_SCHEME_RELATIVE", "shipCanUseOars", "currentPlayerEffectiveShipStats", "playerSailControl", "cyclePlayerSails"] },
  "politics-fix": { file: "politicsFix.js", required: ["gameState", "weatherClockMinutes", "saveVoyageNow", "buildPoliticsView", "recordHistory", "freezeEvent", "conveneImperialElection", "IMPERIAL_ELECTION_OFFICE_EMPEROR", "SUCCESSION_ELECTION_CANDIDATE_IDS", "IMPERIAL_SUCCESSION_ELECTION_DELAY_DAYS"] },
  "river-pilot": { file: "riverPilot.js", required: ["inputCommandForShip", "ship", "localLayout", "chart", "camera", "pointerSteeringInputVector", "currentPlayerSteeringIntent",
    "playerHasCombatEngagement", "vectorLength2", "SHIP_MIN_SLIDE_SPEED_RAD", "SHIP_ROWING_MODE_IDLE", "shipNavigabilityAtLocalPoint", "cameraSpaceHeadingForShip",
    "tangentToScreenDirection", "screenDirectionToTangent", "riverGatewayDirectionAtLocalPoint", "riverCenterlineInfosAtLocalPoint", "PIXELS_PER_RADIAN", "anchored", "gameState", "SHIP_SAIL_SETTING", "lastFrameMs", "localNavigationKindAtPoint"] },
  "captain-redraw": { file: "captainRedraw.js", required: ["finishCaptainRedraw", "captainRedraw", "newVoyageCaptainChoices", "newVoyageCaptainDeck", "newVoyageStartPorts", "npcFleetOriginWeightsForPorts",
    "createCaptainCandidateDeck", "randomPlayerCharacterIdentitySeed", "generatePlayerStartingProfile", "characterPortraitManifest", "prepareCaptainRedraw", "rootSession", "startingShipSlugForCaptainChoice",
    "shipLabelForSlug", "FUSTA_SLUG", "JAPANESE_SEKIBUNE_SLUG", "JAPANESE_KOBAYA_SLUG", "JAPANESE_UMI_BUNE_SLUG", "JOSEON_HYEOPSEON_SLUG", "PLAYER_STARTER_SHIPS", "PLAYER_WHALING_STARTER_SHIPS",
    "PLAYER_ARMED_STARTER_SHIPS", "PLAYER_MEDIUM_COMBAT_STARTER_SHIPS", "CHARACTER_SKILLS", "replacementCaptainChoices", "dirty"] },
};
const extras = typeof args.with === "string" ? args.with.split(",").filter(Boolean) : [];
for (const x of extras) if (!EXTRAS[x]) { console.error(`ERROR: unknown extra "${x}" (known: ${Object.keys(EXTRAS).join(", ")})`); process.exit(1); }
for (const x of extras) for (const n of EXTRAS[x].required) if (!REQUIRED.includes(n)) REQUIRED.push(n);

const die = msg => { console.error("ERROR: " + msg); process.exit(1); };

// The installed bundle without this mod's block. Only our own block is cut out, so changes other
// mods or patchers made to the bundle (before or after ours) are kept.
function originalBundle() {
  if (!existsSync(BUNDLE)) die(`Game bundle not found: ${BUNDLE}\nPass --game="<install folder>"`);
  const buf = readFileSync(BUNDLE), text = buf.toString("utf8");
  const start = text.indexOf(MARKER);
  if (start < 0) {
    if (existsSync(BACKUP)) {
      // Steam replaced the bundle (update / verify): the old backup belongs to a previous build.
      rmSync(BACKUP);
      console.log("Removed a stale backup left from a previous game build.");
    }
    return buf;
  }
  const end = text.indexOf(END_MARKER, start);
  if (end < 0) {
    // patched by an older version of this tool, which had no end marker: only the backup is safe
    if (!existsSync(BACKUP)) die("The installed bundle is patched but the backup is missing. Use Steam > Verify integrity of game files.");
    return readFileSync(BACKUP);
  }
  let stop = end + END_MARKER.length;
  if (text[stop] === "\n") stop++;
  return Buffer.from(text.slice(0, start) + text.slice(stop), "utf8");
}

function checkCompatibility(src) {
  process.stdout.write("Parsing game bundle (this takes a few seconds)... ");
  const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module" });
  const top = new Set();
  for (const n of ast.body) {
    if (n.type === "FunctionDeclaration") top.add(n.id.name);
    if (n.type === "VariableDeclaration") for (const d of n.declarations) if (d.id.type === "Identifier") top.add(d.id.name);
  }
  const missing = REQUIRED.filter(n => !top.has(n));
  console.log("done");
  if (missing.length) die(`This game build is not compatible (missing: ${missing.join(", ")}). The mod needs updating.`);
  console.log(`Compatible: all ${REQUIRED.length} game hooks found.`);
}

// the Trade Ledger and any extras, as one script
function modSource() {
  if (extras.length) console.log(`With: ${extras.join(", ")}`);
  // --reset-news: the first voyage loaded with this build starts its news over, once (the token makes it one-off)
  const reset = args["reset-news"] ? `window.__TRADE_LEDGER_RESET__ = "${Date.now()}";\n` : "";
  if (reset) console.log("This build starts the news of the first saved voyage it loads over, once.");
  return reset + [join(here, "src", "tradeLedger.js"), ...extras.map(x => join(here, "extras", EXTRAS[x].file))]
    .map(f => readFileSync(f, "utf8")).join("\n;\n");
}

function patchedBundle(orig) {
  const mod = modSource();
  // Prepend: the game's boot sequence ends in a long top-level await, so code after
  // it would run late. Our code only touches game state lazily, after the game starts.
  return Buffer.concat([Buffer.from(`${MARKER}\n${mod}\n;\n${END_MARKER}\n`, "utf8"), orig]);
}

// The Mods-menu pack carries none of the game's files. Its start page (src/loader.html) reads the installed
// game's page and code at launch and puts the mod in front of the code, so game updates do not break the pack.
// It checks the hooks in hooks.json at each launch and starts the game without the mod if any are gone.
// An overlay must name at least one base file it depends on; a game file that must be absent always matches.
function writePack(outDir) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, "game", "trade-ledger"), { recursive: true });
  mkdirSync(join(outDir, "locales"), { recursive: true });
  copyFileSync(join(here, "src", "loader.html"), join(outDir, "game", "trade-ledger.html"));
  writeFileSync(join(outDir, "game", "trade-ledger", "mod.js"), modSource());
  writeFileSync(join(outDir, "game", "trade-ledger", "hooks.json"), JSON.stringify(REQUIRED) + "\n");
  writeFileSync(join(outDir, "conversion.json"), JSON.stringify({
    mode: "overlay", entry: "trade-ledger.html",
    baseFiles: [{ path: "trade-ledger/mod.js", sha256: null }],
  }, null, 2) + "\n");
  writeFileSync(join(outDir, "locales", "en.json"), JSON.stringify({ [`${PACK_ID}:name`]: "Trade Ledger" }, null, 2) + "\n");
  writeFileSync(join(outDir, "pack.json"), JSON.stringify({
    schemaVersion: 2, contentApiVersion: 1, id: PACK_ID, version: PACK_VERSION, nameKey: `${PACK_ID}:name`,
    dependencies: [], tags: ["Trade", "Interface"],
    files: { entries: { "full-conversion": ["conversion.json"] }, locales: { en: "locales/en.json" },
      resources: ["game/trade-ledger.html", "game/trade-ledger/mod.js", "game/trade-ledger/hooks.json"] },
  }, null, 2) + "\n");
}

async function validatePack(dir) {
  const kitPath = join(GAME, "resources", "app", "workshop-content-kit.cjs");
  if (!existsSync(kitPath)) { console.log("(game's pack validator not found; skipping validation)"); return; }
  const kit = createRequire(import.meta.url)(kitPath);
  await kit.readContentPackDirectory(dir);
  console.log("Pack passes the game's own Mods validator.");
}

const orig = originalBundle();
const rev = readFileSync(join(DIST, "src", "buildEdition.js"), "utf8").match(/BUILD_REVISION = "([0-9a-f]+)"/)?.[1];
console.log(`Game build revision: ${rev ?? "unknown"}`);

if (args.unpatch) {
  if (!readFileSync(BUNDLE, "utf8").includes(MARKER)) die("The game is not patched by this tool.");
  writeFileSync(BUNDLE, orig);
  if (existsSync(BACKUP)) rmSync(BACKUP);
  console.log("Removed the Trade Ledger from the game bundle. Anything other mods added to it is kept.");
  process.exit(0);
}

checkCompatibility(orig.toString("utf8"));
if (args.check) process.exit(0);

if (args.bundle) {
  writeFileSync(args.bundle, patchedBundle(orig));
  console.log(`Wrote the patched bundle to ${args.bundle}`);
  process.exit(0);
}

if (args.patch) {
  const patched = patchedBundle(orig);
  if (!existsSync(BACKUP)) copyFileSync(BUNDLE, BACKUP);
  writeFileSync(BUNDLE, patched);
  console.log(`Patched ${BUNDLE}\nBackup:  ${BACKUP}\nLaunch the game normally and press T while sailing. Undo with: node build.mjs --unpatch`);
  console.log("Note: a Steam update or 'Verify integrity' restores the original; just run --patch again.");
  process.exit(0);
}

const out = args.out || join(MODS, "trade-ledger");
writePack(out);
await validatePack(out);
console.log(`Installed overlay pack: ${out}\nIn game: title screen > Mods > Refresh > Trade Ledger > Start game. Press T while sailing.`);
