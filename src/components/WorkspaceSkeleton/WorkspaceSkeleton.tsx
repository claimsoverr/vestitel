import { Card, Flex, Skeleton } from "@/components/ui";
import styles from "./WorkspaceSkeleton.module.css";

export function WorkspaceSkeleton() {
  return (
    <div
      className={styles.wrapper}
      aria-busy="true"
      aria-label="Зареждане на работното пространство"
    >
      <Card className={styles.editorCard}>
        <Flex align="center" gap={2}>
          <Skeleton variant="rect" width="11rem" height="2.25rem" />
        </Flex>

        <div className={styles.editorBody}>
          <Skeleton width="92%" />
          <Skeleton width="84%" />
          <Skeleton width="68%" />
        </div>

        <div className={styles.footer}>
          <Skeleton width="18rem" height="0.875rem" />
          <Skeleton width="7rem" height="0.875rem" />
        </div>
      </Card>

      <Flex wrap align="center" gap={3}>
        <Skeleton variant="rect" width="8.5rem" height="2.75rem" />
        <Skeleton variant="rect" width="6.5rem" height="2.75rem" />
        <Skeleton variant="rect" width="5.5rem" height="2.75rem" />
      </Flex>

      <Card as="div" className={styles.settingsCard}>
        <Flex wrap align="center" gap={5}>
          <Skeleton variant="rect" width="9rem" height="2.25rem" />
          <Skeleton variant="rect" width="8.5rem" height="2.25rem" />
        </Flex>
      </Card>
    </div>
  );
}
