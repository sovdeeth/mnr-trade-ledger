# Trade Ledger

A mod for Marque & Reprisal that adds a captain's notebook of market news from around the world. It's populated by things your captain hears as they sail from port to port, and rumors other captains carry with them.

I worked on this mod because I found the trading in the game rather limiting with the amount of information I could acquire. I thought market info would be relatively well known in other ports, though given the time period, very reliant on rumors from visiting merchants. So this mod has captains carry info from port to port, and tries to somewhat realistically model how information might pass between ports and merchants, while not taking too much away from the gameplay or challenge of trading.

## About AI use

This mod was made with significant help from Claude. I am a relative novice with JavaScript, having not really used it since 2016, and I'm not invested in this game enough to learn it for this project. No AI-generated art, music or voice is used. I've written all the text you see in the mod, and designed the algorithms and rules around rumor propagation, but Claude did most of the actual code generation. I've tried to make the code as lean and as high quality as I can, but my limited knowledge of the game's code and good JavaScript practices means I can't guarantee it's great.

## What it does

Adds a **Trade notebook** tab to the captain menu (top-right button, or press **T**). It holds what your captain has actually heard about markets, and writes short trade briefs from it. **T** or **Esc** closes it again, and the key can be changed under Options, Keyboard layout ("Trade notebook"). Please note it is written in the game's accessible font, because I found the default font very hard to read in the denser paragraphs the notebook contains.

- **Reckoning**: summarizes the best trades from the waters you are in, from other waters, for cargo already in your hold, and for a port you are already bound for. Each brief names where to buy the goods, which coast to sell along, and roughly what a load costs and earns.
  I've deliberately obfuscated some of the information to avoid it being a "go here do this" guide, so you still have to decide if it's worth it for you. In the same vein, I've not given the player a spreadsheet of the info they know, as I think that would be too powerful and take away from the game.
- **Gossip heard**: a dated log of the news you have gathered, mostly just for your own curiosity about how rumors are gathered.
- **Ports known**: lists every market you have word of, with how old the news is, any stand-out prices there, ships for sale at its shipyard, and its smith's specialty (if you've visited). You can search for ports, goods, ships and smiths.

![Trade briefs under Further afield on the Reckoning page](screenshots/further-afield.png)

![The Ports known page](screenshots/ports-known.png)

![The Gossip heard page with its news settings](screenshots/gossip-heard.png)

You only know what you have heard from port rumors and other captains, to avoid omniscience. Ask for news at the market ("News"), at the inn ("Listen to sailors' talk", or "Buy a round" for 10 db), or from hailed ships ("Exchange trade news"). You can also set your crew to gather some news in every port by themselves (less news gathered, but automatic!). Your standing with a port's nation changes how much you hear.

When the news you're told opens up a good new trade, whoever told you says so ("Word is that Bergen sells naval stores cheaply, and the coast of Germany pays well for them.") and you hear a chime. If it doesn't, they tell you none of it points to a good trade. And if the news means a trade you were counting on is no longer worth it, they say that too, and a pinned reckoning gets a note.

![Buying a round at the inn](screenshots/inn-round.png)

![Trading news with a hailed merchant captain](screenshots/hail-reply.png)

![The market's News button, after the merchant's own trade advice](screenshots/market-news.png)

### A bit more detail

These are the numbers behind the notebook, if you want them.

- **Briefs.** Buying and selling are both priced unit by unit, the way the game's market screens do it. Each unit must still sell for a tenth over what it cost, as a cushion against old news, and trades worth less than 10 doubloons aren't shown. A brief is tagged a **Common** (under 150 doubloons), **Uncommon** (150 to 400) or **Rare opportunity** (400 or more). Amounts are loose on purpose: one, a couple (2 to 3), a few (4 to 5), a handful (6 to 10), a dozen (11 to 16), one to two dozen (17 to 25), a few dozen (more). Smuggling and stale news are warned of.
- **Chart buttons.** **Show <port> on chart** opens the Captain's Chart on that port. **Mark <port> to buy/sell** places one of the game's own chart pins ("Rouen: buy sailcloth"), which you remove like any other pin.
- **Pinned reckonings.** **Pin this reckoning** keeps a brief as it was written, so you can steer by it while the trade is under way. Up to 12 sit at the top of the Reckoning page.
- **Bound for.** Pick a port from your chart's waypoints (your own pins, trade marks, price tips and quest destinations). There's no free search, so it can't be used to hunt for the best destination. It gives trades from your waters to those around that port, what they'd pay for your cargo, and a couple of trades for the way back.
- **Asking.** Each place can be asked once per port visit, and each ask gives a random share of what the port or ship knows, favouring fresh news, nearby ports and news you haven't heard. Your standing scales it from a quarter at Hostile to 1.6 times at Trusted. **News per ask** on the Gossip page (Sparse, Normal, Generous) sets the overall pace, and **Forget news older than 30 days** clears old reports and gossip. When you ask, you share your own news too.

## How it works (for the curious)

Every port, NPC ship, land cart and inland town keeps the latest report it has heard about every other market. When a ship docks or a cart reaches a town, the two swap news, and the newest report of each port wins. So news really does travel along the game's own sea lanes and roads, albeit in a rather simulated manner.

Within about 2,500 km sailors talk about everything in a market. Further away they only mention goods that would make money for captains where the news is told, so in Marseille you may hear of pepper in Calicut but not about how fish is one doubloon more (joy!). Shipyard news carries about 3,000 km, or 6,000 km for a masterwork ship. Great trading cities (based on the game's population figures) pass on far more news than fishing villages.

A report stores stock levels and the port's purse, so that prices can be rebuilt from them with the game's own price curve, to avoid drastically overestimating profit by assuming no falloff. However, since this is a snapshot, old reports can be wrong, as old news should be.

At the start of a voyage every port already knows its region, with older news from further away, and your captain has heard some of the talk in their home port. The network updates every 2 seconds (about 1 ms each time) and saves to storage at most every 30 seconds, per voyage, for the 6 most recent voyages.

For anyone reading the code: the game is an Electron app, and all of its gameplay code is one bundled module, `dist/src/bootstrap.js`, with its functions and state at the top level. The mod is plain JavaScript placed in front of that bundle, so it can call the game's own economy functions (`quoteTransactionAtStock`, `playerTradeAdviceByCity`, `sailingDistanceBetweenPorts` and others) and read live state (`gameState`, `worldEconomy`, `npcSeaRoutes`). The notebook is a page overlaid on the captain menu.

## Known limits

- Only one code mod at a time from the Mods menu, since the game doesn't have add-on hooks for code mods that I could find. The game runs code mods as "full conversions", and only one can run per session. It'd be nice to have some sort of game event lifecycle so that multiple mods could be run together in the future :)
- The mod is tied to (roughly) the game build it was made for. It reads the existing game code, inserts itself beforehand, and checks that everything it needs is in there. That should survive most simple updates, I think. If something it relies on is gone, the game starts without the mod and says the Trade Ledger needs an update.
  I'm not sure how long I'll maintain this, but it's open source in case anyone wants to update or edit it themselves! (It could also be stable for many more versions if it only had to talk to an API instead of editing the game code.)
- On a wide, short window the game only has room for its own 10 tabs in the captain menu. With this mod the tabs get a little shorter to fit, and with 17 or more tabs the menu switches to the game's bottom tab row. It'd be nice to have a more standard way of adding to this menu.
- **English only** for now. Feel free to make your own versions :)

## Installing

You need Node.js 18 or later. Download or clone this repository, then run these in its folder:

```
npm install
node build.mjs            # Mods-menu pack
node build.mjs --patch    # patch the installed game directly
node build.mjs --unpatch  # undo the patch
node build.mjs --check    # check whether a new game build is compatible
```

**From the Mods menu.** `node build.mjs` installs the pack to `%APPDATA%\marque-and-reprisal-steam-host\mods\trade-ledger` (or subscribe on the Workshop). In game, go to **Mods**, then **Refresh**, select **Trade Ledger**, and choose **Start game**. The game runs mods in their own window and a separate profile, so your normal saves, Steam achievements and cloud saves aren't available there. The pack carries none of the game's files: each launch it reads the installed game's code and puts the mod in front of it.

**Without the Mods menu.** If you would rather keep your normal saves and achievements, or combine this with other code mods, `--patch` adds the mod to the installed game directly, and `--unpatch` takes it out again. It backs up the game file first, and it only adds or removes its own block, so changes other patchers made are kept. A Steam update or "Verify integrity of game files" removes it, so you'll have to run it again afterwards. If the game is patched and you also start the Mods-menu pack, the pack notices and doesn't add the mod twice.

**Starting the news over.** Add `--reset-news` to either command to start a voyage's news over, as if it had just begun. It applies once, to the first saved voyage the game loads with that build, and your save itself is untouched.

## Extras (not part of the Trade Ledger)

Three small, separate changes live in `extras/`. They're left out unless you ask for them, for example `node build.mjs --patch --with=sail-keys,politics-fix,captain-redraw`.

- **captain-redraw**: the Redraw button for new voyages no longer runs out, and dropdowns above the cards filter the redraw by start area, ship, skill and whether the captain is a woman or a man. The confirmation box still says you have one redraw; ignore it. Some combinations can't happen (such as a brigantine in East Asia), and then that draw ignores the filter.
- **sail-keys**: with relative controls, W sets more sail and S less, one step at a time. On ships with oars, and with absolute controls, W and S keep their usual jobs.
- **politics-fix**: if you conquer the Burgundian Netherlands out of existence while they hold the Imperial crown, the game never vacates the office and the Politics tab fails to open. This declares the crown vacant the way the game does when an Emperor dies with no heir, and a new Emperor is elected 45 days later.

## Publishing to the Steam Workshop

The mod kit's own publisher only runs from the developer's copy of the game, so `publish.mjs` does the same job with the Steam library the game ships with. Steam must be running and signed in to the account that will own the item. The title and description come from `workshop-listing.txt`, and the preview image from `workshop-preview.png` (under 1 MB).

```
node publish.mjs --create                             # first upload: a new private item; note its ID
node publish.mjs --item=<ID> --note="What changed"    # later versions
node publish.mjs --item=<ID> --visibility=public      # when it's ready to show
```

It builds a clean pack each time, with just the Trade Ledger. Bump `version` in `package.json` before each new release.

## Under the hood

Source: `src/tradeLedger.js`. Mods-menu start page: `src/loader.html`. Build and installer: `build.mjs`.

The Mods-menu pack is an "overlay" conversion: any file it doesn't carry is served from the installed game. Its start page reads `index.html` and `src/bootstrap.js` from there, rebuilds the game's page without its script tag, and runs the bundle with the mod in front. Run that way, the bundle no longer knows its own address, so the loader fills in `import.meta.url` and the bundle's relative imports. Before starting, it checks that every game function the mod uses still exists (once per game build, since that takes most of a second). An overlay has to name at least one game file it depends on, so the pack names `trade-ledger/mod.js` as a file the game must not have, which is always true.

The patch checks the same list of game functions before it writes anything, and stops if a game update renamed one. The mod wraps the game's functions and keeps the originals, and treats goods and ports generically, so it works with whatever goods, ports and ships the game (or another mod) provides.

## Feedback

Bug reports and balance or feature suggestions are welcome, though I make no guarantees on any of it. Please mention your game build (on the Mods page) and what you were doing. I've been playing with it and tweaking as I play to fit my preferences, but if you think it could be tweaked or improved, please let me know and I'll take it into account!

## License

MIT, see [LICENSE](LICENSE). Marque & Reprisal and its code belong to its developers; this repository contains none of the game's files.
