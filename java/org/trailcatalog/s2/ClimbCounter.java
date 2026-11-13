package org.trailcatalog.s2;

import jsinterop.annotations.JsType;

// Follows the running peak or valley and only turns around once the elevation has come back
// CLIMB_THRESHOLD_METERS from it, so a peak counts in full and a wobble counts not at all.
@JsType
public final class ClimbCounter {

  // A recording drifts 3 or 4 m in altitude over a flat day and Copernicus quotes up to 4 m of
  // relative error on steep slopes, so reversals smaller than this are noise. Real climbs lose
  // nothing because only the reversal is dropped, never the climb on either side of it.
  public static final double CLIMB_THRESHOLD_METERS = 5.0;

  private double upMeters = 0;
  private double downMeters = 0;
  // The running peak or valley, or the first elevation until the line has moved far enough to
  // have a direction
  private double extreme = Double.NaN;
  // 0 until the line has a direction, then 1 for rising or -1 for falling
  private int direction = 0;

  public double getUpMeters() {
    return upMeters;
  }

  public double getDownMeters() {
    return downMeters;
  }

  /** Returns the climb or descent this elevation counted, which is 0 or positive either way. */
  public double add(double meters) {
    if (Double.isNaN(extreme)) {
      extreme = meters;
      return 0;
    } else if (
        meters > extreme && (direction > 0 || meters - extreme >= CLIMB_THRESHOLD_METERS)) {
      double rise = meters - extreme;
      upMeters += rise;
      extreme = meters;
      direction = 1;
      return rise;
    } else if (
        meters < extreme && (direction < 0 || extreme - meters >= CLIMB_THRESHOLD_METERS)) {
      double fall = extreme - meters;
      downMeters += fall;
      extreme = meters;
      direction = -1;
      return fall;
    } else {
      return 0;
    }
  }
}
