package org.trailcatalog.importers.basemap

import com.google.common.geometry.S2Point
import com.google.common.geometry.S2Polyline
import com.google.common.reflect.TypeToken
import org.slf4j.LoggerFactory
import org.trailcatalog.importers.pbf.LatLngE7
import org.trailcatalog.importers.pbf.Relation
import org.trailcatalog.importers.pipeline.PTransformer
import org.trailcatalog.importers.pipeline.collections.Emitter
import org.trailcatalog.importers.pipeline.collections.PEntry
import org.trailcatalog.models.RelationCategory
import org.trailcatalog.models.getPathSourceWay
import org.trailcatalog.models.pathId
import org.trailcatalog.proto.RelationGeometry
import org.trailcatalog.proto.RelationMemberDirection
import org.trailcatalog.proto.RelationMemberDirection.BACKWARD
import org.trailcatalog.proto.RelationMemberDirection.FORWARD
import org.trailcatalog.proto.WayGeometry

private val logger = LoggerFactory.getLogger(CreateTrails::class.java)

class CreateTrails
  : PTransformer<PEntry<Long, Pair<List<Relation>, List<RelationGeometry>>>, Trail>(
    TypeToken.of(Trail::class.java)) {

  override fun act(
      input: PEntry<Long, Pair<List<Relation>, List<RelationGeometry>>>,
      emitter: Emitter<Trail>) {
    val (relations, geometries) = input.values[0]
    if (relations.isEmpty() || geometries.isEmpty()) {
      return
    }

    val relation = relations[0]
    // If no one bothered to give this a name, it's probably not worth being shown
    if ("name" !in relation.names) {
      return
    }
    if (!RelationCategory.TRAIL.isParentOf(relation.type)) {
      return
    }

    val mapped = HashMap<Long, List<LatLngE7>>()
    val ways = HashMap<Long, WayGeometry>()
    val flattened = flattenWays(geometries[0], mapped, ways)
    if (flattened.ids.isEmpty()) {
      logger.warn("Trail ${relation.id} is empty somehow")
      return
    }
    if (!flattened.continuous) {
      logger.debug("Trail ${relation.id} does not trace as one line")
    }

    val orderedArray = flattened.ids.toLongArray()
    val traced = orderedArray.copyOfRange(0, flattened.tracedCount)
    val polyline = pathsToPolyline(traced, mapped)
    var downMeters = 0f
    var upMeters = 0f
    var lengthMeters = 0.0
    for (pathId in traced) {
      val way = ways[getPathSourceWay(pathId)]
      if (way == null) {
        downMeters = Float.NaN
        upMeters = Float.NaN
        lengthMeters = Double.NaN
        break
      }

      if (pathId.and(1L) == 0L) {
        downMeters += way.downMeters
        upMeters += way.upMeters
      } else {
        downMeters += way.upMeters
        upMeters += way.downMeters
      }
      // Summing the ways rather than measuring the joined polyline, because only the ways carry the
      // elevation the trail climbs over.
      lengthMeters += way.lengthMeters
    }

    emitter.emit(
        Trail(
            relation.id,
            relation.type,
            relation.names,
            relation.searchNames,
            orderedArray,
            polyline,
            downMeters,
            upMeters,
            lengthMeters.toFloat(),
            flattened.continuous,
        ))
  }
}

// A child relation sorts among its siblings like a path, so it takes an id above every path's.
// Long.MAX_VALUE / 2 is odd, so the offset adds 1 to leave the low bit for the orientation.
private const val CHILD_RELATION_PATH_ID_OFFSET = Long.MAX_VALUE / 2 + 1

fun childRelationPathId(relationId: Long): Long = 2 * relationId + CHILD_RELATION_PATH_ID_OFFSET

/**
 * Oriented way IDs in traversal order, and whether they trace as one continuous line. The ways from
 * [tracedCount] on are the ones the route rides only in the direction opposite the line.
 */
class FlatWays(val ids: List<Long>, val tracedCount: Int, val continuous: Boolean)

/**
 * Returns oriented way IDs in the given relation. Fills in `mapped` (a map from oriented relation
 * and way IDs to latlngs) while running.
 *
 * The naive thing to do is first flatten all the relations to their ways, and then sort. This
 * generally works but breaks down on huge super relations. What we do instead is assume that each
 * child relation makes sense, so we can sort it individually and then treat it as a single polyline
 * higher up in the relations tree. This is not necessarily the case in OSM modeling, but I'm over
 * it.
 */
fun flattenWays(
    geometry: RelationGeometry,
    mapped: MutableMap<Long, List<LatLngE7>>,
    ways: MutableMap<Long, WayGeometry>): FlatWays {
  val ids = ArrayList<Long>(geometry.membersList.count { it.hasRelation() || it.hasWay() })
  val childRelations = HashMap<Long, FlatWays>()
  val directions = HashMap<Long, RelationMemberDirection>()
  var continuous = true
  for (member in geometry.membersList) {
    if (member.hasNodeId()) {
      // who cares
    } else if (member.hasRelation()) {
      val id = childRelationPathId(member.relation.relationId)
      val child = flattenWays(member.relation, mapped, ways)
      continuous = continuous && child.continuous
      ids.add(id)
      childRelations[id] = child
      val childLatLngs = ArrayList<LatLngE7>()
      for (childChildId in child.ids.subList(0, child.tracedCount)) {
        val points = mapped[childChildId.and(1L.inv())]!!
        if (points.size < 2) {
          continue
        }
        val direction = if (childChildId % 2 == 0L) {
          points
        } else {
          points.reversed()
        }
        // A child that traces as one line repeats the shared node, but one that breaks does not,
        // and dropping a vertex there would cut the corner.
        val startOffset = if (childLatLngs.lastOrNull() == direction[0]) 1 else 0
        childLatLngs.addAll(direction.subList(startOffset, direction.size))
      }
      mapped[id] = childLatLngs
    } else if (member.hasWay()) {
      ids.add(pathId(member.way.wayId))
      directions[pathId(member.way.wayId)] = member.direction
      val raw = member.way.latLngE7List
      val latLngs = ArrayList<LatLngE7>(member.way.latLngE7Count / 2)
      for (i in 0 until member.way.latLngE7Count step 2) {
        latLngs.add(LatLngE7(raw[i], raw[i + 1]))
      }
      mapped[pathId(member.way.wayId)] = latLngs
      ways[member.way.wayId] = member.way
    }
  }

  val filtered = ids.filter { mapped[it]!!.isNotEmpty() }
  if (filtered.isEmpty()) {
    // This is the case where a relation has only a node inside of it?
    return FlatWays(filtered, filtered.size, continuous)
  }

  val oriented = orientPaths(filtered, mapped, directions)
  val flatIds = ArrayList<Long>()
  val alternates = ArrayList<Long>()
  for ((i, childId) in oriented.ids.withIndex()) {
    val into = if (i < oriented.tracedCount) flatIds else alternates
    if (childId >= CHILD_RELATION_PATH_ID_OFFSET) {
      val child = childRelations[childId.and(1L.inv())]!!
      val childTraced = child.ids.subList(0, child.tracedCount)
      if (childId % 2 == 0L) {
        into.addAll(childTraced)
      } else {
        childTraced.reversed().forEach { into.add(it.xor(1L)) }
      }
      alternates.addAll(child.ids.subList(child.tracedCount, child.ids.size))
    } else {
      into.add(childId)
    }
  }
  val tracedCount = flatIds.size
  flatIds.addAll(alternates)
  return FlatWays(flatIds, tracedCount, continuous && oriented.continuous)
}

// A maximal stretch of ways that meet nose to tail at vertices where nothing else joins, so it has
// no choices inside it. `rides` is 1 if the route rides it only start to end, -1 if only end to
// start, and 0 if either way. `oneWay` is whether every way in it has a role giving its direction.
private class Run(
    val ids: List<Long>,
    val start: LatLngE7,
    val end: LatLngE7,
    val meters: Double,
    val rides: Int,
    val oneWay: Boolean)

// A run in a chain, reversed when the chain walks it end to start.
private class Step(val run: Int, val reversed: Boolean)

private class Chain(
    val ids: List<Long>,
    val meters: Double,
    val start: LatLngE7,
    val end: LatLngE7,
    val vertices: Set<LatLngE7>,
    val oneWay: Boolean)

private class OrientedPaths(val ids: LongArray, val tracedCount: Int, val continuous: Boolean)

/**
 * Walks the ways of a relation nose to tail, setting the low bit on the ones that run backwards.
 *
 * Ordering every way into one line is an Eulerian path problem. We chain up the stretches that
 * have no choice in them, hang those on each other longest first, and splice in the detours that
 * come back. This misses the line when the route retraces a stretch whose ends both join the rest
 * of it, but in practice that's a mapping mistake rather than a route anyone walks. Relations that
 * branch have no one line at all, and there taking the longest first leaves the main line whole
 * and puts the spurs after it.
 *
 * A route that splits onto a pair of one-way streets rides each side in only one direction, and the
 * forward and backward roles say which. We follow one direction of travel, so the line takes one
 * side of each split, and the other sides go last because riding the line never uses them.
 */
private fun orientPaths(
    ordered: List<Long>,
    pathPolylines: Map<Long, List<LatLngE7>>,
    directions: Map<Long, RelationMemberDirection>): OrientedPaths {
  val incident = HashMap<LatLngE7, MutableList<Int>>()
  for (i in ordered.indices) {
    val points = pathPolylines[ordered[i]]!!
    incident.getOrPut(points.first()) { ArrayList() }.add(i)
    incident.getOrPut(points.last()) { ArrayList() }.add(i)
  }

  // First, gather the runs
  val walked = BooleanArray(ordered.size)
  // The way carrying on through a vertex, or null at a trail end or a junction. Junctions are a
  // choice and we make those later, once we know how long each run is.
  val carryOn = { vertex: LatLngE7 ->
    val at = incident[vertex]!!
    if (at.size == 2) {
      val candidate = if (walked[at[0]]) at[1] else at[0]
      if (walked[candidate]) null else candidate
    } else {
      null
    }
  }
  val runs = ArrayList<Run>()
  for (seed in ordered.indices) {
    if (walked[seed]) {
      continue
    }

    walked[seed] = true
    val ids = ArrayDeque<Long>()
    ids.addLast(ordered[seed])
    var meters = latLngsToMeters(pathPolylines[ordered[seed]]!!)
    var start = pathPolylines[ordered[seed]]!!.first()
    var end = pathPolylines[ordered[seed]]!!.last()
    while (true) {
      val next = carryOn(end) ?: break
      walked[next] = true
      val points = pathPolylines[ordered[next]]!!
      meters += latLngsToMeters(points)
      if (points.first() == end) {
        ids.addLast(ordered[next])
        end = points.last()
      } else {
        ids.addLast(ordered[next] or 1L)
        end = points.first()
      }
    }
    while (true) {
      val next = carryOn(start) ?: break
      walked[next] = true
      val points = pathPolylines[ordered[next]]!!
      meters += latLngsToMeters(points)
      if (points.last() == start) {
        ids.addFirst(ordered[next])
        start = points.first()
      } else {
        ids.addFirst(ordered[next] or 1L)
        start = points.last()
      }
    }
    val rides = ids.mapNotNull { id ->
      val reversed = id.and(1L) != 0L
      when (directions[id.and(1L.inv())]) {
        FORWARD -> if (reversed) -1 else 1
        BACKWARD -> if (reversed) 1 else -1
        else -> null
      }
    }.toSet()
    val oneWay = ids.all {
      val direction = directions[it.and(1L.inv())]
      direction == FORWARD || direction == BACKWARD
    }
    // Roles that disagree within a run are a mapping mistake, and tracing the run either way is
    // better than stranding it.
    runs.add(Run(ids, start, end, meters, rides.singleOrNull() ?: 0, oneWay))
  }

  // Now hang the runs off each other
  val endpoints = HashMap<LatLngE7, MutableList<Int>>()
  for (i in runs.indices) {
    endpoints.getOrPut(runs[i].start) { ArrayList() }.add(i)
    endpoints.getOrPut(runs[i].end) { ArrayList() }.add(i)
  }
  val hung = BooleanArray(runs.size)
  val canRide = { run: Int, reversed: Boolean ->
    runs[run].rides == 0 || runs[run].rides == (if (reversed) -1 else 1)
  }
  // Roles only choose between the sides of a split, meaning runs that join the same two vertices.
  // Elsewhere they are too often wrong to trust over length, so a run the roles say we can't ride
  // loses only to a side of its split that we can.
  //
  // A one-way run that leads back to a vertex already in the chain is the other side of a split,
  // and riding it would turn us around, so we take it only when nothing else goes on.
  val longestFrom = { vertex: LatLngE7, leaving: Boolean, visited: Set<LatLngE7> ->
    val candidates = endpoints[vertex]!!.filter { !hung[it] }
    val far = { run: Int -> if (runs[run].start == vertex) runs[run].end else runs[run].start }
    val rideable = { run: Int ->
      canRide(run, if (leaving) runs[run].start != vertex else runs[run].end != vertex)
    }
    candidates.maxWithOrNull(
        compareBy(
            { run ->
              rideable(run) || candidates.none { it != run && far(it) == far(run) && rideable(it) }
            },
            { runs[it].rides == 0 || far(it) !in visited },
            { runs[it].meters }))
  }
  val longestLeaving = { vertex: LatLngE7 -> longestFrom(vertex, true, emptySet()) }
  // A vertex the walk already passed through can still have runs waiting on it, and those are
  // reachable only as a detour that comes back. Anything that does not come back would tear the
  // chain in two, so we leave it for a chain of its own.
  val detourFrom = { vertex: LatLngE7 ->
    val walk = ArrayList<Step>()
    var cursor = vertex
    var next = longestLeaving(vertex)
    while (next != null) {
      val attach = next
      hung[attach] = true
      val reversed = runs[attach].start != cursor
      walk.add(Step(attach, reversed))
      cursor = if (reversed) runs[attach].start else runs[attach].end
      next = if (cursor == vertex) null else longestLeaving(cursor)
    }
    if (walk.isNotEmpty() && cursor == vertex) {
      walk
    } else {
      walk.forEach { hung[it.run] = false }
      null
    }
  }

  val chains = ArrayList<Chain>()
  for (seed in runs.indices.sortedByDescending { runs[it].meters }) {
    if (hung[seed]) {
      continue
    }

    hung[seed] = true
    val seedReversed = !canRide(seed, false)
    val steps = ArrayList<Step>()
    steps.add(Step(seed, seedReversed))
    var start = if (seedReversed) runs[seed].end else runs[seed].start
    var end = if (seedReversed) runs[seed].start else runs[seed].end
    val visited = hashSetOf(start, end)
    while (true) {
      val next = longestFrom(end, true, visited) ?: break
      hung[next] = true
      val reversed = runs[next].start != end
      steps.add(Step(next, reversed))
      end = if (reversed) runs[next].start else runs[next].end
      visited.add(end)
    }
    while (true) {
      val next = longestFrom(start, false, visited) ?: break
      hung[next] = true
      val reversed = runs[next].end != start
      steps.add(0, Step(next, reversed))
      start = if (reversed) runs[next].end else runs[next].start
      visited.add(start)
    }

    var at = 0
    while (at <= steps.size) {
      val vertex = if (at < steps.size) {
        val step = steps[at]
        if (step.reversed) runs[step.run].end else runs[step.run].start
      } else {
        end
      }
      val detour = detourFrom(vertex)
      if (detour == null) {
        at += 1
      } else {
        steps.addAll(at, detour)
      }
    }

    val ids = ArrayList<Long>()
    val vertices = HashSet<LatLngE7>()
    var meters = 0.0
    for (step in steps) {
      meters += runs[step.run].meters
      vertices.add(runs[step.run].start)
      vertices.add(runs[step.run].end)
      if (step.reversed) {
        runs[step.run].ids.reversed().forEach { ids.add(it.xor(1L)) }
      } else {
        ids.addAll(runs[step.run].ids)
      }
    }
    chains.add(
        Chain(ids, meters, start, end, vertices, steps.all { runs[it.run].oneWay }))
  }

  chains.sortByDescending { it.meters }
  val line = chains[0]
  val (alternates, others) =
      chains.drop(1).partition {
        it.oneWay && it.start in line.vertices && it.end in line.vertices
      }
  val ids = LongArray(ordered.size)
  var at = 0
  for (chain in listOf(line) + others + alternates) {
    for (id in chain.ids) {
      ids[at] = id
      at += 1
    }
  }
  return OrientedPaths(ids, ordered.size - alternates.sumOf { it.ids.size }, others.isEmpty())
}

private fun pathsToPolyline(
    orientedPathIds: LongArray,
    pathPolylines: Map<Long, List<LatLngE7>>): S2Polyline {
  val polyline = ArrayList<S2Point>()
  var last: LatLngE7? = null
  for (pathId in orientedPathIds) {
    val path = pathPolylines[pathId.and(1L.inv())]!!
    val direction = if (pathId % 2 == 0L) {
      path
    } else {
      path.asReversed()
    }
    for (point in direction) {
      // S2Polyline rejects repeated vertices, and consecutive ways share the node they meet at.
      if (point != last) {
        polyline.add(point.toS2LatLng().toPoint())
        last = point
      }
    }
  }
  return S2Polyline(polyline)
}
