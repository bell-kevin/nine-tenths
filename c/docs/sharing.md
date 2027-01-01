# How prices are shared

Nine Tenths has no server of its own. A price report is a small signed note in the open [Nostr](https://github.com/nostr-protocol/nips) format. The phone hands it to several public relays, and other phones looking at the same area read it from any of them. Nobody signs up for anything, and nobody pays.

Another app can read and post the same reports. This page is all it needs.

## A report

```json
{
  "kind": 34871,
  "created_at": 1800000000,
  "tags": [
    ["d", "n123456789"],
    ["g", "9q8y"],
    ["alt", "Gas prices at a station"],
    ["expiration", "1800604800"],
    ["nonce", "48211", "17"]
  ],
  "content": "{\"regular\":2.899,\"diesel\":3.599}",
  "pubkey": "…",
  "id": "…",
  "sig": "…"
}
```

| Part | Meaning |
| --- | --- |
| `kind` | 34871, an addressable event: relays keep the newest one for each key and station |
| `d` | The station's OpenStreetMap id: `n` for a node, `w` for a way, `r` for a relation |
| `g` | The four-letter geohash of the station, a square roughly 12 by 18 miles, for asking by area |
| `expiration` | Seven days after `created_at`, so relays can drop it ([NIP-40](https://github.com/nostr-protocol/nips/blob/master/40.md)) |
| `nonce` | Proof of work, at least 17 zero bits ([NIP-13](https://github.com/nostr-protocol/nips/blob/master/13.md)) |
| `content` | Dollars per gallon for any of `regular`, `midgrade`, `premium` and `diesel`. Nothing else is allowed, not even a comment. Where cash costs less, this is the price by card. |
| `cash` | Optional, once for each fuel: `["cash", "regular", "2.699"]` is what that fuel costs with cash. It counts only for a fuel that's in `content`, and only when it's lower, by 30 percent at most. |

Relays sometimes answer yes to a report and still drop it. So after sending one, ask for it by its `id`, and count it as shared only when a relay shows it back. This app does that on every connection, and sends a report again to each relay that doesn't have it.

To read an area, ask a relay for `{"kinds":[34871],"#g":["9q8y"],"since":<a week ago>}`.

To take a report back, post an empty one (`{}`) with the same key and station, then a [NIP-09](https://github.com/nostr-protocol/nips/blob/master/09.md) delete note.

### Prices with Nitro

Maverik's signs take turns between two prices. Under CREDIT is the one everyone pays. Under NITRO is a lower one, for people who pay with Maverik's own card. Often somebody sees only one of them, so the prices with Nitro go in a report of their own, and neither replaces the other.

Such a report is like any other, with `nitro:` in front of the station in `d`, as in `["d", "nitro:n123456789"]`, and a key of its own. Its `content` has the prices with Nitro. They only ever show beside the normal prices, and have no say in the order of the list or in what's cheapest. Apps that don't know about them skip them, and still get the normal prices right.

### Gas without ethanol

Few stations have it, and it often has a sign of its own, so its price goes in a report of its own too: `["d", "ethanolfree:n123456789"]`, with `content` such as `{"ethanolfree":3.699}`. Nothing else may be in it. An app that doesn't know about it skips it, and still gets the other prices right. What it costs with Nitro goes in `["d", "nitro:ethanolfree:n123456789"]`.

## A note about a station

A station that's missing from the map, or whose sign says something else now, gets a note of its own. It has the same `kind` and proof of work as a report, and differs in three tags and what's inside:

```json
{
  "tags": [
    ["d", "about:n123456789"],
    ["g", "9q8y"],
    ["t", "station"],
    ["alt", "About a gas station"],
    ["expiration", "1831536000"],
    ["nonce", "9127", "17"]
  ],
  "content": "{\"name\":\"Shell\"}"
}
```

- **Another name:** `{"name":"Shell"}`, for a station that's on the map.
- **A missing station:** `{"name":"Shell","lat":39.78021,"lng":-89.65012}`. Its id is `n8` and 13 digits made up on the phone, from a range OpenStreetMap won't get to. Prices for it are ordinary reports with that id.
- **No:** `{"name":""}` says that the map is right as it is, or that an added station isn't there.
- **Never mind:** `{}`, as for a report.

A note counts for a year. Ask for them with `{"kinds":[34871],"#t":["station"],"#g":["9q8y"]}`.

**One person can't change the map for everyone.** Whoever writes a note sees it on their own phone right away. For everybody else it counts once two keys say the same, with names compared by their letters and digits and places at most 0.08 miles apart, and more say so than say no. On a tie, what was there first stays. Until then the app asks people nearby whether it's right. It never shows them a name that fewer than five stations in the country have: it asks what the sign says instead, so a note can't be used to put words in front of strangers.

As with prices, someone determined can make two keys. Two people who say no undo it.

## What it gives away

- **In the report:** the station, the prices and the time. Each station gets its own key, made up on the phone, reused only to correct that report and dropped after a week. So one person's reports can't be strung together into a trail.
- **To the relays:** the internet address of the phone and which squares it asks about, or that it asked for the whole country, the way any website sees its visitors.
- **To nobody:** the person's own location. Distances are worked out on the phone.

A public note can be copied before it expires. Taking it back asks the relays to drop it; it can't make every copy vanish.

## Fake prices

Every phone checks every report by the same rules (`src/engine/post.ts` and `src/engine/trust.ts`):

1. The signature, the proof of work, the date and the station's square must all be right, and a price must be between $0.50 and $15.
2. The newest report counts, because prices change.
3. A lone report under 80% or over 140% of what's normal nearby is shown as unconfirmed. It can't be the cheapest until a second report agrees within two cents.
4. A lone report can't push aside a price that two or more reports agreed on in the last six hours, unless it's within 6% of it.
5. A phone gets one report per station. A new one replaces it.

"Normal nearby" is the middle of the prices at other stations within 50 miles once four have one, and the government's weekly average for the area until then.

**What this doesn't stop.** Keys are free to make. Someone determined can post two matching lies, or write a program that posts many. The proof of work slows that down without preventing it, and there's no moderator who can delete a report for everyone. If that becomes a real problem, the next steps are to raise `WORK_BITS`, to run a relay with its own limits, or to move sharing to a small hosted database that someone looks after.

## The relays

They're listed in [`src/relays.json`](../src/relays.json). They're run by volunteers and can change their rules or shut down. Every report goes to all of them and is read from all of them, so one going away loses nothing. If all of them did, stations, averages, search and the map would keep working, and a new list is a one-line change.
