import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { balanceApi } from '@/api/balance';
import { subscriptionApi } from '@/api/subscription';
import { useCurrency } from '@/hooks/useCurrency';
import { useAuthStore } from '@/store/auth';
import { usePlatform } from '@/platform';
import { openPaymentUrl } from '@/utils/openPaymentUrl';
import { getErrorMessage } from '@/utils/subscriptionHelpers';
import { pickBestValue } from '@/utils/bestValue';
import { cn } from '@/lib/utils';
import type { SubscriptionsListResponse, Tariff, TariffPeriod } from '@/types';
import { RdIcon } from '../RdIcon';
import { DevicesDialog } from '../dashboard/DevicesDialog';
import { TopUpDialog } from '../payment/TopUpDialog';
import { promoCodeFromSource, usePromoDiscount } from '@/hooks/usePromoDiscount';
import { PromoCodeField } from '../PromoCodeField';
import { clearPendingPurchase, savePendingPurchase } from './pendingPurchase';
import { checkoutPrice } from './promoPrice';
import { useBackHandler } from '../backOverride';
import {
  ConfirmRow,
  MobileTotalBar,
  PeriodTile,
  WizardHeading,
  WizardNav,
  WizardProgress,
} from './wizardParts';

type Step = 1 | 2 | 3;

/** Platega charges per week, month or year only (as the bot checks it). */
function isSbpPeriod(days: number) {
  return days === 7 || (days >= 28 && days <= 31) || (days >= 350 && days <= 380);
}

function newCheckoutId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Subscription purchase in three steps (Figma «Срок подписки», «Устройства»,
 * «Подтверждение покупки»). postq sells one paid tariff with unlimited
 * traffic, so there is no tariff picker, daily plans, custom days or traffic.
 * Prices come from the server quote (previewTariffPurchase); the purchase
 * reuses the checkout id across retries like TariffPurchaseForm.
 */
export function PurchaseWizard({
  tariff,
  subscriptionId,
  sbpEnabled = false,
}: {
  tariff: Tariff;
  subscriptionId?: number;
  /** Platega recurrent is on: step 3 also offers paying by SBP with auto-renewal. */
  sbpEnabled?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const { platform, openLink } = usePlatform();
  const { formatAmount, currencySymbol } = useCurrency();
  const money = (kopeks: number) => `${formatAmount(kopeks / 100)} ${currencySymbol}`;
  // Compact rows on phones: whole rubles without «,00».
  const moneyShort = (kopeks: number) =>
    `${formatAmount(kopeks / 100, kopeks % 100 === 0 ? 0 : 2)} ${currencySymbol}`;

  const [step, setStep] = useState<Step>(1);
  // Past the first step «Назад» goes to the previous step, not off the page.
  useBackHandler(step > 1, () => setStep((s) => (s - 1) as Step));
  const [period, setPeriod] = useState<TariffPeriod | null>(
    pickBestValue(tariff.periods) || tariff.periods[0] || null,
  );
  const [devices, setDevices] = useState<number | undefined>();
  const days = period?.days ?? 30;
  // A promo code discount the server takes off at checkout. The quote has it
  // already; the period prices don't, so the tiles lay it on themselves.
  const { activeDiscount, activePercent, applyPromoDiscount } = usePromoDiscount();
  const [promoOpen, setPromoOpen] = useState(false);

  const quoteQuery = useQuery({
    queryKey: [
      'tariff-device-quote',
      userId,
      tariff.id,
      subscriptionId,
      days,
      undefined,
      devices,
      activePercent,
    ],
    queryFn: () =>
      subscriptionApi.previewTariffPurchase({
        tariff_id: tariff.id,
        period_days: days,
        subscription_id: subscriptionId,
        selected_device_limit: devices,
      }),
    enabled: Boolean(period),
    retry: false,
    staleTime: 0,
    placeholderData: (prev) => prev,
  });
  const quote = quoteQuery.data;
  const selection = quote?.device_selection;
  useEffect(() => {
    if (selection && devices === undefined && !quoteQuery.isPlaceholderData) {
      setDevices(selection.effective_limit);
    }
  }, [selection, devices, quoteQuery.isPlaceholderData]);

  const included = selection?.included_limit ?? tariff.base_device_limit ?? tariff.device_limit;
  // Renewal: the subscription's own limit until the quote says otherwise.
  const { data: renewing } = useQuery({
    queryKey: ['subscription', subscriptionId],
    queryFn: () => subscriptionApi.getSubscription(subscriptionId),
    enabled: subscriptionId !== undefined,
    retry: false,
  });
  const subscriptionLimit = renewing?.subscription?.device_limit;
  const deviceCount = devices ?? selection?.effective_limit ?? subscriptionLimit ?? included;
  const minDevices = selection?.min_limit ?? included;
  const maxDevices = selection?.max_limit ?? deviceCount;
  const extraDevicePrice = tariff.device_price_kopeks ?? 0;
  const quoteReady = Boolean(quote) && !quoteQuery.isFetching && !quoteQuery.isPlaceholderData;
  // The server may refuse the quote (seen on renewals). The step must still
  // work then: the shortfall is counted from the balance and the purchase
  // goes without a device selection, the server re-checks the price anyway.
  const quoteFailed = quoteQuery.isError && !quoteQuery.isFetching;
  const priceKnown = quoteReady || quoteFailed;
  const { data: balance } = useQuery({
    queryKey: ['balance'],
    queryFn: balanceApi.getBalance,
    staleTime: 0,
  });

  // Totals: the quote once it's here, the period's own prices before that.
  // The promo code discount is split out so it shows as its own line.
  const price = checkoutPrice(quote, period, activePercent);
  const { total, discount, original, discountPercent } = price;
  const promoCode = promoCodeFromSource(activeDiscount?.source);
  const missing =
    quote && !quoteFailed
      ? quote.missing_kopeks
      : balance
        ? Math.max(0, total - balance.balance_kopeks)
        : 0;
  // Confirmation: the balance goes toward the price, the total is what's left
  // to pay (or nothing, when the balance covers it).
  const fromBalance = step === 3 && priceKnown ? Math.max(0, total - missing) : 0;
  const payNow = fromBalance > 0 ? missing : total;
  const devicesCost = quote?.devices_cost_kopeks ?? 0;

  const attempt = useRef<{ signature: string; id: string } | null>(null);
  const checkoutIdFor = (signature: string) => {
    if (attempt.current?.signature !== signature) {
      attempt.current = { signature, id: newCheckoutId() };
    }
    return attempt.current.id;
  };
  const [topUpOpen, setTopUpOpen] = useState(false);
  // A paid subscription is renewed with its own device count (the quote says
  // `existing_paid_subscription`): it changes in the devices dialog, not here.
  // For an expired/disabled subscription the dialog's /devices/price rejects
  // with «Нет активной подписки», so never send the user into that dead end.
  const devicesViaDialog =
    subscriptionId !== undefined &&
    (quoteFailed ||
      (!!selection && !selection.selectable && selection.reason !== 'unlimited_devices'));
  const canEditInDialog =
    !renewing?.subscription?.is_expired && renewing?.subscription?.status !== 'disabled';
  const [devicesOpen, setDevicesOpen] = useState(false);
  // Leaving to pay: save the purchase both on the server (Redis cart on 402,
  // auto-fulfilled on top-up webhook even if the user closes the Mini App or
  // switches browser) and locally in localStorage (usePendingPurchase fallback),
  // sharing the same idempotent checkoutId.
  const rememberPurchase = async () => {
    const signature = JSON.stringify([tariff.id, days, subscriptionId, deviceCount]);
    const checkoutId = checkoutIdFor(signature);

    let activeQuote = quote;
    if (
      selection?.selectable &&
      (!activeQuote || Date.parse(activeQuote.expires_at) <= Date.now())
    ) {
      const refreshed = await quoteQuery.refetch();
      if (refreshed.data) activeQuote = refreshed.data;
    }

    let beforePaidEndDates: Record<string, string | null> | undefined;
    try {
      const cachedList = queryClient.getQueryData<SubscriptionsListResponse>([
        'subscriptions-list',
      ]);
      const list =
        cachedList ??
        (typeof subscriptionApi.getSubscriptions === 'function'
          ? await subscriptionApi.getSubscriptions()
          : undefined);
      if (list?.subscriptions) {
        beforePaidEndDates = {};
        for (const s of list.subscriptions) {
          if (!s.is_trial && (s.status === 'active' || s.status === 'limited')) {
            beforePaidEndDates[String(s.id)] = s.end_date ?? null;
          }
        }
      } else if (renewing?.subscription) {
        beforePaidEndDates = {};
        if (
          !renewing.subscription.is_trial &&
          (renewing.subscription.status === 'active' || renewing.subscription.status === 'limited')
        ) {
          beforePaidEndDates[String(renewing.subscription.id)] =
            renewing.subscription.end_date ?? null;
        }
      }
    } catch {
      // Snapshot is best-effort; client-side polling still works without it.
    }

    const trySaveServerCart = async (
      currentQuote: typeof activeQuote,
    ): Promise<'purchased' | 'cart_saved' | 'fallback' | 'retry_quote'> => {
      const devicesPayload =
        selection?.selectable && currentQuote
          ? { selected_device_limit: deviceCount, quote_id: currentQuote.quote_id }
          : undefined;
      try {
        await subscriptionApi.purchaseTariff(
          tariff.id,
          days,
          undefined,
          subscriptionId,
          checkoutId,
          devicesPayload,
        );
        return 'purchased';
      } catch (err) {
        const response =
          typeof err === 'object' && err !== null && 'response' in err
            ? (err as { response?: { status?: number; data?: { detail?: unknown } } }).response
            : undefined;
        const detail =
          typeof response?.data?.detail === 'object' && response.data.detail !== null
            ? (response.data.detail as { code?: unknown; cart_saved?: unknown })
            : undefined;
        if (
          response?.status === 402 ||
          detail?.code === 'insufficient_funds' ||
          detail?.code === 'insufficient_balance'
        ) {
          return detail?.cart_saved === true ? 'cart_saved' : 'fallback';
        }
        if (
          response?.status === 409 &&
          (detail?.code === 'quote_expired' || detail?.code === 'quote_changed')
        ) {
          return 'retry_quote';
        }
        return 'fallback';
      }
    };

    let serverCartSaved = false;
    if (typeof subscriptionApi.purchaseTariff === 'function') {
      let outcome = await trySaveServerCart(activeQuote);
      if (outcome === 'retry_quote' && selection?.selectable) {
        const refreshed = await quoteQuery.refetch();
        if (refreshed.data) {
          activeQuote = refreshed.data;
          outcome = await trySaveServerCart(activeQuote);
        }
      }
      if (outcome === 'purchased') {
        clearPendingPurchase();
        for (const key of [
          'subscription',
          'purchase-options',
          'subscriptions-list',
          'trial-info',
          'balance',
        ]) {
          queryClient.invalidateQueries({ queryKey: [key] });
        }
        navigate('/', { replace: true });
        return false;
      }
      serverCartSaved = outcome === 'cart_saved';
    }

    savePendingPurchase({
      tariffId: tariff.id,
      days,
      devices: selection?.selectable ? deviceCount : undefined,
      subscriptionId,
      checkoutId,
      totalKopeks: total,
      createdAt: Date.now(),
      serverCartSaved,
      beforePaidEndDates,
    });
    return true;
  };
  const purchase = useMutation({
    mutationFn: async () => {
      if (quoteFailed) {
        const signature = JSON.stringify([tariff.id, days, subscriptionId, deviceCount]);
        return subscriptionApi.purchaseTariff(
          tariff.id,
          days,
          undefined,
          subscriptionId,
          checkoutIdFor(signature),
        );
      }
      if (!quote || !quoteReady) throw new Error(t('subscription.purchaseDevices.waitForPrice'));
      if (Date.parse(quote.expires_at) <= Date.now()) {
        await quoteQuery.refetch();
        throw new Error(t('subscription.purchaseDevices.reviewPrice'));
      }
      const signature = JSON.stringify([tariff.id, days, subscriptionId, deviceCount]);
      const checkoutId = checkoutIdFor(signature);
      return subscriptionApi.purchaseTariff(
        tariff.id,
        days,
        undefined,
        subscriptionId,
        checkoutId,
        selection?.selectable
          ? { selected_device_limit: deviceCount, quote_id: quote.quote_id }
          : undefined,
      );
    },
    onSuccess: () => {
      for (const key of [
        'subscription',
        'purchase-options',
        'subscriptions-list',
        'trial-info',
        'balance',
      ]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      navigate('/', { replace: true });
    },
    onError: () => {
      quoteQuery.refetch();
    },
  });

  // SBP with auto-renewal: the first charge confirms the binding in the bank,
  // then the same sum goes every period. The bot picks that period itself
  // (the tariff's shortest one), so the price comes from its own preview, not
  // from the period chosen on step 1. Same rules as TariffPurchaseForm: not for
  // a trial conversion, and the device choice travels only when it's a choice.
  const sbpOffered = sbpEnabled && quote?.purchase_kind !== 'trial_conversion';
  // Platega charges only per month or year: SBP pays exactly the chosen period
  // when it is one of those; for 3 or 6 months it isn't offered (it used to
  // turn silently into «monthly at the monthly price»).
  const sbpPeriodOk = isSbpPeriod(days);
  const sbpPeriods = tariff.periods.filter((p) => isSbpPeriod(p.days));
  const sbpWithSelection =
    Boolean(tariff.purchase_device_selection_supported) &&
    Boolean(selection?.selectable || quote?.recurrent_checkout_pending);
  const sbpQuoteQuery = useQuery({
    queryKey: [
      'tariff-recurrent-quote',
      userId,
      'platega',
      tariff.id,
      subscriptionId,
      deviceCount,
      days,
    ],
    queryFn: () =>
      subscriptionApi.previewRecurrentPurchase(
        'platega',
        tariff.id,
        subscriptionId,
        deviceCount,
        days,
      ),
    enabled: step === 3 && sbpOffered && sbpPeriodOk && sbpWithSelection && quoteReady,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const sbpQuote = sbpQuoteQuery.data;
  const sbpReady = !sbpWithSelection || (!!sbpQuote && !sbpQuoteQuery.isFetching);
  // The SBP checkout keeps its own idempotency key, apart from the balance
  // purchase: sharing one would hand a balance retry a fresh key after an SBP
  // attempt — and a balance purchase that timed out could then go through
  // twice. Same rules as TariffPurchaseForm: an uncertain failure (no answer,
  // 5xx) retries with exactly the same selection, so the bot recognises the
  // replay; a definite refusal (4xx) drops it and asks for a fresh price.
  const sbpAttempt = useRef<{
    signature: string;
    selection: { selected_device_limit: number; quote_id: string; checkout_id: string };
  } | null>(null);
  const sbpSignature = JSON.stringify([tariff.id, subscriptionId, deviceCount, days]);
  const sbpPurchase = useMutation({
    mutationFn: async () => {
      if (!sbpWithSelection)
        return subscriptionApi.purchaseWithSbpRecurring(tariff.id, subscriptionId, undefined, days);
      if (sbpAttempt.current?.signature === sbpSignature) {
        return subscriptionApi.purchaseWithSbpRecurring(
          tariff.id,
          subscriptionId,
          sbpAttempt.current.selection,
          days,
        );
      }
      if (!sbpQuote) throw new Error(t('subscription.purchaseDevices.waitForPrice'));
      if (Date.parse(sbpQuote.expires_at) <= Date.now()) {
        await sbpQuoteQuery.refetch();
        throw new Error(t('subscription.purchaseDevices.reviewPrice'));
      }
      sbpAttempt.current = {
        signature: sbpSignature,
        selection: {
          selected_device_limit: sbpQuote.selected_device_limit,
          quote_id: sbpQuote.quote_id,
          checkout_id: sbpQuote.checkout_id ?? newCheckoutId(),
        },
      };
      return subscriptionApi.purchaseWithSbpRecurring(
        tariff.id,
        subscriptionId,
        sbpAttempt.current.selection,
        days,
      );
    },
    onSuccess: (data) => {
      sbpAttempt.current = null;
      for (const key of ['subscription', 'purchase-options', 'subscriptions-list']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      queryClient.invalidateQueries({ queryKey: ['sbp-recurring', data.subscription_id] });
      navigate('/', { replace: true });
      if (data.redirect_url) openPaymentUrl(data.redirect_url, platform, openLink);
    },
    onError: (error) => {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status !== undefined && status < 500) {
        sbpAttempt.current = null;
        sbpQuoteQuery.refetch();
      }
    },
  });

  const stepTitles = [
    t('postq.purchase.step1'),
    t('postq.purchase.step2'),
    t('postq.purchase.step3'),
  ];
  const headings: Record<Step, [string, string]> = {
    1: [t('postq.purchase.step1'), t('postq.purchase.step1Text')],
    2: [t('postq.purchase.step2'), t('postq.purchase.step2Text')],
    3: [t('postq.purchase.step3'), t('postq.purchase.step3Text')],
  };
  const devicesLabel =
    deviceCount <= included
      ? t('postq.purchase.devicesFree', { count: deviceCount })
      : t('postq.purchase.devicesPaid', { count: deviceCount });

  // The step's main action. `compact` is the phone bar's version: a short label
  // next to the total, so it fits a 320px screen.
  const cta = (compact: boolean) => {
    const btnClass = compact
      ? 'rd-btn shrink-0 !px-6'
      : 'rd-btn !min-h-16 w-full !rounded-[var(--rd-radius-control)]';
    return step < 3 ? (
      <button
        type="button"
        className={btnClass}
        disabled={!period}
        onClick={() => setStep((s) => (s + 1) as Step)}
      >
        {compact
          ? t('common.next')
          : step === 1
            ? t('postq.purchase.nextDevices')
            : t('postq.purchase.nextConfirm')}
      </button>
    ) : missing > 0 ? (
      <button
        type="button"
        onClick={() => setTopUpOpen(true)}
        disabled={!priceKnown}
        className={btnClass}
      >
        {compact
          ? t('postq.dashboard.topUp')
          : t('postq.devices.topUp', { amount: money(missing) })}
      </button>
    ) : (
      <button
        type="button"
        className={btnClass}
        disabled={!priceKnown || purchase.isPending}
        onClick={() => purchase.mutate()}
      >
        {purchase.isPending
          ? t('common.loading')
          : compact
            ? t('postq.purchase.payShort')
            : t('postq.purchase.pay', { amount: money(total) })}
      </button>
    );
  };

  const summary = (
    // Phones: the bottom bar already carries the total and the action, and the
    // step itself shows the choice — the card would only repeat them.
    <aside className="rd-card rd-card--lg hidden flex-col gap-6 lg:sticky lg:flex lg:top-[138px] lg:w-[440px] lg:shrink-0">
      <h2 className="rd-h6 text-[var(--rd-heading)]">
        {step === 3 ? t('postq.purchase.toPay') : t('postq.purchase.yourChoice')}
      </h2>
      {/* Step 3 lists the period and devices right next to it. */}
      {step !== 3 && (
        <dl className="rd-p-md flex flex-col gap-4">
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--rd-caption)]">{t('postq.purchase.period')}</dt>
            <dd className="text-[var(--rd-body)]">{period?.label}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--rd-caption)]">{t('postq.purchase.devices')}</dt>
            <dd className="text-[var(--rd-body)]">{devicesLabel}</dd>
          </div>
        </dl>
      )}
      {fromBalance > 0 && (
        <dl className="rd-p-md flex flex-col gap-4">
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--rd-caption)]">{t('postq.purchase.subscriptionPrice')}</dt>
            <dd className="text-[var(--rd-body)]">{money(total)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--rd-caption)]">{t('postq.purchase.fromBalance')}</dt>
            <dd className="text-[var(--rd-body)]">−{money(fromBalance)}</dd>
          </div>
        </dl>
      )}
      <div className="h-px w-full bg-[var(--rd-border)]" />
      <div className="flex flex-col gap-2">
        {original && fromBalance === 0 && (
          <s className="rd-p-md font-medium text-[var(--rd-caption)]">{money(original)}</s>
        )}
        <span
          className={cn('rd-h4 text-[var(--rd-heading)]', !quoteReady && quote && 'opacity-60')}
        >
          {money(payNow)}
        </span>
        {fromBalance > 0 && missing === 0 ? (
          <span className="rd-p-md text-[var(--rd-caption)]">
            {t('postq.purchase.paidFromBalance')}
          </span>
        ) : (
          discount > 0 && (
            <span className="rd-p-md text-[var(--rd-success-text)]">
              {t('postq.purchase.savings', {
                amount: money(discount),
                percent: discountPercent,
              })}
            </span>
          )
        )}
      </div>
      {purchase.isError && (
        <p role="alert" className="rd-p-sm text-[var(--rd-error-text)]">
          {getErrorMessage(purchase.error, t)}
        </p>
      )}

      <div className="hidden lg:block">{cta(false)}</div>
    </aside>
  );

  return (
    <div className="flex flex-col gap-8">
      <WizardNav step={step} total={3} />
      <WizardProgress titles={stepTitles} step={step} onStep={(n) => setStep(n as Step)} />
      <WizardHeading
        title={headings[step][0]}
        text={headings[step][1]}
        eyebrow={t('postq.purchase.stepOf', { step, total: 3 })}
      />

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <section className="rd-card rd-card--lg flex min-w-0 flex-1 flex-col gap-6">
          {step === 1 && (
            <>
              <div role="radiogroup" className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-4">
                {tariff.periods.map((p) => {
                  const priced = applyPromoDiscount(p.price_kopeks, p.original_price_kopeks);
                  return (
                    <PeriodTile
                      key={p.days}
                      label={p.label}
                      priceKopeks={priced.price}
                      originalKopeks={priced.original}
                      discountPercent={priced.percent}
                      selected={p.days === period?.days}
                      onSelect={() => setPeriod(p)}
                      money={money}
                      moneyShort={moneyShort}
                    />
                  );
                })}
              </div>
              <p className="rd-p-md text-[var(--rd-caption)]">
                {t('postq.purchase.devicesNote', { count: included })}
              </p>
            </>
          )}

          {step === 2 && (
            <>
              <div className="rd-p-md flex items-center justify-between gap-4">
                <span className="text-[var(--rd-caption)]">
                  {t('postq.purchase.forPeriod', { period: period?.label })}
                </span>
                <button
                  type="button"
                  className="rd-link-action shrink-0 whitespace-nowrap"
                  onClick={() => setStep(1)}
                >
                  {t('postq.purchase.changePeriod')}
                </button>
              </div>
              {devicesViaDialog ? (
                <div className="flex flex-col items-center gap-4 py-6">
                  <div className="flex min-w-[96px] flex-col items-center">
                    <span className="rd-h3 text-[var(--rd-heading)]">{deviceCount}</span>
                    <span className="rd-p-md text-[var(--rd-caption)]">
                      {t('postq.devices.unit', { count: deviceCount })}
                    </span>
                  </div>
                  <p className="rd-p-lg text-center text-[var(--rd-body)]">
                    {t('postq.purchase.renewalDevices')}
                  </p>
                  {canEditInDialog && (
                    <button
                      type="button"
                      className="rd-link-action"
                      onClick={() => setDevicesOpen(true)}
                    >
                      {t('postq.purchase.changeCount')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 py-6">
                  <div className="flex items-center gap-4 sm:gap-8">
                    <button
                      type="button"
                      aria-label={t('postq.devices.less')}
                      disabled={!selection?.selectable || deviceCount <= minDevices}
                      onClick={() => setDevices(Math.max(minDevices, deviceCount - 1))}
                      className="rd-icon-btn size-12 !rounded-[var(--rd-radius-sm)] bg-[var(--rd-field)] text-[24px] leading-none text-[var(--rd-heading)] disabled:opacity-40"
                    >
                      −
                    </button>
                    <div className="flex min-w-[96px] flex-col items-center">
                      <span className="rd-h3 text-[var(--rd-heading)]">{deviceCount}</span>
                      <span className="rd-p-md text-[var(--rd-caption)]">
                        {t('postq.devices.unit', { count: deviceCount })}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={t('postq.devices.more')}
                      disabled={!selection?.selectable || deviceCount >= maxDevices}
                      onClick={() => setDevices(Math.min(maxDevices, deviceCount + 1))}
                      className="rd-icon-btn size-12 !rounded-[var(--rd-radius-sm)] bg-[var(--rd-field)] text-[24px] leading-none text-[var(--rd-heading)] disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                  <p className="rd-p-lg text-center text-[var(--rd-body)]">
                    {deviceCount <= included
                      ? t('postq.purchase.includedText', { count: included })
                      : t('postq.purchase.extraText', {
                          count: deviceCount - included,
                          price: money(devicesCost),
                        })}
                  </p>
                </div>
              )}
              {extraDevicePrice > 0 && (
                <>
                  <div className="h-px w-full bg-[var(--rd-border)]" />
                  <div className="flex items-center gap-4 rounded-[var(--rd-radius-md)] bg-[var(--rd-field)] p-4 sm:px-6 sm:py-5">
                    <RdIcon name="cabinet/os-windows" size={20} className="text-[var(--rd-body)]" />
                    <div className="rd-p-md flex flex-col gap-1">
                      <span className="text-[var(--rd-heading)]">
                        {t('postq.purchase.needMore')}
                      </span>
                      <span className="text-[var(--rd-caption)]">
                        {t('postq.purchase.perExtra', {
                          price: money(extraDevicePrice),
                        })}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex items-center justify-between gap-4">
                <h2 className="rd-h5 text-[var(--rd-heading)]">{tariff.name}</h2>
                <span className="rd-h6 text-[var(--rd-heading)]">{money(total)}</span>
              </div>
              <ConfirmRow
                label={t('postq.purchase.period')}
                value={period?.label}
                action={{ label: t('postq.purchase.changePeriod'), onClick: () => setStep(1) }}
              />
              <ConfirmRow
                label={t('postq.purchase.devices')}
                value={t('subscription.devices', { count: deviceCount })}
                action={{ label: t('postq.purchase.changeCount'), onClick: () => setStep(2) }}
              />
              <div className="h-px w-full bg-[var(--rd-border)]" />
              <dl className="rd-p-md flex flex-col gap-4">
                {original && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--rd-caption)]">
                      {t('postq.purchase.withoutDiscount')}
                    </dt>
                    <dd className="font-medium text-[var(--rd-heading)]">{money(original)}</dd>
                  </div>
                )}
                {price.groupDiscount > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--rd-caption)]">
                      {t('postq.purchase.discountFor', {
                        period: period?.label,
                        percent: price.groupPercent,
                      })}
                    </dt>
                    <dd className="font-medium text-[var(--rd-heading)]">
                      −{money(price.groupDiscount)}
                    </dd>
                  </div>
                )}
                {price.promoDiscount > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--rd-caption)]">
                      {promoCode
                        ? t('postq.promo.line', { code: promoCode, percent: price.promoPercent })
                        : t('postq.promo.lineNoCode', { percent: price.promoPercent })}
                    </dt>
                    <dd className="font-medium text-[var(--rd-heading)]">
                      −{money(price.promoDiscount)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--rd-caption)]">
                    {t('subscription.devices', { count: deviceCount })}
                  </dt>
                  <dd className="font-medium text-[var(--rd-heading)]">
                    {devicesCost > 0 ? money(devicesCost) : t('subscription.free', 'Бесплатно')}
                  </dd>
                </div>
                {/* Phones have no summary card: the balance part is shown here. */}
                {fromBalance > 0 && (
                  <div className="flex justify-between gap-4 lg:hidden">
                    <dt className="text-[var(--rd-caption)]">{t('postq.purchase.fromBalance')}</dt>
                    <dd className="font-medium text-[var(--rd-heading)]">−{money(fromBalance)}</dd>
                  </div>
                )}
              </dl>
              {/* A code entered here lands on this price right away: the
                  quote refetches once it's activated. */}
              {promoOpen || activePercent > 0 ? (
                <PromoCodeField autoFocus={promoOpen && activePercent === 0} />
              ) : (
                <button
                  type="button"
                  className="rd-p-md rd-link-action self-start"
                  onClick={() => setPromoOpen(true)}
                >
                  {t('postq.promo.have')}
                </button>
              )}
              {sbpOffered && sbpPeriods.length > 0 && (
                <>
                  <div className="h-px w-full bg-[var(--rd-border)]" />
                  {/* A separate offer: its own sum and cadence, the balance
                      above is not part of it. */}
                  <div className="flex flex-col gap-3">
                    <div className="rd-p-md flex flex-col gap-1">
                      <span className="font-medium text-[var(--rd-heading)]">
                        {t('postq.sbp.offerTitle')}
                      </span>
                      <span className="text-[var(--rd-caption)]" aria-live="polite">
                        {!sbpPeriodOk ? (
                          // The supported periods are the links: one tap moves
                          // the purchase there and the SBP button appears.
                          <>
                            {t('postq.sbp.availableFor')}{' '}
                            {sbpPeriods.map((p, i) => (
                              <span key={p.days}>
                                {i > 0 && ` ${t('postq.sbp.or')} `}
                                <button
                                  type="button"
                                  className="rd-link-action whitespace-nowrap"
                                  onClick={() => setPeriod(p)}
                                >
                                  {p.label}
                                </button>
                              </span>
                            ))}
                          </>
                        ) : sbpQuoteQuery.isError ? (
                          <button
                            type="button"
                            className="rd-link"
                            onClick={() => sbpQuoteQuery.refetch()}
                          >
                            {t('subscription.purchaseDevices.priceUnavailable')} {t('common.retry')}
                          </button>
                        ) : sbpQuote ? (
                          t(
                            sbpQuote.charge_days >= 350
                              ? 'postq.sbp.payHintYear'
                              : 'postq.sbp.payHintMonth',
                            { amount: money(sbpQuote.amount_kopeks) },
                          )
                        ) : sbpWithSelection ? (
                          t('subscription.purchaseDevices.waitForPrice')
                        ) : (
                          t('postq.sbp.payHintNoPrice')
                        )}
                        {/* The bot charges SBP at the plain price: a promo
                            discount isn't frozen into a recurring charge. */}
                        {sbpPeriodOk && price.promoDiscount > 0 && (
                          <span className="block">{t('postq.promo.notForSbp')}</span>
                        )}
                      </span>
                    </div>
                    {sbpPeriodOk ? (
                      <button
                        type="button"
                        className="rd-btn-tile w-full"
                        disabled={
                          !priceKnown || !sbpReady || sbpPurchase.isPending || purchase.isPending
                        }
                        onClick={() => sbpPurchase.mutate()}
                      >
                        {sbpPurchase.isPending
                          ? t('common.loading')
                          : sbpQuote
                            ? t('postq.sbp.payButtonAmount', {
                                amount: money(sbpQuote.amount_kopeks),
                              })
                            : t('postq.sbp.payButton')}
                      </button>
                    ) : null}
                    {sbpPurchase.isError && (
                      <p role="alert" className="rd-p-sm text-[var(--rd-error-text)]">
                        {getErrorMessage(sbpPurchase.error, t)}
                      </p>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </section>
        {summary}
        {purchase.isError && (
          <p role="alert" className="rd-p-sm text-[var(--rd-error-text)] lg:hidden">
            {getErrorMessage(purchase.error, t)}
          </p>
        )}
      </div>
      <MobileTotalBar
        discountPercent={discountPercent}
        caption={
          fromBalance > 0 ? t('postq.purchase.withBalance') : original ? money(original) : null
        }
        strike={fromBalance === 0}
        amount={money(payNow)}
        dim={!quoteReady && !!quote}
        action={cta(true)}
      />
      {subscriptionId !== undefined && (
        <DevicesDialog
          open={devicesOpen}
          subscriptionId={subscriptionId}
          onOpenChange={(open) => {
            setDevicesOpen(open);
            if (!open) {
              // The limit may have changed: take it from a fresh quote.
              setDevices(undefined);
              queryClient.invalidateQueries({ queryKey: ['tariff-device-quote'] });
              queryClient.invalidateQueries({ queryKey: ['subscription', subscriptionId] });
            }
          }}
        />
      )}
      <TopUpDialog
        open={topUpOpen}
        onOpenChange={setTopUpOpen}
        amountKopeks={missing}
        onBeforePay={rememberPurchase}
      />
    </div>
  );
}
