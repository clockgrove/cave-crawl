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

## Pictures and sound

When a player asks for them, each `play_look` and `play_act` carries `turnMedia` (`pictures`, `sound` or `both`) and `presents`. The world's [media desk](https://github.com/clockgrove/clockgrove/blob/main/docs/protocols/media-desk.md) then sends, beside the words:

- **A picture**, drawn from the files in `picture/` with no model and at no cost: a block print in three inks (soot black `#17130f`, slate blue `#4f687c` and lantern orange `#e2792a`) on cream paper. Orange is only ever light. In the dark it is one dark sheet, the same everywhere. After the win the stone is on the sill.
- **A radio play** of the turn: the place, the sound of what you did, the words read aloud, and the hum as far off as it is and from its own side. Lighting the lantern near the stone cuts it dead.

`picture/look.json` holds it all: the pieces and where things stand, one storyteller's voice (`Charon`, with a delivery for the dark and one for the line where the hum breaks off), and which sound goes with each place, act and way. The drover and other players speak with the same voice, each in a delivery of their own.

`sounds/` holds the twelve recordings. `sounds.json` records how each was made, and `set.json` gives each the name the look file calls it by. They are AI-made and carry a SynthID mark, which stays. To put in a better version of one, replace its `.wav` (at most 4 MiB) and its entry in `sounds.json`. Nothing else changes.

Two things to know when you edit:

- The look file knows the stone and the pebbles by the engine's handles, `visitor-object-3` and `visitor-group-2`. The number is the thing's place in `entities` in `visitors.json`. If you reorder them, change the handles too. The sill stays first there, so that it is always drawn under the window.
- A thing is drawn only when the words list it. Never draw one into a scene, other than Corrie, who never leaves the hut. The dark sheet must show nothing of the place.

### Check the pictures and sound

```sh
node scripts/check-media.mjs                  # add --keep <directory> to save every picture and clip
```

It plays the 12 commands, two wandering routes and two players in the dark, through the play tools of a local world. It compares every picture, description, clip and transcript with that turn's words, and measures the hum in the clips. Then it wins with media off, the budget spent and the desk down, and checks that the words are the same. It takes two to four minutes, and needs PostgreSQL 18 with pgvector and network access: the media desk isn't in the `clockgrove` package, so it gets the engine at `CLOCKGROVE_COMMIT` from GitHub into a temporary folder and installs it. It calls no real model: a stand-in speaks each line as a tone. `pnpm check` and CI don't run it.

It lists the turns that came without a clip. Clockgrove 0.353.0 can't mix a sharp sound that has no line beside it, so lighting the lantern or putting it out where the hum doesn't change, as in the Hut, gives a picture and no clip. So does picking the stone up again in the light.

### Turn it on in the live cave

The media desk is part of the normal deploy, set by `mediaDesk` in `deploy/environments/production.json`: pictures and sound on, uploads off, and $20 to spend. When that is spent the cave plays on in words. Before the first deploy with it, the owner:

1. Lets the environment's `CLOUDFLARE_API_TOKEN` also do **Account › Containers: Edit**.
2. Makes an R2 API token with Object Read & Write on the bucket `clockgrove-cave-humming-stone--production--media` alone. The first deploy makes that bucket, so don't make it by hand. If Cloudflare won't scope a token to a bucket that isn't there yet, use a wider token for that deploy and replace it with a bucket-only one straight after.
3. Adds four secrets to the GitHub environment `production`: `MEDIA_DESK_STORE_ACCESS_KEY_ID` and `MEDIA_DESK_STORE_SECRET_ACCESS_KEY` (that token's), `MEDIA_DESK_AI_GATEWAY_API_KEY` (a Vercel AI Gateway key) and `MEDIA_DESK_OWNER_TOKEN` (any random text of 16 characters or more).

The engine's [runbook](https://github.com/clockgrove/clockgrove/blob/main/docs/runbooks/media-desk-deploy.md) has the rest, with how to turn it off.

### Record a live game

Two whole games prove it for real, on [#97](https://github.com/clockgrove/cave-crawl/issues/97): one in the Claude app and one by text message on a real phone. For each:

1. Read what the desk has spent so far: `spentMicrousd` (millionths of a dollar) in the answer of `GET https://cave.clockgrove.dev/media-desk/owner/counts`, with the header `Authorization: Bearer <MEDIA_DESK_OWNER_TOKEN>`. Never paste the token anywhere public.
2. Start a screen recording. In the Claude app, add the connector, say "start a game in the cave, with pictures and sound", and play the 12 commands of the walkthrough, one message each. By text message, start the same game with the texting program and send the same 12, one text each.
3. From the recording, write one row for each turn: the command; what arrived, in the order it arrived (words, picture, clip); and the seconds from sending to each. Say so where something didn't come, and what came in its place.
4. For each turn, look and listen: the picture and clip say no more than the words, the dark is only dark, the hum stops on command 4, returns on command 6, and the last picture has the stone on the sill.
5. Read `spentMicrousd` again. The difference is what the desk counted for the game. Check it against the Vercel AI Gateway's own usage page for that time, and give the providers' figure as the total.
6. Post both tables, the two totals, the date and the deployed commit on #97. Leave out phone numbers, tokens and game links.

| Command | Arrived, in order | Words after | Picture after | Clip after | Matches the words |
| --- | --- | --- | --- | --- | --- |
| take lantern | | | | | |

## Files

- `manifest.json`: the pack's identity, version and the list of its resources, each with a sha256.
- `resources/spaces/`: the four places.
- `resources/actors/`: the lantern, sill, pebbles, stone and drover.
- `resources/archetypes/`: their kinds, with what can move.
- `resources/policies/clock.json`: the world clock.
- `resources/policies/visitors.json`: what players see and do: names, descriptions, exits, darkness, the hum, the game's opening, its points and the win.
- `resources/policies/behavior.json`: the candle and how it burns, how a body fares, and what the drover knows.
- `resources/policies/perception.json`: how far the drover sees and hears.
- `picture/look.json` and `picture/pieces/`: the look, the voice, and the drawings.
- `sounds/`: the twelve recordings, how each was made (`sounds.json`) and what each is for (`set.json`).
- `deploy/environments/`: the live cave's settings and the names of its secrets.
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

Version 2.1.0 adds pictures and sound: `visitors.json` allows them to every player, and lists the sill first. The words, the 12 commands and the points are the same.
