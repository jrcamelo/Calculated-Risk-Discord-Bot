const assert = require("node:assert/strict")
const { test } = require("node:test")
const Turn = require("../models/turn")

test("initiative shuffles solo players, alliance members and each round", t => {
  const turn = new Turn(null)
  for (const id of ["A", "B", "C", "D", "E"]) {
    turn._players[id] = {
      id,
      alive: id !== "E",
      compareToOtherPlayer: other => id.localeCompare(other.id),
      usernameWithFaction: () => id
    }
  }
  turn.diplomacy = { alliances: [["A", "B", "E"]] }

  // Always swap with the first element, then always leave each element in place.
  let draw = 0
  t.mock.method(Math, "random", () => draw)
  assert.equal(turn.listAlliancesInSemiRandomOrder(), "1. D\n2. B\n3. C\n4. A\n")
  draw = 0.99
  assert.equal(turn.listAlliancesInSemiRandomOrder(), "1. A\n2. C\n3. B\n4. D\n")
  assert.deepEqual(turn.diplomacy.alliances, [["A", "B", "E"]])
})
