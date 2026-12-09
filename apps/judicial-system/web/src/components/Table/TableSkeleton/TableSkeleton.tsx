import { Box, SkeletonLoader } from '@judicial/island-ui/core'
import { theme } from '@judicial/island-ui/theme'
import * as styles from '@judicial/judicial-system-web/src/components/Table/Table.css'
import { useViewport } from '@judicial/judicial-system-web/src/utils/hooks'

const TableSkeleton = () => {
  const { width } = useViewport()
  return width < theme.breakpoints.md ? (
    <>
      <Box marginTop={2}>
        <SkeletonLoader height={275} borderRadius="standard" />
      </Box>
      <Box marginTop={2}>
        <SkeletonLoader height={275} borderRadius="standard" />
      </Box>
      <Box marginTop={2}>
        <SkeletonLoader height={275} borderRadius="standard" />
      </Box>
      <Box marginTop={2}>
        <SkeletonLoader height={275} borderRadius="standard" />
      </Box>
      <Box marginTop={2}>
        <SkeletonLoader height={275} borderRadius="standard" />
      </Box>
    </>
  ) : (
    <table className={styles.table}>
      <thead className={styles.thead}>
        <tr>
          <th className={styles.th}>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </th>
          <th className={styles.th}>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </th>
          <th className={styles.th}>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </th>
          <th className={styles.th}>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </th>
          <th className={styles.th}>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </th>
          <th className={styles.th}>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </th>
        </tr>
      </thead>
      <tbody>
        <tr className={styles.tableRowContainer}>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
        </tr>
        <tr className={styles.tableRowContainer}>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
        </tr>
        <tr className={styles.tableRowContainer}>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
        </tr>
        <tr className={styles.tableRowContainer}>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
        </tr>
        <tr className={styles.tableRowContainer}>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
        </tr>
        <tr className={styles.tableRowContainer}>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
          <td>
            <SkeletonLoader width={104} height={32} borderRadius="standard" />
          </td>
        </tr>
      </tbody>
    </table>
  )
}

export default TableSkeleton
