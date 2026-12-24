# Calculated Risk

Be direct and concise. Check the current working tree and preserve unrelated edits. Briefly explain the plan before changes that risk live game state.

This Node.js bot (CommonJS, discord.js v14) tracks one Risk game per guild/channel. A human master posts map updates (MUPs), adjudicates territory and advances turns.

## Working on commands

Keep command-specific documentation in the command file. Use class metadata for usage and short comments for non-obvious behavior, permissions or side effects. Routine command additions, renames and edits need no changes here.

- `commands/` contains `master/`, `players/`, `rolls/`, `info/` and `util/`. Follow inherited behavior into `base_command.js`, `roll_command.js` or `paginated_command.js`. Views live in `presenters/`.
- `utils/file.js` discovers JS files one directory below `commands/`. `scripts/deploy_commands.js` registers normalized primary aliases, subject to exclusions. `handler/parser.js` indexes all aliases. Check collisions.
- `handler/slash_option_mappings.js` defines registration options and converts them to legacy arguments. Check custom argument order, mentions and attachments. `handler/slash_descriptions.js` can override class descriptions for Discord and help.

Find a slash command's runtime handler offline from the repo root. Replace `claim` with its lowercase name.

```powershell
node -e "require('dotenv').config(); const P=require('./handler/parser'); P.readCommands(); const C=P.commands['claim']; console.log(Object.values(require.cache).find(m=>C && m.exports===C)?.filename || 'Unknown command')"
```

## Execution and replies

`index.js → handler/interaction_conductor.js → SlashMessageAdapter → Parser → channel queue → prepare → validate → optional deferReply → execute`

- Slash commands reuse message parsing even with prefix intents disabled. `handler/conductor.js` handles legacy messages separately.
- **Load state inside the channel queue and await through the last save.** A stale snapshot can overwrite the next player's action. Waiting work expires 2.5 seconds after interaction creation with a private retry attempt. Running commands have no such timeout.
- Preserve base validation. `aliveOnly` depends on `playerOnly`. `isMaster()` returns true without a game, so check `needsGame`. Moderator/admin exceptions are opt-in.
- Preserve visibility and mentions. Validation failures are private. `canMention` permits user pings and skips deferral. Otherwise `ephemeral` determines visibility at defer time. The adapter edits deferred replies or replies and fetches the message, then uses follow-ups. A failed fetch can follow a successful post.
- `handler/slash_components.js` keeps requester-only controls in memory for 15 minutes. Callbacks run outside the queue and can hold stale state.

## State and persistence

- `models/game.js` owns game-wide state and the turn pointer. Check `Turn.fromPreviousTurn` and `Player.newTurn` for rollover. Dead players persist, removed players drop out. Diplomacy and pact summaries derive separately from directed player relationships.
- `database/index.js` loads snapshots under `<DATABASE_PATH>/servers/<guild>/<channel>/ongoing/`. `Game.save` writes `turn-<n>/{turn,players,rolls}.json` then `game.json`. Underscore-prefixed fields are excluded from serialization and reattached on load. Keep defaults compatible with older saves.
- Writes have per-file backups, no multi-file transaction. Check logs and reload from disk. Archives move to `previous/<startedAt>/`. Preserve `<DATABASE_PATH>/uploads/` separately because maps can reference local files.
- `handler/taskConductor.js` queues guild stats separately via `tasks/server/` and `database/nedb/server/`. Check `games.db`, `players.db` and `rolls.db` independently of snapshots and replies. Queues are process-local. Multiple writers can race.

## Local workflow

Run from the repo root. Use `npm ci` for fresh installs. See `.env-template`. Set `DATABASE_PATH` and nonempty `PREFIX` even for slash-only use. Isolate fixture storage before imports because NeDB resolves paths at load time.

Run `npm test` for code changes. It builds registrations offline and tests mocked interactions. For state changes verify replies and reloaded snapshots, including both turns across rollover. Check queued stats separately.

`node index.js` logs into Discord. Registration is separate. `npm run deploy:guild-commands` and `npm run deploy:commands` replace guild and global registrations respectively. `npm run clear:guild-commands` empties the guild list. These are live writes.
