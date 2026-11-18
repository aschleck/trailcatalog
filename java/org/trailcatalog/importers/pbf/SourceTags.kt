package org.trailcatalog.importers.pbf

import com.fasterxml.jackson.core.JsonFactory
import com.google.common.reflect.TypeToken
import crosby.binary.Osmformat
import crosby.binary.Osmformat.PrimitiveBlock
import crosby.binary.Osmformat.StringTable
import org.trailcatalog.importers.pipeline.PTransformer
import org.trailcatalog.importers.pipeline.collections.Emitter
import org.trailcatalog.models.PointCategory
import org.trailcatalog.models.RelationCategory
import org.trailcatalog.models.SourceType
import org.trailcatalog.models.WayCategory
import java.io.StringWriter

/** The tags of one element as a JSON object, and its version when the file carries one. */
data class SourceTags(val type: SourceType, val id: Long, val version: Int?, val tagsJson: String)

/** Returns the tags of a node. */
fun nodeSourceTags(id: Long, kvs: List<Int>, version: Int?, stringTable: StringTable): SourceTags {
  val json = tagsToJson(kvs.size / 2, { kvs[2 * it] }, { kvs[2 * it + 1] }, stringTable)
  return SourceTags(SourceType.NODE, id, version, json)
}

/**
 * Extracts the tags of the ways that become paths or points or shape climbing sites. See also
 * DumpPaths.
 */
class ExtractWayTags
  : PTransformer<PrimitiveBlock, SourceTags>(TypeToken.of(SourceTags::class.java)) {

  override fun act(input: PrimitiveBlock, emitter: Emitter<SourceTags>) {
    for (group in input.primitivegroupList) {
      for (way in group.waysList) {
        val kvs = wayKvs(way)
        if (wayCategory(way, input.stringtable) != WayCategory.ANY
            || wayPointCategory(kvs, wayRefs(way), input.stringtable) != PointCategory.ANY
            || climbingCategory(kvs, input.stringtable) != RelationCategory.ANY) {
          val json =
              tagsToJson(way.keysCount, way::getKeys, way::getVals, input.stringtable)
          val version = if (way.hasInfo()) way.info.version else null
          emitter.emit(SourceTags(SourceType.WAY, way.id, version, json))
        }
      }
    }
  }
}

/** Returns the tags of a relation. */
fun relationSourceTags(relation: Osmformat.Relation, stringTable: StringTable): SourceTags {
  val json = tagsToJson(relation.keysCount, relation::getKeys, relation::getVals, stringTable)
  val version = if (relation.hasInfo()) relation.info.version else null
  return SourceTags(SourceType.RELATION, relation.id, version, json)
}

private val JSON_FACTORY = JsonFactory()

private fun tagsToJson(
    count: Int, keyAt: (Int) -> Int, valueAt: (Int) -> Int, stringTable: StringTable): String {
  val json = StringWriter()
  JSON_FACTORY.createGenerator(json).use { generator ->
    generator.writeStartObject()
    for (i in 0 until count) {
      generator.writeStringField(
          stringTable.getS(keyAt(i)).toStringUtf8(), stringTable.getS(valueAt(i)).toStringUtf8())
    }
    generator.writeEndObject()
  }
  return json.toString()
}
