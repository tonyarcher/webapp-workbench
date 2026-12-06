package timesupapi.clusters
import org.springframework.data.jpa.repository.JpaRepository

interface ClusterPrimerRepo : JpaRepository<ClusterPrimerEntity, String>
