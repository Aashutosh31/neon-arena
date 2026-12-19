# Neon Arena

Neon Arena is a browser arena shooter with eight weapons and a shared city map. Play a bot match on your own, invite friends to a private team match, or join public matchmaking.

## Run locally

Requires Node.js 20+ and npm.

```sh
npm ci
npm run dev
```

Open <http://localhost:5173>. Vite forwards game connections to the Socket.IO server on port 3000. To run the production build locally:

```sh
npm run build
SERVE_CLIENT=true PORT=4173 npm start
```

Open <http://localhost:4173>. `npm run typecheck` checks TypeScript; `npm test` runs the private-room integration checks against a local server.

## Play modes

- **Play Solo:** Bot Team Deathmatch and Free for All start locally without waiting for a server. Use the custom-rules panel to change bot count, round time and gameplay rules, or import/export a JSON ruleset.
- **Play with Friends:** Create a private room and pick 1v1 through 4v4. Share the six-character code or copy the invite link. Guests pick Cyan or Ember and press **Ready**; the host presses **Start Match**. With bot fill off, both teams need a human and open slots stay empty. With bot fill on, bots fill each side to the selected size. Only the host can change settings, start, or reopen the lobby for a rematch. If the host leaves, another player takes over. Empty rooms close immediately.
- **Online (Beta):** Public TDM and FFA use separate matchmaking queues. Open slots fill with bots after the queue timer; this wait is separate from network latency.

Private rooms and public matches are hosted in memory. No account is needed. A disconnected player can rejoin a private room when its lobby is open and has space.

## Controls

| Desktop | Action |
| --- | --- |
| Click the arena | Capture mouse |
| WASD / Space / Shift / Ctrl | Move / jump / sprint / crouch |
| Left click / right click | Fire / hold to aim |
| V or mouse wheel while aiming | Cycle supported optics |
| R / Q or 1–8 | Reload / switch weapons |
| 1 / 2 / 3 / 4 / 5 | AK-47 / M14 / MP5 / MP40 / Groza |
| 6 / 7 / 8 | MK-8 / LR-90 / BR-12 |
| G / H | Grenade / medkit |
| Esc | Release mouse and pause |

On mobile, turn the phone sideways. Drag the left stick to move. Tap **AIM** on the left to scope in or out; **ZOOM** cycles magnification on supported weapons. Drag the open play area to look, or hold and drag **FIRE** to track while shooting. Tap any gun icon across the top to equip it. Use **TURN** for a 180° turn. Returning after an app switch requires pressing **Resume**.

Open **Custom HUD** from **Controls & display** or the pause menu. Drag the stick, individual controls or the weapon strip. Select an item to change its size and opacity. **Save** stores the layout on this device; **Reset** previews the defaults and **Cancel** discards edits.

Use **Controls & display** to set separate normal/scoped sensitivity, toggle extra effects, or show diagnostics. The map uses emissive accents without a bloom pass; turning extra effects off skips smoke, casings, and extra impact particles while retaining tracers and hit markers. Diagnostics show local frame interval, round-trip ping and observed snapshot cadence; they do not measure input-to-hit latency.

## Manual playtest

1. Open the game in two tabs at the same address. In tab A create a 1v1 room. In tab B join using its link or code, pick the opposite team, and ready up. Start from A and check that only the two humans appear.
2. From the host's pause menu choose **Back to room** (or **Open rematch lobby** after the round). Switch to 2v2 with bot fill on, ready up again, and confirm each team has one human and one bot. Close the host tab to verify host transfer.
3. Try both solo modes, a JSON ruleset round-trip, and a public queue. In a match, check right-click aiming, weapon swap/reload, Esc, and Resume.
4. On a real Android phone, hold the stick, drag to look with a second finger and fire with a third. Switch apps while holding a control, return, and confirm nothing moves or fires until you touch it again. For LAN testing use the host computer's LAN address and serve the game on port 4173. For devices on separate networks, use the same reachable game URL connected to the same Socket.IO server. A localhost invite only works on the host device; on LAN, enter the room code manually if clipboard access is unavailable.

## Grenades and structural damage

Throw with **G** or the touch grenade button. A close blast opens a breach; cracked sections can fall a moment later. Window and door headers lose support when both neighbors fall. Losing 40% of exterior supporting wall length destabilizes the playable roof. Players on it fall when it gives way.

Dodge falling concrete: smaller chunks damage health and armor, while heavy sections and roof slabs crush players instantly, even at full armor. Grenades and falling concrete always affect everyone, including teammates and the thrower. Only enemy kills from these hazards earn points. The friendly-fire setting applies to guns. Settled rubble is harmless. Damage resets each round.

## Shot recordings

The local MP3s in `client/public/audio/` are trimmed, mixed, and normalized excerpts from [CC0](https://creativecommons.org/publicdomain/zero/1.0/) Freesound recordings. Automatic weapons rotate through separate recorded takes. Some recordings represent the weapon class rather than the exact model:

- MP5: [Franki-01234's MP5 firing blanks](https://freesound.org/people/Franki-01234/sounds/201672/) layered with [johanwestling's 9 mm range recording](https://freesound.org/people/johanwestling/sounds/377789/). MP40: 9 mm by [cedarstudios](https://freesound.org/people/cedarstudios/sounds/148839/).
- AK-47: [dwightsabeast](https://freesound.org/people/dwightsabeast/sounds/395572/).
- Grenade: [areniporgen's flashbang field recording](https://freesound.org/people/areniporgen/sounds/693421/) with a pitched low layer and echo.
- Collapsing masonry: [iwanPlays' falling rocks and bricks](https://freesound.org/people/iwanPlays/sounds/567249/).
- Groza and MK-8: automatic fire by [tgerginov](https://freesound.org/people/tgerginov/sounds/665095/) and [tgerginov](https://freesound.org/people/tgerginov/sounds/665098/).
- M14: [felix.blume's rifle shot](https://freesound.org/people/felix.blume/sounds/710084/). LR-90: [qubodup's sniper recording](https://freesound.org/people/qubodup/sounds/855607/) layered with the M14 recording, pitched bass and echo. BR-12: [klangfabrik](https://freesound.org/people/klangfabrik/sounds/233044/).
- Reloads and empty click: magazine handling by [KeshaFilm](https://freesound.org/people/KeshaFilm/sounds/628693/), bolt action by [AugustSandberg](https://freesound.org/people/AugustSandberg/sounds/508747/), pump by [klangfabrik](https://freesound.org/people/klangfabrik/sounds/233044/), and P30 mechanism by [freemusicpromo](https://freesound.org/people/freemusicpromo/sounds/516036/).

## License

[MIT](LICENSE)
