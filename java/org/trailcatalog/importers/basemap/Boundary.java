package org.trailcatalog.importers.basemap;

import java.util.List;
import java.util.Map;
import org.trailcatalog.importers.pbf.Name;

public record Boundary(
    long id,
    int type,
    long cell,
    Map<String, String> names,
    List<Name> searchNames,
    byte[] s2Polygon,
    double areaMeters2) {}
