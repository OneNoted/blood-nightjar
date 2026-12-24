# Input profile

Nightjar reads local, uncompressed UTF-8 tables from one directory.
The [GTFS Schedule reference](https://gtfs.org/documentation/schedule/reference/)
defines the source format. This page describes the subset used here.
Validation checks the data the planner needs. It leaves unused columns
and other files alone.

## Files

| Table | Fields and behavior |
| --- | --- |
| `stops.txt` | Unique `stop_id` and `stop_name`. Optional `stop_code`, paired latitude and longitude, `location_type`, `parent_station` and `wheelchair_boarding`. |
| `routes.txt` | Unique `route_id`, short or long name, `route_type` of 0 through 7, 11 or 12, or one of the extended types from 100 to 1499 except air travel, such as 700 for a bus. |
| `trips.txt` | Unique `trip_id`, known `route_id` and `service_id`. Optional headsign, direction, block ID, shape ID, wheelchair and bike flags. |
| `stop_times.txt` | Trip and stop IDs, nonnegative `stop_sequence`, `arrival_time` and `departure_time`. Optional pickup, drop-off, timepoint and shape distance. |
| `calendar.txt` | Service ID, seven 0/1 flags from Monday to Sunday, inclusive start and end dates. |
| `calendar_dates.txt` | Service ID, date and exception type. Type 1 adds service and type 2 removes it. Supply this table, the weekly calendar or both. |
| `agency.txt` | Optional. Agencies must share one timezone. Include agency IDs on routes for multiple agencies. |
| `frequencies.txt` | Optional table. Requires trip ID, start and end times and positive `headway_secs`. `exact_times` is optional. |
| `shapes.txt` | Optional lines with shape ID, sequence, latitude, longitude and optional distance along the shape. |
| `pathways.txt` | Optional links with pathway ID, endpoints, mode, direction flag and traversal time in seconds. |
| `transfers.txt` | Optional stop or station pairs with a transfer type, where empty means 0. Type 2 requires `min_transfer_time`. Rows of type 4 and 5, about staying in the seat, are left out. |

Column order is free. The reader accepts a UTF-8 byte order mark, CRLF
or LF, commas in quoted values and doubled quotes. Values cannot contain
line breaks or tabs. Blank records are ignored. IDs are case-sensitive
strings, so `007` and `7` are distinct.

## Timetable decisions

One service date spans the hours 00 through 47. Events use the agency
clock. No conversion between zones or elapsed-time correction on a
daylight-saving transition is attempted. Calendar exceptions override
weekly flags even outside the regular date range. An exception-only
service needs no weekly record.

Each trip requires two or more ordered calls at stops or platforms.
Sequences may skip numbers and rows may be interleaved. The first and
last calls require both times. Internal calls may omit both values
when no exact timepoint is declared. Nightjar distributes the running
time from the preceding departure to the next arrival by distance
when all intervening distances and endpoints are present and span a
positive distance. Otherwise it uses equal stop intervals. Estimates
are rounded to seconds. Pickup and drop-off codes 1, 2 and 3 cannot
be used to board and alight respectively. A passenger may stay aboard
at such a call.

Frequency periods replace the underlying template departure. The
first departure is at the start of the period and the end is exclusive.
Periods for one trip must be disjoint. With `exact_times=0` or empty,
the planner models evenly spaced departures anchored at the start
and flags them as estimates. These connections are uncertain.
Route counts include modeled departures.

## Walking and transfers

A station ID offers all its child platforms at the start or end of
the journey. Passengers change platforms only over defined pathways
or an explicit transfer. The walking search follows directions and
traversal times through any number of intermediate nodes. Step-free
walks exclude stairs, escalators and moving walkways, and require
affirmative wheelchair information inherited from a parent where
necessary. A positive flag cannot establish actual lift availability,
widths or slopes.

A minimum transfer time includes walking. The planner uses the larger of that
minimum and the shortest physical crossing. Type 3 forbids a transfer
without closing the footpath to people starting or ending there.
Type 0 and type 1 allow a connection over existing paths. Type 1 alone does not retime vehicles. Use a
[dispatch policy](dispatch.md) to model an actual hold. Same-platform
changes need no extra time. An explicit type 2 between unconnected
platforms supplies a transfer-only link. It cannot be used for access,
egress or a step-free trip. In-seat block continuations are unsupported.

## Service exceptions

On a transfer between two stops, narrow either end with
`from_route_id`, `to_route_id`, `from_trip_id` or `to_trip_id`.
Leave a field empty to match any service. When both route and trip
appear on one side, the trip must belong to that route. A trip selector
applies to every operating date and frequency instance of its template.

Nightjar picks a single rule in descending priority.

1. Both trips.
2. A trip and the other route.
3. One trip.
4. Both routes.
5. One route.
6. No service selectors.

Within a level, a pair of platforms beats a station and a platform,
which beats two stations. Two rules that could match the same services
and platform pair with equal priority are rejected, even if they agree.

`changes DIR STOP` lists the general rules and flags exceptions.
Add `--between INCOMING_TRIP OUTGOING_TRIP` to restrict the list
to scheduled drop-offs and connecting pickup platforms, including
the selected rule and the physical crossing. `--step-free` checks
both trips and the path. This lookup uses the original call patterns
without checking dates, times or disruptions. Use `plan` for a dated
journey and `--buffer` for extra time at each change.

## Map geometry

`validate` and `plan --geojson` read shapes.txt and verify every
nonempty trip `shape_id`. Other commands skip this potentially large
table. A line must have at least two points with unique nonnegative
sequence numbers. Known distances must increase in sequence order,
except where a point is repeated.
A fully measured line must cover all known distances of its calls.
Use the same units for both tables.

[Map output](maps.md) uses the shape only if every vertex has a
distance and both the boarding and alighting calls have distinct
distances. Otherwise it tries to connect the call coordinates.

## Scope

All data is loaded for one command. This profile suits local or
regional timetables. It omits fares, booking, demand-responsive zones,
street routing and inter-agency timezone conversion.
It does not infer a walk from geographic proximity.
