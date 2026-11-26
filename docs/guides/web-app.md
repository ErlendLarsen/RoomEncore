# Web app

The RoomEncore web app runs in any browser at the server's address, and the same app runs inside Home Assistant as the `custom:roomencore-panel` card ([Dashboard cards](dashboard-cards.md)).

## Layouts

The app picks its layout from the space it has, its own width and the visible height, never from the device or browser name. Resize a desktop window and it switches live; open or close an iPhone Duo and it follows.

| Layout | When | What you get |
|---|---|---|
| **Wide** | width 1024px or more | A side menu (Home, Search, Library) on the left, two columns, content capped at 1200px and centred, gutters that grow with the window. |
| **Split** | width 600–1023px and height 500px or more (iPhone Duo open, iPad, small windows) | Two columns, with the tab bar centred at the bottom. |
| **Compact** | width under 360px, or under 600px with a short screen (height less than 1.6 × width), such as the iPhone Duo's closed outer screen | The phone layout with tighter margins, a smaller heading and a smaller tab bar. |
| **Phone** | everything else, including phones turned sideways (height under 500px) | One column, the tab bar and the mini player at the bottom. |

### Two columns (split and wide)

- **Home tab:** the house (now playing, scenes, rooms, picks) on the left, the group's queue on the right.
- **Search and Library tabs:** the house stays on the left, Search or Library fills the right.
- There is no mini player: now playing is always in view on the left. Tap it to open the full player.
- Each column scrolls on its own.

### In Home Assistant

The panel card keeps its own House design: one column below 700px of card width, its wide layout from 700px (decision 117). It also takes the compact sizing on a narrow, short card. It does not use the two-column split, so an iPhone Duo opened in the HA app shows the House phone layout.

### Examples

- iPhone (390 × 844): phone.
- iPhone Duo closed (466 × 678): compact.
- iPhone Duo open (669 × 951): split.
- iPad 6 portrait (768 × 1024): split; landscape (1024 × 768): wide.
- Laptop (1280 × 800) and desktop (1440 × 900): wide.
