package org.trailcatalog.importers.pbf

import com.google.common.reflect.TypeToken
import crosby.binary.Osmformat.PrimitiveBlock
import crosby.binary.Osmformat.StringTable
import org.trailcatalog.importers.pipeline.PTransformer
import org.trailcatalog.importers.pipeline.collections.Emitter
import org.trailcatalog.models.AREA_RELATION_CATEGORIES
import org.trailcatalog.models.PARK_POINT_CATEGORIES
import org.trailcatalog.models.PointCategory
import org.trailcatalog.models.RelationCategory
import org.trailcatalog.models.SEARCHABLE_POINT_LABELS
import org.trailcatalog.models.nodePointId

/** Returns the point a node with [category] becomes, or null if it isn't one. */
fun nodePoint(
    id: Long,
    category: PointCategory,
    kvs: List<Int>,
    latLng: LatLngE7,
    stringTable: StringTable): Point? {
  if (category == PointCategory.ANY) {
    return null
  }
  val searchNames =
      if (category in SEARCHABLE_POINT_LABELS) {
        tagSearchNames(kvs, stringTable)
      } else {
        listOf()
      }
  return Point(
      nodePointId(id),
      category.id,
      tagNames(kvs, stringTable),
      searchNames,
      isNotable(kvs, stringTable),
      getNodeRank(category, tagMagnitude(category, kvs, stringTable), latLng),
      latLng)
}

// A place's population or a peak's prominence, see getNodeRank. Both are free text, and most values
// that aren't a plain number are a number with thousands separators.
private fun tagMagnitude(
    category: PointCategory, kvs: List<Int>, stringTable: StringTable): Double? {
  val key =
      when (category) {
        PointCategory.NATURAL_PEAK, PointCategory.NATURAL_VOLCANO -> PROMINENCE_BS
        else -> if (PointCategory.PLACE.isParentOf(category)) POPULATION_BS else return null
      }
  for (i in 0 until kvs.size step 2) {
    if (stringTable.getS(kvs[i]) == key) {
      return stringTable.getS(kvs[i + 1]).toStringUtf8().filter { it != ',' && it != ' ' }
          .toDoubleOrNull()
    }
  }
  return null
}

/**
 * Returns the point category of a closed way or a climbing route that should also become a point,
 * or [PointCategory.ANY].
 */
fun wayPointCategory(kvs: List<Int>, nodes: LongArray, stringTable: StringTable): PointCategory {
  val category = pointCategory(kvs, stringTable)
  // A route is drawn from its bottom to its top, so it needn't be closed.
  // https://wiki.openstreetmap.org/wiki/Tag:climbing%3Droute
  if (category == PointCategory.CLIMBING_ROUTE) {
    return category
  }
  if (!isRing(nodes)) {
    return PointCategory.ANY
  }
  return if (category in SEARCHABLE_POINT_LABELS) category else PointCategory.ANY
}

/**
 * Returns the park a closed way is a boundary of, or [RelationCategory.ANY]. A way that is also a
 * climbing site stays only a site, because CreateClimbingSites gives it the same boundary id.
 */
fun wayParkCategory(kvs: List<Int>, nodes: LongArray, stringTable: StringTable): RelationCategory {
  // makeBoundary drops nameless boundaries too.
  if (!isRing(nodes)
      || "name" !in tagNames(kvs, stringTable)
      || climbingCategory(kvs, stringTable) in CLIMBING_SITE_CATEGORY_NAMES.values) {
    return RelationCategory.ANY
  }
  val category = boundaryCategory(kvs, stringTable)
  return if (category in PARK_POINT_CATEGORIES) category else RelationCategory.ANY
}

private fun isRing(nodes: LongArray): Boolean {
  return nodes.size >= 4 && nodes[0] == nodes[nodes.size - 1]
}

/**
 * Calls [fn] with every node in [block], its tags as interleaved key and value string indices, and
 * its version when the file carries one.
 */
fun forEachNode(
    block: PrimitiveBlock,
    fn: (id: Long, kvs: List<Int>, latLng: LatLngE7, version: Int?) -> Unit) {
  for (group in block.primitivegroupList) {
    for (node in group.nodesList) {
      val latDegrees = (block.latOffset + block.granularity * node.lat) * NANO
      val lngDegrees = (block.lonOffset + block.granularity * node.lon) * NANO
      val kvs = ArrayList<Int>()
      for (i in 0 until node.keysList.size) {
        kvs.add(node.keysList[i])
        kvs.add(node.valsList[i])
      }
      fn(
          node.id,
          kvs,
          LatLngE7(latDegrees.toIntE7(), lngDegrees.toIntE7()),
          if (node.hasInfo()) node.info.version else null)
    }

    var denseId = 0L
    var denseLat = 0L
    var denseLon = 0L
    val kvIter =
        group.dense.keysValsList.let {
          if (it.isEmpty()) {
            generateSequence { 0 }
          } else {
            it.asSequence()
          }
        }.iterator()
    // Unlike the ids and coordinates, DenseInfo versions are not delta coded.
    val versions = group.dense.denseinfo.versionList
    for (index in 0 until group.dense.idCount) {
      denseId += group.dense.idList[index]
      denseLat += group.dense.latList[index]
      denseLon += group.dense.lonList[index]

      val latDegrees = (block.latOffset + block.granularity * denseLat) * NANO
      val lngDegrees = (block.lonOffset + block.granularity * denseLon) * NANO
      fn(
          denseId,
          kvIter.takeWhile { it != 0 }.toList(),
          LatLngE7(latDegrees.toIntE7(), lngDegrees.toIntE7()),
          if (index < versions.size) versions[index] else null)
    }
  }
}

fun pointCategory(kvs: List<Int>, stringTable: StringTable): PointCategory {
  var category = PointCategory.ANY
  var flowing = false
  var named = false
  var tower = false
  var observation = false
  for (i in 0 until kvs.size step 2) {
    val value = stringTable.getS(kvs[i + 1])
    when (stringTable.getS(kvs[i])) {
      AEROWAY_BS -> category = category.coerceAtLeast(POINT_AEROWAY_CATEGORY_NAMES[value])
      AMENITY_BS -> category = category.coerceAtLeast(POINT_AMENITY_CATEGORY_NAMES[value])
      CLIMBING_BS -> category = category.coerceAtLeast(POINT_CLIMBING_CATEGORY_NAMES[value])
      EMERGENCY_BS -> category = category.coerceAtLeast(POINT_EMERGENCY_CATEGORY_NAMES[value])
      HIGHWAY_BS -> category = category.coerceAtLeast(POINT_HIGHWAY_CATEGORY_NAMES[value])
      HISTORIC_BS -> category = category.coerceAtLeast(POINT_HISTORIC_CATEGORY_NAMES[value])
      INFORMATION_BS -> category = category.coerceAtLeast(POINT_INFORMATION_CATEGORY_NAMES[value])
      LEISURE_BS -> category = category.coerceAtLeast(POINT_LEISURE_CATEGORY_NAMES[value])
      MAN_MADE_BS -> {
        category = category.coerceAtLeast(POINT_MAN_MADE_CATEGORY_NAMES[value])
        tower = value == TOWER_BS
      }
      MOUNTAIN_PASS_BS ->
        category = category.coerceAtLeast(POINT_MOUNTAIN_PASS_CATEGORY_NAMES[value])
      NAME_BS -> named = true
      NATURAL_BS -> category = category.coerceAtLeast(POINT_NATURAL_CATEGORY_NAMES[value])
      PLACE_BS -> category = category.coerceAtLeast(POINT_PLACE_CATEGORY_NAMES[value])
      RAILWAY_BS -> category = category.coerceAtLeast(POINT_RAILWAY_CATEGORY_NAMES[value])
      SHOP_BS -> category = category.coerceAtLeast(POINT_SHOP_CATEGORY_NAMES[value])
      TOURISM_BS -> category = category.coerceAtLeast(POINT_TOURISM_CATEGORY_NAMES[value])
      TOWER_TYPE_BS -> observation = value == OBSERVATION_BS
      WATER_BS -> flowing = value in FLOWING_WATER_NAMES
      WATERWAY_BS -> category = category.coerceAtLeast(POINT_WATERWAY_CATEGORY_NAMES[value])
    }
  }
  if (tower && observation) {
    category = category.coerceAtLeast(PointCategory.SIGHT_OBSERVATION_TOWER)
  }
  // An unnamed area or place has nothing to search or label.
  if ((flowing && category == PointCategory.NATURAL_LAKE)
      || (!named
          && (category in AREA_RELATION_CATEGORIES || PointCategory.PLACE.isParentOf(category)))) {
    category = PointCategory.ANY
  }
  return category
}

/** Returns the element's non-blank tags in [LABEL_KEYS], by key. */
fun tagNames(kvs: List<Int>, stringTable: StringTable): Map<String, String> {
  // Most elements have no name, so we only allocate once one turns up.
  var names: HashMap<String, String>? = null
  for (i in 0 until kvs.size step 2) {
    val key = stringTable.getS(kvs[i])
    if (key in LABEL_KEYS) {
      val value = stringTable.getS(kvs[i + 1]).toStringUtf8()
      if (value.isNotBlank()) {
        names = names ?: HashMap()
        names[key.toStringUtf8()] = value
      }
    }
  }
  return names ?: mapOf()
}

// Only the element's own links count, because brand:wikidata names a chain and every one of its
// stores carries it.
fun isNotable(kvs: List<Int>, stringTable: StringTable): Boolean {
  for (i in 0 until kvs.size step 2) {
    val key = stringTable.getS(kvs[i])
    if (key == WIKIDATA_BS || key == WIKIPEDIA_BS || key.startsWith(WIKIPEDIA_PREFIX_BS)) {
      return true
    }
  }
  return false
}

fun tagSearchNames(kvs: List<Int>, stringTable: StringTable): List<Name> {
  val names = NameCollector()
  for (i in 0 until kvs.size step 2) {
    names.add(stringTable.getS(kvs[i]), stringTable.getS(kvs[i + 1]))
  }
  return names.toList()
}

private fun <V> Iterator<V>.takeWhile(predicate: (V) -> Boolean): List<V> {
  val matches = ArrayList<V>()
  while (this.hasNext()) {
    val next = this.next()
    if (predicate(next)) {
      matches.add(next)
    } else {
      break
    }
  }
  return matches
}
