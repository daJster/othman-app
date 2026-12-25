# Swipe

Two primitives, one rule: **the finger decides the physical direction, the
surface decides what that direction means.** Left and right are never derived
from the language, because a rightward thumb is a rightward thumb in Arabic and
English alike.

```
src/ui/swipe-pager.tsx     a list you can scrub, with the neighbours mounted
src/ui/swipeable.tsx       one component with left/right or top/bottom actions
src/ui/gestures/           a discrete swipe (direction only) + the shared types
```

## `SwipePager` — a list, previewed

Use it when the content is a list of pages and the gesture should reveal the
neighbour **before** the user decides. The pager mounts `index - 1`, `index`
and `index + 1`, places each at its own physical slot, and moves the strip with
the finger 1:1. Nothing is fetched, laid out or re-rendered between the touch
and the movement.

```tsx
<SwipePager
  index={page - 1}
  count={totalPages}
  width={width}
  reverse // the next page lives on the left (a mushaf)
  fill
  onIndexChange={(next) => goToPage(next + 1)}
  renderItem={(lane, { active }) => (
    <Page data={pages[lane]} interactive={active} />
  )}
/>

<SwipePager
  index={window}
  count={windows}
  width={gridWidth}
  height={gridHeight}
  reverse
  renderItem={renderWindow}
/>
```

| Prop            | Meaning                                                          |
| --------------- | ---------------------------------------------------------------- |
| `index`         | Active item, 0-based. Controlled.                                |
| `count`         | Number of items; lanes outside it are not mounted.               |
| `width`         | Width of one page, in points. The surface owns the measure.      |
| `height`        | Height of one page, in points, unless `fill` is set.             |
| `onIndexChange` | Called **after** the settle animation, once, with the new index. |
| `reverse`       | Put `index + 1` on the left instead of the right.                |
| `threshold`     | Fraction of the width a slow drag must cross (default 20%).      |
| `velocity`      | Points per second that commit regardless of distance (420).      |
| `fill`          | Fill a flex parent (full-screen reader) instead of `height`.     |
| `renderItem`    | `(lane, { active }) => ReactNode`. Keep it pure and cheap.       |

**One position, no re-centre.** The strip's position is a single shared value in
points. Every lane is absolutely placed at `slot * width` and translated by
`-position`; the transform never reads `index`. A commit therefore changes
bookkeeping (`active`, the caller's page) and *no pixels*: the settle already
put the strip exactly where the page now is, and the window only mounts or
unmounts its edge off-screen. There is no offset to reset and no window to swap,
so no frame can show two representations of the same page while they disagree.

**Why it feels instant.** The neighbours are already on screen when the drag
starts. The strip follows the translation directly (no threshold before the
motion starts), edges resist instead of dragging into empty space, and the
release either settles to the neighbour's slot (commit) or returns to the
current one (reject).

**Rhythm.** Every phase is a *named duration*, not a physics result:

1. **Decide** from the strip's position — including wherever a mid-settle grab
   left it — projected ahead by the release velocity (`0.15 s`). A flick that
   travelled three points names a lane from its velocity, not from a sign test
   on `dx`.
2. **Settle** with `withTiming`, `Easing.out(Easing.cubic)`, **200 ms** flat.
   **Reject** is the same curve in reverse, **170 ms**. A page turn happens many
   times a day, so its rhythm is a promise — the same 200 ms every time,
   whatever the finger was doing. (`SETTLE_MS`, `REJECT_MS`, `ENTRANCE_MS` in
   `swipe-pager.tsx`.)
3. **Commit at rest**, when `position` reaches the target, reported once. The
   report re-renders the caller's page (a scan, an overlay, a store write); it
   cannot move the strip, so it does not need a margin to hide behind.

Two reducers would be one too many: the pager passes `reduceMotion:
ReduceMotion.Never` to its own animations, because an OS "remove animations"
setting turning the settle into a jump produced exactly the snap this component
exists to avoid. Reduced motion is handled *here* instead, by committing without
motion.

A queued commit is dropped if the page changed underneath it (a deep link, an
arrow, an edition switch), and it is reported at most once per settled page.

**Pan handler.** The gesture is memoised on the values its worklets capture, so
a re-render during a drag no longer reconfigures gesture-handler under the
finger. `MushafPage` is memoised for the same reason: a turn shifts the window,
and the lanes that did not change must not be rebuilt.

**Why it does not flash.** A committed page is already mounted and displayed;
the commit only flips `active`, and the arriving page's scan is not resized or
remounted by it. The mushaf additionally probes a scan's natural size before
mounting its `<Image>` (see `mushaf-page.tsx`), so the image is decoded once, at
its final frame, instead of being resized after its first paint.

**Reduced motion** keeps the direct manipulation (that is not animation) and
makes the commit instant.

Both surfaces that used to "decide then animate" now use it:

- `src/features/quran/components/page-turn.tsx` — the mushaf, reversed so the
  next page is on the left. Neighbours are scans only (`MushafPage preview`);
  the active page keeps its ayah hit-boxes.
- `src/features/quran/components/activity-band.tsx` — the reading board, three
  months per lane, older to the right. All windows are built from the same
  seeded span; the header updates when the strip settles.

## `Swipeable` — one component, directional actions

Use it for a row, card or panel with two possible outcomes. Only **one axis**
is allowed: a gesture cannot mean left and up at once.

```tsx
<Swipeable
  axis="horizontal"
  onLeft={() => archive(row)}
  onRight={() => pin(row)}
  left={{ travel: 120, opacity: 0.5 }}
  right={{ travel: 96, scale: 0.96, rotate: -2 }}
  onSwipeEnd={(side, committed) => track(side, committed)}
>
  <NotificationRow />
</Swipeable>
```

| Side state   | Effect at full travel                         |
| ------------ | --------------------------------------------- |
| `travel`     | How far the content moves (default: its size) |
| `opacity`    | Final opacity (default 1)                     |
| `scale`      | Final scale (default 1)                       |
| `rotate`     | Final rotation in degrees (default 0)         |
| `resistance` | Follow factor for a side with no callback     |

`onLeft`/`onRight` belong to `axis="horizontal"`; `onTop`/`onBottom` to
`axis="vertical"`. The other pair is not in the type, so a three-gesture
surface cannot be written by accident.

The side action runs **at release**, when the gesture decides; the content then
confirms visually and springs home (`resetAfterAction`, default `true`). Pass
`resetAfterAction={false}` when the action unmounts the row. A side with no
callback resists (35% of the finger) and never commits.

## Testing

`fireGestureHandler` drives the real gesture configuration in Jest; the animation
builders are inert, so tests advance timers to flush the pager's settle before
asserting `onIndexChange`. Pixel behavior is verified on the device with a
mid-drag screenshot: the neighbour must already be visible while the finger is
still down.
