# Backlog

Small things found while using the app. Not scheduled; pick up in a polish pass.

## Look (from iPhone screenshots, 0.2.4)
- Home "Up next": rows are centred in the card with empty space on the left, and the start time floats mid-row. Rows should start at the left padding, with the time right-aligned.
- Now playing: a hard horizontal edge under the cover. The art shadow is clipped where `.deck` ends (`overflow: hidden`), so the deck needs more bottom room or a clip that leaves space for the shadow.
- Now playing volume: in a group, the room names sit between the sliders, so it's unclear which slider each name belongs to. The group slider has no label.
- Volume numbers use the mono font with a slashed zero ("0" reads as "Ø"). Use tabular figures in the body font instead.
- Room tiles: the grouped (link) icon sits higher than the room name.
- In Safari (not installed), the bottom toolbar shows until you scroll. As a home-screen app it's full screen; consider a one-time "Add to Home Screen" hint.

## Not checked yet
- Room switcher, queue and group sheets at iPhone size after the 17pt body change.
- Landscape safe-area insets.

## Settings automation
- Apple Music country is set by hand (`country` option, add-on default `no`). Set it automatically instead: when an Apple account is connected, use its storefront. Otherwise use Home Assistant's configured country (Supervisor `core/info`), and keep the manual option only as an override.
