package org.trailcatalog.importers.basemap;

import com.google.common.geometry.S2Polyline;
import java.util.List;
import java.util.Map;
import org.trailcatalog.importers.pbf.Name;

public record Trail(
    long relationId,
    int type,
    Map<String, String> names,
    List<Name> searchNames,
    long[] paths,
    S2Polyline polyline,
    float downMeters,
    float upMeters,
    // Along the ground, so it includes the elevation the trail climbs over.
    float lengthMeters,
    boolean validGeometry) {
}
