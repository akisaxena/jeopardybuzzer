# Jeopardy Buzzer

A self-hosted, local-network Jeopardy-style quiz night and study app.
One Node.js server, no accounts, no internet dependency — everyone just
opens a URL on their phone. Smart bulbs are optional; no hardware setup is needed.

## Requirements

- A Mac (or any machine) to run the server, on the same Wi-Fi as your players
- [Node.js](https://nodejs.org/) installed (v18+ recommended)
- Optional Philips Wiz smart bulbs, one per team, on the **same network** the server
  can reach (see [Bulb setup](#bulb-setup) if they're on a separate/IoT
  network)

## Setup

```bash
npm install
```

**Skip this step if you don't use bulbs.** Copy `bulbs.json.example` to `bulbs.json` and fill in your bulbs' real IP
addresses:

```bash
cp bulbs.json.example bulbs.json
# then edit bulbs.json with your real bulb IPs
```

```json
[
  { "id": "A", "ip": "192.168.x.x" },
  { "id": "B", "ip": "192.168.x.x" }
]
```

Tip: set a DHCP reservation for each bulb in your router so the IP doesn't
change later. The server reads this file once at startup — restart it after
editing `bulbs.json`.

Optionally copy `wifi.json.example` to `wifi.json` and fill in your real network name
and password — this powers the join-QR-codes screen (see
[QR codes for joining](#qr-codes-for-joining)).

```bash
cp wifi.json.example wifi.json
# then edit wifi.json with your real ssid/password
```

Both `bulbs.json` and `wifi.json` are git-ignored since they contain
network-specific/private details — don't remove them from `.gitignore`.

## Running

```bash
npm start
```

You'll see:

```
Jeopardy buzzer server running at http://localhost:3000
```

The server also prints its home-network URL. Open that URL for a landing page
with links to every screen and a selectable player join link.
Players need the LAN address, not `localhost`.
If automatic detection picks a VPN or the wrong network adapter, start with
`LAN_IP=192.168.1.20 npm start` (using your machine's actual LAN address).

## The four pages

| Page | Who | Purpose |
|---|---|---|
| `/editor` | You, ahead of time | Create/edit games — categories, questions, answers, images |
| `/host` | You, during the game | Pick a game, set up teams, run the board, resolve buzzes |
| `/board` | The TV/projector | Read-only display — categories, board, questions, timer, scores |
| `/buzz` | Each player, on their phone | Join a team, buzz in |

## Running a quiz night

1. Start the server (`npm start`) with your Mac connected to the party Wi-Fi.
2. Open `/editor` ahead of time to create your game (or use the included
   sample game, "Jiya Jale Jeopardy").
3. On your host device (phone/laptop), open `/host`. Pick the game, add team
   names, then **Save Teams & Play**. Team names are remembered on that browser
   for next time. Bulb controls are hidden when no bulbs are configured.
4. Project/cast `/board` onto the TV.
5. On `/host`, click **Show QR Codes** — the board switches to a two-step
   join screen (scan to join WiFi, then scan to join `/buzz`) that players can
   scan straight off the TV. Click it again to hide and return to the game.
6. Run the category intro (**Start** → **Next** → auto-advances to the board
   after the last one), then click cells to reveal questions. Click **Open Buzzers**
   when you finish reading, or enable automatic opening in setup. Use the
   **Answer & Buzz** panel in the host sidebar to mark Correct/Wrong without
   scrolling.
7. If a bulb, a player's connection, or the board itself ever seems stuck,
   refreshing that page is safe — everything resyncs from the server
   automatically within a second or two.

## Game-night comforts

- **Daily Double:** one clue is picked randomly when a new game starts.
  Its location stays hidden until selected, and resumes keep the same location.
  Everyone buzzes normally. Correct earns twice the advertised value; wrong
  subtracts twice the value. No wagers or special team ownership.
- **Teams:** renaming preserves IDs, scores, members and connected phones.
  Players can change/leave teams on the same device. Refresh remembers their
  choice for that game session; a removed team or new session returns to the picker.
- **Phone feedback:** own score, all-team scores, waiting/open/answered/locked-out
  states, Daily Double indicator and last scoring result. Successful buzzes can
  vibrate where supported. Screen wake lock is optional; many browsers require
  HTTPS for it, so it may be unavailable on a plain home-LAN HTTP URL.
- **Host recovery:** Undo keeps the last 30 supported actions (including rulings,
  team edits, score changes, clue selection and finishing). **Return Clue to Board**
  reverses that clue's rulings and makes it available again. **Finish Clue** consumes
  it. Use **Set** for an exact score correction.
- **Saving:** progress saves after gameplay actions, including completed results.
  Resume from the saved game card after restarting the server. Save failures and
  disconnected clients show a message. Offline actions, especially buzzes, are
  not queued for replay.
- **Sound and display:** host mute and sound test controls; fullscreen on the TV.
  Sound still plays on the server Mac via `afplay`, not on player phones.
- **Editor:** visible save status, warnings for incomplete clues, editable values,
  clue preview, image removal/replacement, duplicate games, and JSON import/export including
  question and answer images. Save clue edits before copying/exporting.
  Imports are limited to 32 MB of JSON (base64 images count toward that limit).

## Study tracker (learning mode)

Every Correct/Wrong ruling is remembered **per team name** across sessions. Undo and
**Return Clue to Board** correct the record automatically. Use it to turn a board into revision:

- Give the learner their own team name and play as normal. On the host, **⚑ Flag for review**
  marks a lucky guess so it comes back even though it was marked correct. A clue nobody
  answers counts as a miss for every team that was playing.
- **`/progress`** (also linked from Home and the host header) shows each board's mastery,
  the clues to review with their answers and explanations, per-section strength, and
  **Next up** recommendations. Pick the learner from the dropdown, and the host page reuses that choice.
- On the host's game picker, **Play review round** loads a board with only that learner's
  missed and shaky clues open. Misses are due again after 2 days, shaky clues after 7 days.
  A clue is mastered after two correct answers in a row following a miss.
- Study plans live in `plans/*.json` (weeks, board order, sections, exam date) and drive the
  board-sequence map on `/progress`. See `plans/isso-grade7.json` and
  `games/ISSO_GRADE7_STUDY_PLAN.md` for the ISSO Grade 7 example.

Results are stored in `state/progress.json` (git-ignored, like saved sessions). Back that file
up if you move machines.

## Tests

```bash
npm test
```

Tests cover state rules and an automated DOM-based host/TV/two-phone/editor
workflow against a real HTTP/WebSocket server with temporary game/session storage.
They do not replace checking mobile layouts, vibration, audio and TV fullscreen
on physical devices.

## Adding games by hand or with AI

Games do **not** need to be created by the editor. The library scans JSON files
under `games/`, including nested collections. Supported examples:

```text
games/movie-night/game.json
games/Science_Quiz/game.json
games/Study Packs/History 2026/questions.json
games/Quick revision.json
```

Click **Refresh games folder** in the editor or host after adding files.
Both screens show the actual directory being scanned and the source path of
each game. This helps distinguish different clones or running servers.
Malformed JSON and unsupported game structures are listed with their filename
and an explanation; they do not prevent the other games from loading.
Hidden files/folders and `images/` directories are not scanned, and symbolic
links are reported rather than followed.

Use this structure when asking an AI to generate a game:

```json
{
  "name": "Quick revision",
  "categories": [
    {
      "name": "Science",
      "questions": [
        {
          "value": 100,
          "question": "Which planet is known as the Red Planet?",
          "answer": "Mars",
          "image": null,
          "answerImage": null
        }
      ]
    }
  ]
}
```

Use 1–12 categories and 1–12 questions per category, with the same question count
in every category. Values must be positive whole numbers up to 1,000,000; question
and answer fields must be strings. Images are optional and use paths such as
`images/mars.jpg`, relative to the JSON file's directory. Standalone JSON files
in the same directory share that directory's `images/` folder.

An internal `id` is not required and does not need to match the filename.
The server derives identity from the file's location, so duplicate AI-generated
IDs do not collide. Reads never rewrite files; editor saves update the original
JSON file. Keep file locations stable during a game to retain their association
with saved sessions. A missing `name` falls back to `title`, then the filename
(or containing folder for `game.json`).

## Bulb setup

Bulbs communicate over UDP; if they're on a separate IoT/guest network from
your Mac (common with mesh routers like TP-Link Deco), the server won't be
able to reach them. Either:
- Check your router for a setting that allows the main network to reach the
  IoT network, or
- Re-provision the bulbs onto your main Wi-Fi network instead.

If a bulb is unreachable, the app doesn't show any error — it just won't
light up. Sound and gameplay work fine regardless.

## Sounds

Sound is played by the **server Mac**, using macOS `afplay` and the Mac's
currently selected audio output. The `/buzz` phones, `/host` browser, and
`/board` browser do not play these sounds themselves. Before the game, connect
speakers or a TV to the Mac, select that device under macOS **Sound > Output**,
and turn up its volume. Casting the board to a TV does not by itself guarantee
that the Mac's audio is routed to the TV. If you run the server on a non-macOS
machine, `afplay` is unavailable and these sounds will not play without
changing `server/sound.js` to use a player installed on that machine.

`sounds/buzz.mp3` plays for an accepted buzz while a question is open.
Rejected taps stay silent so they don't interrupt the team answering.
`sounds/reset.mp3` plays when a
held buzzer is cleared (by **Reset Buzzer**, a wrong answer, revealing the
answer, or closing the question). Resetting when nobody has buzzed stays
silent. Replace any clip with your own MP3 using the same filename. To check
the Mac's output independently of the app, run `afplay sounds/buzz.mp3` on
the server Mac.

Optional `sounds/wait.mp3` starts at a lower volume when buzzers open on a
question and loops until a team buzzes. It stops for the buzzer sound and resumes after the
reset sound if the question is still open and another team can try. It also
stops on answer reveal, question close, game change, Undo, or **Mute server
sounds**. Without this file, the game works as before, without waiting music.

For private home use, a 33-second recording of the Jeopardy! thinking music
is available at [Orange Free Sounds](https://orangefreesounds.com/jeopardy-theme-song/)
([MP3 download](https://www.orangefreesounds.com/wp-content/uploads/2014/10/Jeopardy-theme-song.mp3)).
Save it locally as `sounds/wait.mp3`; the file is git-ignored and must not be
committed or redistributed. The source labels the recording **private use
only** and does not claim to own the underlying composition. For use beyond a
private game, obtain the necessary rights or supply music you can use. Other
Jeopardy!-labeled sound samples can be found at
[Quick Sounds](https://quicksounds.com/library/sounds/jeopardy), but their
rights were not verified, so this project keeps its existing buzzer clips.

## QR codes for joining

Once `wifi.json` is set up, clicking **Show QR Codes** on `/host` puts up a
two-step join screen on `/board`:

1. **Join WiFi** — a standard WiFi QR code (scannable by any phone camera,
   no app needed) plus the network name/password as plain text for manual
   entry.
2. **Join the Game** — a QR code pointing at `/buzz` on your Mac's LAN IP
   (auto-detected), plus the URL as text.

Toggle it off from the same button to go back to the game.

## Credits

Game-night format inspired by [JeopardyLabs](https://jeopardylabs.com/) —
this project builds on that idea with a real-time, physical buzzer/bulb
experience layered on top.

## Notes

- No accounts, no database — game content lives as JSON files under `games/`,
  session snapshots under `state/`. Restart the server and choose Resume to
  recover saved progress.
- This is built for a trusted home network for one quiz night, not public
  deployment — there's no authentication. Host/player roles prevent accidental
  misuse but are not access control: anyone on the network can open the host page.
  Don't expose this server to the open internet.
