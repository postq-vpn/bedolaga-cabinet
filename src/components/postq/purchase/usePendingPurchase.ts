import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { balanceApi } from '@/api/balance';
import { giftApi } from '@/api/gift';
import { subscriptionApi } from '@/api/subscription';
import { useToast } from '@/components/Toast';
import { useAuthStore } from '@/store/auth';
import type { SubscriptionListItem } from '@/types';
import { getInsufficientBalanceError } from '@/utils/subscriptionHelpers';
import {
  BALANCE_TOPUP_EVENT,
  PENDING_PURCHASE_EVENT,
  type PendingPurchase,
  clearPendingGift,
  clearPendingPurchase,
  loadPendingGift,
  loadPendingPurchase,
} from './pendingPurchase';

const POLL_MS = 5000;
/** Short delay right after saving so redirect/hand-off doesn't abort the first poll. */
const INITIAL_AFTER_SAVE_DELAY_MS = 1500;
/** How long to wait for the payment to land after coming back. */
const WAIT_MS = 15 * 60 * 1000;

function getErrorStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const status = (err as { response?: { status?: unknown } }).response?.status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

function getErrorDetailCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const detail = (err as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
    if (typeof detail === 'object' && detail !== null && 'code' in detail) {
      const code = (detail as { code?: unknown }).code;
      if (typeof code === 'string') return code;
    }
  }
  return undefined;
}

function isCheckoutAlreadyProcessedError(err: unknown): boolean {
  return getErrorStatus(err) === 409 && getErrorDetailCode(err) === 'checkout_already_processed';
}

function isRetryableConflictError(err: unknown): boolean {
  if (getErrorStatus(err) !== 409) return false;
  const code = getErrorDetailCode(err);
  return code === 'quote_expired' || code === 'quote_changed' || code === 'checkout_in_progress';
}

/**
 * Only clear the pending purchase on a definitive 4xx business refusal.
 * Network errors, request aborts during redirect/WebView backgrounding, 401,
 * 408, 429, 402, retryable 409 conflicts, and 5xx errors keep waiting so we
 * retry with the same idempotent checkoutId.
 */
function isDefinitivePurchaseError(err: unknown): boolean {
  if (getInsufficientBalanceError(err)) return false;
  const status = getErrorStatus(err);
  if (status === undefined) return false;
  if (status === 401 || status === 402 || status === 408 || status === 429 || status >= 500) {
    return false;
  }
  if (isRetryableConflictError(err)) return false;
  return status >= 400 && status < 500;
}

function wasFulfilledByServer(
  pending: PendingPurchase,
  subscriptions: SubscriptionListItem[],
): boolean {
  const before = pending.beforePaidEndDates;
  if (!before) return false;
  return subscriptions.some((s) => {
    if (s.is_trial) return false;
    if (s.status !== 'active' && s.status !== 'limited') return false;
    if (pending.subscriptionId !== undefined) {
      if (s.id !== pending.subscriptionId) return false;
    } else if (s.tariff_id !== pending.tariffId) {
      return false;
    }
    const key = String(s.id);
    if (!(key in before)) return Boolean(s.end_date);
    return Boolean(s.end_date) && s.end_date !== before[key];
  });
}

/**
 * Issues the subscription automatically after a top-up: while a pending
 * purchase is saved, polls the balance and, once it covers the price, buys
 * with the saved checkout id (idempotent) and returns to the dashboard.
 * Mounted once in AppShell, so it runs on whatever page the payment provider
 * sends the user back to.
 */
export function usePendingPurchase() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const busy = useRef(false);
  const delayFirstTick = useRef(false);
  // Latest callbacks without restarting the polling chain on every render.
  const deps = useRef({ navigate, queryClient, showToast, t });
  deps.current = { navigate, queryClient, showToast, t };
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const onSaved = () => {
      delayFirstTick.current = true;
      setRevision((r) => r + 1);
    };
    window.addEventListener(PENDING_PURCHASE_EVENT, onSaved);
    return () => window.removeEventListener(PENDING_PURCHASE_EVENT, onSaved);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision restarts polling after a new intent is saved
  useEffect(() => {
    const shouldDelayFirst = delayFirstTick.current;
    delayFirstTick.current = false;
    if (!isAuthenticated || (!loadPendingPurchase() && !loadPendingGift())) return;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let rerunRequested = false;

    const schedule = (delayMs = POLL_MS) => {
      if (stopped) return;
      clearTimeout(timer);
      if (Date.now() - startedAt < WAIT_MS) {
        timer = setTimeout(() => {
          void tick();
        }, delayMs);
      }
    };

    const wakeNow = () => {
      if (stopped) return;
      if (!loadPendingPurchase() && !loadPendingGift()) return;
      clearTimeout(timer);
      if (busy.current) {
        rerunRequested = true;
        return;
      }
      void tick();
    };

    const tick = async () => {
      const pending = loadPendingPurchase();
      const gift = loadPendingGift();
      if (stopped || (!pending && !gift)) return;
      if (busy.current) {
        schedule();
        return;
      }
      busy.current = true;
      const { navigate, queryClient, showToast, t } = deps.current;
      const finish = () => {
        clearPendingPurchase();
        for (const key of [
          'subscription',
          'subscriptions-list',
          'trial-info',
          'balance',
          'purchase-options',
        ]) {
          queryClient.invalidateQueries({ queryKey: [key] });
        }
        showToast({ type: 'success', message: t('postq.purchase.autoDone') });
        navigate('/', { replace: true });
      };
      let shouldContinue = true;
      try {
        let balanceKopeks: number;
        try {
          const balance = await balanceApi.getBalance();
          balanceKopeks = balance.balance_kopeks;
        } catch {
          // Transient network/abort/5xx error while polling balance: keep the
          // intent intact and retry on the next tick or wake-up event.
          return;
        }

        if (stopped) return;

        if (gift && balanceKopeks >= gift.totalKopeks) {
          // Dropped first: a second tab must not buy the same gift again.
          clearPendingGift();
          try {
            await giftApi.createPurchase({
              tariff_id: gift.tariffId,
              period_days: gift.days,
              payment_mode: 'balance',
            });
            for (const key of ['balance', 'gift-config', 'gift-sent']) {
              queryClient.invalidateQueries({ queryKey: [key] });
            }
            showToast({ type: 'success', message: t('postq.gift.autoDone') });
            navigate('/gift?tab=myGifts', { replace: true });
          } catch {
            showToast({ type: 'error', message: t('postq.gift.autoFailed') });
          }
          if (!pending) {
            shouldContinue = false;
            return;
          }
        }

        if (pending && balanceKopeks >= pending.totalKopeks) {
          try {
            // No device selection to bind — buy straight away; the price is
            // re-checked server-side. (Renewals can get here without a quote.)
            if (pending.devices === undefined) {
              await subscriptionApi.purchaseTariff(
                pending.tariffId,
                pending.days,
                undefined,
                pending.subscriptionId,
                pending.checkoutId,
              );
              finish();
              shouldContinue = false;
              return;
            }
            // Fresh quote for the device selection; the price is re-checked server-side.
            const quote = await subscriptionApi.previewTariffPurchase({
              tariff_id: pending.tariffId,
              period_days: pending.days,
              subscription_id: pending.subscriptionId,
              selected_device_limit: pending.devices,
            });
            if (quote.missing_kopeks <= 0) {
              await subscriptionApi.purchaseTariff(
                pending.tariffId,
                pending.days,
                undefined,
                pending.subscriptionId,
                pending.checkoutId,
                quote.device_selection.selectable && pending.devices !== undefined
                  ? { selected_device_limit: pending.devices, quote_id: quote.quote_id }
                  : undefined,
              );
              finish();
              shouldContinue = false;
              return;
            }
          } catch (err) {
            if (isCheckoutAlreadyProcessedError(err)) {
              finish();
              shouldContinue = false;
              return;
            }
            if (isDefinitivePurchaseError(err)) {
              clearPendingPurchase();
              showToast({ type: 'error', message: t('postq.purchase.autoFailed') });
              shouldContinue = false;
              return;
            }
          }
        } else if (
          pending?.serverCartSaved &&
          pending.beforePaidEndDates &&
          typeof subscriptionApi.getSubscriptions === 'function'
        ) {
          // If the backend webhook already fulfilled the Redis cart before we
          // polled, the balance is spent again — detect it via subscription state.
          try {
            const list = await subscriptionApi.getSubscriptions();
            if (wasFulfilledByServer(pending, list.subscriptions ?? [])) {
              finish();
              shouldContinue = false;
              return;
            }
          } catch {
            // Ignore transient lookup errors and keep polling.
          }
        }
      } finally {
        busy.current = false;
        if (!stopped && shouldContinue && (loadPendingPurchase() || loadPendingGift())) {
          if (rerunRequested) {
            rerunRequested = false;
            void tick();
          } else {
            schedule();
          }
        } else {
          rerunRequested = false;
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') wakeNow();
    };
    window.addEventListener('focus', wakeNow);
    window.addEventListener(BALANCE_TOPUP_EVENT, wakeNow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (shouldDelayFirst) {
      schedule(INITIAL_AFTER_SAVE_DELAY_MS);
    } else {
      void tick();
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('focus', wakeNow);
      window.removeEventListener(BALANCE_TOPUP_EVENT, wakeNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isAuthenticated, revision]);
}
