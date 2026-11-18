package org.trailcatalog.importers.basemap

import com.google.common.geometry.S1Angle
import com.google.common.geometry.S2Error
import com.google.common.geometry.S2Loop
import com.google.common.geometry.S2Polygon
import com.google.common.geometry.S2PolygonBuilder
import com.google.common.geometry.S2PolygonBuilder.Options
import com.google.common.geometry.S2PolygonLayer
import com.google.common.geometry.S2Projections
import com.google.common.geometry.S2WindingOperation
import com.google.common.geometry.S2WindingOperation.WindingRule
import com.google.common.reflect.TypeToken
import java.io.ByteArrayOutputStream
import kotlin.math.PI
import org.trailcatalog.importers.pbf.Name
import org.trailcatalog.importers.pbf.Relation
import org.trailcatalog.importers.pbf.Way
import org.trailcatalog.importers.pbf.wayBoundaryId
import org.trailcatalog.importers.pipeline.PTransformer
import org.trailcatalog.importers.pipeline.collections.Emitter
import org.trailcatalog.importers.pipeline.collections.PEntry
import org.trailcatalog.models.RelationCategory.BOUNDARY
import org.trailcatalog.proto.RelationGeometry
import org.trailcatalog.proto.RelationMember
import org.trailcatalog.proto.RelationMemberFunction.INNER
import org.trailcatalog.proto.RelationMemberFunction.OUTER
import org.trailcatalog.proto.WayGeometry
import org.trailcatalog.s2.earthSteradiansToMeters2
import org.trailcatalog.s2.polygonToCell

class CreateBoundaries
  : PTransformer<PEntry<Long, Pair<List<Relation>, List<RelationGeometry>>>, Boundary>(
    TypeToken.of(Boundary::class.java)) {

  override fun act(
      input: PEntry<Long, Pair<List<Relation>, List<RelationGeometry>>>,
      emitter: Emitter<Boundary>) {
    val (relations, geometries) = input.values[0]
    if (relations.isEmpty() || geometries.isEmpty()) {
      return
    }

    val relation = relations[0]
    // Avoid timezones and other nonsense
    if (relation.type == BOUNDARY.id) {
      return
    }
    if (!BOUNDARY.isParentOf(relation.type)) {
      return
    }

    makeBoundary(relation.id, relation.type, relation.names, relation.searchNames) {
      try {
        relationGeometryToPolygon(geometries[0])
      } catch (e: NullPointerException) {
        throw RuntimeException(
            "Error creating the boundary for ${relation.id} - ${relation.names["name"]}", e)
      }
    }?.let(emitter::emit)
  }
}

/** Returns the boundary [polygon] builds, or null without building it if [names] has no name. */
fun makeBoundary(
    id: Long,
    type: Int,
    names: Map<String, String>,
    searchNames: List<Name>,
    polygon: () -> S2Polygon): Boundary? {
  if ("name" !in names) {
    return null
  }
  val built = polygon()
  val encoded = ByteArrayOutputStream().also { built.encode(it) }
  return Boundary(
      id,
      type,
      polygonToCell(built).id(),
      names,
      searchNames,
      encoded.toByteArray(),
      earthSteradiansToMeters2(built.area))
}

/** Returns the area a closed way encloses, by the rule relationGeometryToPolygon applies. */
internal fun closedWayToPolygon(way: Way): S2Polygon {
  val geometry = WayGeometry.newBuilder().setWayId(way.id)
  way.points.forEach { geometry.addLatLngE7(it.lat).addLatLngE7(it.lng) }
  return relationGeometryToPolygon(
      RelationGeometry.newBuilder()
          .setRelationId(wayBoundaryId(way.id))
          .addMembers(RelationMember.newBuilder().setFunction(OUTER).setWay(geometry))
          .build())
}

// Half the level 21 cell diagonal, so a vertex snapped to a cell center moves by at most this.
private val SNAP_RADIUS = S1Angle.radians(S2Projections.MAX_DIAG.getValue(21) / 2.0 + 1e-15)

// Ways meeting at a corner miss each other by a fraction of a meter often enough that assembled
// rings cross themselves. The robustness radius merges vertices closer than 2 * SNAP_RADIUS over
// the 0.866 edge splice fraction, and splices a vertex into any edge within 2 * SNAP_RADIUS, so
// those corners become one vertex before they can cross. That leaves only the crossings that are
// real, such as بلدية النسيم's western edge doubling back over itself for a kilometer.
//
// snapToCellCenters stays off because it moves each vertex of an assembled ring to its own cell
// center, which crosses two edges of a ring only a few cells wide. initToSimplified snaps through
// S2Builder, which keeps the topology.
private val ASSEMBLE_OPTIONS =
    Options.UNDIRECTED_UNION.toBuilder()
        .setRobustnessRadius(SNAP_RADIUS)
        .build()

internal fun relationGeometryToPolygon(geometry: RelationGeometry): S2Polygon {
  val outers = ArrayList<S2Polygon>()
  val inners = ArrayList<S2Polygon>()
  expandIntoPolygon(geometry, outers, inners)

  // Saddle Mountains East is one BLM way tagged inner with nothing to be inner to. A relation with
  // no outer ring has its roles wrong rather than no area, and the rings it does have are the
  // area the mapper drew.
  if (outers.isEmpty()) {
    outers.addAll(inners)
    inners.clear()
  }

  // A relation's rings are the pieces of one area, not a nesting hierarchy: Custer Gallatin
  // National Forest lists one of its rings twice, and two coincident rings are neither nested nor
  // disjoint, so S2Polygon of them is invalid and initToSimplified hands back its complement.
  //
  // Roles say which rings are holes, so gmina Bełchatów keeps the town of Bełchatów out of itself.
  val unsnapped = S2Polygon()
  unsnapped.initToDifference(S2Polygon.union(outers), S2Polygon.union(inners))

  val snapped = S2Polygon()
  snapped.initToSimplified(unsnapped, SNAP_RADIUS, /* snapToCellCenters= */ true)
  return snapped
}

private fun expandIntoPolygon(
    geometry: RelationGeometry,
    outers: MutableList<S2Polygon>,
    inners: MutableList<S2Polygon>) {
  val outerBuilder = S2PolygonBuilder(ASSEMBLE_OPTIONS)
  val innerBuilder = S2PolygonBuilder(ASSEMBLE_OPTIONS)
  for (member in geometry.membersList) {
    if (member.hasWay()) {
      val into = if (member.function == INNER) innerBuilder else outerBuilder
      val latLngs = member.way.latLngE7List
      for (i in 0 until latLngs.size - 2 step 2) {
        into.addEdge(e7ToS2(latLngs[i], latLngs[i + 1]), e7ToS2(latLngs[i + 2], latLngs[i + 3]))
      }
    }
  }

  for ((builder, into) in listOf(outerBuilder to outers, innerBuilder to inners)) {
    val assembled = ArrayList<S2Loop>()
    try {
      builder.assembleLoops(assembled, /* unusedEdges= */ null)
    } catch (_: StackOverflowError) {
      println("Unable to assemble ${geometry.getRelationId()}")
      continue
    }

    for (loop in assembled) {
      // union and initToDifference run on S2BooleanOperation, which requires valid input and only
      // checks it through an assert, so a ring that crosses itself reaches
      // CrossingProcessor#doneBoundaryPair and dies on a sourceIdMap entry that was never added.
      //
      // We check here rather than through S2PolygonBuilder's validate option because that option
      // checks a ring where assembleLoop builds it, and the options that run after it can leave a
      // ring that passed crossing itself.
      if (!loop.isValid()) {
        into.add(untangle(loop, geometry.getRelationId()))
        continue
      }

      // S2PolygonBuilder orients a ring by its turning angle, and the two windings of a ring that
      // crosses itself cancel to zero, which reads as counterclockwise, so a clockwise ring comes
      // back enclosing everything outside itself. No administrative boundary or protected area
      // covers half the Earth, so area says which side is the interior when the turning angle
      // can't.
      if (loop.area > 2 * PI) {
        loop.invert()
      }

      into.add(S2Polygon(loop))
    }
  }

  for (member in geometry.membersList) {
    if (member.hasRelation()) {
      // An inner member's own outers cut the hole and its inners give the hole back.
      if (member.function == INNER) {
        expandIntoPolygon(member.relation, inners, outers)
      } else {
        expandIntoPolygon(member.relation, outers, inners)
      }
    }
  }
}

// The area enclosed by a ring that crosses itself, such as Bretagne's mainland ring on the Finistère
// coast.
//
// The area the mapper drew is where the ring's winding number is nonzero, whichever way the ring
// runs. No administrative boundary or protected area holds both a point and its antipode, so the
// antipode of a vertex is outside with winding number zero.
private fun untangle(loop: S2Loop, relationId: Long): S2Polygon {
  val layer = S2PolygonLayer()
  val operation = S2WindingOperation(layer, S2WindingOperation.Options())
  operation.addLoop(loop.vertices())
  val error = S2Error()
  if (!operation.build(loop.vertex(0).neg(), /* refWinding= */ 0, WindingRule.NON_ZERO, error)) {
    println("Unable to untangle a ring of ${relationId}: ${error}")
    return S2Polygon()
  }
  return layer.polygon
}
