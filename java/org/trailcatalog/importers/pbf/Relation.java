package org.trailcatalog.importers.pbf;

import java.util.List;
import java.util.Map;
import org.trailcatalog.proto.RelationSkeleton;

// Names is what we label the relation with, by tag key, see LABEL_KEYS. SearchNames is every name
// tag it carries, which search matches against.
public record Relation(
    long id,
    int type,
    Map<String, String> names,
    List<Name> searchNames,
    boolean notable,
    RelationSkeleton skeleton) {}
