package org.trailcatalog.importers.pbf;

// Names is what we label the point with, by tag key, see LABEL_KEYS. SearchNames is every name tag
// the node carries, and empty unless the point is in a searchable category. Notable is whether the
// element links to Wikidata or Wikipedia, which search ranks first. Rank is how prominent the point
// is, lower first and roughly the zoom from which it's worth labeling, and null for points we don't
// rank.
data class Point(
    val id: Long,
    val type: Int,
    val names: Map<String, String>,
    val searchNames: List<Name>,
    val notable: Boolean,
    val rank: Int?,
    val latLng: LatLngE7,
) : Comparable<Point> {

  override fun compareTo(other: Point): Int {
    val delta = id - other.id;
    if (delta < 0L) {
      return -1;
    } else if (delta == 0L) {
      return 0;
    } else {
      return 1;
    }
  }
}
