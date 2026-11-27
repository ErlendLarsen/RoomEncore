# Group button on speaker tiles

**Why:** you can group and ungroup from Home with one tap, without opening the group sheet.

**Approaches:** a button on each tile (picked). The group sheet already exists and isn't one tap.

**Design** (built after the speakers rename)
- Each speaker tile on Home has a button at the right end of its slider.
  - **link** when the speaker isn't in the selected group. Tapping it joins the speaker to the selected group. The selected group's lead stays in charge, so its music keeps playing even if the joining speaker or group was playing.
  - **unlink** when the speaker is in the selected group. Tapping it removes the speaker, and the app keeps the remaining members selected. In a group of two, that means the speaker you didn't tap. If you remove the lead, the app follows the remaining members.
  - No button when the selected group is that speaker alone, or when the speaker is offline.
- The tile updates straight away and the server state then replaces it, as the group sheet already does.
- No new API: link uses `regroup(lead, [...members, id])` and unlink uses `ungroup(id)`.
- Docs: add a line to `docs/guides/web-app.md`.

**Builder's call:** the icon size, the hit area and the aria labels ("Add Kitchen to group" / "Remove Kitchen from group").
