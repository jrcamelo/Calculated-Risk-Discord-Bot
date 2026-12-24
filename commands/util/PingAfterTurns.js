const BaseCommand = require("../base_command");
const { stripDiscordMentions } = require("../../utils/discord");
const { SCHEMAS } = require("../../handler/slash_option_mappings");

const options = SCHEMAS.pingafterturns.options;
const userFields = options.filter((option) => option.type === "user");
const reasonLimit = options.find(
  (option) => option.name === "reason",
).maxLength;

module.exports = class PingAfterTurnsCommand extends BaseCommand {
  static aliases = ["PingAfterTurns"];
  static description =
    "Ping yourself after a number of turns (e.g. cooldowns, reminders). Masters can ping others.";
  static argsDescription = "<turns> [reason] [user] [user_2] [user_3]";
  static category = "Game";

  needsGame = true;
  ephemeral = true;
  canDelete = false;

  async validate() {
    const error = await super.validate();
    if (error) return error;
    const [count, ...rest] = this.args;
    const turns = Number(count);
    this.targetTurn = this.game.turnNumber + turns;
    if (
      !/^\d+$/.test(count) ||
      turns < 1 ||
      !Number.isSafeInteger(this.targetTurn)
    )
      return "Enter a positive whole number of turns.";

    // Only explicit user options can select recipients. Reasons can contain mentions.
    const slash = this.message.interaction?.options;
    const ids = slash
      ? userFields.map((field) => slash.getUser(field.name)?.id).filter(Boolean)
      : rest
          .filter((word) => /^<@!?\d+>$/.test(word))
          .map((word) => word.replace(/\D/g, ""));
    this.userIds = [...new Set(ids.length ? ids : [this.user.id])];
    if (this.userIds.length > userFields.length)
      return `Choose up to ${userFields.length} recipients.`;
    if (!this.isMaster() && this.userIds.some((id) => id !== this.user.id))
      return "Only the game Master can schedule reminders for other users.";

    const reason = slash
      ? slash.getString("reason")
      : rest.filter((word) => !/^<@!?\d+>$/.test(word)).join(" ");
    if (reason?.length > reasonLimit)
      return `Keep the reason to ${reasonLimit} characters or fewer.`;
    this.reason = stripDiscordMentions(reason);
  }

  // Spectators can schedule for themselves. Only the master can target others.
  // Confirmation is private, but Turn publishes the reason. Keep the first reason
  // for each recipient and target turn, even when recipient lists overlap.
  async execute() {
    const { targetTurn, reason } = this;
    const reminders = this.game.turnReminders;
    const added = [];
    const skipped = [];
    for (const userId of this.userIds) {
      if (
        reminders.some(
          (r) => r.userId === userId && r.targetTurn === targetTurn,
        )
      ) {
        skipped.push(`<@${userId}>`);
        continue;
      }
      reminders.push({ userId, targetTurn, reason });
      added.push(`<@${userId}>`);
    }
    if (added.length && this.saveOrReturnWarning()) return;
    const lines = [];
    if (added.length)
      lines.push(
        `Turn ${targetTurn} reminder scheduled for ${added.join(", ")}${reason ? " — " + reason : ""}.`,
      );
    if (skipped.length)
      lines.push(
        `Already scheduled for turn ${targetTurn}: ${skipped.join(", ")}.`,
      );
    return this.sendReply(lines.join("\n"));
  }
};
