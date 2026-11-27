# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Lit 3 web components, TypeScript, Vite, plain CSS custom properties. Served by the RoomEncore Python server; installable PWA. The same components will be reused in Home Assistant dashboard cards (M4).

## Users
A whole household, most of whom are not technical: the app must be obvious without explanation. One power user (the maintainer) sets it up and builds HA dashboards on its API. Later, party guests add songs to the queue from their own phones (milestone 6), so first use must be clear.

## Product Purpose
Control Sonos speakers locally: pick a speaker or group, see and steer what's playing, group speakers, and manage the real Sonos queue. Speakers play directly from the music services; RoomEncore never streams audio. Success: it feels instant, and the household reaches for it instead of the Sonos app.

## Positioning
A local, open-source controller that is fast because the speakers stay the player, shares the Sonos queue with Sonify and the Sonos app, and exposes everything through an API so Home Assistant dashboards and automations can use any piece.

## Operating Context
- Phone in hand (primary): installed on the iPhone home screen, quick control while doing other things around the house.
- Wall tablet / kiosk: now playing and speakers read at a glance, from a distance.
- Desktop browser: longer sessions building queues and playlists.
Runs on the home LAN, over HTTP by default and HTTPS when a certificate is configured.

## Capabilities and Constraints
- M2: speaker/group switcher, now playing, per-speaker volume, one-tap grouping, queue with swipe actions (Play Next, Remove), token pairing.
- Later: search and library (M3), HA cards (M4), scenes and automations (M4/M5), party queue (M6).
- Every tap reacts immediately (optimistic UI); external changes show within about 1 s.
- Our queue is the Sonos queue; there is never a second local queue.
- No iPhone hardware volume buttons (a web app can't capture them).

## Brand Commitments
- Name: RoomEncore. "Sonos" only descriptively; not affiliated with Sonos, Inc.
- Personality: calm and premium. Quiet and confident, lets album art carry the colour, feels like good hi-fi gear.
- Spotify-like interaction patterns (bottom tabs, mini player that expands, swipe and long-press track menus) without copying Spotify's or Sonify's look, logo, colours, icons, wording or assets. Structural layout patterns (where navigation, the mini player and sections sit) may be borrowed.

## Evidence on Hand
No logo, screenshots or brand assets exist yet. Album art comes from the speakers at runtime. Do not invent testimonials or usage figures.

## Product Principles
1. Instant: the UI never waits on the network to react.
2. The music leads: artwork and the current track are the loudest things on screen.
3. Obvious for everyone in the house; depth for the power user stays one step away.
4. One queue, one truth: what the speakers have is what we show.

## Accessibility & Inclusion
Large touch targets for one-handed phone use and at-a-glance reading on a wall tablet. Respect reduced motion and the system light/dark setting.
