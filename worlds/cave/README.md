# The humming stone

This is the world pack `cave.humming-stone`, Layer 0 of [the cave crawl](../../README.md). You go into the dark on purpose, find a stone by sound and touch, and bring it home. It is pure data: Clockgrove loads it, and no code lives here.

## The world

Four places:

- **Drover's Hut**, where you start. North leads to the Rim.
- **The Rim**, a lip of rock above a crack. South to the Hut, down to the Gullet.
- **The Gullet**, a steep throat of wet stone. Up to the Rim, down to the Shingle.
- **The Shingle**, a low chamber of loose pebbles. Up to the Gullet.

The Gullet and the Shingle are dark. A light in the Gullet also lights the Shingle.

The things:

- **The lantern**, in the Hut. You can carry it and light it. Its candle lasts sixty minutes alight, and nothing refills it.
- **The sill**, in the Hut. It stays put and holds something small.
- **The pebbles**, in the Shingle. They stay put and all look alike.
- **The humming stone**, in the Shingle among the pebbles. You find it by listening or touching in the dark; in the light it keeps quiet.

The stone hums only in darkness. The hum is silent whenever its room is lit, and starts again when the light goes. You hear it from the north in the Hut, and from below in the Rim and the Gullet.

## The drover

**Corrie Tarrow**, an old drover, sits by the hearth in the Hut and never leaves it. Talk to them there. They know a little of the hum from before you came, and why it matters. After that they know only what they saw from the hut: you coming in and taking the lantern. Ask what happened below and they say they don't know.

They remember what you said for as long as the world lasts, so talk to them before you put the stone on the sill: that wins, and ends the world. You can win without speaking to them.

What they know is written in `behavior.json` (`stances`), a line for each subject, and they say those lines word for word when you ask about one. Any other answer uses the world's model budget. With models off or the budget spent, they give one written answer instead (`unavailable` in `visitors.json`). Keep the solution (where the stone lies, how to find it, that it is quiet in light) out of all of these.

## The candle and your body

Time in the cave moves only while someone plays, and a waiting player can pass it. The candle burns a minute for every minute the lantern is lit, and none while it is out. A look says how much is left. When it is gone the lantern won't light again; without its light you can't find the way below the Gullet, so start a new cave.

There is nothing to drink here. After about an hour your body grows thirsty and then starts to fail, far longer than a game takes. Nothing kills you unasked: when your body has no health left you may choose to let it die. The world first refuses, warns "This will end your body's life permanently.", and does it only when you confirm that same warning. All of this is the engine's own rules with the numbers in `behavior.json`.

## Points

There are three points, for a score of 3 of 3. The stone on the sill wins, for both players if there are two:

- **hush**: be in the Gullet or the Shingle with the lit lantern there, which stops the hum. A lantern left burning elsewhere earns nothing.
- **stone**: take the humming stone.
- **home**: put the stone on the sill.

## Walkthrough

Spoilers. This is the saved win, 12 commands:

1. take lantern
2. north
3. down
4. light lantern
5. down
6. put out lantern
7. listen
8. take the stone
9. up
10. up
11. south
12. put the stone on the sill

The hum stops on command 4: the lantern lit in the Gullet lights the Shingle too, and that earns hush. Put the lantern out in the Shingle and the hum returns, so you can find the stone by listening.

## Files

- `manifest.json`: the pack's identity, version and the list of its resources, each with a sha256.
- `resources/spaces/`: the four places.
- `resources/actors/`: the lantern, sill, pebbles, stone and drover.
- `resources/archetypes/`: their kinds, with what can move.
- `resources/policies/clock.json`: the world clock.
- `resources/policies/visitors.json`: what players see and do: names, descriptions, exits, darkness, the hum, the game's opening, its points and the win.
- `resources/policies/behavior.json`: the candle and how it burns, how a body fares, and what the drover knows.
- `resources/policies/perception.json`: how far the drover sees and hears.
- `scenarios/opening.json` and `goldens/opening.json`: the opening scenario and its expected result.
- `playtest-goldens/twelve-commands.json`: the saved win. Its commands were recorded on version 1.2.0 of this pack and are never edited; its results are what this version answers.

The Clockgrove CLI computes the manifest hashes; don't compute them by hand. After you edit a resource, run the check: it refuses with the resource's new sha256, which you copy into `manifest.json`.

## Check it

From the repository root:

```sh
pnpm check
```

It runs `clockgrove pack check`, then `clockgrove world playtest replay`, which plays the saved win again in a running world. The replay needs PostgreSQL 18 with pgvector.

## Play it locally

Local play needs PostgreSQL 18 with pgvector. A scripted client plays the 12 commands above through the play tools, as an AI app and as a texting program. It checks the win, the hum, two players, the candle, the fatal step and the refusals:

```sh
node scripts/play-local.mjs
```

A second script talks to the drover. It checks their written answers with models off. Then, with a local stand-in for the model, it checks exactly what the engine tells them before you go and when you come back. It calls no real model and needs no key:

```sh
node scripts/play-drover.mjs
```

To play by hand, start the world:

```sh
pnpm exec clockgrove world dev --pack worlds/cave --port 0
```

Its `clockgrove.world.ready` line holds `mcpUrl`, the address an AI app plays at, and credentials, which you keep private.

## What changed from version 1

Version 1 was a private game. Version 2 plays as a private world on Clockgrove's living path. The 12 commands and the 3 of 3 are the same. These outputs differ:

| What differs | Why |
| --- | --- |
| Answers come from the `play_*` tools, with the engine's ids and no turn number. | The living path has no turns: time passes as you play. |
| The Hut's id is `cave.base`, not `cave.hut`. Its name is the same. | The engine holds talk in the world's first place by id. |
| The opening is what the game says about itself (`play_games`), word for word. | A living world has no opening text of its own. |
| The lantern's description ends "About sixty minutes of candle.", and it burns down. | The candle is a counted amount now, as this version declares. |
| A changed hum also says why, such as "Why? light", with the act's id. | The living path names the act behind each change. |
| hush counts being in the Gullet or the Shingle with the lit lantern in either, not hearing the hum stop. It still comes on command 4. | A living game's points read the world's state, and no condition names a sound. |
| The win says "The stone lies on the sill, and the hill rests." | A living game's ending must say something. |
| After the win, commands are refused `world-over`, not `won`. | The ending stops the whole world. |
| In the saved win, steps 8 to 11 no longer name the humming stone among what is carried. | A living look lists what you carry by id. The answer to listening names the stone, and the replay does not read names from there. |
| Corrie says what they know in the written lines, with models off too, and the answer says they have always known it. | On the living path a resident's knowledge is a set of lines the author wrote. |
| Corrie no longer hears the hum stop and start, or sees you by number. | The engine tells its residents of people and things, not of standing sounds. |
| A body thirsts, and there is a warning before it dies. | The living path's own rules for a body, with this pack's numbers. |
