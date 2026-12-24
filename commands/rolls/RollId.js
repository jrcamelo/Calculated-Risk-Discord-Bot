const BaseRollCommand = require("../roll_command")
const Roll = require("../../models/roll")

module.exports = class RollIdCommand extends BaseRollCommand {
  static aliases = ["RollID", "RID", "ID"]
  static description = "State your intention and put your life on Discord's hands. (Aliases: RID, ID)"
  static argsDescription = "[Intention] {Attachment}"
  static category = "Player"

  async execute() {
    this.addAttachmentToIntention()
    this.roll = new Roll(this.message, this.arg, this.gameTime, this.turnNumber, null, this.isTest, this.isRanked)
    // Slash rolls use the interaction ID after its first six digits, before a reply exists.
    this.roll.doRollWithID()
    if (this.saveRollOrReturnWarning()) return
    await this.sendRollResult()
  }
}
