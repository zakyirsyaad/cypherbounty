# Hushbug design

## Brand

- **Logo.** A beetle seen from above that is also an H. Use `BrandMark` in `frontend/src/components/brand.tsx`. Below 32 px, use its small version with straight legs.
- **Color.** White for reading, ink `#171717` for text and the main button, pink `#F7A8C9` for what stays private. Green means paid and red means a problem, so pink never marks a status. Pink on white is 1.8:1: never use it for text or as the only sign of a state.
- **Type.** Gabarito for headings, Geist for text and controls, Geist Mono for addresses and hashes.
- **Hush bar.** A pink bar with the word "Private" covers each value the reader can't decrypt. "Encrypted" is the same bar in the demo, and "Hidden" covers a value the reader can still reveal. Its width is fixed, because a bar as long as its value would give the value away. Use `HushBar` in `brand.tsx`.

## Concept of the home page

Draw: look from the person who is waiting. Large things cut off by the edge of the screen. Navigation is a small map of the page. The ending is a lot of space and one line. The scene is driven by choosing and seeing the consequence. Color only in the objects.

Obvious page, not built: a heading, a role switch beside a receipt, and a grid of questions.

### Three directions

1. **The wait.** The page is the time between sending a report and getting paid, told to the researcher who waits. Each screen is one moment: sent, judged, locked, paid. Scene: you set the severity as the triager, the researcher's reward changes, and the public line beside it doesn't move.
2. **The specimen drawer.** The page is an entomologist's drawer. Each beetle is a report, pinned with a paper label. Scene: you pick a specimen and choose who reads its label, and the covered lines on the label open or close.
3. **The redacted letter.** The page is one huge letter from the escrow to the researcher, too large for the screen. Scene: you choose who holds the letter, and the bars lift from the lines that reader may see.

Drawn: direction 2.

### The specimen drawer

Idea: every report is a pinned beetle with a paper label, and the label stays covered until you choose who reads it.

Why only this subject: a collection label records what was found and how serious it is, and here that is exactly what must stay hidden while the bug is open. The logo is already a beetle.

- **Screens.** (1) The pitch beside an open drawer that runs off the right and bottom edges. (2) One huge beetle cut off by the left edge, with its label beside it. (3) The questions, quiet, each held by a pin. (4) Empty space, one free pin and one line.
- **Navigation.** The main menu stays, because three roles start there. The map of the page sits in the strip above it: four compartments and a small beetle that walks to where you are. On a phone the compartments follow the pitch.
- **Ending.** One pin is still free. The app footer with the theme switch follows.
- **Signature scene.** Two real reports from the Browser V3 program, High and Medium. Choose a report and a reader, and the bars slide off the lines that reader can open. For the public, both labels stay the same. Built with CSS and React state.
- **Echoes.** Pins beside the questions, hush bars in the app, the beetle in the favicon.
- **Color and type.** White ground, ink beetles, pink only on what is private.
- **Left out.** The wait, because the guided demo already tells a payout step by step. The redacted letter, because one page can't show that two severities look alike.

## The app screens

The home page sells the idea, and the app has to get three people through a slow process. So the app is calm: white, ink, one thing to do per screen. It borrows three parts of the drawer.

- **Beetles name things.** Every program has one beetle, picked by the last digits of its escrow address (`Specimen`), so the catalog and the program page always match. A faded beetle in the catalog means the program is closed, and the status next to it says so in words. Each role also has a beetle on the login pages (`RoleSpecimen`).
- **Pins mark progress.** `Steps` is a row of pins for anything that takes several steps: setting up a program, what happens before and after a report. A filled pin with a check is done, a ringed pin is for the reader to do now, an empty pin waits for someone else. Two pins can be ringed at once when neither step needs the other. `ReportTrack` is the same idea in one line.
- **Hush bars show what is private.** The program page lists the four severities with the public minimum under a bar that covers the real reward. Before the program opens there is nothing to cover, so it says "Not set yet".

Rules for new screens:

- The first thing under the heading is the reader's next task. Gas balance and other upkeep go at the bottom.
- A page that needs one role logs in as that role. Only pages that serve several roles ask.
- Call a program a program. The directory is "Browse programs" everywhere.
- On phones the dashboard menu wraps into small buttons. Nothing scrolls sideways.
- A row that leads to an action shows it as a button, not as loose text.
