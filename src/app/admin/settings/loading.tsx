import styles from '../../../components/AdminSettingsClient.module.css';

export default function SettingsLoading() {
  return (
    <div className={styles.settingsRoot} aria-busy="true" aria-label="Loading settings">
      <div className={styles.pageHeader}>
        <div className={`${styles.skeleton} ${styles.skeletonTitle}`} />
        <div className={`${styles.skeleton} ${styles.skeletonSub}`} />
      </div>

      <div className={`${styles.skeleton} ${styles.skeletonTabs}`} />

      <div className={styles.panelCard}>
        <div className={styles.panelHeader}>
          <div className="stack-xs">
            <div className={`${styles.skeleton} ${styles.skeletonTitle}`} />
            <div className={`${styles.skeleton} ${styles.skeletonSub}`} />
          </div>
        </div>
        <div className={styles.formGrid}>
          <div className={`${styles.skeleton} ${styles.skeletonField}`} />
          <div className={`${styles.skeleton} ${styles.skeletonField}`} />
          <div className={`${styles.skeleton} ${styles.skeletonField} ${styles.span2}`} />
          <div className={`${styles.skeleton} ${styles.skeletonField}`} />
          <div className={`${styles.skeleton} ${styles.skeletonField}`} />
        </div>
      </div>
    </div>
  );
}
