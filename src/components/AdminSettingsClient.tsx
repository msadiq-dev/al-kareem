'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ImagePlus,
  Landmark,
  Loader2,
  Lock,
  Monitor,
  Percent,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { MAX_BANNERS, buildCloudinaryBannerUrl, isSafeBannerButtonLink } from '../lib/bannerLogic';
import { uploadBannerToCloudinary } from '../lib/bannerUpload';
import { buildWhatsAppLink, calculateInstallment, formatRs } from '../lib/installment';
import {
  FOCAL_GRID_OPTIONS,
  SETTINGS_TABS,
  findInvertedMarkupPlanIndices,
  getNextSettingsTabIndex,
  getPaymentMethodBadgeLabel,
  hasUnsavedChanges,
  maskAccountNumber,
  normalizeBannerSnapshot,
  resolveSettingsTabFromHash,
  type FocalGridKey,
  type SettingsTabId,
} from '../lib/settingsUiHelpers';
import type {
  BannerFocalPoint,
  HomepageBanner,
  InstallmentPlanOption,
  PaymentAccountConfig,
  ShopSettings,
} from '../types/store';
import styles from './AdminSettingsClient.module.css';

interface AdminSettingsClientProps {
  initialSettings: ShopSettings;
  cloudinaryConfigured: boolean;
}

interface ToastState {
  id: number;
  type: 'ok' | 'err';
  text: string;
}

interface PlanRowItem extends InstallmentPlanOption {
  rowKey: string;
}

const TAB_ICONS: Record<SettingsTabId, React.ReactNode> = {
  shop: <Store size={16} aria-hidden="true" />,
  plans: <Percent size={16} aria-hidden="true" />,
  payments: <Landmark size={16} aria-hidden="true" />,
  banners: <ImageIcon size={16} aria-hidden="true" />,
};

const FOCAL_POS_CLASS: Record<FocalGridKey, string> = {
  'top-left': styles.posTopLeft,
  top: styles.posTop,
  'top-right': styles.posTopRight,
  left: styles.posLeft,
  center: styles.posCenter,
  right: styles.posRight,
  'bottom-left': styles.posBottomLeft,
  bottom: styles.posBottom,
  'bottom-right': styles.posBottomRight,
};

function storedFocalToGridKey(focal?: BannerFocalPoint): FocalGridKey {
  if (focal === 'top' || focal === 'bottom' || focal === 'left' || focal === 'right') {
    return focal;
  }
  return 'center';
}

function makePlanRows(plans: InstallmentPlanOption[]): PlanRowItem[] {
  return [...plans]
    .sort((a, b) => a.months - b.months)
    .map((p, idx) => ({ ...p, rowKey: `plan-${idx}-${p.months}` }));
}

function stripPlanRowKeys(rows: PlanRowItem[]): InstallmentPlanOption[] {
  return rows
    .map((p) => ({
      months: Math.max(1, Math.min(48, Math.round(Number(p.months) || 1))),
      markupPercent: Math.max(0, Math.min(200, Number(p.markupPercent) || 0)),
      isActive: Boolean(p.isActive),
      ...(p.note?.trim() ? { note: p.note.trim().slice(0, 120) } : {}),
    }))
    .sort((a, b) => a.months - b.months);
}

function splitPhones(phones: string[] | undefined): {
  primaryPhone: string;
  supportPhone: string;
  extraPhones: string[];
} {
  const clean = (phones || []).map((p) => p.trim()).filter(Boolean);
  return {
    primaryPhone: clean[0] || '',
    supportPhone: clean[1] || '',
    extraPhones: clean.slice(2),
  };
}

function joinPhones(primary: string, support: string, extra: string[]): string[] {
  return [primary, support, ...extra].map((p) => p.trim()).filter(Boolean).slice(0, 6);
}

export function AdminSettingsClient({
  initialSettings,
  cloudinaryConfigured,
}: AdminSettingsClientProps) {
  const [tab, setTab] = useState<SettingsTabId>('shop');
  const [pendingTabSwitch, setPendingTabSwitch] = useState<SettingsTabId | null>(null);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const tabRefs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>({});
  const toastTimerRef = useRef<number | null>(null);

  // Saved snapshots (used for dirty detection and "Reset to last saved")
  const initialPhoneSplit = splitPhones(initialSettings.phones);
  const [savedShop, setSavedShop] = useState({
    shopName: initialSettings.shopName || '',
    tagline: initialSettings.tagline || '',
    primaryPhone: initialPhoneSplit.primaryPhone,
    supportPhone: initialPhoneSplit.supportPhone,
    extraPhones: initialPhoneSplit.extraPhones,
    whatsapp: initialSettings.whatsapp || '',
    address: initialSettings.address || '',
    city: initialSettings.city || '',
    timings: initialSettings.timings || '',
    mapLink: initialSettings.mapLink || '',
  });
  const [shopForm, setShopForm] = useState(savedShop);

  const [savedPlansState, setSavedPlansState] = useState({
    minAdvancePercent: initialSettings.minAdvancePercent ?? 20,
    graceDays: initialSettings.graceDays ?? 5,
    lateFeeType: (initialSettings.lateFee?.type || 'fixed') as 'none' | 'fixed' | 'perDay',
    lateFeeAmount: initialSettings.lateFee?.amount ?? 500,
    earlySettlementRebatePercent: initialSettings.earlySettlementRebatePercent ?? 25,
    plans: stripPlanRowKeys(makePlanRows(initialSettings.plans || [])),
  });
  const [minAdvancePercent, setMinAdvancePercent] = useState(savedPlansState.minAdvancePercent);
  const [graceDays, setGraceDays] = useState(savedPlansState.graceDays);
  const [lateFeeType, setLateFeeType] = useState<'none' | 'fixed' | 'perDay'>(savedPlansState.lateFeeType);
  const [lateFeeAmount, setLateFeeAmount] = useState(savedPlansState.lateFeeAmount);
  const [earlySettlementRebatePercent, setEarlySettlementRebatePercent] = useState(
    savedPlansState.earlySettlementRebatePercent
  );
  const [plans, setPlans] = useState<PlanRowItem[]>(() => makePlanRows(initialSettings.plans || []));

  // Payment accounts (private)
  const [savedAccounts, setSavedAccounts] = useState<PaymentAccountConfig[]>(
    initialSettings.paymentAccounts || []
  );
  const [paymentAccounts, setPaymentAccounts] = useState<PaymentAccountConfig[]>(
    initialSettings.paymentAccounts || []
  );
  const [revealedAccountIds, setRevealedAccountIds] = useState<Set<string>>(() => new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<string | null>(null);

  // Banners
  const [savedBanners, setSavedBanners] = useState<HomepageBanner[]>(initialSettings.banners || []);
  const [banners, setBanners] = useState<HomepageBanner[]>(initialSettings.banners || []);
  const [savedBannerIds, setSavedBannerIds] = useState<Set<string>>(
    () => new Set((initialSettings.banners || []).map((b) => b.id))
  );
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'phone'>('desktop');
  const [focalPreviewDesktop, setFocalPreviewDesktop] = useState<Record<string, FocalGridKey>>({});
  const [focalPreviewMobile, setFocalPreviewMobile] = useState<Record<string, FocalGridKey>>({});
  const [confirmDeleteBanner, setConfirmDeleteBanner] = useState<HomepageBanner | null>(null);
  const [deletingBannerId, setDeletingBannerId] = useState<string | null>(null);
  const [uploadingBannerIdx, setUploadingBannerIdx] = useState<number | null>(null);
  const [uploadStatus, setUploadStatus] = useState('');

  function showToast(type: 'ok' | 'err', text: string) {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, type, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4000);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Sync tab from URL hash on mount and back/forward navigation
  useEffect(() => {
    function syncFromHash() {
      const next = resolveSettingsTabFromHash(window.location.hash);
      setTab(next);
    }
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  // Center active tab button in scrollable bar on mobile
  useEffect(() => {
    const el = tabRefs.current[tab];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [tab]);

  // Unsaved-changes detection per tab
  const currentPlansSnapshot = useMemo(
    () => ({
      minAdvancePercent: Number(minAdvancePercent),
      graceDays: Math.round(Number(graceDays)),
      lateFeeType,
      lateFeeAmount: Math.max(0, Number(lateFeeAmount)),
      earlySettlementRebatePercent: Number(earlySettlementRebatePercent),
      plans: stripPlanRowKeys(plans),
    }),
    [minAdvancePercent, graceDays, lateFeeType, lateFeeAmount, earlySettlementRebatePercent, plans]
  );

  const isDirtyShop = useMemo(() => hasUnsavedChanges(shopForm, savedShop), [shopForm, savedShop]);
  const isDirtyPlans = useMemo(
    () => hasUnsavedChanges(currentPlansSnapshot, savedPlansState),
    [currentPlansSnapshot, savedPlansState]
  );
  const isDirtyPayments = useMemo(
    () => hasUnsavedChanges(paymentAccounts, savedAccounts),
    [paymentAccounts, savedAccounts]
  );
  const isDirtyBanners = useMemo(
    () => hasUnsavedChanges(normalizeBannerSnapshot(banners), normalizeBannerSnapshot(savedBanners)),
    [banners, savedBanners]
  );

  const isActiveTabDirty =
    tab === 'shop'
      ? isDirtyShop
      : tab === 'plans'
      ? isDirtyPlans
      : tab === 'payments'
      ? isDirtyPayments
      : isDirtyBanners;

  const anyDirty = isDirtyShop || isDirtyPlans || isDirtyPayments || isDirtyBanners;

  // Warn before browser refresh/leave with unsaved changes
  useEffect(() => {
    if (!anyDirty) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [anyDirty]);

  function commitTabChange(nextTab: SettingsTabId) {
    setTab(nextTab);
    setPendingTabSwitch(null);
    setFieldErrors({});
    if (typeof window !== 'undefined') {
      const targetHash = `#${nextTab}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }

  function requestTabChange(nextTab: SettingsTabId) {
    if (nextTab === tab) return;
    if (isActiveTabDirty) {
      setPendingTabSwitch(nextTab);
      return;
    }
    commitTabChange(nextTab);
  }

  function handleTabKeyDown(e: React.KeyboardEvent, idx: number) {
    const nextIdx = getNextSettingsTabIndex(idx, e.key, SETTINGS_TABS.length);
    if (nextIdx === null) return;
    e.preventDefault();
    const targetTab = SETTINGS_TABS[nextIdx].id;
    requestTabChange(targetTab);
    if (!isActiveTabDirty) {
      tabRefs.current[targetTab]?.focus();
    }
  }

  function markSavedNow() {
    const now = new Date();
    setLastSavedAt(
      now.toLocaleTimeString('en-PK', {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
  }

  async function savePatch(
    payload: Record<string, unknown>,
    successText: string,
    onSuccess?: () => void
  ) {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({ success: false, message: 'Could not save settings.' }));
      if (!res.ok || !json.success) {
        showToast('err', json.message || 'Could not save settings.');
        return;
      }
      markSavedNow();
      onSuccess?.();
      showToast('ok', successText);
    } catch {
      showToast('err', 'Network error while saving settings.');
    } finally {
      setSaving(false);
    }
  }

  function handleSaveShop() {
    const errors: Record<string, string> = {};
    if (shopForm.shopName.trim().length < 2) {
      errors.shopName = 'Shop name must be at least 2 characters.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      showToast('err', 'Please fix the highlighted fields.');
      return;
    }
    setFieldErrors({});
    const phones = joinPhones(shopForm.primaryPhone, shopForm.supportPhone, shopForm.extraPhones);
    const snapshot = { ...shopForm };
    void savePatch(
      {
        shopName: shopForm.shopName.trim(),
        tagline: shopForm.tagline.trim(),
        phones,
        whatsapp: shopForm.whatsapp.trim(),
        address: shopForm.address.trim(),
        city: shopForm.city.trim(),
        timings: shopForm.timings.trim(),
        mapLink: shopForm.mapLink.trim(),
      },
      'Shop details saved.',
      () => setSavedShop(snapshot)
    );
  }

  function handleSavePlans() {
    const cleanPlans = stripPlanRowKeys(plans);
    const snapshot = {
      minAdvancePercent: Number(minAdvancePercent),
      graceDays: Math.round(Number(graceDays)),
      lateFeeType,
      lateFeeAmount: Math.max(0, Number(lateFeeAmount)),
      earlySettlementRebatePercent: Number(earlySettlementRebatePercent),
      plans: cleanPlans,
    };
    void savePatch(
      {
        minAdvancePercent: snapshot.minAdvancePercent,
        graceDays: snapshot.graceDays,
        lateFee: { type: snapshot.lateFeeType, amount: snapshot.lateFeeAmount },
        earlySettlementRebatePercent: snapshot.earlySettlementRebatePercent,
        plans: cleanPlans,
      },
      'Installment rules and default plans saved.',
      () => {
        setSavedPlansState(snapshot);
        setPlans(makePlanRows(cleanPlans));
      }
    );
  }

  function handleSavePayments() {
    const snapshot = paymentAccounts.map((acc) => ({ ...acc }));
    void savePatch(
      { paymentAccounts: snapshot },
      'Payment accounts saved (never returned by public endpoints).',
      () => setSavedAccounts(snapshot)
    );
  }

  async function handleSaveBanners() {
    const ordered = banners.slice(0, MAX_BANNERS);
    const errors: Record<string, string> = {};

    for (let i = 0; i < ordered.length; i += 1) {
      const b = ordered[i];
      if (!b.publicId?.trim()) {
        errors[`banner-img-${b.id}`] = 'Please upload an image first.';
      }
      if (!b.altText || b.altText.trim().length < 2) {
        errors[`banner-alt-${b.id}`] = 'Alt text is required (at least 2 characters).';
      }
      if (b.buttonLink && !isSafeBannerButtonLink(b.buttonLink)) {
        errors[`banner-link-${b.id}`] = 'Must start with / or https://.';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      showToast('err', 'Please fix the highlighted banner fields before saving.');
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const payload = {
        banners: ordered.map((b, idx) => ({
          id: b.id,
          publicId: b.publicId!.trim(),
          headline: (b.headline || '').trim(),
          subtitle: (b.subtitle || '').trim(),
          buttonText: (b.buttonText || '').trim(),
          buttonLink: (b.buttonLink || '').trim(),
          altText: b.altText.trim(),
          order: idx + 1,
          isActive: Boolean(b.isActive),
          focalPointDesktop: b.focalPointDesktop || 'center',
          focalPointMobile: b.focalPointMobile || 'center',
        })),
      };
      const res = await fetch('/api/admin/banners', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({ success: false, message: 'Could not save banners.' }));
      if (!res.ok || !json.success) {
        showToast('err', json.message || json.error || 'Could not save banners.');
        return;
      }
      const nextList: HomepageBanner[] = Array.isArray(json.data?.banners) ? json.data.banners : [];
      setBanners(nextList);
      setSavedBanners(nextList);
      setSavedBannerIds(new Set(nextList.map((b) => b.id)));
      setConfirmDeleteBanner(null);
      markSavedNow();
      showToast('ok', 'Homepage banners saved.');
    } catch {
      showToast('err', 'Network error while saving banners.');
    } finally {
      setSaving(false);
    }
  }

  function handleResetActiveTab() {
    setFieldErrors({});
    if (tab === 'shop') {
      setShopForm({ ...savedShop });
    } else if (tab === 'plans') {
      setMinAdvancePercent(savedPlansState.minAdvancePercent);
      setGraceDays(savedPlansState.graceDays);
      setLateFeeType(savedPlansState.lateFeeType);
      setLateFeeAmount(savedPlansState.lateFeeAmount);
      setEarlySettlementRebatePercent(savedPlansState.earlySettlementRebatePercent);
      setPlans(makePlanRows(savedPlansState.plans));
    } else if (tab === 'payments') {
      setPaymentAccounts(savedAccounts.map((a) => ({ ...a })));
    } else {
      setBanners(savedBanners.map((b) => ({ ...b })));
      setFocalPreviewDesktop({});
      setFocalPreviewMobile({});
    }
    showToast('ok', 'Reverted to last saved values.');
  }

  function handleSaveActiveTab() {
    if (tab === 'shop') handleSaveShop();
    else if (tab === 'plans') handleSavePlans();
    else if (tab === 'payments') handleSavePayments();
    else void handleSaveBanners();
  }

  async function handleConfirmDeleteBanner(banner: HomepageBanner) {
    setDeletingBannerId(banner.id);
    try {
      if (savedBannerIds.has(banner.id)) {
        const res = await fetch(`/api/admin/banners?id=${encodeURIComponent(banner.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'AL-Sadie-Web' },
        });
        const json = await res.json().catch(() => ({ success: false, message: 'Could not delete banner.' }));
        if (!res.ok || !json.success) {
          showToast('err', json.message || json.error || 'Could not delete banner.');
          return;
        }
        const nextList: HomepageBanner[] = Array.isArray(json.data?.banners) ? json.data.banners : [];
        setBanners(nextList);
        setSavedBanners(nextList);
        setSavedBannerIds(new Set(nextList.map((b) => b.id)));
        markSavedNow();
        showToast('ok', 'Banner deleted and old image removed.');
      } else {
        setBanners((prev) =>
          prev.filter((row) => row.id !== banner.id).map((row, i) => ({ ...row, order: i + 1 }))
        );
        showToast('ok', 'Draft banner removed.');
      }
      setConfirmDeleteBanner(null);
    } catch {
      showToast('err', 'Network error while deleting banner.');
    } finally {
      setDeletingBannerId(null);
    }
  }

  async function handleBannerUpload(idx: number, file: File | null) {
    if (!file) return;
    setUploadingBannerIdx(idx);
    setUploadStatus('');
    try {
      const uploaded = await uploadBannerToCloudinary(file, null, setUploadStatus);
      setBanners((prev) =>
        prev.map((b, i) =>
          i === idx ? { ...b, imageUrl: uploaded.url, publicId: uploaded.publicId } : b
        )
      );
      showToast(
        'ok',
        `Banner uploaded (${uploaded.compressedKb} KB). Press Save Banners to publish.`
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Banner upload failed.');
    } finally {
      setUploadingBannerIdx(null);
      setUploadStatus('');
    }
  }

  function moveBanner(idx: number, dir: -1 | 1) {
    setBanners((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next.map((b, i) => ({ ...b, order: i + 1 }));
    });
  }

  function moveAccount(idx: number, dir: -1 | 1) {
    setPaymentAccounts((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  async function copyText(text: string, key: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast('ok', 'Copied to clipboard.');
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      showToast('err', 'Could not copy. Please select and copy manually.');
    }
  }

  function toggleRevealAccount(id: string) {
    setRevealedAccountIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Plans calculations via shared installment library (no duplicated formulas)
  const invertedMarkupIndices = useMemo(() => findInvertedMarkupPlanIndices(plans), [plans]);
  const liveExamplePlan = useMemo(() => {
    const active = plans.filter((p) => p.isActive).sort((a, b) => a.months - b.months);
    return active.find((p) => p.months === 12) || active[0] || null;
  }, [plans]);

  const liveExampleTerms = useMemo(() => {
    if (!liveExamplePlan) return null;
    try {
      return calculateInstallment(
        100000,
        20000,
        liveExamplePlan.months,
        liveExamplePlan.markupPercent,
        Number(minAdvancePercent) || 20
      );
    } catch {
      return null;
    }
  }, [liveExamplePlan, minAdvancePercent]);

  const firstActiveBanner = useMemo(
    () =>
      [...banners]
        .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
        .find((b) => b.isActive && Boolean(b.imageUrl?.trim())) || null,
    [banners]
  );

  const previewBannerFocalKey: FocalGridKey = firstActiveBanner
    ? previewDevice === 'desktop'
      ? focalPreviewDesktop[firstActiveBanner.id] || storedFocalToGridKey(firstActiveBanner.focalPointDesktop)
      : focalPreviewMobile[firstActiveBanner.id] || storedFocalToGridKey(firstActiveBanner.focalPointMobile)
    : 'center';

  const whatsappTestHref = shopForm.whatsapp.trim()
    ? buildWhatsAppLink(
        shopForm.whatsapp.trim(),
        `Assalam-o-Alaikum ${shopForm.shopName || 'AL-Kareem'}, I am testing the store WhatsApp link.`
      )
    : '';

  const lateFeeSummaryText =
    lateFeeType === 'none'
      ? 'None'
      : lateFeeType === 'perDay'
      ? `${formatRs(lateFeeAmount)} / day`
      : `${formatRs(lateFeeAmount)} fixed`;

  const displayPlansWithIndex = useMemo(
    () =>
      plans
        .map((p, idx) => ({ plan: p, idx }))
        .sort((a, b) => a.plan.months - b.plan.months),
    [plans]
  );

  return (
    <div className={styles.settingsRoot}>
      {/* Top-right Toast Notification */}
      {toast && (
        <div className={styles.toastRegion} aria-live="polite" aria-atomic="true">
          <div
            className={`${styles.toast} ${toast.type === 'err' ? styles.toastErr : styles.toastOk}`}
            role={toast.type === 'err' ? 'alert' : 'status'}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              className={styles.toastClose}
              onClick={() => setToast(null)}
              aria-label="Close notification"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className={styles.pageHeader}>
        <div className="row-between">
          <div>
            <h1 className="page-title">Settings</h1>
            <p className="text-sm text-muted">
              Manage shop profile, default installment plans, private payment accounts, and homepage banners.
            </p>
          </div>
          {lastSavedAt && (
            <div className={styles.headerMeta}>
              <span className={styles.lastSavedChip}>
                <Clock size={13} aria-hidden="true" />
                <span>Last saved {lastSavedAt}</span>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Accessible Pill Tab Bar */}
      <div className={styles.tabBarOuter}>
        <div className={styles.tabList} role="tablist" aria-label="Settings sections">
          {SETTINGS_TABS.map((t, idx) => {
            const isActive = tab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`settings-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={isActive ? 0 : -1}
                className={`tab-btn ${isActive ? 'active' : ''} ${styles.tabBtn} ${isActive ? styles.tabBtnActive : ''}`}
                onClick={() => requestTabChange(t.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                {TAB_ICONS[t.id]}
                <span>{t.label}</span>
                {t.id === 'banners' && (
                  <span className="tab-btn-badge">
                    {banners.length}/{MAX_BANNERS}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: SHOP INFO */}
      {tab === 'shop' && (
        <section
          id="settings-panel-shop"
          role="tabpanel"
          aria-labelledby="settings-tab-shop"
          className={styles.panelCard}
        >
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Shop Info</h2>
              <p className={styles.panelSubtitle}>
                Details shown in your storefront header, footer, WhatsApp button, and receipts.
              </p>
            </div>
          </div>

          <div className={`${styles.section} ${styles.sectionFirst}`}>
            <h3 className={styles.sectionTitle}>Shop Identity</h3>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>
                  Shop Name<span className={styles.reqMark}>*</span>
                </span>
                <input
                  className={`${styles.fieldInput} ${fieldErrors.shopName ? styles.fieldInputError : ''}`}
                  value={shopForm.shopName}
                  onChange={(e) => setShopForm((prev) => ({ ...prev, shopName: e.target.value }))}
                  required
                />
                {fieldErrors.shopName && <span className={styles.fieldError}>{fieldErrors.shopName}</span>}
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>City</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.city}
                  onChange={(e) => setShopForm((prev) => ({ ...prev, city: e.target.value }))}
                />
              </label>
              <label className={`${styles.field} ${styles.span2}`}>
                <span className={styles.fieldLabel}>Tagline</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.tagline}
                  onChange={(e) => setShopForm((prev) => ({ ...prev, tagline: e.target.value }))}
                />
                <span className={styles.fieldHintRow}>Shown under your shop name on the hero card and footer.</span>
              </label>
            </div>
          </div>

          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Contact Numbers</h3>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Primary Phone</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.primaryPhone}
                  placeholder="03425718105"
                  onChange={(e) => setShopForm((prev) => ({ ...prev, primaryPhone: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Support Phone (optional)</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.supportPhone}
                  placeholder="Secondary helpline number"
                  onChange={(e) => setShopForm((prev) => ({ ...prev, supportPhone: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>WhatsApp Number</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.whatsapp}
                  placeholder="923425718105"
                  onChange={(e) => setShopForm((prev) => ({ ...prev, whatsapp: e.target.value }))}
                />
                <span className={styles.fieldHintRow}>Format: 923XXXXXXXXX (country code without +).</span>
              </label>
              <div className={styles.field}>
                <span className={styles.fieldLabel}>Quick Check</span>
                {whatsappTestHref ? (
                  <a
                    href={whatsappTestHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-outline btn-sm"
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Test WhatsApp link</span>
                  </a>
                ) : (
                  <span className={styles.fieldHintRow}>Enter a WhatsApp number to test the link.</span>
                )}
              </div>
            </div>
          </div>

          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Address &amp; Opening Hours</h3>
            <div className={styles.formGrid}>
              <label className={`${styles.field} ${styles.span2}`}>
                <span className={styles.fieldLabel}>Showroom Address</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.address}
                  onChange={(e) => setShopForm((prev) => ({ ...prev, address: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Google Maps Link</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.mapLink}
                  placeholder="https://maps.google.com/..."
                  onChange={(e) => setShopForm((prev) => ({ ...prev, mapLink: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Opening Hours</span>
                <input
                  className={styles.fieldInput}
                  value={shopForm.timings}
                  placeholder="Mon–Sat: 10:00 AM – 9:30 PM | Sun: Closed"
                  onChange={(e) => setShopForm((prev) => ({ ...prev, timings: e.target.value }))}
                />
              </label>
            </div>
          </div>

          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Footer &amp; Contact Preview</h3>
            <div className={styles.contactPreviewCard}>
              <span className={styles.previewBrand}>{shopForm.shopName || 'Shop Name'}</span>
              {shopForm.tagline && <span className="text-xs">{shopForm.tagline}</span>}
              <div className={styles.previewMeta}>
                <span>{shopForm.address || 'Showroom address'}{shopForm.city ? `, ${shopForm.city}` : ''}</span>
                {shopForm.primaryPhone && <span>Call: {shopForm.primaryPhone}</span>}
                {shopForm.whatsapp && <span>WhatsApp: {shopForm.whatsapp}</span>}
                {shopForm.timings && <span>{shopForm.timings}</span>}
              </div>
            </div>
          </div>

          <div className="row-wrap">
            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSaveShop}>
              {saving ? <Loader2 size={14} className={styles.spinner} /> : <Save size={14} />}
              <span>{saving ? 'Saving...' : 'Save Shop Info'}</span>
            </button>
          </div>
        </section>
      )}

      {/* TAB 2: INSTALLMENT DEFAULTS & PLANS */}
      {tab === 'plans' && (
        <section
          id="settings-panel-plans"
          role="tabpanel"
          aria-labelledby="settings-tab-plans"
          className={styles.panelCard}
        >
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Installment Defaults &amp; Plans</h2>
              <p className={styles.panelSubtitle}>
                Global rules used when products do not define custom installment plans.
              </p>
            </div>
          </div>

          {/* Summary Chips */}
          <div className={styles.summaryGrid}>
            <div className={styles.summaryChip}>
              <span className={styles.summaryLabel}>Min Advance</span>
              <span className={styles.summaryValue}>{minAdvancePercent}%</span>
            </div>
            <div className={styles.summaryChip}>
              <span className={styles.summaryLabel}>Grace Days</span>
              <span className={styles.summaryValue}>{graceDays} days</span>
            </div>
            <div className={styles.summaryChip}>
              <span className={styles.summaryLabel}>Late Fee</span>
              <span className={styles.summaryValue}>{lateFeeSummaryText}</span>
            </div>
            <div className={styles.summaryChip}>
              <span className={styles.summaryLabel}>Early Rebate</span>
              <span className={styles.summaryValue}>{earlySettlementRebatePercent}%</span>
            </div>
          </div>

          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Default Rules</h3>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Minimum Advance (%)</span>
                <input
                  type="number"
                  className={styles.fieldInput}
                  min={5}
                  max={80}
                  value={minAdvancePercent}
                  onChange={(e) => setMinAdvancePercent(Number(e.target.value))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Grace Days</span>
                <input
                  type="number"
                  className={styles.fieldInput}
                  min={0}
                  max={30}
                  value={graceDays}
                  onChange={(e) => setGraceDays(Number(e.target.value))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Late Fee Type</span>
                <select
                  className={styles.fieldInput}
                  value={lateFeeType}
                  onChange={(e) => setLateFeeType(e.target.value as 'none' | 'fixed' | 'perDay')}
                >
                  <option value="none">None</option>
                  <option value="fixed">Fixed PKR</option>
                  <option value="perDay">Per Day PKR</option>
                </select>
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Late Fee Amount (PKR)</span>
                <input
                  type="number"
                  className={styles.fieldInput}
                  min={0}
                  value={lateFeeAmount}
                  onChange={(e) => setLateFeeAmount(Number(e.target.value))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>Early Settlement Rebate (%)</span>
                <input
                  type="number"
                  className={styles.fieldInput}
                  min={0}
                  max={100}
                  value={earlySettlementRebatePercent}
                  onChange={(e) => setEarlySettlementRebatePercent(Number(e.target.value))}
                />
              </label>
            </div>
          </div>

          <div className={styles.section}>
            <div className="row-between">
              <div>
                <h3 className={styles.sectionTitle}>Default Duration Plans</h3>
                <p className={styles.sectionHelper}>Sorted automatically by duration (months).</p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  setPlans((prev) => [
                    ...prev,
                    {
                      rowKey: `plan-new-${Date.now()}`,
                      months: 6,
                      markupPercent: 18,
                      isActive: true,
                      note: '',
                    },
                  ])
                }
              >
                <Plus size={14} />
                <span>Add plan</span>
              </button>
            </div>

            {liveExampleTerms && (
              <div className={styles.liveExampleBox} role="status">
                <strong>Live Example:</strong>
                <span>
                  Cash {formatRs(100000)}, advance {formatRs(liveExampleTerms.advance)},{' '}
                  {liveExampleTerms.months} months → monthly kist{' '}
                  <strong>{formatRs(liveExampleTerms.kist)}</strong>
                </span>
              </div>
            )}

            {plans.length === 0 ? (
              <div className={styles.emptyState}>
                <p className={styles.emptyTitle}>No default plans yet</p>
                <p className="text-sm">Add a duration plan to let customers calculate monthly kist.</p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    setPlans([
                      { rowKey: `plan-new-${Date.now()}`, months: 6, markupPercent: 18, isActive: true, note: '' },
                    ])
                  }
                >
                  <Plus size={14} />
                  <span>Add plan</span>
                </button>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className={styles.plansDesktopWrap}>
                  <table className={styles.plansTable}>
                    <thead>
                      <tr>
                        <th>Months</th>
                        <th>Markup (%)</th>
                        <th>Note</th>
                        <th>Status</th>
                        <th>Active</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {displayPlansWithIndex.map(({ plan: p, idx }) => (
                        <tr key={p.rowKey}>
                          <td>
                            <input
                              type="number"
                              aria-label="Plan months"
                              className={`${styles.fieldInput} ${styles.planNumInput}`}
                              min={1}
                              max={48}
                              value={p.months}
                              onChange={(e) =>
                                setPlans((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, months: Number(e.target.value) } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              aria-label="Plan markup percent"
                              className={`${styles.fieldInput} ${styles.planNumInput}`}
                              min={0}
                              max={200}
                              step={0.5}
                              value={p.markupPercent}
                              onChange={(e) =>
                                setPlans((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, markupPercent: Number(e.target.value) } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              aria-label="Plan note"
                              className={styles.fieldInput}
                              value={p.note || ''}
                              onChange={(e) =>
                                setPlans((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, note: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="Optional note"
                            />
                          </td>
                          <td>
                            {invertedMarkupIndices.has(idx) ? (
                              <span className={styles.warnChip}>
                                <AlertTriangle size={12} aria-hidden="true" />
                                <span>Lower than shorter plan</span>
                              </span>
                            ) : (
                              <span
                                className={`${styles.statusChip} ${p.isActive ? styles.statusActive : styles.statusHidden}`}
                              >
                                {p.isActive ? 'Active' : 'Hidden'}
                              </span>
                            )}
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Toggle ${p.months} months plan active`}
                              className={styles.switchInput}
                              checked={p.isActive}
                              onChange={(e) =>
                                setPlans((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, isActive: e.target.checked } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline-danger btn-sm"
                              onClick={() => setPlans((prev) => prev.filter((_, i) => i !== idx))}
                              aria-label={`Delete ${p.months} months plan`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards (< 768px) */}
                <div className={styles.plansMobileList}>
                  {displayPlansWithIndex.map(({ plan: p, idx }) => (
                    <div key={p.rowKey} className={styles.planMobileCard}>
                      <div className="row-between">
                        <strong className="text-sm">{p.months} Months Plan</strong>
                        <div className={styles.rowActions}>
                          <label className={styles.switchLabel}>
                            <input
                              type="checkbox"
                              className={styles.switchInput}
                              checked={p.isActive}
                              onChange={(e) =>
                                setPlans((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, isActive: e.target.checked } : row
                                  )
                                )
                              }
                            />
                            <span>Active</span>
                          </label>
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => setPlans((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label={`Delete ${p.months} months plan`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                      {invertedMarkupIndices.has(idx) && (
                        <span className={styles.warnChip}>
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>Lower markup than shorter plan</span>
                        </span>
                      )}
                      <div className={styles.formGrid}>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Months</span>
                          <input
                            type="number"
                            className={styles.fieldInput}
                            min={1}
                            max={48}
                            value={p.months}
                            onChange={(e) =>
                              setPlans((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, months: Number(e.target.value) } : row
                                )
                              )
                            }
                          />
                        </label>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Markup (%)</span>
                          <input
                            type="number"
                            className={styles.fieldInput}
                            min={0}
                            max={200}
                            step={0.5}
                            value={p.markupPercent}
                            onChange={(e) =>
                              setPlans((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, markupPercent: Number(e.target.value) } : row
                                )
                              )
                            }
                          />
                        </label>
                        <label className={styles.field}>
                          <span className={styles.fieldLabel}>Note</span>
                          <input
                            type="text"
                            className={styles.fieldInput}
                            value={p.note || ''}
                            placeholder="Optional note"
                            onChange={(e) =>
                              setPlans((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, note: e.target.value } : row
                                )
                              )
                            }
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="row-wrap">
            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSavePlans}>
              {saving ? <Loader2 size={14} className={styles.spinner} /> : <Save size={14} />}
              <span>{saving ? 'Saving...' : 'Save Installment Rules'}</span>
            </button>
          </div>
        </section>
      )}

      {/* TAB 3: PAYMENT ACCOUNTS (PRIVATE) */}
      {tab === 'payments' && (
        <section
          id="settings-panel-payments"
          role="tabpanel"
          aria-labelledby="settings-tab-payments"
          className={styles.panelCard}
        >
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Payment Accounts</h2>
              <p className={styles.panelSubtitle}>
                Private receiving wallets and bank accounts for customer kist payments.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() =>
                setPaymentAccounts((prev) => [
                  ...prev,
                  {
                    id: `payacc-${Date.now()}`,
                    method: 'JazzCash',
                    accountTitle: '',
                    accountNumber: '',
                    iban: '',
                    instructions: '',
                    isActive: true,
                  },
                ])
              }
            >
              <Plus size={14} />
              <span>Add account</span>
            </button>
          </div>

          <div className={styles.lockNote}>
            <Lock size={16} aria-hidden="true" />
            <span>
              These details are shown only to signed-in customers who need to pay, never on public pages.
            </span>
          </div>

          {paymentAccounts.length === 0 ? (
            <div className={styles.emptyState}>
              <p className={styles.emptyTitle}>No payment accounts added</p>
              <p className="text-sm">Add a JazzCash, Easypaisa, or Bank account for receiving kist payments.</p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  setPaymentAccounts([
                    {
                      id: `payacc-${Date.now()}`,
                      method: 'JazzCash',
                      accountTitle: '',
                      accountNumber: '',
                      iban: '',
                      instructions: '',
                      isActive: true,
                    },
                  ])
                }
              >
                <Plus size={14} />
                <span>Add account</span>
              </button>
            </div>
          ) : (
            <div className="stack-sm">
              {paymentAccounts.map((acc, idx) => {
                const isRevealed = revealedAccountIds.has(acc.id);
                const badgeClass =
                  acc.method === 'JazzCash'
                    ? styles.methodJazzCash
                    : acc.method === 'Easypaisa'
                    ? styles.methodEasypaisa
                    : styles.methodBank;

                return (
                  <div key={acc.id} className={styles.accountCard}>
                    <div className={styles.accountHead}>
                      <div className="row-wrap">
                        <span className={`${styles.methodBadge} ${badgeClass}`}>
                          {getPaymentMethodBadgeLabel(acc.method)}
                        </span>
                        <span
                          className={`${styles.statusChip} ${acc.isActive ? styles.statusActive : styles.statusHidden}`}
                        >
                          {acc.isActive ? 'Active' : 'Hidden'}
                        </span>
                      </div>

                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={idx === 0}
                          onClick={() => moveAccount(idx, -1)}
                          aria-label={`Move account ${idx + 1} up`}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={idx === paymentAccounts.length - 1}
                          onClick={() => moveAccount(idx, 1)}
                          aria-label={`Move account ${idx + 1} down`}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <label className={styles.switchLabel}>
                          <input
                            type="checkbox"
                            className={styles.switchInput}
                            checked={acc.isActive}
                            onChange={(e) =>
                              setPaymentAccounts((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, isActive: e.target.checked } : row
                                )
                              )
                            }
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          onClick={() => setConfirmDeleteAccountId(acc.id)}
                          aria-label={`Delete ${acc.method} account`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {/* Masked preview strip */}
                    <div className={styles.maskedRow}>
                      <span className={styles.maskedText}>
                        {acc.accountTitle || 'Untitled'} ·{' '}
                        {isRevealed ? acc.accountNumber || 'Not set' : maskAccountNumber(acc.accountNumber)}
                        {acc.iban ? ` · IBAN ${isRevealed ? acc.iban : maskAccountNumber(acc.iban)}` : ''}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => toggleRevealAccount(acc.id)}
                      >
                        {isRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                        <span>{isRevealed ? 'Hide' : 'Show'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => void copyText(acc.iban || acc.accountNumber, acc.id)}
                        disabled={!acc.accountNumber && !acc.iban}
                      >
                        {copiedKey === acc.id ? <Check size={14} /> : <Copy size={14} />}
                        <span>{copiedKey === acc.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>

                    <div className={styles.formGrid}>
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>Method</span>
                        <select
                          className={styles.fieldInput}
                          value={acc.method}
                          onChange={(e) =>
                            setPaymentAccounts((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, method: e.target.value as PaymentAccountConfig['method'] }
                                  : row
                              )
                            )
                          }
                        >
                          <option value="JazzCash">JazzCash</option>
                          <option value="Easypaisa">Easypaisa</option>
                          <option value="Bank Transfer">Bank Transfer</option>
                        </select>
                      </label>
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>Account Title</span>
                        <input
                          className={styles.fieldInput}
                          value={acc.accountTitle}
                          onChange={(e) =>
                            setPaymentAccounts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, accountTitle: e.target.value } : row
                              )
                            )
                          }
                        />
                      </label>
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>Account Number</span>
                        <input
                          className={styles.fieldInput}
                          type={isRevealed ? 'text' : 'password'}
                          value={acc.accountNumber}
                          onChange={(e) =>
                            setPaymentAccounts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, accountNumber: e.target.value } : row
                              )
                            )
                          }
                        />
                      </label>
                      <label className={styles.field}>
                        <span className={styles.fieldLabel}>IBAN (optional)</span>
                        <input
                          className={styles.fieldInput}
                          type={isRevealed ? 'text' : 'password'}
                          value={acc.iban || ''}
                          onChange={(e) =>
                            setPaymentAccounts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, iban: e.target.value } : row
                              )
                            )
                          }
                        />
                      </label>
                      <label className={`${styles.field} ${styles.span2}`}>
                        <span className={styles.fieldLabel}>Instructions</span>
                        <textarea
                          className={`${styles.fieldInput} ${styles.fieldInputTextarea}`}
                          value={acc.instructions}
                          onChange={(e) =>
                            setPaymentAccounts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, instructions: e.target.value } : row
                              )
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="row-wrap">
            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSavePayments}>
              {saving ? <Loader2 size={14} className={styles.spinner} /> : <Save size={14} />}
              <span>{saving ? 'Saving...' : 'Save Payment Accounts'}</span>
            </button>
          </div>
        </section>
      )}

      {/* TAB 4: HOMEPAGE BANNERS */}
      {tab === 'banners' && (
        <section
          id="settings-panel-banners"
          role="tabpanel"
          aria-labelledby="settings-tab-banners"
          className={styles.panelCard}
        >
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Homepage Banners ({banners.length}/{MAX_BANNERS})</h2>
              <p className={styles.panelSubtitle}>
                Best size 1920x800, landscape, under 300 KB. Use only photos you own. No other shop&apos;s name or logo.
              </p>
              {!cloudinaryConfigured && (
                <p className={styles.fieldError}>
                  Cloudinary is not configured on the server; add credentials to upload new banners.
                </p>
              )}
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={banners.length >= MAX_BANNERS}
              title={banners.length >= MAX_BANNERS ? 'Maximum 5 banners allowed' : 'Add a homepage banner'}
              onClick={() =>
                setBanners((prev) =>
                  prev.length >= MAX_BANNERS
                    ? prev
                    : [
                        ...prev,
                        {
                          id: `banner-${Date.now()}`,
                          imageUrl: '',
                          publicId: '',
                          headline: '',
                          subtitle: '',
                          buttonText: '',
                          buttonLink: '',
                          altText: '',
                          order: prev.length + 1,
                          isActive: true,
                          focalPointDesktop: 'center',
                          focalPointMobile: 'center',
                        },
                      ]
                )
              }
            >
              <Plus size={14} />
              <span>Add Banner</span>
            </button>
          </div>

          {/* Live Hero Preview with Desktop / Phone switcher */}
          <div className={styles.heroPreviewBox}>
            <div className={styles.previewToolbar}>
              <strong className="text-sm">Live Hero Preview (first active banner)</strong>
              <div className={styles.deviceSwitch} role="group" aria-label="Preview width">
                <button
                  type="button"
                  className={`${styles.deviceBtn} ${previewDevice === 'desktop' ? styles.deviceBtnActive : ''}`}
                  onClick={() => setPreviewDevice('desktop')}
                >
                  <Monitor size={13} aria-hidden="true" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  className={`${styles.deviceBtn} ${previewDevice === 'phone' ? styles.deviceBtnActive : ''}`}
                  onClick={() => setPreviewDevice('phone')}
                >
                  <Smartphone size={13} aria-hidden="true" />
                  <span>Phone</span>
                </button>
              </div>
            </div>

            <div className={styles.heroPreviewStageWrap}>
              <div className={previewDevice === 'desktop' ? styles.heroPreviewDesktop : styles.heroPreviewPhone}>
                <div className={styles.heroPreviewFrame}>
                  {firstActiveBanner ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={buildCloudinaryBannerUrl(firstActiveBanner.imageUrl)}
                        alt={firstActiveBanner.altText || firstActiveBanner.headline || 'Active banner preview'}
                        className={`${styles.heroPreviewImg} ${FOCAL_POS_CLASS[previewBannerFocalKey]}`}
                      />
                      <div className={styles.heroPreviewOverlay}>
                        {firstActiveBanner.headline?.trim() && (
                          <p className={styles.heroPreviewTitle}>{firstActiveBanner.headline}</p>
                        )}
                        {firstActiveBanner.subtitle?.trim() && (
                          <p className={styles.heroPreviewSub}>{firstActiveBanner.subtitle}</p>
                        )}
                        <p className={styles.heroPreviewAddr}>
                          Showroom: {shopForm.address || 'Showroom address'}{shopForm.city ? `, ${shopForm.city}` : ''}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className={styles.heroPreviewOverlay}>
                      <p className={styles.heroPreviewTitle}>{shopForm.shopName || 'AL-Kareem'}</p>
                      <p className={styles.heroPreviewSub}>{shopForm.tagline}</p>
                      <p className={styles.heroPreviewAddr}>
                        Showroom: {shopForm.address || 'Showroom address'}{shopForm.city ? `, ${shopForm.city}` : ''}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {banners.length === 0 ? (
            <div className={styles.emptyState}>
              <p className={styles.emptyTitle}>No homepage banners yet</p>
              <p className="text-sm">
                The home page currently shows the green gradient card with your shop name. Add up to {MAX_BANNERS} showroom photos.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  setBanners([
                    {
                      id: `banner-${Date.now()}`,
                      imageUrl: '',
                      publicId: '',
                      headline: '',
                      subtitle: '',
                      buttonText: '',
                      buttonLink: '',
                      altText: '',
                      order: 1,
                      isActive: true,
                      focalPointDesktop: 'center',
                      focalPointMobile: 'center',
                    },
                  ])
                }
              >
                <Plus size={14} />
                <span>Add Banner</span>
              </button>
            </div>
          ) : (
            <div className="stack-sm">
              {banners.map((b, idx) => {
                const deskKey = focalPreviewDesktop[b.id] || storedFocalToGridKey(b.focalPointDesktop);
                const mobKey = focalPreviewMobile[b.id] || storedFocalToGridKey(b.focalPointMobile);
                const imgError = fieldErrors[`banner-img-${b.id}`];
                const altError = fieldErrors[`banner-alt-${b.id}`];
                const linkError = fieldErrors[`banner-link-${b.id}`];

                return (
                  <div key={b.id} className={styles.bannerCard}>
                    <div className={styles.accountHead}>
                      <div className="row-wrap">
                        <strong className="text-sm">Banner #{idx + 1}</strong>
                        <span
                          className={`${styles.statusChip} ${b.isActive ? styles.statusActive : styles.statusHidden}`}
                        >
                          {b.isActive ? 'Active' : 'Hidden'}
                        </span>
                      </div>

                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={idx === 0}
                          onClick={() => moveBanner(idx, -1)}
                          aria-label={`Move banner ${idx + 1} up`}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={idx === banners.length - 1}
                          onClick={() => moveBanner(idx, 1)}
                          aria-label={`Move banner ${idx + 1} down`}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <label className={styles.switchLabel}>
                          <input
                            type="checkbox"
                            className={styles.switchInput}
                            checked={b.isActive}
                            onChange={(e) =>
                              setBanners((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, isActive: e.target.checked } : row
                                )
                              )
                            }
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          onClick={() => setConfirmDeleteBanner(b)}
                          aria-label={`Delete banner ${idx + 1}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className={styles.bannerBody}>
                      <div className={styles.bannerMediaCol}>
                        <div className={styles.bannerPreviewWrap}>
                          {b.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={buildCloudinaryBannerUrl(b.imageUrl)}
                              alt={b.altText || `Banner ${idx + 1} preview`}
                              className={`${styles.bannerPreviewImg} ${FOCAL_POS_CLASS[deskKey]}`}
                            />
                          ) : (
                            <span className="text-xs text-muted">No image uploaded</span>
                          )}
                        </div>
                        <label className={`btn btn-outline btn-sm ${styles.uploadLabel}`}>
                          <ImagePlus size={14} />
                          <span>
                            {uploadingBannerIdx === idx
                              ? uploadStatus || 'Uploading...'
                              : b.imageUrl
                              ? 'Replace image'
                              : 'Upload image'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            hidden
                            disabled={uploadingBannerIdx !== null}
                            onChange={(e) => {
                              const f = e.target.files?.[0] || null;
                              e.target.value = '';
                              void handleBannerUpload(idx, f);
                            }}
                          />
                        </label>
                        <span className="text-xs text-muted">JPG, PNG, WEBP · Max 5 MB</span>
                        {imgError && <span className={styles.fieldError}>{imgError}</span>}
                      </div>

                      <div className="stack-sm">
                        <div className={styles.formGrid}>
                          <label className={styles.field}>
                            <span className={styles.fieldLabel}>Headline</span>
                            <input
                              className={styles.fieldInput}
                              value={b.headline}
                              maxLength={120}
                              onChange={(e) =>
                                setBanners((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, headline: e.target.value } : row
                                  )
                                )
                              }
                            />
                          </label>
                          <label className={styles.field}>
                            <span className={styles.fieldLabel}>Subtitle</span>
                            <input
                              className={styles.fieldInput}
                              value={b.subtitle}
                              maxLength={240}
                              onChange={(e) =>
                                setBanners((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, subtitle: e.target.value } : row
                                  )
                                )
                              }
                            />
                          </label>
                          <label className={styles.field}>
                            <span className={styles.fieldLabel}>Button text</span>
                            <input
                              className={styles.fieldInput}
                              value={b.buttonText || ''}
                              maxLength={50}
                              onChange={(e) =>
                                setBanners((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, buttonText: e.target.value } : row
                                  )
                                )
                              }
                            />
                          </label>
                          <label className={styles.field}>
                            <span className={styles.fieldLabel}>Button link</span>
                            <input
                              className={`${styles.fieldInput} ${linkError ? styles.fieldInputError : ''}`}
                              value={b.buttonLink || ''}
                              placeholder="/shop or https://..."
                              onChange={(e) =>
                                setBanners((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, buttonLink: e.target.value } : row
                                  )
                                )
                              }
                            />
                            {linkError ? (
                              <span className={styles.fieldError}>{linkError}</span>
                            ) : (
                              <span className={styles.fieldHintRow}>Internal paths like /shop or https links only.</span>
                            )}
                          </label>
                          <label className={`${styles.field} ${styles.span2}`}>
                            <span className={styles.fieldLabel}>
                              Alt text<span className={styles.reqMark}>*</span>
                            </span>
                            <input
                              className={`${styles.fieldInput} ${altError ? styles.fieldInputError : ''}`}
                              required
                              maxLength={200}
                              placeholder="Describe the showroom photo for accessibility"
                              value={b.altText}
                              onChange={(e) =>
                                setBanners((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, altText: e.target.value } : row
                                  )
                                )
                              }
                            />
                            <span className={styles.fieldHintRow}>
                              {altError ? (
                                <span className={styles.fieldError}>{altError}</span>
                              ) : (
                                <span>Required for screen readers and SEO.</span>
                              )}
                              <span>{b.altText.length}/200</span>
                            </span>
                          </label>
                        </div>

                        {/* 3x3 Focal Position Pickers */}
                        <div className={styles.focalGroup}>
                          <div className={styles.focalPickerWrap}>
                            <span className="text-xs fw-700 text-muted">Desktop focus</span>
                            <div className={styles.focalGrid} role="group" aria-label={`Banner ${idx + 1} desktop focal point`}>
                              {FOCAL_GRID_OPTIONS.map((opt) => (
                                <button
                                  key={opt.key}
                                  type="button"
                                  title={opt.label}
                                  aria-label={`Desktop ${opt.label}`}
                                  aria-pressed={deskKey === opt.key}
                                  className={`${styles.focalCell} ${deskKey === opt.key ? styles.focalCellActive : ''}`}
                                  onClick={() => {
                                    setFocalPreviewDesktop((prev) => ({ ...prev, [b.id]: opt.key }));
                                    setBanners((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, focalPointDesktop: opt.stored } : row
                                      )
                                    );
                                  }}
                                >
                                  <span className={styles.focalCellDot} />
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className={styles.focalPickerWrap}>
                            <span className="text-xs fw-700 text-muted">Mobile focus</span>
                            <div className={styles.focalGrid} role="group" aria-label={`Banner ${idx + 1} mobile focal point`}>
                              {FOCAL_GRID_OPTIONS.map((opt) => (
                                <button
                                  key={opt.key}
                                  type="button"
                                  title={opt.label}
                                  aria-label={`Mobile ${opt.label}`}
                                  aria-pressed={mobKey === opt.key}
                                  className={`${styles.focalCell} ${mobKey === opt.key ? styles.focalCellActive : ''}`}
                                  onClick={() => {
                                    setFocalPreviewMobile((prev) => ({ ...prev, [b.id]: opt.key }));
                                    setBanners((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, focalPointMobile: opt.stored } : row
                                      )
                                    );
                                  }}
                                >
                                  <span className={styles.focalCellDot} />
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saving || uploadingBannerIdx !== null}
              onClick={() => void handleSaveBanners()}
            >
              {saving ? <Loader2 size={14} className={styles.spinner} /> : <Save size={14} />}
              <span>{saving ? 'Saving...' : 'Save Banners'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Sticky Unsaved Changes Action Bar */}
      {isActiveTabDirty && (
        <div className={styles.stickyBar} role="region" aria-label="Unsaved changes">
          <span className={styles.stickyBarText}>You have unsaved changes</span>
          <div className={styles.stickyBarActions}>
            <button
              type="button"
              className={`btn btn-sm ${styles.btnGhostLight}`}
              disabled={saving}
              onClick={handleResetActiveTab}
            >
              <RotateCcw size={14} />
              <span>Reset to last saved</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saving || uploadingBannerIdx !== null}
              onClick={handleSaveActiveTab}
            >
              {saving ? <Loader2 size={14} className={styles.spinner} /> : <Save size={14} />}
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Unsaved Changes Tab-Switch Confirmation Dialog */}
      {pendingTabSwitch && (
        <div className={styles.dialogBackdrop} role="dialog" aria-modal="true" aria-labelledby="unsaved-dialog-title">
          <div className={styles.dialogBox}>
            <h3 id="unsaved-dialog-title" className={styles.panelTitle}>Discard unsaved changes?</h3>
            <p className="text-sm text-muted">
              You have unsaved changes on this tab. Stay to save them, or discard and switch tabs.
            </p>
            <div className="row-end">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPendingTabSwitch(null)}>
                Stay on tab
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                onClick={() => {
                  handleResetActiveTab();
                  commitTabChange(pendingTabSwitch);
                }}
              >
                Discard &amp; switch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Banner Confirmation Dialog */}
      {confirmDeleteBanner && (
        <div className={styles.dialogBackdrop} role="dialog" aria-modal="true" aria-labelledby="delete-banner-title">
          <div className={styles.dialogBox}>
            <h3 id="delete-banner-title" className={styles.panelTitle}>Delete banner?</h3>
            <p className="text-sm text-muted">
              This will remove &ldquo;{confirmDeleteBanner.headline || confirmDeleteBanner.altText || 'this banner'}&rdquo; and delete its image from Cloudinary storage.
            </p>
            <div className="row-end">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={deletingBannerId !== null}
                onClick={() => setConfirmDeleteBanner(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                disabled={deletingBannerId !== null}
                onClick={() => void handleConfirmDeleteBanner(confirmDeleteBanner)}
              >
                {deletingBannerId ? 'Deleting...' : 'Delete banner'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Payment Account Confirmation Dialog */}
      {confirmDeleteAccountId && (
        <div className={styles.dialogBackdrop} role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
          <div className={styles.dialogBox}>
            <h3 id="delete-account-title" className={styles.panelTitle}>Remove payment account?</h3>
            <p className="text-sm text-muted">
              This account will be removed from your draft list. Press Save to commit the change.
            </p>
            <div className="row-end">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirmDeleteAccountId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                onClick={() => {
                  setPaymentAccounts((prev) => prev.filter((a) => a.id !== confirmDeleteAccountId));
                  setConfirmDeleteAccountId(null);
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
