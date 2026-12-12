# Stadion

*Know how far before you start.*

A mobile-first running route planner built with Next.js, TypeScript, Tailwind CSS, and Leaflet. The first visit opens a blank route at 0.00 km. Search for a place or select **Use my location**, then tap the map to place your start. Returning runners resume their draft.

## Local setup

Use Node.js 22.13 or later and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The default configuration works without API keys. To override a provider, create a local `.env.local` file using the configuration table below. Browser geolocation requires localhost or HTTPS. For phone testing over a LAN, use an HTTPS development origin to exercise location permissions.

```sh
npm run check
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

Select **Share** beside Current Route or the share icon in Saved routes. **Copy link** shares a snapshot of the route name, waypoints, segment geometry, drawing modes, loop and lap count. Supported browsers also offer a system share sheet. Recipients can open the route and save an independent copy on their device.

The URL fragment contains a versioned, gzip-compressed snapshot. Sharing needs no database or account. Anyone with the full link can read it, including the start and finish locations. Later changes to the original do not update earlier links. Links with over 64 KiB of encoded route data are rejected with a message.

Share from a publicly reachable deployment for cross-device use. During development, set `NEXT_PUBLIC_SHARE_URL` to the deployed planner URL to generate public links from localhost. Rebuild after changing this variable.

## Local persistence

The app stores the draft, saved routes, and preferred unit in this browser’s local storage under `strideplot.workspace.v1`. Records include waypoint coordinates, per-segment geometry and drawing modes, routing status, loop state, laps, total distance, and edit date. Reopening a completed route uses its stored geometry. Clearing site data removes the routes. There is no account or cloud sync.

## Verification

TypeScript checks and the production build pass. Browser checks covered desktop and phone layouts, denied geolocation, location centering and accuracy circles, waypoint dragging, clear and undo, manual drawing, live walking routes, failed-segment retry and manual fallback, loop closure, lap totals, unit switching, undo, point removal, pan-only mode, draft persistence, reopening saved geometry after refresh, library rename/duplicate/delete, and live place search.

## Route playback

Select **Play route** on a completed route to follow its stored geometry. The pointer traverses each circuit in order, displays the current lap, then follows the exit leg once. Pause, scrub the progress bar, or replay from the start. Shared links open a map preview with the circuit length, repetition count, onward distance and playback controls. Opening a copy in the planner is optional.
