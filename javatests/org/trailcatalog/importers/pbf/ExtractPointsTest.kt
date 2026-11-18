package org.trailcatalog.importers.pbf

import com.google.common.truth.Truth.assertThat
import com.google.protobuf.ByteString
import crosby.binary.Osmformat
import org.junit.Test
import org.trailcatalog.importers.basemap.MakeWayPoints
import org.trailcatalog.importers.pipeline.collections.Emitter
import org.trailcatalog.importers.pipeline.collections.Emitter2
import org.trailcatalog.importers.pipeline.collections.PEntry
import org.trailcatalog.models.PointCategory
import org.trailcatalog.models.RelationCategory

class ExtractPointsTest {

  @Test
  fun testReadsNewKeys() {
    assertThat(categoryOf("shop" to "supermarket")).isEqualTo(PointCategory.RESUPPLY_SUPERMARKET)
    assertThat(categoryOf("emergency" to "phone")).isEqualTo(PointCategory.SAFETY_EMERGENCY_PHONE)
    assertThat(categoryOf("historic" to "ruins")).isEqualTo(PointCategory.SIGHT_RUINS)
    assertThat(categoryOf("railway" to "halt")).isEqualTo(PointCategory.ACCESS_TRANSIT_STATION)
    assertThat(categoryOf("man_made" to "water_tap")).isEqualTo(PointCategory.WATER_TAP)
  }

  @Test
  fun testObservationTowerNeedsBothTags() {
    assertThat(categoryOf("tower:type" to "observation", "man_made" to "tower"))
        .isEqualTo(PointCategory.SIGHT_OBSERVATION_TOWER)
    assertThat(categoryOf("man_made" to "tower", "tower:type" to "communication")).isNull()
    assertThat(categoryOf("man_made" to "mast", "tower:type" to "observation")).isNull()
  }

  @Test
  fun testDeeperCategoryWins() {
    assertThat(categoryOf("amenity" to "shelter", "highway" to "bus_stop"))
        .isEqualTo(PointCategory.ACCESS_TRANSIT_BUS_STOP)
    assertThat(categoryOf("tourism" to "wilderness_hut", "amenity" to "shelter"))
        .isEqualTo(PointCategory.LODGING_HUT_WILDERNESS)
  }

  @Test
  fun testLaterGroupWins() {
    assertThat(categoryOf("tourism" to "viewpoint", "natural" to "peak"))
        .isEqualTo(PointCategory.NATURAL_PEAK)
    assertThat(categoryOf("shop" to "convenience", "amenity" to "fuel"))
        .isEqualTo(PointCategory.RESUPPLY_FUEL)
    assertThat(categoryOf("mountain_pass" to "yes", "natural" to "saddle"))
        .isEqualTo(PointCategory.NATURAL_MOUNTAIN_PASS)
  }

  @Test
  fun testIgnoresUntrackedValues() {
    assertThat(categoryOf("shop" to "bakery", "name" to "Boulangerie")).isNull()
  }

  @Test
  fun testSearchableCategoryKeepsEveryName() {
    val point =
        extract(
            "tourism" to "alpine_hut",
            "name" to "槍ヶ岳山荘",
            "name:en" to "Yarigatake Sanso",
            "name:ja" to "槍ヶ岳山荘",
            "name:etymology" to "the peak")!!
    assertThat(point.names)
        .containsExactly("name", "槍ヶ岳山荘", "name:en", "Yarigatake Sanso", "name:ja", "槍ヶ岳山荘")
    assertThat(point.searchNames)
        .containsExactly(Name(null, "槍ヶ岳山荘"), Name("en", "Yarigatake Sanso"))
  }

  @Test
  fun testAirportCodesAreNames() {
    val point = extract("aeroway" to "aerodrome", "name" to "Bellingham", "iata" to "BLI")!!
    assertThat(point.type).isEqualTo(PointCategory.ACCESS_TRANSIT_AIRPORT.id)
    assertThat(point.names).containsExactly("name", "Bellingham")
    assertThat(point.searchNames).containsExactly(Name(null, "Bellingham"), Name(null, "BLI"))
  }

  @Test
  fun testPointIdCarriesSource() {
    assertThat(extract("natural" to "peak")!!.id).isEqualTo(2L)
  }

  @Test
  fun testClosedWayBecomesPointAtCentroid() {
    // Clockwise, so the ring only encloses the square once it's turned around.
    val point =
        makeWayPoint(
            PointCategory.LODGING_CAMP_SITE,
            "Camp",
            LatLngE7(1_0000000, 1_0000000),
            LatLngE7(0, 1_0000000),
            LatLngE7(0, 0),
            LatLngE7(1_0000000, 0))

    assertThat(point.id).isEqualTo(15L)
    assertThat(point.names).containsExactly("name", "Camp")
    assertThat(point.latLng.lat.toDouble()).isWithin(1000.0).of(5000000.0)
    assertThat(point.latLng.lng.toDouble()).isWithin(1000.0).of(5000000.0)
    assertThat(point.rank).isNull()
  }

  @Test
  fun testLakeWayRanksByArea() {
    // About 1.1 km by 0.75 km at Seattle's latitude, so 911 m on a side as a square. A pixel is
    // 105.5 km / 2^z there, so it spans 32 pixels from 2^z = 3706, or z = 11.86.
    val point =
        makeWayPoint(
            PointCategory.NATURAL_LAKE,
            "Green Lake",
            LatLngE7(47_6000000, -122_3000000),
            LatLngE7(47_6100000, -122_3000000),
            LatLngE7(47_6100000, -122_3100000),
            LatLngE7(47_6000000, -122_3100000))

    assertThat(point.rank).isEqualTo(12)
  }

  @Test
  fun testOpenWayIsNoPoint() {
    val strings = listOf("", "tourism", "hotel").map { ByteString.copyFromUtf8(it) }
    val table = Osmformat.StringTable.newBuilder().addAllS(strings).build()
    assertThat(wayPointCategory(listOf(1, 2), longArrayOf(1, 2, 3, 4), table))
        .isEqualTo(PointCategory.ANY)
    assertThat(wayPointCategory(listOf(1, 2), longArrayOf(1, 2, 3, 1), table))
        .isEqualTo(PointCategory.LODGING_ROOM_HOTEL)
  }

  @Test
  fun testNotableNeedsItsOwnLink() {
    assertThat(extract("natural" to "peak", "wikidata" to "Q194057")!!.notable).isTrue()
    assertThat(extract("natural" to "peak", "wikipedia:de" to "Mount Rainier")!!.notable).isTrue()
    assertThat(extract("tourism" to "hotel", "brand:wikidata" to "Q1234")!!.notable).isFalse()
  }

  @Test
  fun testNamedLakesAndGlaciers() {
    assertThat(categoryOf("natural" to "water", "water" to "lake", "name" to "Lake Ann"))
        .isEqualTo(PointCategory.NATURAL_LAKE)
    assertThat(categoryOf("natural" to "water", "name" to "Tarn"))
        .isEqualTo(PointCategory.NATURAL_LAKE)
    assertThat(categoryOf("natural" to "glacier", "name" to "Emmons Glacier"))
        .isEqualTo(PointCategory.NATURAL_GLACIER)
    assertThat(categoryOf("natural" to "water", "water" to "lake")).isNull()
    assertThat(categoryOf("natural" to "glacier")).isNull()
  }

  @Test
  fun testNamedBaysAndStraits() {
    assertThat(categoryOf("natural" to "bay", "name" to "Elliott Bay"))
        .isEqualTo(PointCategory.NATURAL_BAY)
    assertThat(categoryOf("natural" to "strait", "name" to "East Passage"))
        .isEqualTo(PointCategory.NATURAL_STRAIT)
    assertThat(categoryOf("natural" to "bay")).isNull()
    assertThat(categoryOf("natural" to "strait")).isNull()
    assertThat(extract("natural" to "bay", "name" to "Elliott Bay")!!.rank).isEqualTo(10)
    assertThat(extract("natural" to "water", "name" to "Tarn")!!.rank).isNull()
  }

  @Test
  fun testRiverAreaIsNoLake() {
    assertThat(categoryOf("water" to "river", "natural" to "water", "name" to "Skagit River"))
        .isNull()
  }

  @Test
  fun testClosedNamedParkWayIsABoundary() {
    val ring = longArrayOf(1, 2, 3, 1)
    assertThat(parkOf(ring, "leisure" to "nature_reserve", "name" to "Cougar Mountain"))
        .isEqualTo(RelationCategory.BOUNDARY_NATURE_RESERVE)
    assertThat(parkOf(ring, "boundary" to "protected_area", "protect_class" to "5", "name" to "X"))
        .isEqualTo(RelationCategory.BOUNDARY_PROTECTED_AREA_5)
    assertThat(parkOf(ring, "leisure" to "nature_reserve")).isEqualTo(RelationCategory.ANY)
    assertThat(parkOf(longArrayOf(1, 2, 3, 4), "leisure" to "nature_reserve", "name" to "X"))
        .isEqualTo(RelationCategory.ANY)
    assertThat(parkOf(ring, "leisure" to "nature_reserve", "climbing" to "crag", "name" to "X"))
        .isEqualTo(RelationCategory.ANY)
    assertThat(parkOf(ring, "leisure" to "nature_reserve", "sport" to "climbing", "name" to "X"))
        .isEqualTo(RelationCategory.BOUNDARY_NATURE_RESERVE)
    assertThat(parkOf(ring, "boundary" to "administrative", "name" to "X"))
        .isEqualTo(RelationCategory.ANY)
    assertThat(parkOf(ring, "leisure" to "park", "name" to "Volunteer Park"))
        .isEqualTo(RelationCategory.BOUNDARY_CITY_PARK)
    assertThat(parkOf(ring, "leisure" to "park")).isEqualTo(RelationCategory.ANY)
  }

  @Test
  fun testParkWayPointIsRankedAndUnsearched() {
    val point =
        makeWayPoint(
            PointCategory.PARK_NATURE_RESERVE,
            "Green Lake Park",
            LatLngE7(47_6000000, -122_3000000),
            LatLngE7(47_6100000, -122_3000000),
            LatLngE7(47_6100000, -122_3100000),
            LatLngE7(47_6000000, -122_3100000))

    assertThat(point.names).containsExactly("name", "Green Lake Park")
    assertThat(point.searchNames).isEmpty()
    assertThat(point.rank).isEqualTo(12)
  }

  @Test
  fun testNamedPlaces() {
    assertThat(categoryOf("place" to "city", "name" to "Seattle"))
        .isEqualTo(PointCategory.PLACE_CITY)
    assertThat(categoryOf("place" to "province", "name" to "British Columbia"))
        .isEqualTo(PointCategory.PLACE_STATE)
    assertThat(categoryOf("place" to "quarter", "name" to "Noe Valley"))
        .isEqualTo(PointCategory.PLACE_SUBURB)
    assertThat(categoryOf("place" to "town")).isNull()
    assertThat(categoryOf("place" to "locality", "name" to "Monte Cristo")).isNull()
  }

  @Test
  fun testPlaceRanksByPopulationUnderItsKind() {
    // Seattle as a square of 750,000 people at 1,000 a square kilometer is 27.4 km on a side. A
    // pixel at its latitude is 105.5 km / 2^z, so it spans 32 pixels from 2^z = 123, or z = 6.95.
    assertThat(
            getNodeRank(PointCategory.PLACE_CITY, 750_000.0, LatLngE7(47_6000000, -122_3000000)))
        .isEqualTo(7)
    assertThat(getNodeRank(PointCategory.PLACE_CITY, null, LatLngE7(47_6000000, -122_3000000)))
        .isEqualTo(9)
    // A neighbourhood of 20 people would rank 15 by population, and its kind lifts it to 14.
    assertThat(
            getNodeRank(
                PointCategory.PLACE_NEIGHBOURHOOD, 20.0, LatLngE7(47_6000000, -122_3000000)))
        .isEqualTo(14)
    assertThat(
            extract("place" to "town", "name" to "Kent", "population" to "136,588")!!.rank)
        .isEqualTo(getNodeRank(PointCategory.PLACE_TOWN, 136_588.0, LatLngE7(0, 0)))
    assertThat(extract("place" to "village", "name" to "Index")!!.rank).isEqualTo(13)
  }

  @Test
  fun testPeakRanksByProminence() {
    // Rainier as a square 10 times its 4,026 m prominence is 40.3 km on a side. A pixel at its
    // latitude is 107 km / 2^z, so it spans 32 pixels from 2^z = 85, or z = 6.41.
    assertThat(
            extract(
                "natural" to "volcano",
                "name" to "Mount Rainier",
                "prominence" to "4026")!!.rank)
        .isEqualTo(getNodeRank(PointCategory.NATURAL_VOLCANO, 4026.0, LatLngE7(0, 0)))
    assertThat(
            getNodeRank(PointCategory.NATURAL_VOLCANO, 4026.0, LatLngE7(46_8528000, -121_7604000)))
        .isEqualTo(7)
    assertThat(extract("natural" to "peak", "name" to "Si")!!.rank).isEqualTo(13)
  }

  @Test
  fun testOtherCategoryIsLabeledButUnsearched() {
    val point = extract("highway" to "bus_stop", "name" to "Main St", "name:es" to "Calle Main")!!
    assertThat(point.names).containsExactly("name", "Main St", "name:es", "Calle Main")
    assertThat(point.searchNames).isEmpty()
  }
}

private fun categoryOf(vararg tags: Pair<String, String>): PointCategory? {
  return extract(*tags)?.let { point -> PointCategory.entries.first { it.id == point.type } }
}

private fun extract(vararg tags: Pair<String, String>): Point? {
  // Index 0 of a PBF string table is always the empty string.
  val strings = ArrayList<String>().also { it.add("") }
  val node = Osmformat.Node.newBuilder().setId(1).setLat(0).setLon(0)
  for ((key, value) in tags) {
    strings.add(key)
    node.addKeys(strings.size - 1)
    strings.add(value)
    node.addVals(strings.size - 1)
  }

  val stringTable = Osmformat.StringTable.newBuilder()
  strings.forEach { stringTable.addS(ByteString.copyFromUtf8(it)) }
  val block =
      Osmformat.PrimitiveBlock.newBuilder()
          .setStringtable(stringTable)
          .addPrimitivegroup(Osmformat.PrimitiveGroup.newBuilder().addNodes(node))
          .build()
  val points = ArrayList<Point>()
  ExtractSmallElements().act(block, object : Emitter<SmallElement> {
    override fun emit(v: SmallElement) {
      v.point?.let(points::add)
    }
  })
  return points.singleOrNull()
}

private fun parkOf(nodes: LongArray, vararg tags: Pair<String, String>): RelationCategory {
  val strings = listOf("") + tags.flatMap { listOf(it.first, it.second) }
  val stringTable =
      Osmformat.StringTable.newBuilder()
          .addAllS(strings.map { ByteString.copyFromUtf8(it) })
          .build()
  return wayParkCategory(tags.indices.flatMap { listOf(1 + 2 * it, 2 + 2 * it) }, nodes, stringTable)
}

private fun makeWayPoint(category: PointCategory, name: String, vararg corners: LatLngE7): Point {
  val nodes = corners.mapIndexed { i, latLng -> Node(10L + i, latLng) }
  val way =
      WaySkeleton(
          7,
          0,
          /* traits= */ 0,
          (nodes.map { it.id } + nodes[0].id).toLongArray(),
          category.id,
          mapOf("name" to name),
          listOf(Name(null, name)),
          /* notable= */ false,
          /* boundaryType= */ RelationCategory.ANY.id)
  // MakeWayGeometries is what hands the way's point fields on to MakeWayPoints.
  val geometries = ArrayList<Way>()
  MakeWayGeometries().act(
      PEntry(7L, listOf(Pair(listOf(way), nodes))),
      object : Emitter2<Long, Way> {
        override fun emit(a: Long, b: Way) {
          geometries.add(b)
        }
      })
  val points = ArrayList<Point>()
  MakeWayPoints().act(PEntry(7L, geometries), object : Emitter<Point> {
    override fun emit(v: Point) {
      points.add(v)
    }
  })
  return points.single()
}
