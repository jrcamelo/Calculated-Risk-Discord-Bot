const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { after, test } = require("node:test")
const { setImmediate } = require("node:timers/promises")

process.env.PREFIX = "."
process.env.DATABASE_PATH = "storage"

const Database = require("../database")
const Game = require("../models/game")
const Parser = require("../handler/parser")
const { buildLegacyArgs, getAttachment } = require("../handler/slash_option_mappings")
const InteractionConductor = require("../handler/interaction_conductor")
const RollCommand = require("../commands/rolls/Roll")
const { MessageFlags } = require("../utils/discord_compat")

Parser.readCommands()
const originalDirectory = process.cwd()
const tempDirectory = fs.realpathSync(os.tmpdir())
const fixtureDirectory = fs.mkdtempSync(path.join(tempDirectory, "risk-queue-test-"))
process.chdir(fixtureDirectory)
after(() => {
  process.chdir(originalDirectory)
  const resolvedFixture = fs.realpathSync(fixtureDirectory)
  assert.equal(resolvedFixture, fixtureDirectory)
  assert.equal(path.dirname(resolvedFixture), tempDirectory)
  fs.rmSync(resolvedFixture, { recursive: true, force: true })
})

const guild = { id: "100000000000000001" }
const master = { id: "100000000000000002", username: "Master" }
const firstPlayer = { id: "100000000000000003", username: "First" }
const secondPlayer = { id: "100000000000000004", username: "Second" }
let nextId = 100000000000000100n

function deferred() {
  let resolve
  const promise = new Promise(callback => { resolve = callback })
  return { promise, resolve }
}

function makeGame(players = []) {
  const channel = { id: String(nextId++), name: "game", guild }
  const database = new Database(channel)
  const game = new Game(database, "Queue fixture", master.id, master.username, channel.id)
  for (const player of players) game.getTurn().addPlayer(player, player.username)
  assert.equal(game.save(), true)
  return { channel, database }
}

function makeInteraction(commandName, channel, user, text = {}) {
  const events = []
  const response = deferred()
  const message = { id: String(nextId++), channel }
  return {
    id: String(nextId++),
    commandName,
    createdTimestamp: Date.now(),
    channelId: channel.id,
    guild,
    channel,
    user,
    client: { users: { cache: new Map() } },
    options: {
      getInteger: name => text[name] ?? null,
      getUser: name => text[name] ?? null,
      getString: name => text[name] ?? null,
      getAttachment: name => text[name] ?? null,
    },
    deferred: false,
    replied: false,
    events,
    response: response.promise,
    message,
    async deferReply(payload) {
      this.deferred = true
      events.push({ kind: "defer", payload })
    },
    async reply(payload) {
      assert.equal(this.replied || this.deferred, false)
      this.replied = true
      events.push({ kind: "reply", payload })
      response.resolve(payload)
    },
    async editReply(payload) {
      assert.equal(this.replied || this.deferred, true)
      this.replied = true
      events.push({ kind: "edit", payload })
      response.resolve(payload)
      return message
    },
    async fetchReply() {
      return message
    },
    async followUp(payload) {
      events.push({ kind: "followUp", payload })
      return message
    },
  }
}

function submit(...interactions) {
  return Promise.all(interactions.map(interaction => InteractionConductor.onSlashCommand(interaction)))
}

test("renamed slash options preserve handler argument order and map attachments", () => {
  const args = (name, values) => buildLegacyArgs(name, makeInteraction(name, {}, master, values))
  const roll = { count: 2, sides: 20, intention: "Move" }
  for (const prefix of ["", "test"]) {
    assert.equal(args(prefix + "rolld", roll), "20 Move")
    assert.equal(args(prefix + "rollx", roll), "2 Move")
    assert.equal(args(prefix + "rolldx", roll), "20 2 Move")
    assert.equal(args(prefix + "rollxd", roll), "2 20 Move")
  }
  for (const name of ["startgame", "endgame", "turn", "turnedit", "turneditold"]) {
    const mup = { name: "map.png" }
    assert.equal(getAttachment(makeInteraction(name, {}, master, { mup }), name), mup)
  }
  for (const name of ["ally", "betray", "nap", "break"]) {
    assert.equal(args(name, { player: firstPlayer, player_10: secondPlayer }),
      `<@${firstPlayer.id}> <@${secondPlayer.id}>`)
  }
  assert.equal(args("cede", { player: firstPlayer, message: "North" }), `<@${firstPlayer.id}> North`)
  assert.equal(args("vote", { choice: "Yes" }), "Yes")
  assert.equal(args("duel", {
    fighter_a: firstPlayer, a_bonus: 0, a_hp: 20, a_attack: 1, a_defense: 2,
    fighter_b: secondPlayer, b_bonus: 0, b_hp: 30, b_attack: 3, b_defense: 4,
  }), `<@${firstPlayer.id}> 0 20 1 2 <@${secondPlayer.id}> 0 30 3 4`)
})

test("duel keeps optional stats in their own slots for both fighters", () => {
  const args = stats => buildLegacyArgs("duel", makeInteraction("duel", {}, master, {
    fighter_a: firstPlayer, fighter_b: secondPlayer, ...stats,
  }))
  const expected = (a, b) => `<@${firstPlayer.id}> ${a} <@${secondPlayer.id}> ${b}`
  assert.equal(args({}), expected("0 20 0 0", "0 20 0 0"))
  assert.equal(args({ a_attack: 3, b_defense: -2 }), expected("0 20 3 0", "0 20 0 -2"))
  assert.equal(args({ a_hp: 4, b_bonus: 8 }), expected("0 4 0 0", "8 20 0 0"))
  assert.equal(args({ a_bonus: -1, a_defense: 5, b_hp: 0, b_attack: 7 }),
    expected("-1 20 0 5", "0 0 7 0"))
})

async function schedule(channel, caller, options) {
  const interaction = makeInteraction("pingafterturns", channel, caller, options)
  await submit(interaction)
  const payload = await interaction.response
  assert.equal(interaction.events[0].payload.flags, MessageFlags.Ephemeral)
  return payload.content
}

test("spectators can only schedule their own reminders in ongoing games", { timeout: 5000 }, async () => {
  const { channel, database } = makeGame()
  assert.match(await schedule({ ...channel, id: String(nextId++) }, firstPlayer, { turns: 1 }), /no game/)
  assert.match(await schedule(channel, firstPlayer, { turns: 0 }), /positive/)
  assert.match(await schedule(channel, firstPlayer, { turns: 1, user_2: secondPlayer }), /Only the game Master/)
  assert.deepEqual(database.getGame().turnReminders, [])
  const reason = `Truce <@${secondPlayer.id}> <@!${master.id}> <@&${guild.id}> ends @everyone @here`
  const confirmation = await schedule(channel, firstPlayer, { turns: 2, reason })
  assert.match(confirmation, /Turn 2/)
  assert.ok(confirmation.endsWith("— Truce ends."))
  assert.deepEqual(database.getGame().turnReminders, [{ userId: firstPlayer.id, targetTurn: 2, reason: "Truce ends" }])
})

test("reminder reasons accept 100 characters and reject 101", { timeout: 5000 }, async () => {
  const { channel, database } = makeGame()
  const reason = "a".repeat(100)
  assert.match(await schedule(channel, firstPlayer, { turns: 1, reason: reason + "a" }), /100 characters/)
  assert.match(await schedule(channel, firstPlayer, { turns: 1, reason }), /scheduled/)
  assert.equal(database.getGame().turnReminders[0].reason, reason)
})

test("turn sends grouped reminders between status and ping and retains them for that turn", { timeout: 5000 }, async t => {
  const { channel, database } = makeGame()
  const old = JSON.parse(fs.readFileSync(database.gameFilePath))
  delete old.turnReminders
  fs.writeFileSync(database.gameFilePath, JSON.stringify(old))
  // Simulate a reason saved before mention stripping, targeting another allowed recipient.
  const legacy = database.getGame()
  legacy.turnReminders.push({ userId: firstPlayer.id, targetTurn: 1, reason: `Cooldown ends <@${secondPlayer.id}> @everyone` })
  legacy.save()
  const result = await schedule(channel, master, { turns: 1, reason: "@here", user: firstPlayer, user_2: secondPlayer, user_3: secondPlayer })
  assert.match(result, /Already scheduled/)
  await schedule(channel, firstPlayer, { turns: 2, reason: "Truce ends" })
  const Status = require("../commands/info/Status")
  t.mock.method(Status.prototype, "execute", function () { return this.message.channel.send("Status") })
  const advance = makeInteraction("turn", channel, master)
  await submit(advance)
  // The next queued command must see turn 1 and the existing turn 2 reminder.
  assert.match(await schedule(channel, firstPlayer, { turns: 1 }), /Already scheduled for turn 2/)
  assert.deepEqual(advance.events.map(e => e.kind), ["defer", "edit", "followUp", "followUp"])
  assert.equal(advance.events[3].payload.content, "Nobody is playing yet.")
  const reminder = advance.events[2].payload
  assert.deepEqual(reminder.allowedMentions, { parse: [], users: [firstPlayer.id, secondPlayer.id] })
  assert.deepEqual(reminder.content.split("\n").slice(1), [
    `<@${firstPlayer.id}> — Cooldown ends`,
    `<@${secondPlayer.id}> — Turn reminder`,
  ])
  assert.doesNotMatch(reminder.content, /Truce ends/)
  const game = database.getGame()
  assert.deepEqual(game.turnReminders.map(r => r.targetTurn), [1, 1, 2])
  game.nextTurn()
  game.save()
  assert.deepEqual(database.getGame().turnReminders.map(r => r.targetTurn), [2])
})

test("overlapping claims both persist and keep their public replies", { timeout: 5000 }, async () => {
  const { channel, database } = makeGame()
  const first = makeInteraction("claim", channel, firstPlayer, { faction: "North" })
  const second = makeInteraction("claim", channel, secondPlayer, { faction: "South" })

  await submit(first, second)
  for (const interaction of [first, second]) {
    assert.match((await interaction.response).content, /has joined!/)
    assert.deepEqual(interaction.events.map(event => event.kind), ["defer", "edit"])
    assert.deepEqual(interaction.events[0].payload, {})
  }
  assert.deepEqual(database.getGame().getTurn().getAllPlayerIds().sort(), [firstPlayer.id, secondPlayer.id])
})

test("a roll keeps the channel queue until its message link is saved", { timeout: 5000 }, async t => {
  t.mock.method(RollCommand.prototype, "saveRollStats", () => {})
  const { channel, database } = makeGame([firstPlayer])
  const other = makeGame()
  const roll = makeInteraction("roll", channel, firstPlayer, { intention: "Move north" })
  const claim = makeInteraction("claim", channel, secondPlayer, { faction: "South" })
  const otherClaim = makeInteraction("claim", other.channel, secondPlayer)
  const pendingReply = deferred()
  roll.fetchReply = () => pendingReply.promise

  try {
    await submit(roll)
    const result = await roll.response
    assert.deepEqual(roll.events.map(event => event.kind), ["reply"])
    assert.deepEqual(result.allowedMentions, { parse: ["users"] })

    await submit(claim, otherClaim)
    assert.match((await otherClaim.response).content, /has joined!/)
    assert.deepEqual(claim.events, [])
  } finally {
    pendingReply.resolve(roll.message)
  }

  assert.match((await claim.response).content, /has joined!/)
  const savedTurn = database.getGame().getTurn()
  assert.ok(savedTurn.getPlayer(secondPlayer))
  assert.equal(savedTurn._rolls[0].messageLink, `https://discord.com/channels/${guild.id}/${channel.id}/${roll.message.id}`)
})

test("a posted roll survives a reply fetch failure", { timeout: 5000 }, async t => {
  t.mock.method(RollCommand.prototype, "saveRollStats", () => {})
  const logError = t.mock.method(console, "error", () => {})
  const { channel, database } = makeGame([firstPlayer])
  const roll = makeInteraction("roll", channel, firstPlayer, { intention: "Move north" })
  const claim = makeInteraction("claim", channel, secondPlayer)
  const fetchError = new Error("Simulated Discord reply fetch failure")
  roll.fetchReply = async () => { throw fetchError }

  await submit(roll, claim)
  assert.match((await roll.response).content, /rolled/)
  assert.match((await claim.response).content, /has joined!/)
  assert.deepEqual(roll.events.map(event => event.kind), ["reply"])
  assert.equal(logError.mock.calls[0].arguments[1], fetchError)
  assert.equal(database.getGame().getTurn()._rolls.length, 1)
})

test("a claim that expires while queued gets one private reply and never saves", { timeout: 5000 }, async () => {
  const { channel, database } = makeGame()
  const first = makeInteraction("claim", channel, firstPlayer)
  const expired = makeInteraction("claim", channel, secondPlayer)
  const pendingDefer = deferred()
  const deferStarted = deferred()
  const originalDefer = first.deferReply
  first.deferReply = async function(payload) {
    deferStarted.resolve()
    await pendingDefer.promise
    return originalDefer.call(this, payload)
  }

  try {
    await submit(first)
    await deferStarted.promise
    expired.createdTimestamp = Date.now() - 2500
    await submit(expired)
    assert.deepEqual(await expired.response, {
      flags: MessageFlags.Ephemeral,
      content: "This channel is busy. Please try again.",
    })
  } finally {
    pendingDefer.resolve()
  }

  await first.response
  await setImmediate()
  await setImmediate()
  assert.deepEqual(expired.events.map(event => event.kind), ["reply"])
  assert.deepEqual(database.getGame().getTurn().getAllPlayerIds(), [firstPlayer.id])
})

test("a failed defer leaves no write and the next validation error is private", { timeout: 5000 }, async () => {
  const { channel, database } = makeGame()
  const claim = makeInteraction("claim", channel, firstPlayer)
  const roll = makeInteraction("roll", channel, firstPlayer, { intention: "Move north" })
  claim.deferReply = async () => { throw new Error("Simulated Discord defer failure") }

  await submit(claim, roll)
  assert.match((await claim.response).content, /error while running/)
  assert.deepEqual(await roll.response, {
    flags: MessageFlags.Ephemeral,
    content: "You are not playing this game.",
  })
  assert.deepEqual(roll.events.map(event => event.kind), ["reply"])
  assert.deepEqual(database.getGame().getTurn().getAllPlayerIds(), [])
})
