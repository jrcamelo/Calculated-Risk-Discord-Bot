# Calculated Risk | Maintainer guide

## 1. Start here

A human master posts map updates (MUPs), adjudicates territory and advances turns. The bot records player actions and history for one ongoing game per Discord guild/channel. Rolling, skipping and ceding never change the map or advance a turn automatically.

**Each command normally reloads the game from disk and replaces whole JSON files on save.** A late write can erase another player's action. Discord replies, game saves and guild statistics can fail independently.

| Task | Start with |
|---|---|
| Request order, validation, replies | §2 · `handler/interaction_conductor.js`, `commands/base_command.js` |
| Roster, diplomacy, reminders | §3 · `models/game.js`, `models/turn.js`, `models/player.js` |
| Rolls and XP | §4 · `commands/roll_command.js`, `models/roll.js`, `utils/rolls.js` |
| Status, buttons, uploads | §5 · `commands/info/Status.js`, `commands/paginated_command.js`, `presenters/` |
| Storage, archives, rankings | §6 · `database/index.js`, `database/pathto.js`, `tasks/server/` |
| Setup and testing | §7 · `index.js`, `package.json`, `.env-template` |
| Find or add a command | §8 · `scripts/deploy_commands.js`, `handler/slash_option_mappings.js` |

## 2. Slash request lifecycle

`InteractionCreate → SlashMessageAdapter → Parser → channel queue → prepare → validate → optional deferReply → execute`

- `index.js` loads commands on ready. Slash commands reuse the message parser even with prefix intents disabled. `handler/conductor.js` handles legacy messages on a separate queue.
- `handler/slash_message_adapter.js` converts slash options into prefixed text, mentions and attachments. `SCHEMAS` defines both registration and argument conversion. Check custom `buildArgs`, pipe-separated groups and `ignoreFirstArg` when changing options.
- **Queue before loading state.** Each channel has a process-local `WaitQueue`. At `createdTimestamp + 2500 ms`, waiting commands get one private retry attempt and must never execute. Dequeue rechecks the deadline. Running commands have no such timeout.
- `prepare` loads the game, turn, caller, target and arguments. Preserve `super.validate()` for shared checks. `aliveOnly` depends on `playerOnly`. `isMaster()` returns true without a game, so check `needsGame`. Moderator and admin exceptions are opt-in. Look for command-specific checks too.
- Validation failures are private. `canMention` allows user pings and skips deferral. Otherwise `ephemeral` determines visibility at defer time. First send uses `editReply` after deferral or `reply` then `fetchReply`. Later sends use `followUp`.
- **Await through the last save.** The queue advances when the returned promise settles. Return or await helpers that perform later writes, especially after Discord I/O. Nested commands such as status after start reuse the adapter and run directly via `prepare` and `tryExecute`.

## 3. Game and turn lifecycle

- `/startgame` makes the caller master at turn 0. `/close` toggles admission. `/claim` clears a quit marker and handles existing-player renames before checking bans or closed admission. Joining removes lurker status. Slot selection consumes a 1-based index or first case-insensitive substring match.
- Death retains the player. Kick and ragequit clear relationships and mark the player for removal next turn. Revive clears removal. Ban and hardquit delete immediately and update separate game-level lists.
- Allies and non-aggression pacts are directed player ID maps. One-sided offers count toward limits. Mutual links form groups through `utils/bronkerbosch.js`. Check both directions, history and both summaries (`calculateDiplomacy`, `calculatePacts`) after edits. Some removal paths refresh only diplomacy.
- `/turn` checks a 60-second cooldown when `startedAt` exists, saves the upload, calls `Game.nextTurn`, saves, then sends status, reminders and the usual ping. `/editold` saves older turns directly. Its current-turn branch edits in memory without a subsequent save.

- `/pingafterturns <turns> [reason] [user] [user_2] [user_3]` lets anyone in an ongoing game schedule a self-reminder. Only the game Master can select others, up to three recipients per command. Confirmation is private. The reason is public (250 characters). One reminder per recipient per target turn, with existing reminders preserved on overlap.
- `Game.turnReminders` stores `{ userId, targetTurn, reason }` in game.json. Older games default to an empty array. `Game.nextTurn` drops only earlier targets. After status and before the usual player ping, `/turn` sends current reminders in batches with explicit recipient allowlists. Failed sends are logged. No retries on later turns or status views.

| On rollover | Behavior in `Turn.fromPreviousTurn` and `Player.newTurn` |
|---|---|
| Retain | Non-removed players including dead ones, identity and faction, alive state, allies, NAPs, bonus, diplomacy summaries and lurkers |
| Reset | Rolled flag, first roll time, player note, roll list, poll, votes, cedes, cede message links and history |
| Replace | New number, timestamp, map and description. `keepSlotsOnMup` explicitly restores old `factionSlots`. The ordinary call passes `_turn.slots`, which differs from `factionSlots`. |

`/endgame` with a description or image adds a final turn, reusing the current map if needed. This affects turn count, roster and XP. It shows status, calls `finishGame` and sends the closing message. First finish queues player/master awards, then the game sets `endedAt`, saves, queues a summary and archives the folder. `/reopengame` queries the latest channel result and moves its archive back to ongoing. It leaves `endedAt` and prior indexes in place. The next finish skips awards if `endedAt` is already set. Check for stale listings when investigating reopen issues.

## 4. Rolls and XP

`BaseRollCommand` normally requires a living player. `/rollid` uses the interaction ID after its first six characters. `Roll.calculateRoll` highlights the longest special suffix and scores all matching patterns. Player bonus is separate. DnD and forced rolls are unranked.

1. Ranked rolls enqueue guild and player stats before `Turn.addRoll` records history, participation and first roll time. `/skip` sets only `rolled`. That flag affects first-roll XP and completion checks, but allows further rolls.
2. The command saves before posting. `updateSlashRollLinks` then saves the reply URL without changing the input-based ID. If fetching the posted reply fails, check disk before retrying.
3. Test variants override save helpers. `TestRollDiceMultiple.js` overrides the single helper while its parent calls the multiple helper. Check the shared link save too. Use isolated storage.

Ranked rolls earn score + 100 XP, plus 100 once if the player had yet to roll this turn. Luck averages ranked scores. See `tasks/server/set/` and `models/player_stats.js`. For final turn N, living players earn 50N, dead players 10N and the master 50N × roster size. Awards use the current roster while `GameStats.fromGame` filters removed players.

## 5. Views, controls and files

`commands/info/Status.js` defaults to current turn. `StatusShorter.js` implements `/g`. Presenters produce text and embeds. `PaginatedCommand` manages index, step, bounds, expansion and extras. Check initial send and subsequent edits. `getPageArg` uses a strict lower bound, so explicitly requesting turn 0 can differ from navigating back to it.

`BaseCommand.addReact` registers callbacks for slash replies. `handler/slash_components.js` maps supported keys to buttons with `cr:<commandId>:<actionId>`. Only the original requester can use a valid control. Commands live in an in-memory map for 15 minutes. Buttons defer the update and invoke the callback outside the slash queue. They can retain an old snapshot. Keep mutations out of stale page objects.

`saveSlashAttachmentToUploads` stores a sanitized, unique file through `utils/upload_storage.js` and returns a working-directory-relative path. Status turns local maps into `attachment://` URLs plus file payloads. Older maps can be remote URLs. Keep uploads when archiving or moving storage. Roll attachments are passed to the result reply. `/cede` saves text first and a message reference after sending. Check each command before assuming attachments persist.

## 6. Persistence and recovery

```text
<DATABASE_PATH>/
  uploads/<guild>/<channel>/<unique-name>
  servers/<guild>/
    games.db       players.db       rolls.db
    <channel>/
      ongoing/
        game.json
        turn-0/{turn.json,players.json,rolls.json}
        turn-1/...
      previous/
        previous.json
        <startedAt>/    (moved ongoing directory)
```

- `Database.getGame → Game.loadDatabase → Database.getTurn` reconstructs objects. `turnNumber` selects a folder. `turn.json` holds turn metadata and history, `players.json` a user-ID hash, `rolls.json` an array. `class-transformer` excludes underscore-prefixed fields on write. `_database`, `_turn`, `_players` and `_rolls` must be reattached. Use defaults compatible with older snapshots when adding fields.
- `Game.save` writes the current turn's three files then game metadata. `if (this.saveOrReturnWarning()) return` stops on a reported failure. `database/storage.js` makes per-file `.backup` copies before overwrites and attempts restoration on errors. Some errors are logged and swallowed. A successful return cannot guarantee a consistent multi-file save.
- `Database.outdateCurrentGame` updates `previous/previous.json` and moves the directory. Use `OldDatabase` with `pathtoOld.js` for archive reads. The archive ID is the numeric start timestamp. The NeDB game ID is `<channel>-<startedAt>`. `/gameid` and `/exportgame` use `ChannelStatus` or `OldStatus` for selected games. Historical listings use summaries, which can disagree with folders.
- `handler/taskConductor.js` serializes queued server tasks per guild separately from slash execution. `tasks/server/task_server.js` loads NeDB wrappers. Check `games.db` for past results, `players.db` for `/profile` and `/top`, `rolls.db` for `/hall`. Queues are process-local and pending tasks are in memory. Multiple bot processes sharing storage can race.
- For missing data, identify guild/channel, working directory and database root first. Compare game pointer, numbered turn, roster, rolls and history with logs and backups. Inspect the archive and guild indexes separately. Before repairs preserve a full copy including uploads and stop conflicting writes. The commented migration in `index.js` is a separate legacy conversion.

## 7. Local workflow

Run from the repo root. For a fresh install use `npm ci` and create `.env` from `.env-template` if absent. Set `DATABASE_PATH` and a nonempty `PREFIX` even for slash-only use. NeDB computes its path at import time. Isolate test storage before loading modules.

`npm test` checks entry syntax, builds commands offline and runs `test/interaction_queue.test.js`. It covers reminder permissions and delivery order, overlapping claims, roll link saves, failed fetches, expiry and failed deferral. Interactions are mocked and roll stats stubbed. Verify changes by reloading saved state, comparing both turns after rollover and checking queued statistics separately.

`node index.js` logs in with `BOT_TOKEN`. Registration is separate. With `CLIENT_ID` configured, `npm run deploy:commands` replaces global registrations. `npm run deploy:guild-commands` replaces registrations for `DEV_GUILD_ID` and `npm run clear:guild-commands` clears them. These are live writes.

## 8. Find or add a slash command

Under `commands/`, `master/` handles hosting and moderation, `players/` handles participation and diplomacy, `rolls/` implements dice variants, `info/` renders game views and `util/` covers discovery, rankings and reminders. Shared base classes live at the root.

Run this offline from the repo root to map generated slash names to the files the parser actually selects. Append `| Select-String '/claim '` to filter in PowerShell.

```powershell
node -e "const {buildCommands}=require('./scripts/deploy_commands'); const Parser=require('./handler/parser'); Parser.readCommands(); for(const {name} of buildCommands()){const file=Object.values(require.cache).find(m=>m.exports===Parser.commands[name]); console.log('/'+name, file ? require('path').relative(process.cwd(),file.filename) : 'UNRESOLVED')}"
```

`utils/file.js` discovers JS files one directory below `commands/`. Registration uses normalized `aliases[0]` and skips exclusions. The parser indexes every alias, so check for collisions. When adding a command, update `handler/slash_descriptions.js`, option mappings and help. Verify permissions, argument conversion and reply visibility. The builder caps registration at 100 commands and 25 options each.
