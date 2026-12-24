const RollDiceMultipleCommand = require("./RollDiceMultiple")

module.exports = class TestRollDiceMultipleCommand extends RollDiceMultipleCommand {
  static aliases = ["TestRollDX", "TestDX", "TDX"]
  static description = "Do multiple rolls with a custom die. `RollDX` also works (Aliases: TestDX, TDX)"
  needsGame = false
  playerOnly = false
  canDelete = true

  isTest = true
  
  // The inherited execute calls the multiple-roll helper. This single-roll
  // override alone does not prevent writes. Use isolated fixtures.
  saveRollOrReturnWarning() {}
}
