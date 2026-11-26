#!/usr/bin/env node
// Publish the Trade Ledger's Mods-menu pack to the Steam Workshop, using the Steam library the game ships with.
//
//   node publish.mjs --create                         first upload: makes a new, private Workshop item
//   node publish.mjs --item=<ID> --note="What changed"  upload a new version to that item
//
// Options: --visibility=private|friends|unlisted|public   (new items start private; otherwise left as it is)
//          --preview=<png or jpg under 1 MB>             (default: workshop-preview.png in this folder, if present)
//          --with=sail-keys,...                          extras to include, as in build.mjs
//          --game="<path to Marque & Reprisal folder>"
//
// Steam must be running and signed in to the account that will own the item.
// The title and description come from workshop-listing.txt (its [h1] line is the title).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_ID = 4516500;
const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.length ? v.join("=") : true]; }));
const GAME = args.game || "E:\\SteamLibrary\\steamapps\\common\\Marque & Reprisal";
const die = msg => { console.error(msg); process.exit(1); };

if (!args.create && !args.item) die("Use --create for the first upload, or --item=<ID> to update an item.");
if (args.create && args.item) die("Use either --create or --item, not both.");
if (args.item && !/^\d+$/.test(args.item)) die("--item must be the Workshop item's number.");
const VIS = { public: 0, friends: 1, private: 2, unlisted: 3 };
if (args.visibility && !(args.visibility in VIS)) die("--visibility must be private, friends, unlisted or public.");

// title and description from the listing
const listing = readFileSync(join(here, "workshop-listing.txt"), "utf8").replace(/\r\n/g, "\n");
const title = listing.match(/^\[h1\](.*?)\[\/h1\]/m)?.[1]?.trim() || die("workshop-listing.txt needs an [h1]title[/h1] line.");
const description = listing.replace(/^\[h1\].*?\[\/h1\]\n*/m, "").trim();
if (description.length > 8000) die(`The description is ${description.length} characters; Steam allows 8,000.`);
for (const placeholder of ["LINK-TO-SOURCE", "SCREENSHOTS-URL"]) {
  if (!description.includes(placeholder)) continue;
  if (args.visibility === "public") die(`workshop-listing.txt still says ${placeholder}. Put the real link in before going public.`);
  console.log(`Note: workshop-listing.txt still says ${placeholder}. Fine for a private upload, but fix it before going public.`);
}

const preview = args.preview || (existsSync(join(here, "workshop-preview.png")) ? join(here, "workshop-preview.png") : null);
if (preview) {
  if (!existsSync(preview)) die(`No preview image at ${preview}.`);
  if (statSync(preview).size >= 1024 * 1024) die("The preview image must be under 1 MB.");
} else if (args.create) console.log("Note: no preview image (workshop-preview.png). You can add one later with --preview.");

// a clean pack, built fresh (never with --reset-news)
const stage = mkdtempSync(join(tmpdir(), "trade-ledger-publish-"));
const pack = join(stage, "trade-ledger");
try {
  const buildArgs = [join(here, "build.mjs"), `--out=${pack}`, `--game=${GAME}`, ...(args.with ? [`--with=${args.with}`] : [])];
  execFileSync(process.execPath, buildArgs, { stdio: "inherit" });
  const tags = JSON.parse(readFileSync(join(pack, "pack.json"), "utf8")).tags ?? [];

  const steamworks = createRequire(import.meta.url)(join(GAME, "resources", "app", "node_modules", "steamworks.js"));
  let client;
  try { client = steamworks.init(APP_ID); }
  catch (e) { die(`Could not reach Steam (${e.message}). Start Steam, sign in to the account that will own the item, and try again.`); }

  let itemId;
  if (args.create) {
    const made = await client.workshop.createItem(APP_ID);
    itemId = made.itemId;
    console.log(`\nCreated Workshop item ${itemId}. Keep this number: every later upload uses --item=${itemId}.`);
    if (made.needsToAcceptAgreement) console.log("Steam says you need to accept the Workshop agreement first. Accept it in Steam, then run again with --item.");
  } else itemId = BigInt(args.item);

  const update = { title, description, contentPath: pack, tags, changeNote: args.note || (args.create ? "First release." : undefined) };
  if (preview) update.previewPath = preview;
  if (args.visibility) update.visibility = VIS[args.visibility];
  else if (args.create) update.visibility = VIS.private;
  console.log(`Uploading version ${JSON.parse(readFileSync(join(pack, "pack.json"), "utf8")).version}...`);
  const done = await client.workshop.updateItem(itemId, update, APP_ID);
  if (done.needsToAcceptAgreement) console.log("Uploaded, but it stays hidden until you accept the Workshop agreement in Steam.");
  console.log(`Done. Item page: https://steamcommunity.com/sharedfiles/filedetails/?id=${itemId}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
process.exit(0);
