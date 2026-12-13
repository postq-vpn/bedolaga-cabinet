// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPendingIntents,
  loadPendingPurchase,
  notifyBalanceTopUp,
  savePendingPurchase,
} from './pendingPurchase';
import { usePendingPurchase } from './usePendingPurchase';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  showToast: vi.fn(),
  getBalance: vi.fn(),
  purchaseTariff: vi.fn(),
  previewTariffPurchase: vi.fn(),
  getSubscriptions: vi.fn(),
  createGift: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('react-router', () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock('@/components/Toast', () => ({
  useToast: () => ({ showToast: mocks.showToast }),
}));
vi.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: { isAuthenticated: boolean }) => boolean) =>
    selector({ isAuthenticated: true }),
}));
vi.mock('@/api/balance', () => ({
  balanceApi: { getBalance: mocks.getBalance },
}));
vi.mock('@/api/subscription', () => ({
  subscriptionApi: {
    purchaseTariff: mocks.purchaseTariff,
    previewTariffPurchase: mocks.previewTariffPurchase,
    getSubscriptions: mocks.getSubscriptions,
  },
}));
vi.mock('@/api/gift', () => ({
  giftApi: { createPurchase: mocks.createGift },
}));

function Harness() {
  usePendingPurchase();
  return null;
}

function renderHookWithClient() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  );
  return { queryClient, invalidateSpy };
}

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  clearPendingIntents();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  clearPendingIntents();
  vi.useRealTimers();
});

describe('usePendingPurchase', () => {
  it('keeps pending purchase intact on network/abort errors during getBalance and completes on balance top-up event', async () => {
    savePendingPurchase({
      tariffId: 1,
      days: 180,
      devices: 3,
      checkoutId: 'chk-net-1',
      totalKopeks: 167520,
      createdAt: Date.now(),
    });

    mocks.getBalance
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce({ balance_kopeks: 167600 });
    mocks.previewTariffPurchase.mockResolvedValueOnce({
      quote_id: 'q-fresh',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      missing_kopeks: 0,
      device_selection: { selectable: true },
    });
    mocks.purchaseTariff.mockResolvedValueOnce({ success: true });

    const { invalidateSpy } = renderHookWithClient();
    await flush();

    // First poll aborted/failed — intent MUST stay saved, no error toast shown.
    expect(loadPendingPurchase()).not.toBeNull();
    expect(mocks.showToast).not.toHaveBeenCalled();

    // WebSocket balance.topup wakes the hook immediately without waiting 5s.
    act(() => {
      notifyBalanceTopUp();
    });
    await flush();

    expect(mocks.purchaseTariff).toHaveBeenCalledWith(1, 180, undefined, undefined, 'chk-net-1', {
      selected_device_limit: 3,
      quote_id: 'q-fresh',
    });
    expect(loadPendingPurchase()).toBeNull();
    expect(mocks.showToast).toHaveBeenCalledWith({
      type: 'success',
      message: 'postq.purchase.autoDone',
    });
    expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['trial-info'] });
  });

  it('retries with the same checkoutId after a transient 500 during purchaseTariff', async () => {
    savePendingPurchase({
      tariffId: 1,
      days: 30,
      checkoutId: 'chk-500',
      totalKopeks: 34900,
      createdAt: Date.now(),
    });

    mocks.getBalance.mockResolvedValue({ balance_kopeks: 34900 });
    mocks.purchaseTariff
      .mockRejectedValueOnce({ response: { status: 502, data: { detail: 'Bad Gateway' } } })
      .mockResolvedValueOnce({ success: true });

    renderHookWithClient();
    await flush();

    expect(loadPendingPurchase()).not.toBeNull();
    expect(mocks.showToast).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    await flush();

    expect(mocks.purchaseTariff).toHaveBeenCalledTimes(2);
    expect(mocks.purchaseTariff).toHaveBeenNthCalledWith(2, 1, 30, undefined, undefined, 'chk-500');
    expect(loadPendingPurchase()).toBeNull();
    expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true });
  });

  it('drops pending purchase and shows error toast on definitive 4xx refusal', async () => {
    savePendingPurchase({
      tariffId: 99,
      days: 30,
      checkoutId: 'chk-400',
      totalKopeks: 34900,
      createdAt: Date.now(),
    });

    mocks.getBalance.mockResolvedValue({ balance_kopeks: 34900 });
    mocks.purchaseTariff.mockRejectedValueOnce({
      response: { status: 400, data: { detail: 'Tariff unavailable' } },
    });

    renderHookWithClient();
    await flush();

    expect(loadPendingPurchase()).toBeNull();
    expect(mocks.showToast).toHaveBeenCalledWith({
      type: 'error',
      message: 'postq.purchase.autoFailed',
    });
  });

  it('treats 409 checkout_already_processed as completed', async () => {
    savePendingPurchase({
      tariffId: 1,
      days: 180,
      checkoutId: 'chk-dup',
      totalKopeks: 167520,
      createdAt: Date.now(),
    });

    mocks.getBalance.mockResolvedValue({ balance_kopeks: 167600 });
    mocks.purchaseTariff.mockRejectedValueOnce({
      response: { status: 409, data: { detail: { code: 'checkout_already_processed' } } },
    });

    renderHookWithClient();
    await flush();

    expect(loadPendingPurchase()).toBeNull();
    expect(mocks.showToast).toHaveBeenCalledWith({
      type: 'success',
      message: 'postq.purchase.autoDone',
    });
    expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true });
  });

  it('detects server-side Redis cart fulfillment when balance is already spent', async () => {
    savePendingPurchase({
      tariffId: 1,
      days: 180,
      devices: 3,
      checkoutId: 'chk-server',
      totalKopeks: 167520,
      createdAt: Date.now(),
      serverCartSaved: true,
      beforePaidEndDates: {},
    });

    mocks.getBalance.mockResolvedValue({ balance_kopeks: 80 });
    mocks.getSubscriptions.mockResolvedValue({
      subscriptions: [
        {
          id: 55,
          status: 'active',
          tariff_id: 1,
          is_trial: false,
          end_date: '2027-06-13T00:00:00Z',
        },
      ],
      multi_tariff_enabled: false,
    });

    renderHookWithClient();
    await flush();

    expect(mocks.purchaseTariff).not.toHaveBeenCalled();
    expect(loadPendingPurchase()).toBeNull();
    expect(mocks.showToast).toHaveBeenCalledWith({
      type: 'success',
      message: 'postq.purchase.autoDone',
    });
    expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true });
  });

  it('delays the first poll briefly right after saving a new intent to avoid redirect abort', async () => {
    mocks.getBalance.mockResolvedValue({ balance_kopeks: 0 });
    renderHookWithClient();
    await flush();

    act(() => {
      savePendingPurchase({
        tariffId: 1,
        days: 180,
        checkoutId: 'chk-delay',
        totalKopeks: 167520,
        createdAt: Date.now(),
      });
    });
    await flush();

    // Immediately after saving (while window.location.href / openLink runs), no poll yet.
    expect(mocks.getBalance).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    await flush();

    expect(mocks.getBalance).toHaveBeenCalledTimes(1);
  });
});
