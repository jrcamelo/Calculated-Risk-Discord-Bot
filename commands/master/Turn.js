const BaseCommand = require("../base_command")
const StatusCommand = require("../info/Status")
const PingCommand = require("./PlayerPing")
const { stripDiscordMentions } = require("../../utils/discord")

module.exports = class TurnCommand extends BaseCommand {
  static aliases = ["Turn", "Mup"]
  static description = "Starts next turn with an image and description. (Aliases: Mup)"
  static argsDescription = "[Description] {Image}"
  static category = "Master"

  canDelete = false
  masterOnly = true
  needsGame = true
  shouldCleanArgsLineBreaks = false

  async execute() {
    const now = Date.now()
    if (this.turn.startedAt && now - this.turn.startedAt < 60000) {
      return this.replyDeletable("Wait at least 60 seconds before starting another turn.")
    }
    await this.saveSlashAttachmentToUploads()
    this.game.nextTurn(this.attachment, this.arg);
    if (this.saveOrReturnWarning()) return
    const status = new StatusCommand(this.message, this.args)
    await status.prepare()
    await status.tryExecute()
    // Deliver between status and the normal ping. Only recipients may be pinged.
    // Due reminders stay on disk until rollover. Failed sends are logged without retry.
    await this.sendTurnReminders()
    const ping = new PingCommand(this.message, this.args)
    await ping.prepare()
    await ping.tryExecute()
  }

  async sendTurnReminders() {
    const { turnNumber, turnReminders } = this.game
    const header = `⏰ **Turn ${turnNumber} — Reminders**`
    let content = header
    let users = []
    const flush = async () => {
      try {
        await this.channel.send({ content, allowedMentions: { parse: [], users } })
      } catch (error) {
        console.error("Could not send turn reminders", error)
      }
      content = header
      users = []
    }
    for (const { userId, targetTurn, reason } of turnReminders) {
      if (targetTurn !== turnNumber) continue
      const line = `\n<@${userId}> — ${stripDiscordMentions(reason) || "Turn reminder"}`
      if (content.length + line.length > 2000 || users.length === 100) await flush()
      content += line
      users.push(userId)
    }
    if (users.length) await flush()
  }
}
