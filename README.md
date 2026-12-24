# Hang Time

**Play it: [hang-time.junkdrawer.works](https://hang-time.junkdrawer.works/)**

**Hang tools on a garage peg board to steer a ball bearing into a coffee can.** A wrench is a short ramp, a handsaw is a long slide, a tape measure kicks. Hang what's in the drawer, tap Drop and watch. When it misses, a chalk line shows where it went, and you move something and go again. The line before stays up too, fainter, so you can see what the change did.

<p align="center">
  <img src="docs/phone-board.png" alt="A teal peg board in a pine frame. A ball bearing has left a chalk line down over tools hung on hooks and into a coffee can on the bench" width="250">
  &nbsp;
  <img src="docs/phone-free.png" alt="Free hang: seven wrenches of different sizes on the board with several ball bearings falling through them" width="250">
  &nbsp;
  <img src="docs/phone-boards.png" alt="The list of boards, drawn as numbered hang tags on a peg board, some of them gold with washers under the number, and the last seven days as smaller tags under today's" width="250">
</p>

## How it plays

- **Drag a tool out of the drawer** and let go over the board. It snaps to the peg holes.
- **Swing it** by the yellow handle, with the arrows, or by tapping it again. A tool hangs from one hook and leans on a second, so the only angles are the ones real peg holes allow: twenty-four of them.
- **Eight tools.** The wrench and handsaw are ramps (flip the saw and the teeth slow the ball down). The funnel catches wide, the pipe elbow turns a fall sideways, the tape measure throws the ball back, the magnet bends its path, the heat gun blows it along, and the hammer swings.
- **Undo** takes back anything you did to the wall, Clear in Free hang included, up to two hundred steps.
- **Three brass washers** hang on every board. They're extras.
- **Tools to spare.** Many boards can be done with fewer tools than they hand out. The game remembers the most you've had left over on each, and says so when you beat it.
- **Stuck?** The dashed button paints an outline where a tool goes, like the ones on a real shop wall. It does one tool at a time. Let the tool go over it and it hangs that way, swing and all.
- **Eighty boards, and a new one every day** that's the same for everyone, easy on Mondays and hard by Sunday. The last seven days hang under it in the list, for whoever missed one. Played late, the washers count, but the day isn't one of your days running and can't be shared.
- **Free hang** has every tool and as many as you like. The five wrenches are tuned, and each says its note when you hang it, so with a ball dropping every second or so, the board plays a tune. The slider sets the time between balls, and a finger can go on past its ends. While balls keep dropping the phone stays awake, for ten minutes after the last touch. Share sends your wall as a link, in the time you set. One that somebody sends you has a place of its own beside yours.
- **Five tunes come with it**, a slow one, one with a tape measure for a drum, a waltz and a busy one among them. With nothing up, there's a button that hangs the first one. Next tune goes round them while the one that's up is just as it came. Move a wrench and it's yours.
- On a computer: Space drops, the arrow keys move the selected tool, R and E swing it, F flips it and Delete takes it down. [ and ] (or N) go from one tool to the next, and in Free hang to the tin and the can too, which the arrows slide. Esc puts back whatever you're dragging, H paints an outline and M is the sound. Ctrl+Z (or Cmd+Z) undoes, and with Shift it does it again.
- No account and no server. Your boards and washers stay in your browser, unless you save them to your Google Drive. It works offline and installs to a phone's home screen.

## Saving to Google Drive

At hang-time.junkdrawer.works, the line at the foot of the list of boards turns it on. Then your washers are on every phone and computer where you do that. It's all in one file, `Hang Time.json`, in a folder called Hang Time in your own Google Drive.

- **What goes there:** which boards are done and with which washers, your days, how many drops the first win took, the most tools you've had to spare, drops, outlines shown, which tools you've been introduced to, and your own wall in Free hang with its speed.
- **What stays on each device:** the sound, which board is open, what's half hung on a board, which of the built-in tunes is up, a wall somebody sent you, one of yours that made way for a later one, and whether this device saves to Drive.
- **Nothing is ever taken away by it.** Where two devices differ, each board keeps the run with more washers, and so on for the rest. The wall in Free hang is the one you changed last. If that takes the place of one you'd hung on this device, Undo in Free hang brings yours back, and the game says so if it was another wall altogether. One that you clear is cleared on that device only, so you can listen to the built-in tunes on your phone and still have your wall on the computer. Move something in one of them and that's the wall you changed last.
- Google's sign-in lasts an hour. After that the list says so, and one tap signs in again. The game never waits for it, and never asks.
- **Stop saving here**, in the same place, stops it on that device only. What's in Drive stays, and so does what's on the device. It's also how to change to another Google account: turn it on again and Google asks which one.
- It asks Google only for `drive.file`, which lets it see the files it made and nothing else. It reads your account's email address, to show where it's saving and to sign you in to the same account the next time. It doesn't read your name.
- To take the permission back, remove junkdrawer.works under Third-party apps & services in your Google Account. That goes for every junkdrawer.works project at once.

Nothing about Drive shows anywhere else: not on a test server, and not in the game as one file.

## Running it

It's a static site: plain HTML, CSS and JavaScript, with no build step.

```sh
npx serve .                   # or any static file server, then open the printed address
npm test                      # checks every board has an answer, then plays it in Chromium, and saves to a stand-in for Google Drive (needs Playwright)
node tools/screenshots.mjs    # redraws docs/*.png and og.png
node tools/make-icons.mjs     # redraws the PNG icons from icon.svg
node tools/build.mjs          # the whole game as one HTML file, in dist/
```

To put it online with GitHub Pages: **Settings → Pages → Build and deployment → Deploy from a branch**, then pick `main` and `/ (root)`.

### Where the boards come from

`tools/mine.mjs` plays first and makes the board afterwards. It drops a ball, hangs a tool in its way, sees where the ball goes now, hangs another, and puts the can where it ends up. It throws out answers that depend on a lucky bounce (the ball is nudged a few thousandths of a hole each way), answers that some of their tools would manage without the rest, and boards that waste a tool: a pipe the ball never goes through, a magnet or a heat gun it only lands on, or something taped up that changes nothing. Then a careless player tries each one 1,500 times, which weeds out the ones anybody would get.

How hard a board is comes from `tools/player.mjs`, a stand-in for a person. It hangs a tool where the ball goes, drops, changes one thing, and keeps what gets the ball nearer. `tools/measure.mjs` has it play every mined board twenty times, notes how many drops it needs, and throws out boards that go wrong some other way: an answer that sends the ball up against the top of the frame, or washers you'd get for nothing. `tools/curate.mjs` picks the ones that ship and puts them in order by those drops, so each chapter starts easy and, on the whole, ends harder than the one before. It's given the numbers to pick again and leaves every other board where it is, since somebody may be playing it. A board is played a hundred times more before it goes in, and in the last chapter one that a single tool can do in more than forty places stays out. The stand-in isn't a person, so its numbers only say which of two boards is harder.

A save goes by board number. When a release changes a board, `tools/curate.mjs` adds its number to `REDONE` in `js/boards.js`, and `js/save.js` clears the old tools and outlines off it. The washers stay.

```sh
node tools/mine.mjs tape 60         # look for boards for a chapter, for 60 seconds (the boards go in .mined/, which isn't in the repo)
node tools/measure.mjs              # have the stand-in play the new ones
node tools/curate.mjs 30 31         # pick boards 30 and 31 again, and write js/boards.js and js/daily.js
node tools/curate.mjs --days        # another board for each day whose answer wastes a tool
npm test                            # says what to put in test/physics.txt and sw.js
```

The boards only work if the ball does the same thing on every phone, so `js/sim.js` sticks to sums that every browser rounds the same way: no sines, no cosines, no random numbers. The angles come from pairs of peg holes instead.

### Files

- `js/sim.js`: the physics, the shape of every tool, and what each surface does to the ball.
- `js/draw.js`: the board, the tools, the can and the ball, all drawn in code.
- `js/sound.js`: every clink and thud, also made in code.
- `js/app.js`: dragging, dropping, the drawer, the list of boards.
- `js/save.js`: what's kept between visits, how a save from an older release is read, how two copies of the game that are open at once share it, and how a save and the file in Google Drive are put together.
- `js/sync.js`: saving to Google Drive, with the sign-in every junkdrawer.works project shares.
- `js/boards.js`, `js/daily.js`: the boards. `js/code.js` packs one into a short string. `js/tunes.js`: the tunes Free hang comes with.
- `js/edge-guard.js`: keeps a drag near the side of a phone's screen from counting as Back.
- `tools/mine.mjs`, `tools/measure.mjs`, `tools/player.mjs`, `tools/curate.mjs`: where the boards come from, as above. `tools/answer.mjs` plays an answer and says what its tools do: the order the ball meets them in, which is the order the outlines come in, whether some would do without the rest, and whether a pipe is gone through.
- `tools/tune.mjs`: finds walls that play in time, for Free hang to have ready, and says how close to the beat the ones in `js/tunes.js` are. Nobody can hear them that way: it only measures.
- `test/`: the unit tests, the browser test, and `drive.mjs`, which saves to Google Drive from two devices through `fake-google.mjs`, a stand-in for Google. `physics.txt` is a fingerprint of where every answer ends up. If the physics changes, the boards need making again.
- `fonts/`: Dela Gothic One and Barlow (SIL Open Font License), served from here so nothing loads from elsewhere.
- `sw.js`: keeps a copy for using offline, and opens from it when the connection isn't answering. `FILES` in it is a fingerprint of the files it keeps: change one and `npm test` says what to set it to, so a release never leaves the copy half old.
