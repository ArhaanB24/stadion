# Stadion

*Know how far before you start.*

A mobile-first running route planner built with Next.js, TypeScript, Tailwind CSS, and Leaflet. The launch screen offers **Plan Mode** and **Run Mode**. Plan Mode opens your draft or a blank route at 0.00 km. Search for a place or select **Use my location**, then tap the map to place your start. Returning runners resume their draft.

## Local setup

Use Node.js 22.13 or later and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Planning, local saves and long links work without API keys. To override a provider, create a local `.env.local` file using the configuration table below. Browser geolocation requires localhost or HTTPS. For phone testing over a LAN, use an HTTPS development origin to exercise location permissions.

```sh
npm run check
npm test
npm run build
npm start
```

## Plan a run

- Search by address, park, or landmark and press Enter. Select a result to move the map. **Use my location** centers on a high-accuracy browser fix and shows an uncertainty circle for readings over 20 metres.
- Add waypoints by tapping the map. **Follow paths** requests a walking route for each new segment. **Manual** draws a geodesic segment, useful when tracing the curves of a track. Drag markers to reposition them, or select a marker and choose **Remove point**.
- Drag to pan and pinch to zoom. The hand button switches to a pan-only mode. On phones, **Controls** opens the bottom sheet.
- **Close loop** adds a return segment using the current mode. Set the lap count to multiply the measured circuit length. After setting laps, tap the next waypoint to continue from the loop start. The planner counts the onward leg once. Tap an existing marker and choose **Visit again** to return to that exact location. **Open loop** removes a simple loop’s return segment. For a loop with a continuation, **Remove lap repeat** keeps one circuit and the onward path.
- Distance uses the haversine length of each consecutive pair of route vertices. Walking segments use the provider’s full geometry. A failed or pending segment appears dashed and contributes zero until resolved. Retry the affected segment or use its manual fallback.
- If a mapped walking path takes the finish leg around a ground, select its actual exit waypoint and choose **Exit here to finish**. This replaces the final approach with straight segments through the exit to the existing finish. Undo restores the previous approach.
- **Save route** stores a named copy. In **Saved routes**, select a route to reopen it or use the pencil, copy, and trash controls. Unsaved edits are checked before replacing the current draft.

## Map and service configuration

The basemap uses OpenFreeMap’s OpenMapTiles vector schema with a custom charcoal map style. A small Hyde Park vector extract and fonts are bundled for immediate rendering. Exploring other areas, search, and new walking routes require a network connection.

| Environment variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_MAP_TILEJSON` | Public OpenMapTiles-compatible TileJSON URL. Its tiles must allow browser CORS requests and support zoom 14. |
| `PLACE_SEARCH_URL` | Server-side Photon-compatible search endpoint. |
| `WALKING_ROUTE_URL` | Server-side OSRM-compatible walking route endpoint, including the profile path. The default FOSSGIS `routed-foot` backend provides walking routes despite its `driving` URL suffix. |
| `PROVIDER_USER_AGENT` | Application identification for search and routing. Set an identifying contact for a deployed app. |
| `PLACE_SEARCH_TOKEN` | Optional server-only bearer token for a private search service. |
| `WALKING_ROUTE_TOKEN` | Optional server-only bearer token for a private walking service. |

Restart the server after editing environment variables. Rebuild when changing the public TileJSON URL. The default basemap needs no browser key. If switching to a keyed basemap, use a read-only tile token restricted to the application’s origins and tile APIs. Keep private credentials in server-side variables.

The public routing and search endpoints are shared services for light use. Requests are cached and rate-limited per service to one start per 1.1 seconds per server process. For larger deployments, configure dedicated endpoints and a shared rate limiter across instances. Search sends the entered query and current map center. Routing sends the two endpoints of the requested segment.

[OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright) · [Photon](https://github.com/komoot/photon) · [FOSSGIS walking routing and usage policy](https://routing.openstreetmap.de/about.html)

## Share a route

Selecting **Share** on the current or a saved route inserts one snapshot into the Supabase Postgres table `public.shared_routes`. Drawing, local saves, reopening, playback and sharing a run image do not create short links. **Copy link** and the system share sheet reuse the generated URL. Only the name, points, segment lines, drawing modes, loop, laps and optional measured lap length are included. The server validates the snapshot and assigns a random 128-bit ID.

Anyone with the link can preview or save a copy, including the start and finish locations. Local edits and deletion do not affect the snapshot. The table stores `id`, a gzip-compressed, Base64URL-encoded `v1.` route `payload` without a domain, and `created_at`. To revoke a link, delete its row by ID in the Supabase dashboard. Avoid logging request query strings because the lookup includes this ID. Existing `#route=v1.` links continue to open locally. If short links are unavailable, choose **Create long link** for a compressed snapshot in the URL.

### Configure short links

1. Set `SUPABASE_URL` to the HTTPS project URL and `SUPABASE_KEY` to a backend secret key in the ignored `.env.local` file. Never prefix either with `NEXT_PUBLIC_`. Keep the secret out of Git.
2. Run [the shared routes migration](supabase/migrations/202612130001_shared_routes.sql) once in the Supabase SQL Editor. It enables row level security, removes browser role privileges, and grants the server role only select and insert access to this table. No Storage bucket is required.
3. Configure the same server variables in your deployment and redeploy. Share from a publicly reachable deployment for cross-device use. If setting `NEXT_PUBLIC_SHARE_URL` for local development, point it to a deployed version using the same table.
4. The API caps snapshots at 2 MB and limits anonymous traffic per process. Configure distributed rate limiting and usage alerts before scaling across multiple instances.

## Local persistence

The app stores the draft, saved routes, and preferred unit in this browser’s local storage under `strideplot.workspace.v1`. Records include waypoint coordinates, per-segment geometry and drawing modes, routing status, loop state, laps, total distance, and edit date. Reopening a completed route uses its stored geometry. Clearing site data removes the routes. There is no account or cloud sync.

## Verification

TypeScript checks and the production build pass. Browser checks covered desktop and phone layouts, denied geolocation, location centering and accuracy circles, waypoint dragging, clear and undo, manual drawing, live walking routes, failed-segment retry and manual fallback, loop closure, lap totals, unit switching, undo, point removal, pan-only mode, draft persistence, reopening saved geometry after refresh, library rename/duplicate/delete, and live place search.

## Route playback

Select **Play route** on a completed route to follow its stored geometry. The pointer traverses each circuit in order, displays the current lap, then follows the exit leg once. Pause, scrub the progress bar, or replay from the start. Shared links open a map preview with the circuit length, repetition count, onward distance and playback controls. Opening a copy in the planner is optional.


## Run Mode

Choose a saved route or **Draw a route** and use **Save for run** to return to setup. The full plan includes any exit leg once. On circuits, a custom distance or lap goal uses the loop alone. Reverse changes the circuit direction while keeping the exit in its drawn direction. Open routes support shorter distance goals in either direction. The map shows the start, direction arrow and target finish. Darker terracotta marks loops and retraced stretches.

Run setup shows a blue dot for your live position when permission is already granted. Tap **Use my location** to request access or centre the map. After 10 seconds without a fresh fix, the dot becomes a last-known marker. It does not advance progress. The blue circle shows uncertainty for readings over 15 m. The amber dot marks confirmed route progress during a run.

If a lap goes past the start and retraces its opening segment, **Review lap** offers to remove the extra stretch. Use **Adjust lap length** to enter a known lap length in metres. **Save corrected copy** selects a new route and leaves the original and its exit intact. Changing the loop geometry in Plan Mode resets the measurement to the map estimate.

**Start run** starts the clock immediately. Begin near the start marker. The app snapshots the plan and uses the stored measurement (including an optional measuredLapMeters value) or derives distance from the line. Map-traced distances are estimates. Checkpoints occur every 25 m, at lap and kilometre boundaries and at the target. The next gate requires an accurate forward approach. Repeated visits use separate cumulative distances. Recent pace uses up to five confirmed checkpoints. A finish cue depends on detecting the crossing and device support for vibration or audio.

**Pause** excludes time until **Resume**. **End run** saves a partial result. Run history and active checkpoints live in browser storage under `stadion.runs.v1`. Live fixes stay in memory. Reloading `/run` restores the active session and clock, including time away unless manually paused. From the mode picker, choose **Resume run**.

### Sharing a run

Select **Share run** on the result screen or reopen a run from history. Choose Circuit for the latest four lap splits (kilometre splits on open runs), Minimal for large stats, Photo to add and position a local image, or Sticker for a transparent PNG. Drag or use arrow keys to reposition a zoomed photo. Choose Story (1080 × 1920), Feed (1080 × 1350) or Square (1080 × 1080).

Uncheck **Route** to hide the outline. The card uses confirmed progress and the run date, and omits the route name and map labels. Review your photo for identifying details. Stadion creates the PNG locally and does not save your photo with the run. Use **Share** where file sharing is supported or **Download PNG** to save a copy.

### Voice announcements

Stadion uses only Tessa for previews and run announcements. Use **Test** to preview her voice. Announcements are enabled by default and stay silent when the browser cannot provide Tessa. Toggle them in setup or during a run. Stadion remembers the setting on this device. Each confirmed kilometre announces the split time. At 500 m and 100 m remaining, Stadion announces the distance to go, skipping reminders within the first 15 m. The confirmed finish announces distance and elapsed time, including the final kilometre split when applicable. Lap crossings alone are silent.

Speech depends on browser audio support and volume. Keep Stadion visible, including in Pocket Mode. The existing vibration or tone still signals a confirmed finish when supported.

### Pocket Mode

During an active run, tap **Pocket Mode**. The dark screen blocks accidental taps while showing elapsed time, confirmed distance and GPS status. Hold the unlock button for 1.5 seconds and release to return to the controls. Unlocking keeps the run going. Finishing exits Pocket Mode automatically.

On HTTPS or localhost, Stadion requests a [screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API) to prevent idle sleep. Check for **Screen awake** before putting the phone away. If the request fails or the OS releases it, the touch guard still works but the screen can sleep. Stadion requests the lock again when the page becomes visible and releases it on exit. Keeping the display on uses battery. You can lower brightness manually.

### Screen locking and GPS gaps

Keep the browser visible during a run. The [web geolocation specification](https://www.w3.org/TR/geolocation/#request-a-position) limits watch updates to visible, fully active documents. A screen lock or background tab can suspend fixes and delay or prevent an alert. Elapsed time uses timestamps and continues during weak GPS or locking. A visibility change, interruption or stale reading clears crossing evidence. Keep moving forward along the route. After a GPS gap, Stadion waits for accurate readings showing forward movement. It projects your location onto the saved route and infers at most one lap boundary. For example, moving from 45% of lap three to 15% of the circuit counts as 3.15 laps. It never guesses extra laps from pace. A long gap can therefore undercount distance. Shortcuts or backtracking can overstate it.

A single ping, small backward drift, an implausibly fast jump or an ambiguous location cannot establish recovery. Until the route is clear, distance holds and the clock runs. Recovered progress is marked as estimated. Missed split and finish times assume constant speed between the last trusted position and the first reliable position after the gap. Finish alerts can arrive late or be missed entirely if you stop moving or leave the route before GPS returns.

Simulated Chrome tests covered timed interruptions, manual pause, reload, confirmation recovery, finish and result persistence. Physical screen locking, outdoor GPS accuracy and actual device vibration or audio remain unverified.
