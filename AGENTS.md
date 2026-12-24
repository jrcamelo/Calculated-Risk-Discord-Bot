# Calculated Risk

Be direct and concise. For bot work, start with [BOT_GUIDE.md](BOT_GUIDE.md) §1 and the section for the task. §8 maps slash commands to source. Verify the affected paths against the current working tree. Preserve unrelated edits.

- Node.js, CommonJS, discord.js v14. Run from repo root. Slash commands are the primary interface. Legacy message parsing is also used internally by slash commands.
- One active game per guild/channel. Keep preparation, mutation and every delayed save inside the awaited channel queue. Saves replace entire snapshots. Guild statistics run separately.
- Preserve reply visibility and mention behavior. For changes risking live game state, explain the plan briefly first.
- Run `npm test` for code changes. Use isolated storage for fixtures. Bot startup and command deployment contact Discord.
- Update the relevant guide sections when changing architecture, persistence, command names or workflow.
