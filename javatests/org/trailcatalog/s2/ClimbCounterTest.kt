package org.trailcatalog.s2

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class ClimbCounterTest {

  @Test
  fun ignoresWobblesSmallerThanTheThreshold() {
    val climb = count(100.0, 101.0, 100.0, 101.0, 104.0, 100.0, 101.0)
    assertThat(climb.upMeters).isEqualTo(0.0)
    assertThat(climb.downMeters).isEqualTo(0.0)
  }

  @Test
  fun countsAPeakInFull() {
    val climb = count(0.0, 2.0, 4.0, 6.0, 8.0, 10.0, 8.0, 6.0, 4.0, 2.0, 0.0)
    assertThat(climb.upMeters).isEqualTo(10.0)
    assertThat(climb.downMeters).isEqualTo(10.0)
  }

  @Test
  fun reportsANoisyDescentAsTheDescentAlone() {
    // A meter of flicker on every other sample over a 20 m drop, like a recording rounded to meters
    val climb = count(*DoubleArray(201) { 100 - it / 10.0 + it % 2 })
    assertThat(climb.upMeters).isEqualTo(0.0)
    assertThat(climb.downMeters).isWithin(1e-4).of(20.0)
  }

  @Test
  fun returnsWhatEachElevationCounted() {
    val climb = ClimbCounter()
    val counted = listOf(0.0, 3.0, 6.0, 8.0, 5.0, 2.0).map { climb.add(it) }
    assertThat(counted).containsExactly(0.0, 0.0, 6.0, 2.0, 0.0, 6.0).inOrder()
  }

  private fun count(vararg meters: Double): ClimbCounter {
    val climb = ClimbCounter()
    for (z in meters) {
      climb.add(z)
    }
    return climb
  }
}
