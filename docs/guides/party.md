# Party

Party mode lets guests add songs to a room from their own phones, without an account or the app. You will start a party, share its link, approve songs, set limits, block someone and end it.

The web screens for this arrive in a later release (6.2). Until then, run the steps with the API ([reference](../api.md#party)); the examples use `$BASE` (for example `http://homeserver:8584/api/v1`) and `$TOKEN` (your API token).

## Start a party

Pick the room (group id from `GET /state`) and the music service guests will search; it must be connected and able to search.

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"group_id": "RINCON_A", "service": "spotify"}' $BASE/party
```

Only one party runs at a time. Starting another replaces it and signs the old guests out. Songs are added to the Sonos queue, so everything you already do with the queue still works.

## Share the link

The response has `join_url`. Show it as a QR code or send it; guests open it, type a name and can search and request songs. Anyone with the link can join, so use `POST /party/code` to make a new link when it leaks. Guests who already joined stay.

### When the link says localhost

`join_url` uses the address you called the API on. If that is `localhost`, or Home Assistant's ingress address, phones cannot reach it. Set the address phones should use:

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"url": "http://192.168.1.5:8584"}' $BASE/settings/public-url
```

Use an `http` or `https` address with no path. Send `{"url": null}` to go back to the automatic address.

## Approve songs

By default each request waits for you (`approval: true`). List them with `GET /party` and then:

```bash
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7/approve   # queue at the end
curl -X POST -H "Authorization: Bearer $TOKEN" $BASE/party/requests/7/reject
```

Turn approval off and songs queue as soon as guests ask:

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"group_id": "RINCON_A", "service": "spotify", "approval": false}' $BASE/party
```

Changing settings keeps the guests. To take a queued song back before it plays, `DELETE /party/requests/7`.

## Limits

- `max_waiting` (1 to 20, default 3): songs one guest may have waiting. A song stops counting when it starts playing, so a guest can add another then.
- `max_total` (1 to 200, default none): songs one guest may add during the whole party.

A guest over a limit sees a message such as "You can have 3 songs waiting at once".

## Block a guest

```bash
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"blocked": true}' $BASE/party/guests/3
```

Their waiting requests are rejected and they can no longer add songs. Send `false` to unblock. Songs already in the queue stay unless you remove them.

## End the party

```bash
curl -X DELETE -H "Authorization: Bearer $TOKEN" $BASE/party
```

Guests and requests are forgotten and their links stop working. The queue is not touched.
