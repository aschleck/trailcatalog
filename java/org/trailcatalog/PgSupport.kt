package org.trailcatalog

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource

// The reshape schema that readers of the trailcatalog database query through, so that they see the
// tables as of the migration they were written against. The importer writes to public instead
// because COPY can't target a view.
const val TRAILCATALOG_SCHEMA = "migration_11_names"

fun createConnectionSource(
    maxSize: Int = -1, syncCommit: Boolean = true, schema: String? = null): HikariDataSource {
  return HikariDataSource(HikariConfig().apply {
    jdbcUrl = "jdbc:" + System.getenv("DATABASE_URL")!!
    if (schema != null) {
      this.schema = schema
    }
    val envUser = System.getenv("DATABASE_USERNAME_PASSWORD")!!
    val split = envUser.split(':', limit = 2)
    username = split[0]
    password = split[1]

    if (maxSize > 0) {
      maximumPoolSize = maxSize
    }

    if (!syncCommit) {
      connectionInitSql = "SET SESSION synchronous_commit TO OFF"
    }
  })
}
