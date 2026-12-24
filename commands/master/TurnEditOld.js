const BaseCommand = require("../base_command")
const StatusCommand = require("../info/StatusShorter")

module.exports = class TurnEditOldCommand extends BaseCommand {
  static aliases = ["TurnEditOld", "EditOld"]
  static description = "Updates the description or mup of an old turn."
  static argsDescription = "<Turn> [Description] {MUP}"
  static category = "Master"

  canDelete = false

  masterOnly = true
  needsGame = true
  shouldCleanArgsLineBreaks = false
  neededArgsAmount = 1

  async execute() {
    const turnNumber = this.takeFirstArg()
    if (isNaN(turnNumber) || turnNumber < 0 || turnNumber > this.game.turnNumber) {
      return this.replyDeletable("Invalid turn number.")
    }
    await this.saveSlashAttachmentToUploads()
    // Older turns save both fields directly. For the current turn the model
    // only edits in memory, so this confirmation does not guarantee persistence.
    this.game.editOldTurnAndSave(this.attachment, this.arg, +turnNumber);
    return this.replyDeletable(`Turn ${turnNumber} has been updated.`)
  }
}
