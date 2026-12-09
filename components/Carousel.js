/* ══ Carousel ═══════════════════════════════════════════════════════════
   Ported from Bencho (bencho.dev), MIT — bencho.dev/licence.

   WHAT CHANGED IN THE PORT, and nothing else:
   · React → plain DOM. The maths, the constants, the frame loop and the
     pointer handling are the source's. React only ever built the nodes
     here — the animation already wrote `style.transform` directly — so
     the rAF path is identical and, if anything, one diff per
     `pointermove` lighter.
   · SHOTS is this site's eleven photographs at two aspect ratios. See
     CARD_D: cards are sized by their DIAGONAL so a 4:3 frame and a 3:4
     frame read as the same size, and the card box is the picture's own
     ratio — nothing is cropped into a portrait slat.
   · All eleven photographs are on one wide, FLAT ring — 32.7° apart, no
     turn about each card's own axis, neighbours overlapping at the
     shoulder. The ring is sized so that overlap is a hand of prints
     rather than a heap; see ORBIT.
   · A flat mode for narrow screens (`.car[data-mode="strip"]`), where a
     360° ring is unreadable. Same `turn`, same settle, same throw; only
     the placement differs. See the note under STRIP_SCALE.
   · The six Bencho tokens are mapped in style.css, scoped to `.car`. */

(function () {
  "use strict";

  /* ── inlined from lab/spring ──────────────────────── */
  /* ── one spring, for everything that settles ───────────────
     The maths was already on this bench twice, copied by hand:
     Humidity's wheel and Brightness's column both accumulate
     velocity toward a target, damp it, and snap when both the
     delta and the velocity fall under 0.02. Two copies is a
     coincidence; five would be a policy, so it comes out here
     before the elastic blocks are written against it.

     Frames, not milliseconds. `dt` is expressed in sixtieths of
     a second and the damping is RAISED to it rather than
     multiplied by it, so a dropped frame decays the same amount
     of energy as the two frames it replaced. Multiplying is the
     version that makes a spring behave differently on a busy
     page, which is the hardest kind of bug to see.

     The loop parks itself the moment the value has settled — no
     permanent requestAnimationFrame per card. */

  /* 0..100 into the two numbers a spring actually has.

     50 is what Humidity and Brightness were tuned at, which is
     the rule every elastic knob on this bench follows. Turn the
     knob to the middle and nothing has changed.

     The pair is chosen by DAMPING RATIO and then written back
     as stiffness and decay:

       zeta = -ln(d) / (2 * sqrt(k))

       0   → zeta ~0.85, heavy, arrives without a ring
       50  → zeta ~0.41, near where Humidity and Brightness sit
       100 → zeta ~0.20, lively, two visible rebounds */
  const springOf = (tune) => ({
    /* stiffness: how hard it is pulled toward the target */
    k: 0.08 + (tune / 100) * 0.16,
    /* decay, per frame: how much of the velocity survives */
    d: 0.62 + (tune / 100) * 0.2,
  });

  /* Units matter. The snap threshold is absolute, so a caller
     works in pixels or in 0..100 — a spring driven over 0..1
     would be "settled" before it had visibly moved. */
  function spring(tune, instant, onFrame) {
    let cur = 0;
    let goal = 0;
    let vel = 0;
    let raf = 0;
    let prev = 0;

    const tick = (t) => {
      const dt = prev ? clamp((t - prev) / 16.67, 0, 2.5) : 1;
      prev = t;
      const { k, d } = springOf(tune);
      vel += (goal - cur) * k * dt;
      vel *= Math.pow(d, dt);
      cur += vel * dt;
      if (Math.abs(goal - cur) < 0.02 && Math.abs(vel) < 0.02) {
        cur = goal;
        vel = 0;
        onFrame();
        raf = 0;
        return;
      }
      onFrame();
      raf = requestAnimationFrame(tick);
    };

    return {
      get: () => cur,
      to(v) {
        goal = v;
        if (instant) {
          cur = v;
          vel = 0;
          onFrame();
          return;
        }
        /* A retarget mid-flight keeps the loop and the velocity,
           so the card continues rather than snapping. */
        if (!raf) {
          prev = 0;
          raf = requestAnimationFrame(tick);
        }
      },
    };
  }

  /* Read once, the way the wheel and the pill nav do. A
     preference, not a live input. */
  const stillness = () =>
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  /* ── inlined from lab/motion ──────────────────────── */
  /* ── elastic, as numbers a person can hold ─────────────────
     Several blocks here are the same idea in different clothes:
     something travels, stretches on the way, and overshoots
     when it lands. Their character lives in a duration and in
     one control point of a bezier — which is exactly the kind
     of thing nobody should have to name in order to tune.

     So the outside of every elastic knob is 0..100 and the
     inside is real units, and **50 is always what the component
     was already tuned to**. Turn every knob on the bench to the
     middle and nothing has changed. That is what makes these
     safe to expose: the default is not a number somebody has to
     remember, it is the middle of the slider.

     Both ends have to be shippable, which is the constraint
     that actually shapes these curves. */

  /* How long it takes, slower to faster, as a multiplier on
     whatever the component's own tuned duration is. 0 is a
     little over half again as slow, 100 is two and a half times
     as fast, 50 is exactly 1. */
  const rate = (speed) => 1.6 - (speed / 100) * 1.2;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const out = (t) => 1 - (1 - t) ** 4;
  const mod = (v, m) => ((v % m) + m) % m;

  /* ══ the photographs ══════════════════════════════════════
     SHOTS was Bencho's own pictures, which is not licensed to
     travel. These are this site's, at `pictures/carousel/` —
     1000px on the long side rather than the 3–5MB originals
     next door, because eleven of those is a 30MB page.

     `w` and `h` are the real pixel dimensions and they are what
     the card is sized from, so a landscape stays landscape. A
     `cover` background inside a box of the picture's OWN ratio
     never crops anything at all.

     The order is the order you meet them: swipe once and the
     next one in this list comes forward. */
  const SHOTS = [
    { name: "橘子洲头", src: "pictures/carousel/橘子洲头.jpg", w: 1000, h: 750 },
    { name: "石家庄驼峰", src: "pictures/carousel/石家庄驼峰.jpg", w: 750, h: 1000 },
    { name: "柳叶湖", src: "pictures/carousel/柳叶湖.jpg", w: 1000, h: 750 },
    { name: "登顶驼峰", src: "pictures/carousel/登顶驼峰.jpg", w: 750, h: 1000 },
    { name: "钟楼", src: "pictures/carousel/钟楼.jpg", w: 1000, h: 750 },
    { name: "石家庄正定城墙", src: "pictures/carousel/石家庄正定城墙.jpg", w: 750, h: 1000 },
    { name: "重庆和舅舅", src: "pictures/carousel/重庆和舅舅.jpg", w: 1000, h: 750 },
    { name: "石家庄正定古塔", src: "pictures/carousel/石家庄正定古塔.jpg", w: 750, h: 1000 },
    { name: "重庆乌江", src: "pictures/carousel/重庆乌江.jpg", w: 1000, h: 750 },
    { name: "陕西大剧院听曲", src: "pictures/carousel/陕西大剧院听曲.jpg", w: 750, h: 1000 },
    { name: "徐州云龙山索道", src: "pictures/carousel/徐州云龙山索道.jpg", w: 750, h: 1000 },
  ];

  const N = SHOTS.length;

  /* ══ Carousel ═════════════════════════════════════════════
     Cards on a turntable that drift at rest, give under the
     pointer, and can be swiped round.

     NOTHING EVER LEAVES THE FRAME, and that is the whole
     arrangement. This was a row twice — cards in a line, with
     the ones at the ends either dissolving into a mask or being
     cut by the edge of a box — and both are answers to the same
     question: what happens to a card when it runs out of block?
     A ring does not ask it. The cards go ROUND: out to one
     side, back and small, round to the other side, forward
     again. The furthest a card ever gets is the radius, which
     is a number this component chose, so there is no edge to
     treat and no box to put it in.

     IT IS THEREFORE ENDLESS. A row has a first card and a last
     one and has to decide what to do at each; a ring has
     neither, so the swipe never runs out and never rubber-bands.
     Swipe once and the front card shrinks and goes to the back
     while the next one comes forward — which is the motion he
     described, and it falls out of the geometry rather than
     being animated on top of it.

     THE ANGLE IS NOT TAKEN MODULO ANYTHING. `turn` counts up
     and down without limit and the angle is `(i - turn) * step`.
     Wrapping it to 0..360 would send a card the long way round
     the moment it crossed the seam, which is the one visible bug
     this arrangement can have.

     THREE MOTIONS, THREE ELEMENTS, ONE TRANSFORM EACH. The slot
     carries where the card is on the ring, the floater carries
     the drift, the card carries the tilt. They are nested
     rather than composed into one string because they are owned
     by three different things — the drag, a CSS animation and a
     pair of springs — and a single element cannot be written by
     three authors without one of them losing. */

  /* ── every photograph on one ring ─────────────────────────
     Bencho's ring carried one card per picture, and this one
     still does — but the count went from five to eleven, and
     that is the whole reason the numbers below are not the
     source's.

     Eleven pictures on a circle is 32.7° apart. At 32.7° a
     neighbour is 0.96 of the front card's size and 0.56 of the
     radius away: close enough that a small radius stacks them,
     far enough that a large one lets them fan. So the radius is
     the number that decides whether this reads as a ring of
     photographs or as a heap of prints, and it is set below by
     arithmetic — a chord long enough to leave a few tens of
     pixels of overlap between neighbours — rather than by eye.

     NO CARD TURNS ABOUT ITS OWN AXIS. There was a `rotateY` on
     the shoulders for a while, on the argument that a wide
     photograph at an angle should foreshorten. It made the ring
     read as a drum turned toward the viewer, which is a
     different object than a turntable seen from above: the point
     of this arrangement is that every picture is still facing
     you, at a different distance. Flat is the look.

     A photograph leaves the ring at the back — at ±180°, where
     it is completely behind the front card — and re-enters on
     the far side. Nothing is repainted and nothing is swapped:
     each picture keeps its own node, its own tilt and its own
     drift for the whole session, and simply stops being drawn
     while it is behind the card in front.
  */
  const SLOTS = 11;

  /* ── the card is the PICTURES' own ratio ──────────────────
     Bencho fixed this at 206x292 because its pictures were 2:3
     and a card that reads as a card rather than as a slat was
     worth trimming six per cent off the height. This site's
     pictures are 3:4 and 4:3 — reciprocal, so there is no single
     box that flatters both.

     Sizing by DIAGONAL is what makes them equal: a 3:4 frame and
     a 4:3 frame with the same diagonal are the same photograph
     turned on its side, and neither one is "the big one". 320
     puts the 3:4 cards at 192x256 and the 4:3 ones at 256x192 —
     the same picture at the same size, turned.

     It is smaller than Bencho's 206x292 because it must be: the
     chord between eleven neighbours is a third of the chord
     between five, so a card that still cleared its neighbour
     would have to be a third as wide, and a third as wide is a
     stamp. Overlap at the shoulder is the price of the count,
     and it is a price worth paying — see ORBIT. */
  const CARD_D = 320;

  /* ── how far out to the sides the ring reaches ────────────
     The number this whole composition hangs on. Eleven cards at
     380 put their centres 214 apart, and the narrowest card on
     the ring is 192 wide: every pair of neighbours overlaps by
     about twenty pixels, and the widest pair by seventy.

     That is the arrangement, not a mistake. Overlapping is what
     a hand of photographs looks like, and a ring where adjacent
     cards merely touch reads as a frieze — a line of pictures
     bent round, which is the thing this component was built to
     avoid. Contact sheets have overlapped for a hundred years
     because it is how prints land on a table.

     Bencho's 138 at 72° gave a 162 chord against a 206 card, so
     the source was overlapping more than this. 380 is as close
     to "just a little overlap" as eleven cards allow. */
  const ORBIT = 380;

  /* ── how much smaller the back of the ring is ─────────────
     Read as a percentage of the way to half size: 100 puts the
     card at the back at 0.5, which is where this sits. The knob
     runs to 150 — 0.25.

     `1 - depth / 200` rather than the arithmetic it replaced,
     which said the same thing with a 0.5 buried in it.

     110 rather than 100: with eleven cards there are four on
     each side past the shoulder instead of one, and the ones at
     the back need to be far enough down in size that the eye
     reads them as the far side of a ring rather than as more
     cards at the edge. */
  const DEPTH = 110;
  const DEPTH_MAX = 150;
  const CORNER = 20;
  const FLOAT = 15;
  const SINK = 50;
  const SETTLE = 50;

  /* ── how far back the ring leans ───────────────────────────
     A card at the back sits this much higher than one at the
     front. Scale alone says smaller, which the eye can read as
     further away OR as literally smaller; a card that also
     rides UP as it recedes is unmistakably going back, because
     that is what a ring seen from slightly above does. It costs
     one term and it is most of what makes the depth read.

     38 rather than 22 in the source, for a second reason: at 22
     the card at the very back was invisible, so one of the four
     was hidden completely at rest — and seeing something behind
     is what tells you the ring goes round.

     80 here, because a ring seen flat has no other cue. With no
     `rotateY` anywhere, a card's distance is carried entirely by
     its size and its height: at 38 the far half of the ring sat
     almost level with the front card and the whole thing read as
     one horizontal band of prints. At 80 the ring shows its
     shape — the sides climb as they recede — and it still looks
     like a turntable rather than a spiral. */
  const LEAN = 80;

  /* how many px of drag turn the ring one position */
  const PULL = 140;

  /* how far ahead of the release the throw looks, in ms of
     travel. It is what makes a short fast flick move a card:
     without it a swipe is judged on distance alone and a quick
     one that barely moved counts for nothing. */
  const TOSS = 150;
  /* and how many it may skip. A flick can carry two; past that
     the ring blurs and you have lost your place on it. */
  const MOST = 2;

  const BASE = 620;

  /* ── the frame, and it is only a frame ─────────────────────
     No box, no clip, no mask. Nothing here hides its overflow,
     which is what makes the next decision affordable.

     ── SIZED FOR THE DEFAULT, NOT FOR THE EXTREMES ───────────
     A block is fitted to its column by its bounding BOX — so
     air inside the box is the block being drawn smaller.

     960x400 is the shipping ring plus about thirty pixels of
     margin. It is the reference the whole thing is drawn
     against: the stage is then scaled by `k` (see `layout`) to
     whatever width the column actually has, so the ring fills
     its card on the page instead of sitting in it as a 476px
     island. Nothing in the geometry changes with `k` — the same
     numbers, printed larger.

     Wider than tall on purpose: a ring of eleven is a wide
     object, and the height is only what the front card and the
     lean of the back ones need. */
  const REF_W = 960;
  const REF_H = 400;

  /* ── every photograph sits at its own angle ────────────────
     Numbers that are not a pattern: no two the same, no
     symmetry to spot, and they do not alternate. A ring where
     the angles went -4, +4, -4, +4 is an arrangement somebody
     made; numbers that are merely different are a handful of
     photographs somebody put down.

     There is one per picture, and it travels with the picture
     through the slots rather than belonging to a slot — the
     turntable turns, the photographs keep their own lean. */
  const ANGLE = [-4.2, 2.6, -1.4, 3.8, 1.7, -3.1, 0.7, 4.4, -2.3, 1.2, -3.6];

  /* the drift's periods, deliberately awkward so no two cards
     are ever doing the same thing, and one per picture for the
     same reason as ANGLE. See the note in style.css. */
  const PERIOD = [4.7, 5.9, 6.7, 5.3, 7.1, 6.1, 4.3, 6.9, 5.7, 7.7, 5.1];

  /* ── which one is at the front when it opens ───────────────
     BY NAME, not by index. An index here would be a number that
     silently means a different picture the day somebody
     reorders the list — and "the card it opens on" is a
     decision, not an accident of where a line got pasted.
     Falls back to the middle of the ring if the name is gone. */
  const FRONT = "登顶驼峰";
  const OPENS_ON = (() => {
    const i = SHOTS.findIndex((s) => s.name === FRONT);
    return i < 0 ? Math.floor((N - 1) / 2) : i;
  })();

  /* ── the flat mode ────────────────────────────────────────
     Narrow screens get a row, not a ring: at 390px the ring's
     shoulders are past the edges and the front card is the only
     readable one. The row keeps the same `turn`, the same PULL,
     the same throw and the same settle — and the same promise
     that nothing runs out, because the strip wraps by a whole
     cycle rather than by a rubber band.

     A row also gives every photograph its own slot, so all
     eleven are in it at once. That is affordable here and not
     on the ring: a row is one card wide, and a ring is eleven
     angles wide — which is why the ring has to spend its room
     on overlap. */
  const STRIP_SCALE = 0.8;
  const STRIP_GAP = 18;
  const STRIP_BELOW = 620;

  /* ══ card ═════════════════════════════════════════════════
     One card, and the press is its own.

     A card per instance rather than a loop, because the tilt is
     a pair of springs. It costs nothing at rest: a spring at its
     target runs no loop at all. */
  function makeCard(shot, opts) {
    const el = document.createElement("div");
    el.className = "car-card";
    el.style.backgroundImage = `url("${shot.src}")`;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", shot.name);

    const sheen = document.createElement("span");
    sheen.className = "car-sheen";
    sheen.setAttribute("aria-hidden", "true");
    el.appendChild(sheen);

    const still = opts.still;
    const deep = clamp(opts.sink, 0, 100) / 100;
    const max = deep * 13;

    let on = false;
    let box = null;

    /* ── the state, and there is only this ───────────────────
       Where the pointer is, as -1..1 on each axis, sprung. The
       spring is on the POSITION rather than on the rotation, so
       the transform and both gradients are three readings of one
       number instead of three things animating toward the same
       place. */
    const paint = () => {
      const sx = sxSpring.get();
      const sy = sySpring.get();
      const lit = litSpring.get();

      /* IT SINKS, IT DOES NOT LIFT — the tilt card's rule. The
         point you are over goes AWAY and the far side comes up,
         so the card is being touched rather than displayed. */
      const rx = -sy * max;
      const ry = sx * max;

      /* the pointer in the card's own terms, as a PERCENTAGE. The
         page, the strip and the ring all draw this card at their
         own scale, and a gradient placed in pixels would land
         somewhere else in each of them. */
      const px = ((sx + 1) / 2) * 100;
      const py = ((sy + 1) / 2) * 100;
      const dark = deep * 0.5 * lit;
      /* the rim is a hint, not a highlight: at the tilt card's own
         0.34 a white wash slides across the photograph and reads
         as a sheen laid ON the picture rather than as the far edge
         of a dented surface catching light */
      const rim = deep * 0.16 * lit;

      /* translateZ FIRST, so the retreat is measured in the
         room's axes rather than in the card's own — after a
         rotation the card's z points off to one side and
         "back" stops meaning back */
      el.style.transform =
        `translateZ(${(-10 * deep * lit).toFixed(2)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      sheen.style.backgroundImage =
        `radial-gradient(44% 36% at ${px.toFixed(1)}% ${py.toFixed(1)}%, rgba(9, 14, 28, ${dark.toFixed(3)}) 0%, rgba(9, 14, 28, 0) 100%), ` +
        `radial-gradient(54% 44% at ${(100 - px).toFixed(1)}% ${(100 - py).toFixed(1)}%, rgba(255, 255, 255, ${rim.toFixed(3)}) 0%, rgba(255, 255, 255, 0) 100%)`;
    };

    const sxSpring = spring(50, still, paint);
    const sySpring = spring(50, still, paint);
    const litSpring = spring(50, still, paint);

    const track = (e) => {
      if (!box) box = el.getBoundingClientRect();
      const b = box;
      if (!b.width || !b.height) return;
      sxSpring.to(clamp(((e.clientX - b.left) / b.width) * 2 - 1, -1, 1));
      sySpring.to(clamp(((e.clientY - b.top) / b.height) * 2 - 1, -1, 1));
      litSpring.to(1);
      on = true;
    };

    const release = () => {
      /* the card may have moved since the press began — the ring
         glides — so the next press measures again rather than
         aiming at where the photograph used to be */
      box = null;
      on = false;
      sxSpring.to(0);
      sySpring.to(0);
      litSpring.to(0);
    };

    el.addEventListener("pointermove", track);
    el.addEventListener("pointerdown", () => {
      box = null;
      on = true;
      litSpring.to(1);
    });
    /* `out` with a containment test rather than `leave` — a
       pointer that leaves carrying `relatedTarget: null` does not
       synthesise a leave, and the card would finish still sunk
       under a cursor that had gone. */
    el.addEventListener("pointerout", (e) => {
      const to = e.relatedTarget;
      if (!to || !el.contains(to)) release();
    });
    el.addEventListener("pointercancel", release);

    return {
      el,
      /* `off` is a card under a finger that is turning the ring:
         it is being carried, not pressed — and two gestures
         fighting for one transform is the one way this can look
         broken */
      idle(v) {
        if (v || !on) release();
      },
      resize(k) {
        el.style.borderRadius = `${opts.corner * k}px`;
        sheen.style.borderRadius = `${opts.corner * k}px`;
      },
    };
  }

  const write = (el, sp, angle, k) => {
    /* NO OPACITY IS WRITTEN HERE. The cards used to fade with
       distance, which meant dragging dimmed and lit every one of
       them — the whole block pulsed on a gesture that should
       only move things round. Size, lean and paint order say
       which is in front; none of them touch the picture.

       AND NO rotateY EITHER. A card turned about its own axis
       does two things at once — it shrinks in width and it reads
       as a drum, a cylinder turned toward you. That is a
       different object from a turntable seen from above, where
       every photograph is still facing you and only the distance
       changes. Flat is the look; the tilt below is the card's
       resting lean, not a turn into depth. */
    el.style.transform =
      `translate(-50%, -50%) translate(${sp.x.toFixed(2)}px, ${sp.y.toFixed(2)}px) rotate(${angle.toFixed(2)}deg) scale(${sp.s.toFixed(4)})`;
    el.style.zIndex = String(sp.z);
    if (k) el.style.borderRadius = `${CORNER * k}px`;
  };

  /* ══ the component ════════════════════════════════════════ */
  function mount(root, pass = {}) {
    const opts = {
      /* how far out to the sides the ring reaches, in px, at k=1 */
      orbit: ORBIT,
      /* how much smaller the back of the ring is, 0..100 */
      depth: DEPTH,
      corner: CORNER,
      /* how much they drift at rest, 0..100 — 0 is a still ring,
         which is a real setting and not a broken one */
      float: FLOAT,
      /* how deep the pointer presses, 0..100 */
      sink: SINK,
      /* how quickly a swipe settles, 0..100 */
      settle: SETTLE,
      /* ── seconds for one whole turn of the ring ──────────
         0 is off, and off is the default: this ring is a thing
         you push, and one that also drifts round on its own
         would be answering a gesture nobody made. */
      spin: 0,
      ...pass,
    };

    const still = stillness();

    root.classList.add("car");
    root.setAttribute("data-mode", "ring");

    const track = document.createElement("div");
    track.className = "car-track";
    track.setAttribute("role", "group");
    track.setAttribute("aria-label", "行路照片，可左右拖动");
    track.setAttribute("aria-roledescription", "carousel");
    track.tabIndex = 0;
    root.appendChild(track);

    const cards = SHOTS.map((shot, i) => {
      const slot = document.createElement("div");
      slot.className = "car-slot";

      const float = document.createElement("div");
      float.className = "car-float";
      float.style.animationName = opts.float <= 0 ? "none" : "";
      float.style.animationDuration = `${PERIOD[i % PERIOD.length]}s`;
      float.style.setProperty("--lift", `${((clamp(opts.float, 0, 100) / 100) * 16).toFixed(2)}px`);
      float.style.setProperty("--sway", `${((clamp(opts.float, 0, 100) / 100) * 1.4).toFixed(2)}deg`);

      const card = makeCard(shot, { sink: opts.sink, corner: opts.corner, still });
      float.appendChild(card.el);
      slot.appendChild(float);
      track.appendChild(slot);

      return { slot, float, card, ratio: shot.w / shot.h, i };
    });

    /* ── where the ring is, and it is a plain value ──────────
       A continuous position in photograph-steps: 0 puts the
       first picture at the front, 1.5 is halfway between the
       second and third. It changes every frame of a drag, which
       is exactly the value that must not trigger a layout — the
       nodes are painted, not re-created.

       It is NOT clamped and NOT wrapped. See the note at the top:
       this is the number a modulo would ruin. */
    let turn = OPENS_ON;
    let raf = 0;
    let k = 1;
    let mode = "ring";
    let orbit = opts.orbit;
    let depth = opts.depth;
    let pull = PULL;
    let centers = [];
    let cycle = 0;
    let drag = null;
    let held = false;

    const setHeld = (v) => {
      held = v;
      track.setAttribute("data-held", v ? "true" : "false");
      cards.forEach((c) => c.card.idle(v || still));
    };

    const paint = () => {
      if (mode === "ring") {
        const step = (Math.PI * 2) / SLOTS;
        const edge = SLOTS / 2 + 1e-6;
        cards.forEach((c) => {
          /* the picture's place in photograph-steps, taken the
             short way round so a card never crosses the seam the
             long way. This number IS the angle, and it is why
             nothing here takes the turn modulo 360. */
          let d = c.i - turn;
          d -= Math.round(d / N) * N;

          /* past the last slot there is nothing left — the card is
             at ±180°, directly behind the front one, and it stops
             being drawn rather than being faded out: see the note
             about opacity above. It is the only place a card can
             appear or disappear without being seen, which is why
             the window is the whole ring and not a narrower one. */
          const on = Math.abs(d) <= edge;
          c.slot.style.visibility = on ? "" : "hidden";
          if (!on) return;

          const th = d * step;
          const f = (Math.cos(th) + 1) / 2;
          write(c.slot, {
            x: Math.sin(th) * orbit,
            y: -(1 - f) * LEAN,
            s: mix(1 - clamp(depth, 0, DEPTH_MAX) / 200, 1, f),
            /* ── paint order is a z-index, by hand ──────────
               Everything here is 2D — scale and offset, not
               translateZ — so nothing sorts itself and a card
               would otherwise paint in DOM order and sit over
               the one in front of it. `f` already knows which
               is nearer. */
            z: Math.round(f * 100),
          }, ANGLE[c.i % ANGLE.length], k);
        });
      } else {
        const at = centerAt(turn);
        const pitch = cycle / N;
        cards.forEach((c, i) => {
          let dx = centers[i] - at;
          dx -= Math.round(dx / cycle) * cycle;
          const dd = Math.abs(dx) / pitch;
          c.slot.style.visibility = "";
          write(c.slot, {
            x: dx,
            y: 0,
            s: Math.pow(STRIP_SCALE, Math.min(dd, 3)),
            z: Math.round(200 - dd * 40),
          }, 0, 0, 0);
        });
      }
    };

    /* the middle of the strip at a continuous position, read
       through the cumulative widths — the cards are different
       widths, so there is no single pitch to multiply by */
    const centerAt = (pos) => {
      const i0 = Math.floor(pos);
      const f = pos - i0;
      const a = mod(i0, N);
      const b = (a + 1) % N;
      const ca = centers[a];
      const cb = b === 0 ? centers[0] + cycle : centers[b];
      return mix(ca, cb, f);
    };

    /* ── layout ──────────────────────────────────────────────
       The stage is the column's width, capped, and `k` scales
       every number in the design by the same factor. Fixed at
       these two numbers per width, because a frame that grew
       with a knob would rescale the whole block every time one
       moved — which is the thing a ResizeObserver would do. */
    let seenW = -1;
    const layout = () => {
      const w = root.clientWidth || REF_W;
      const next = w < STRIP_BELOW ? "strip" : "ring";
      /* the stage's own height changes below, and a ResizeObserver
         reports that too — so this reads WIDTH and returns when
         only the height moved. Without it every layout would
         schedule the next one. */
      if (w === seenW && next === mode) return;
      seenW = w;
      mode = next;
      root.setAttribute("data-mode", mode);

      if (mode === "ring") {
        k = w / REF_W;
        orbit = opts.orbit * k;
        pull = PULL * k;
        root.style.height = `${(REF_H * k).toFixed(1)}px`;
        cards.forEach((c) => {
          const diag = CARD_D * k;
          const h = diag / Math.hypot(1, c.ratio);
          c.slot.style.width = `${(h * c.ratio).toFixed(1)}px`;
          c.slot.style.height = `${h.toFixed(1)}px`;
        });
      } else {
        /* the strip keeps one HEIGHT, not one width, so a
           landscape photograph on a phone is wide and short
           rather than a vertical crop of itself */
        const h = clamp(w * 0.73, 190, 330);
        pull = h * 0.78;
        root.style.height = `${(h + 46).toFixed(1)}px`;
        let x = 0;
        centers = [];
        cards.forEach((c) => {
          const cw = h * c.ratio;
          c.slot.style.width = `${cw.toFixed(1)}px`;
          c.slot.style.height = `${h.toFixed(1)}px`;
          centers.push(x + cw / 2);
          x += cw + STRIP_GAP;
        });
        cycle = x;
      }

      /* the corner is the one number the strip does not scale
         from the stage: its cards are a fixed 0.8 of a card */
      cards.forEach((c) => c.card.resize(mode === "ring" ? k : 0.8));
      paint();
    };

    /* placed on mount, and again whenever the column changes
       width under it */
    layout();
    let ro = 0;
    const onResize = () => {
      cancelAnimationFrame(ro);
      ro = requestAnimationFrame(layout);
    };
    window.addEventListener("resize", onResize, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(onResize).observe(root);
    }

    /* ── the ring turning itself ─────────────────────────────
       Its own frame loop and its own handle, deliberately not
       `raf` — that one belongs to the settle after a swipe, and
       the two sharing it would mean whichever started last
       cancelled the other. */
    let spinRaf = 0;
    const startSpin = () => {
      if (!opts.spin || still || held || mode !== "ring") return;
      let prev = 0;
      const step = (t) => {
        /* one whole revolution over `spin` seconds */
        if (prev) turn += ((t - prev) / 1000) * (N / opts.spin);
        prev = t;
        paint();
        spinRaf = requestAnimationFrame(step);
      };
      spinRaf = requestAnimationFrame(step);
    };
    const stopSpin = () => {
      cancelAnimationFrame(spinRaf);
      spinRaf = 0;
    };
    startSpin();

    /* ── the settle ──────────────────────────────────────────
       Quart-out from wherever the ring currently is to a whole
       position. It reads its start from the live value rather
       than from where the drag began, so a second swipe during
       one turns the ring further instead of snapping it back. */
    const glide = (to) => {
      stopSpin();
      cancelAnimationFrame(raf);
      const from = turn;
      if (still || from === to) {
        turn = to;
        paint();
        return;
      }
      const ms = BASE * rate(clamp(opts.settle, 0, 100));
      const t0 = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / ms);
        turn = mix(from, to, out(p));
        paint();
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };

    const go = (d) => glide(Math.round(turn) + d);

    const down = (e) => {
      stopSpin();
      cancelAnimationFrame(raf);
      drag = { x0: e.clientX, t0: turn, last: e.clientX, t: e.timeStamp, vx: 0, moved: false };
      setHeld(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch (_) {
        /* not a live pointer */
      }
    };

    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x0;
      if (!drag.moved && Math.abs(dx) > 3) drag.moved = true;

      /* px per ms, smoothed against the previous reading so one
         jittery frame cannot fake a flick — and measured from
         the LAST position rather than from the grab, because the
         speed at release is the only part of a swipe that says
         how far it meant to go */
      const dt = Math.max(1, e.timeStamp - drag.t);
      drag.vx = (drag.vx + (e.clientX - drag.last) / dt) / 2;
      drag.last = e.clientX;
      drag.t = e.timeStamp;

      /* ── no rubber band, because there is no end ─────────
         A row had to give at its first and last card, or it read
         as broken input. Neither the ring nor the wrapped strip
         has an end, so the drag is a plain one-to-one and keeps
         going as long as you do. */
      turn = drag.t0 - dx / pull;
      paint();
    };

    const up = () => {
      if (!drag) return;
      const g = drag;
      drag = null;
      setHeld(false);
      /* where it would come to rest if it kept going, capped so
         a hard flick cannot spin the ring past where you can
         follow it */
      const carry = clamp((-g.vx * TOSS) / pull, -MOST, MOST);
      glide(Math.round(turn + carry));
    };

    const key = (e) => {
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      go(d);
    };

    track.addEventListener("pointerdown", down);
    track.addEventListener("pointermove", move);
    track.addEventListener("pointerup", up);
    track.addEventListener("pointercancel", up);
    track.addEventListener("keydown", key);

    return { go, count: N, slots: SLOTS };
  }

  window.Carousel = { mount };

  const boot = () => {
    document.querySelectorAll("[data-carousel]").forEach((el) => {
      if (!el.dataset.mounted) {
        el.dataset.mounted = "1";
        mount(el);
      }
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
