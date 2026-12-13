// @vitest-environment jsdom
/**
 * Before leaving PurchaseWizard to top up, it posts purchase-tariff with the
 * checkout id so the backend saves the Redis cart (402) and can auto-fulfill
 * on webhook even if the user closes the Mini App or switches browser.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Tariff } from '@/types';
import { clearPendingIntents, loadPendingPurchase } from './pendingPurchase';
import { PurchaseWizard } from './PurchaseWizard';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  openPaymentUrl: vi.fn(),
  createTopUp: vi.fn(),
  purchaseTariff: vi.fn(),
  getSubscriptions: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'ru' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('react-router', async () => {
  const actual = await vi.importActual<typeof import('react-router')>('react-router');
  return { ...actual, useNavigate: () => mocks.navigate };
});
vi.mock('@/hooks/useCurrency', () => ({
  useCurrency: () => ({ formatAmount: String, currencySymbol: 'RUB' }),
}));
vi.mock('@/platform', () => ({
  usePlatform: () => ({ platform: 'telegram', openLink: vi.fn(), capabilities: {} }),
}));
vi.mock('@/components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/utils/openPaymentUrl', () => ({ openPaymentUrl: mocks.openPaymentUrl }));
vi.mock('@/api/balance', () => ({
  balanceApi: {
    getBalance: async () => ({ balance_kopeks: 0 }),
    getPaymentMethods: async () => [
      {
        id: 'platega',
        name: 'СБП',
        is_available: true,
        min_amount_kopeks: 10000,
        max_amount_kopeks: 10000000,
        options: [],
      },
    ],
    createTopUp: mocks.createTopUp,
  },
}));
vi.mock('@/api/promo', () => ({
  promoApi: {
    getActiveDiscount: async () => ({
      discount_percent: 0,
      source: null,
      expires_at: null,
      is_active: false,
    }),
  },
}));
vi.mock('@/api/subscription', () => ({
  subscriptionApi: {
    previewTariffPurchase: async () => ({
      quote_id: 'q-180',
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      purchase_kind: 'new',
      device_selection: {
        effective_limit: 3,
        included_limit: 3,
        selectable: true,
        min_limit: 3,
        max_limit: 10,
        reason: null,
      },
      tariff_cost_kopeks: 167520,
      devices_cost_kopeks: 0,
      traffic_cost_kopeks: 0,
      discount_kopeks: 0,
      total_kopeks: 167520,
      balance_kopeks: 0,
      missing_kopeks: 167520,
    }),
    purchaseTariff: mocks.purchaseTariff,
    getSubscriptions: mocks.getSubscriptions,
  },
}));

const tariff = {
  id: 1,
  name: 'postq vpn',
  periods: [{ days: 180, label: '6 месяцев', price_kopeks: 167520 }],
  purchase_device_selection_supported: true,
  base_device_limit: 3,
  device_limit: 3,
  device_price_kopeks: 11500,
} as unknown as Tariff;

beforeEach(() => {
  clearPendingIntents();
  vi.clearAllMocks();
  mocks.createTopUp.mockResolvedValue({
    payment_url: 'https://pay.example/checkout',
    amount_kopeks: 167600,
    payment_id: '42',
  });
  mocks.getSubscriptions.mockResolvedValue({ subscriptions: [], multi_tariff_enabled: false });
});

afterEach(() => {
  cleanup();
  clearPendingIntents();
});

async function openTopUpAndPay() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <PurchaseWizard tariff={tariff} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByRole('button', { name: 'postq.purchase.nextDevices' }));
  fireEvent.click(await screen.findByRole('button', { name: 'postq.purchase.nextConfirm' }));
  fireEvent.click(await screen.findByRole('button', { name: 'postq.devices.topUp' }));
  await screen.findByRole('radio', { name: 'СБП' });
  fireEvent.click(await screen.findByRole('button', { name: 'postq.topUp.pay' }));
}

it('saves the server Redis cart on 402 with the same checkoutId before opening the payment URL', async () => {
  mocks.purchaseTariff.mockRejectedValueOnce({
    response: {
      status: 402,
      data: { detail: { code: 'insufficient_funds', cart_saved: true } },
    },
  });

  await openTopUpAndPay();

  await waitFor(() => expect(mocks.openPaymentUrl).toHaveBeenCalledTimes(1));
  expect(mocks.purchaseTariff).toHaveBeenCalledTimes(1);

  const [tariffId, days, , subId, checkoutId, devices] = mocks.purchaseTariff.mock.calls[0];
  expect(tariffId).toBe(1);
  expect(days).toBe(180);
  expect(subId).toBeUndefined();
  expect(typeof checkoutId).toBe('string');
  expect(devices).toEqual({ selected_device_limit: 3, quote_id: 'q-180' });

  const saved = loadPendingPurchase();
  expect(saved).toMatchObject({
    tariffId: 1,
    days: 180,
    devices: 3,
    checkoutId,
    totalKopeks: 167520,
    serverCartSaved: true,
    beforePaidEndDates: {},
  });
});

it('navigates straight to dashboard without opening payment URL if balance already covered the purchase', async () => {
  mocks.purchaseTariff.mockResolvedValueOnce({ success: true });

  await openTopUpAndPay();

  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true }));
  expect(mocks.openPaymentUrl).not.toHaveBeenCalled();
  expect(loadPendingPurchase()).toBeNull();
});
