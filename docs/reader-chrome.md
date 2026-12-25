# Reader chrome and panels

The mushaf reader is `/reader/[page]`. Its chrome is the header, the footer and
four sheets. This document records the interaction rules the chrome owns, so a
later content package (P5.5, P6.2, P6.3) does not have to rediscover them.

## Layout: chrome is a column, never an overlay

```
┌───────────────────────────┐   ← theme background (dark / light)
│ status bar (theme ink)    │
│ header (pt-safe, glass)   │
├───────────────────────────┤
│ paper (edition.themeColor)│
│   fitted scan + ayah boxes│
├───────────────────────────┤
│ footer (web only, pb-safe)│
└───────────────────────────┘
```

The scan is not behind the chrome. `MushafPage` measures the space it is given,
so hiding the chrome makes the page larger rather than revealing hidden text.
This is the structural reason the chrome can never cover Quran text at any
supported size — there is no z-order to get wrong.

**The paper belongs to the page, the chrome belongs to the theme.** `PageTurn`
paints its container with the edition's paper (`themeColor`) and scopes the
pager's _ink_ to that paper (`paperTheme`): an ayah highlight is a mark on a
printed page, so it stays dark-on-paper even in dark mode. Everything around the
page — the header, the footer, the loading and error states, the status bar —
resolves from the app theme, so the top bar is **dark glass in dark mode and
white glass in light**, and the loading surface is the theme's ground with the
theme's emblem. Painting the whole reader with the scan's paper (the first
attempt) put a cream surface under a dark-mode glass bar and made the chrome's
ink fight the surface.

## Landscape: the big-text mode

The reader is the **only** surface that may rotate. The manifest allows rotation
(`orientation: 'default'`, because a portrait-only manifest cannot be re-opened
for one screen), and `src/platform/orientation.ts` locks `PORTRAIT_UP` for every
other route from the root navigator's path. Both reader presentations — the
`/quran` tab and the `/reader/[page]` modal — count as reader routes.

In landscape the scan is fitted to the **width**, not to the viewport, and the
page runs past the bottom: `MushafPage` wraps it in a vertical `ScrollView`, so
the reader slides up and down to read the rest. Horizontal drags still belong to
`SwipePager` — a vertical one fails its pan (`failOffsetY`) and reaches the
scroll — so page turns keep working at any rotation. Neighbouring pages are
previews: their scroll is disabled.

The lock is re-applied on every navigation, so closing the reader by back, a
deep link or a tab switch returns the app to portrait.

## Page geometry: the scan decides its own rectangle

`MushafPage` draws the scan inside a frame fitted to the scan's **measured**
ratio (`onLoad`), not to the configured 412×600 frame. The bbox payload is
normalised to the image, so the frame must be the image: a fixed frame
letterboxes a 776×1053 scan and shifts every line near the top and bottom by the
letterbox (`pageFrame()` in `bbox-geometry.ts`).

`READER_PAGE_TRIM` crops a uniform fraction of each side (1.2% today; the scans
have no blank margin, and the page number sits about 1.3% above the bottom
edge). Uniform on both axes, so the page's ratio is untouched — the text is
never stretched.

Insets come from `SafeAreaListener` → `Uniwind.updateInsets` (see
`src/app/_layout.tsx`), which is what makes `pt-safe` / `pb-safe` resolve.

## Boot: the branded loader is held, not flashed

A warm catalog, warm bbox tables and a disk-cached scan resolve in a handful of
frames, so `ReaderLoading` (the emblem and the brass bar) used to flash for one
paint — or not be seen at all. The reader screen keeps it up for **1 s** from
its **first focus** (`useBootGate`, `READER_BOOT_HOLD_MS`) as an **overlay over
the body**: the reader still mounts, fetches and paints behind it, so nothing is
delayed, only covered. Focus, not mount, because the native tab bar mounts tab
screens in the background — a mount-timed hold is spent before the reader is
ever on screen. Once the gate has closed it never re-opens, so returning to the
tab is instant; only the first entry pays the second.

It is scoped to this screen — the app's own boot is never held — and the intent
is product, not performance: opening the mushaf should read as "something is
being prepared" rather than the page appearing out of nowhere. A slow boot keeps
the same surface up until its data arrives. A failure, an invalid link or an
empty catalog closes the gate immediately: a loading surface must never hide the
state that explains what happened.

The surface is the **app theme's** ground, not the scan's paper: dark in dark
mode with the light emblem, light in light mode with the dark one. The emblem
picks its own variant (`READER_LOGO.onDark` / `.onLight`) from the same theme
mode, so a dark-mode boot never puts a white mark on a cream page.

The bar is **bounded, not indeterminate**: a brass fill travels 0 → 100 over the
same second the gate holds, with the percentage beside it. The number is the
screen's own clock, not a download's, because there is no byte-level progress
across a restore, a catalog fetch and a multi-megabyte bbox table. If the work
outlives the second the fill holds at 100; a body loader for a retry (where the
wait has no bound) keeps the travelling-segment variant instead.

## Auto-hide: one tap, one outcome

A tap on a page margin (the overlay backdrop) does exactly one of these:

| State               | Tap on margin                  |
| ------------------- | ------------------------------ |
| An ayah is selected | Clears the selection.          |
| Nothing is selected | Shows/hides header and footer. |

Clearing a selection and hiding the controls in the same tap would be a
contradiction: the reader would lose the ayah they were about to act on and lose
the panel button in the same gesture. The accessibility label follows the same
rule (`Clear the selected ayah` vs `Show or hide reader controls`).

The header **collapses**, it does not blink out. Its height and opacity travel
together (220 ms, `Easing.out`), so the page below grows into the space at the
same rate the row leaves it; the container stops accepting taps while collapsed.
A conditional render made the scan jump a header's height in one frame, which
read as a different screen rather than a mode change.

The backdrop only exists on pages that have bbox rows. A page with no geometry
keeps its chrome visible; there is no invisible tap target pretending to work.

## Header

- Exit (labelled, not icon-only) — always reachable, including while the
  catalog or geometry is loading or failing. Absent in the Quran tab, which has
  no stack to pop.
- Surah title — opens the surah picker.
- Second line — the page on web; on a phone only the selected ayah, because the
  gesture is the page control.
- Theme toggle — one tap, showing the mode it will switch to.
- Menu — opens the reader menu.

## Footer

Web only. A thumb turns the page on a phone, and the footer's counter and arrows
would only shrink the scan; the phone hands that height to the page.

Previous/next are **reading-order** actions. In a mushaf "next" moves left, so
the chevrons mirror with the UI language; the labels are translated, and the row
mirrors through `flex-row` in RTL.

At an edition boundary the control is disabled rather than hidden: hiding it
would move the other button under the reader's thumb, and a disabled control can
explain itself to a screen reader. The store also makes the turn a no-op, so the
disabled prop is a UI contract, not the only guard.

The position counter uses `tabular-nums` so the number does not change width on
every turn.

## Sheets

All four use `@expo/ui` `BottomSheet`. The native `MenuView` is deliberately not
used: its own documentation says the trigger renders but actions never fire on
web, and the reader is a cross-platform surface.

### Surah picker

A virtualized `FlatList` of all 114 surahs (D5 explicitly rules out the native
grouped `List` as a picker). Search matches the Arabic name (ignoring
diacritics), the Latin transliteration, or the number. Choosing a row calls
`goToSurah`, which maps surah + ayah to a page through the edition's `bySurah`
table; the selection is cleared and the page is clamped by the store.

Closing the sheet clears the query, so reopening starts from the full list.

### Edition picker

Rows show name, riwaya and page range — the range is why a jump keeps the page
and clamps rather than pretending editions share numbering.

Choosing a row only **requests** an edition. The reader fetches that edition's
geometry and attaches it in one store write; only then does the header show the
new name. A request that is superseded before its query resolves belongs to a
component that no longer exists, so its response can never replace the newer
selection. The first attach (boot) uses `attachEdition`; a different edition
uses `switchEdition`, which clamps the page and clears the selection.

### Menu

Lists the five destinations: Surahs, Editions, Read, Tafsir, Notes. The header
and footer expose the two most-used ones directly.

### Read / Tafsir / Notes panels

P5.4 owns the surface only. Each panel states which ayah it is about (surah name

- ayah number, assembled from the selected row). P5.5 fills Read, P6.2 fills
  Notes (see [`docs/notes.md`](notes.md)) and P6.3 fills Tafsir with live source
  content (see [`docs/tafsir.md`](tafsir.md)). With no selection, the panel asks
  for one instead of rendering an empty box or a spinner that never resolves.

## Accessibility and RTL

- Every icon-only control has a translated `accessibilityLabel`.
- Selection state is exposed with `accessibilityState.selected`; boundaries with
  `accessibilityState.disabled`.
- Labels and numbers are translated/formatted with the active language; icons
  mirror, row order follows the document direction.
- The chrome is not hidden behind a long-press: every destination is reachable
  with a single tap.

## What is still unverified

Device acceptance (task 6.7) is blocked on this machine: no iOS/Android device
or toolchain, and no hosting target for the web build. The sheet drag, native
back-button dismissal and the "chrome never covers text" check at real device
sizes have to be run before P5.4 is accepted.
