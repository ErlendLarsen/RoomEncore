# Party

Party mode lets guests add songs to a speaker from their own phones, without an account or the app. You start a party, guests scan a QR code, and you approve their songs, set limits, block someone and end it. Songs go into the Sonos queue, so everything you already do with the queue still works.

## Host: start a party

Open **Settings › Party mode**. With no party running you see the start form:

| Field | What it does |
|---|---|
| Speaker | The speaker the songs play in. Defaults to the speaker you have selected. |
| Search in | The music service guests search. Only connected services that can search are listed; [added services](music-services.md) are left out. With none, connect one first. |
| Approve each song | On (default): each request waits for you. Off: songs queue as soon as guests ask. |
| Songs waiting per guest | 1 to 20, default 3. See [Limits](#limits). |
| Songs per guest in all | 1 to 200. Leave empty for no limit. |

Tap **Start party**. If the server refuses (for example the service is no longer connected), its reason shows under the form. Only one party runs at a time; starting another replaces it and signs the old guests out.

Without edit rights the sheet is read-only: you can see the party but the buttons are disabled.

## Host: share the link

A running party shows its QR code and the join link under it, with:

- **Copy link** puts the link on the clipboard.
- **New link** makes a new code. Use it when the link leaks; the old link stops working and guests who already joined stay.
- **End party** asks once more ("Guests can't add songs after this. Songs already queued stay."). Tap **End party** again to end it, or **Keep going**.

### When the link says localhost

The link uses the address the app is open on. When that is `localhost` (as in Home Assistant, which reaches the add-on that way), the server puts its own network address in the link. If it still says localhost, or phones need another address, then under **Public address** (also **Settings › Address for QR codes**) type the address phones should use, such as `http://192.168.1.5:8584`, and tap **Save**. Use `http` or `https` with no path. Save it empty to go back to the automatic address.

## Host: approve songs and manage guests

The sheet updates by itself while open.

- **Pending**: requests waiting for you, with **Approve** (adds to the end of the queue) and **Reject**. With approval off it says "Songs go straight to the queue."
- **Recent**: the latest 20 handled requests, newest first. Queued songs have **Remove**, which takes them out of the queue before they play; the others show Declined or Removed.
- **Guests**: everyone who joined, with **Block** or **Unblock**. Blocking rejects their waiting requests and stops new ones. Songs already in the queue stay unless you remove them.

## Guest: join and add songs

1. Scan the QR code (or open the link). No app or account is needed.
2. Type a name (up to 30 characters) and tap **Join**. The phone remembers it, so reopening the page goes straight back to the party.
3. The page shows what is playing on the speaker.
4. Search the host's music service and tap **Add** on a song.
5. **Your songs** lists what you added, each with a chip:

| Chip | Meaning |
|---|---|
| Waiting for approval | The host hasn't decided yet. |
| In the queue | Approved (or approval is off) and not played yet. |
| Played | It has played. |
| Declined | The host rejected it. |
| Removed | The host took it out of the queue. |

A line under the list shows your limits, for example "2 of 3 waiting · 4 of 10 in all" (the second part only when the party has a total limit).

"Played" is worked out on the phone: the server reports how many of your songs still wait, so your oldest queued songs beyond that count have played.

### What guests may see

| Error code | Message |
|---|---|
| `not_found`, `unauthorized` | This party has ended |
| `limit_waiting` | You have 3 songs waiting. Add more once one plays. |
| `limit_total` | You have reached the limit of 10 songs for this party. |
| `blocked` | The host has stopped your requests. |
| `rate_limited` | Too many tries. Wait a minute and try again. |
| `invalid_request` | Check what you typed and try again. |
| no answer (network) | Can't reach the party. Check your Wi-Fi. |
| anything else | Something went wrong. Try again. |

The numbers are the party's limits. When the party ends or the link is replaced, the phone forgets the guest and shows "This party has ended".

## Limits

- **Songs waiting per guest** (`max_waiting`, 1 to 20, default 3): songs one guest may have waiting. A song stops counting when it starts playing, so a guest can add another then.
- **Songs per guest in all** (`max_total`, 1 to 200, default none): songs one guest may add during the whole party.

## In Home Assistant

- The [party card](dashboard-cards.md#party-card) (`custom:roomencore-party`) shows the QR code, the link and the waiting songs with **Approve** and **Reject**, and can start a party. Starting one from the card needs a Home Assistant admin.
- `switch.roomencore_party` is on while a party runs; turning it on starts one with the last settings, turning it off ends it. Its attributes `join_url`, `pending` and `guests` suit automations, such as a notification when songs wait. See [the switch](../integration.md#switchroomencore_party).

## With the API

Everything above can also be done with the API ([reference](../api.md#party)). The examples use `$BASE` (for example `http://homeserver:8584/api/v1`) and `$TOKEN` (your API token).

Start a party (group id from `GET /state`; changing settings on a running party keeps the guests):

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"group_id": "RINCON_A", "service": "spotify", "approval": true, "max_waiting": 3, "max_total": null}' $BASE/party
```

The response has `join_url`. Make a new link with `POST /party/code`. Set the public address:

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url": "http://192.168.1.5:8584"}' $BASE/settings/public-url   # {"url": null} to clear
```

Handle requests (ids from `GET /party`):

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7/approve   # queue at the end
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7/reject
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7         # take a queued song back
```

Block a guest (`false` to unblock):

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked": true}' $BASE/party/guests/3
```

End the party. Guests and requests are forgotten and their links stop working; the queue is not touched:

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/party
```
