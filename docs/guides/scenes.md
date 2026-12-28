# Scenes

A scene saves a set of speakers with their volumes, and optionally what to play and how. One tap groups the speakers, sets the volumes and starts the music. You will make one, play it, and set its extras: crossfade, sleep timer and EQ.

## Create a scene

1. On the home screen, tap **New scene**: a row at the bottom of Home for your first scene, then the last tile of the **Scenes** shelf.
2. Type a **Scene name**.
3. Under **Speakers**, tick the speakers to include and set a starting volume for each. The first speaker ticked leads the group.
4. Under **Plays**, pick **Nothing** to keep what is playing, or choose a Sonos favourite or playlist.
5. Set the extras (below) and tap **Save**.

You need at least one speaker. Speakers that are offline are marked "offline". If a saved speaker is later removed, the editor shows "Missing speaker" and drops it when you save.

Scenes are edited in the web app. Inside Home Assistant only admin users can create or edit them; anyone can play them.

## Extras

- **EQ** (per speaker): choose **EQ: set** under a speaker to set bass and treble (-10 to 10) and loudness. **EQ: leave as is** keeps the speaker's current EQ. Speakers with no EQ ignore it.
- **Crossfade**: **Leave as is**, **On** or **Off**.
- **Sleep timer**: **Leave as is** or a number of minutes (15, 30, 45, 60, 90 or 120; the API takes 1 to 1439). It is set last, so the countdown starts when the scene has started.
- **Play mode**: **Shuffle** and repeat (off, all or one).

The same two extras work outside scenes. In the now playing sheet, **Crossfade** toggles for the group and **Sleep timer** opens a list (Off, 15, 30, 45, 60, 90 min). The speakers pause when it runs out.

Under the title, the now playing sheet (and the house page's stage) shows small format chips when the speaker reports the format: **Dolby Atmos**, **Dolby Digital**, **Multichannel PCM** or **Stereo PCM** for the TV input, **Lossless** or **Hi-Res** for a track. No chip means the format is unknown, which is normal for most streaming services. Details: [audio format](../api.md#get-apiv1state) (Audio format, under the state fields).

## Play a scene

- In the web app, tap a scene's tile in the **Scenes** shelf.
- In Home Assistant, activate `scene.roomencore_<scene>` (see [entities](../integration.md#sceneroomencore_scene)), or use the panel card.
- From the API, `POST /scenes/{id}/play`: see [play a scene](../api.md#post-apiv1scenesscene_idplay).
- From an automation, use the `play_scene` action; see the [automations guide](automations.md).

Playing a scene does not stop speakers that are not in it. Speakers that are unavailable are skipped.

## Edit or delete

Tap the edit button on a scene's tile. Change anything and tap **Save**, or tap **Delete scene** and confirm with **Delete scene?**. An automation that plays a deleted scene fails when it runs.

## Troubleshooting

- **Nothing happens on play.** The reply comes back at once and the speakers work in the background; a failure (no speaker available, a speaker unreachable) shows as an error in the app. Volume, EQ, crossfade and sleep-timer failures are skipped and the rest still plays.
- **"Save favourites or playlists in Sonos to play them from a scene."** The source list is empty. Save some in the Sonos app.
- **The scene entity is `unavailable` in Home Assistant.** The server is down.

API: [scene fields and routes](../api.md#scenes), [crossfade](../api.md#post-apiv1groupsgroup_idcrossfade), [sleep timer](../api.md#post-apiv1groupsgroup_idsleep-timer), [speaker EQ](../api.md#post-apiv1speakersspeaker_ideq).
