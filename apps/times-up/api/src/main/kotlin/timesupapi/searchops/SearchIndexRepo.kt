package timesupapi.searchops

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Query
import timesupapi.articles.ArticleEntity

/** Live relation sizes for the Q8 panel. CRUD inherited only for count(). */
interface SearchIndexRepo : JpaRepository<ArticleEntity, String> {
    @Query(value = "select pg_total_relation_size('articles')", nativeQuery = true)
    fun articlesSizeBytes(): Long

    @Query(value = "select pg_total_relation_size('article_bodies')", nativeQuery = true)
    fun articleBodiesSizeBytes(): Long

    @Query(value = "select pg_total_relation_size('article_state')", nativeQuery = true)
    fun articleStateSizeBytes(): Long

    @Query(value = "select pg_relation_size('idx_articles_search_trgm')", nativeQuery = true)
    fun searchTrgmIndexBytes(): Long
}
