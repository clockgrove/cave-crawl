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

- **The lantern**, in the Hut. You can carry it and light it.
- **The sill**, in the Hut. It stays put and holds something small.
- **The pebbles**, in the Shingle. They stay put and all look alike.
- **The humming stone**, in the Shingle among the pebbles. You find it by listening or touching in the dark; in the light it keeps quiet.

The stone hums only in darkness. The hum is silent whenever its room is lit, and starts again when the light goes. You hear it from the north in the Hut, and from below in the Rim and the Gullet.

## The drover

**Corrie Tarrow**, an old drover, sits by the hearth in the Hut and never leaves it. Talk to them there. They know a little of the hum from before you came, and why it matters. After that they know only what they saw and heard from the hut: you taking the lantern, leaving and coming back, and the hum stopping and starting. Ask what happened below and they say they don't know.

They remember what you said and did for as long as the game lasts, so ask them before you put the stone on the sill: that wins, and ends the game. You can win without speaking to them.

Their answers use the world's model budget. With models off or the budget spent, they give one written answer instead (`unavailable`). They are the `game.characters` entry in `visitors.json`; keep the solution (where the stone lies, how to find it, that it is quiet in light) out of its lines and out of the hum's `stopped` and `returned` texts, which the drover hears too.

## Points

Hints are off. There are three points, and all three win, for a score of 3 of 3:

- **hush**: hear the hum stop.
- **stone**: take the humming stone.
- **home**: put the stone on the sill.

## Walkthrough

Spoilers. This is the shortest win the winnability check finds, 12 commands:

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
- `resources/policies/visitors.json`: what players see and do: names, descriptions, exits, darkness, the hum, the drover's voice and knowledge, points and the win.
- `scenarios/opening.json` and `goldens/opening.json`: the opening scenario and its expected result.

The Clockgrove CLI computes the manifest hashes; don't compute them by hand. After you edit a resource, run the check: it refuses with the resource's new sha256, which you copy into `manifest.json`.

## Check it

From the repository root:

```sh
pnpm check
```

It runs `clockgrove pack check`, then `clockgrove pack winnability`, on this pack.

## Play it locally

Local play needs PostgreSQL 18 with pgvector. A scripted client plays the 12 commands above and checks the win, the hum and every refusal:

```sh
node scripts/play-local.mjs
```

A second script talks to the drover. It checks their written answer with models off. Then, with a local stand-in for the model, it checks exactly what the engine tells them before you go, after you return and when you come back to the game later. It calls no real model and needs no key:

```sh
node scripts/play-drover.mjs
```

To play by hand, start the world:

```sh
pnpm exec clockgrove world dev --pack worlds/cave --port 0
```

Its `clockgrove.world.ready` line holds the origin and the player credential. Keep the credential private.
