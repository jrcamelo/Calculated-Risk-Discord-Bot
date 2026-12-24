const RollMultipleDiceCommand = require("./RollMultipleDice")


module.exports = class RollDiceMultipleCommand extends RollMultipleDiceCommand {
  static aliases = ["RollDX", "RDX", "DX"]
  static description = "Do multiple rolls with a custom die. `RollDX` also works (Aliases: RDX, DX)"
  static argsDescription = "<Sides> <Count> [Intention] {Attachment}"
  static category = "Player"

  neededArgsAmount = 2

  getMultipleAndLimit() {
    this.limit = +this.takeFirstArg()
    this.multiple = +this.takeFirstArg()
  }

  async sendRollResult() {
    return await this.sendMultipleRollResult()
  }
}
