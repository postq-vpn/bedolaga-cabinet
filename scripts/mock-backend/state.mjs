// In-memory data of the mock backend. Resets on restart.

export const nowIso = () => new Date().toISOString();
export const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
export const rub = (kopeks) => Math.round(kopeks) / 100;

const SUB_URL = 'https://sub.postq.space/mock-subscription-token';

export const db = {
  branding: {
    name: 'postq',
    logo_url: null,
    logo_letter: 'P',
    has_custom_logo: false,
  },

  user: {
    id: 1,
    telegram_id: 100000001,
    username: 'postq_tester',
    first_name: 'Тест',
    last_name: 'Тестов',
    email: 'test@postq.space',
    email_verified: true,
    balance_kopeks: 45000,
    balance_rubles: 450,
    referral_code: 'POSTQTEST',
    language: 'ru',
    created_at: inDays(-120),
    auth_type: 'email',
  },

  subscriptions: [
    {
      id: 1,
      status: 'active',
      is_trial: false,
      start_date: inDays(-18),
      end_date: inDays(12),
      traffic_limit_gb: 0, // 0 = unlimited
      traffic_used_gb: 37.4,
      device_limit: 10,
      connected_squads: ['sq-nl', 'sq-fi'],
      servers: [
        { uuid: 'sq-nl', name: 'Нидерланды', country_code: 'NL' },
        { uuid: 'sq-fi', name: 'Финляндия', country_code: 'FI' },
      ],
      autopay_enabled: false,
      autopay_days_before: 3,
      subscription_url: SUB_URL,
      subscription_crypto_link: null,
      hide_subscription_link: false,
      tariff_id: 1,
      tariff_name: 'PostqVPN',
      traffic_reset_mode: 'NO_RESET',
    },
  ],

  devices: [
    {
      hwid: 'mock-hwid-iphone',
      platform: 'iOS',
      device_model: 'iPhone 15',
      created_at: inDays(-10),
      local_name: null,
      // Older than the bot's HAPP_MIN_VERSION — the dashboard shows the banner.
      user_agent: 'Happ/5.7.2/ios/2509011200000',
      os_version: '18.6',
      app_name: 'happ',
      app_version: '5.7.2',
      min_app_version: '5.8.1',
      app_outdated: true,
      update_url: 'https://apps.apple.com/',
    },
    {
      // Second outdated device — the banner switches to its list mode.
      hwid: 'mock-hwid-pixel',
      platform: 'Android',
      device_model: 'Pixel 8',
      created_at: inDays(-1),
      local_name: null,
      user_agent: 'Happ/5.6.0/android/2507011200000',
      os_version: '15',
      app_name: 'happ',
      app_version: '5.6.0',
      min_app_version: '5.8.1',
      app_outdated: true,
      update_url: 'https://play.google.com/',
    },
    {
      hwid: 'mock-hwid-mac',
      platform: 'macOS',
      device_model: 'MacBook Air',
      created_at: inDays(-3),
      local_name: 'Рабочий ноут',
      user_agent: 'Happ/6.4.0/macos/2611051057585',
      os_version: '15.1',
      app_name: 'happ',
      app_version: '6.4.0',
      // Desktop Happ has its own version line — not checked by default.
      min_app_version: null,
      app_outdated: false,
      update_url: null,
    },
    // Seven more current devices: ten in total, so the devices sheet / dialog
    // shows its long-list behaviour (scrolls instead of outgrowing the screen).
    ...[
      ['mock-hwid-laptop', 'Windows', 'LAPTOP-9VNPBP5D_x86_64', '4.3.0', 0, null],
      ['mock-hwid-pc', 'Windows', 'Volodenka_x86_64', '4.3.0', -10, null],
      ['mock-hwid-iphone-x', 'iOS', 'iPhone X', '6.4.0', 0, null],
      ['mock-hwid-ipad', 'iOS', 'iPad Air', '6.4.0', -2, 'Планшет'],
      ['mock-hwid-galaxy', 'Android', 'Galaxy S24', '6.3.1', -4, null],
      ['mock-hwid-tv', 'Android', 'Android TV', '6.2.0', -6, 'Телевизор'],
      ['mock-hwid-imac', 'macOS', 'iMac', '4.3.0', -8, null],
    ].map(([hwid, platform, device_model, app_version, days, local_name]) => ({
      hwid,
      platform,
      device_model,
      created_at: inDays(days),
      local_name,
      user_agent: `Happ/${app_version}/${platform.toLowerCase()}/2611051057585`,
      os_version: null,
      app_name: 'happ',
      app_version,
      min_app_version: platform === 'iOS' || platform === 'Android' ? '5.8.1' : null,
      app_outdated: false,
      update_url: null,
    })),
  ],

  transactions: [
    {
      id: 2,
      type: 'subscription_payment',
      amount_kopeks: -29900,
      amount_rubles: -299,
      description: 'Продление подписки на 30 дней',
      payment_method: null,
      is_completed: true,
      created_at: inDays(-18),
      completed_at: inDays(-18),
    },
    {
      id: 1,
      type: 'deposit',
      amount_kopeks: 74900,
      amount_rubles: 749,
      description: 'Пополнение баланса',
      payment_method: 'yookassa',
      is_completed: true,
      created_at: inDays(-19),
      completed_at: inDays(-19),
    },
  ],

  notificationSettings: {
    subscription_expiry_enabled: true,
    subscription_expiry_days: 3,
    traffic_warning_enabled: true,
    traffic_warning_percent: 80,
    balance_low_enabled: false,
    balance_low_threshold: 100,
    news_enabled: true,
    promo_offers_enabled: false,
  },

  tickets: [
    {
      id: 1,
      title: 'Не подключается на Android',
      status: 'answered',
      priority: 'normal',
      created_at: inDays(-2),
      updated_at: inDays(-1),
      closed_at: null,
      messages: [
        {
          id: 1,
          message_text: 'Добрый день! Happ на Android не подключается, пишет timeout.',
          is_from_admin: false,
          has_media: false,
          media_type: null,
          media_file_id: null,
          media_caption: null,
          created_at: inDays(-2),
        },
        {
          id: 2,
          message_text:
            'Здравствуйте! Обновите подписку в приложении и попробуйте сервер в Финляндии.',
          is_from_admin: true,
          has_media: false,
          media_type: null,
          media_file_id: null,
          media_caption: null,
          created_at: inDays(-1),
        },
      ],
    },
  ],

  // As on the production cabinet: Platega (SBP QR / RUB cards) and CryptoBot.
  paymentMethods: [
    {
      id: 'platega',
      name: 'Карты (RUB), Мир, СБП',
      description: 'Оплата через Platega',
      min_amount_kopeks: 100,
      max_amount_kopeks: 100000000,
      is_available: true,
      options: [
        { id: 'sbp', name: '🏦 СБП (QR)', description: null },
        { id: 'card', name: '💳 Карты (RUB)', description: null },
      ],
      quick_amounts: [10000, 30000, 50000, 100000],
    },
    {
      id: 'cryptobot',
      name: 'Криптовалюта',
      description: 'Оплата криптовалютой через CryptoBot',
      min_amount_kopeks: 1000,
      max_amount_kopeks: 10000000,
      is_available: true,
      options: null,
      quick_amounts: [10000, 30000, 50000, 100000],
    },
  ],
};

export function subscriptionView(s) {
  const ms = new Date(s.end_date).getTime() - Date.now();
  const left = Math.max(0, ms);
  const days = Math.floor(left / 86400000);
  const hours = Math.floor((left % 86400000) / 3600000);
  const minutes = Math.floor((left % 3600000) / 60000);
  const expired = ms <= 0;
  return {
    ...s,
    days_left: days,
    hours_left: hours,
    minutes_left: minutes,
    time_left_display: `${days} д. ${hours} ч.`,
    traffic_used_percent: s.traffic_limit_gb ? (s.traffic_used_gb / s.traffic_limit_gb) * 100 : 0,
    is_active: !expired && (s.status === 'active' || s.status === 'trial'),
    is_expired: expired,
    is_limited: false,
    traffic_purchases: [],
  };
}

export function subscriptionListItem(s) {
  return {
    id: s.id,
    status: s.status,
    tariff_id: s.tariff_id ?? null,
    tariff_name: s.tariff_name ?? null,
    traffic_limit_gb: s.traffic_limit_gb,
    traffic_used_gb: s.traffic_used_gb,
    device_limit: s.device_limit,
    end_date: s.end_date,
    subscription_url: s.subscription_url,
    subscription_crypto_link: s.subscription_crypto_link,
    is_trial: s.is_trial,
    autopay_enabled: s.autopay_enabled,
    connected_squads: s.connected_squads,
  };
}

// MOCK_SCENARIO=trial — a new user: no subscription, the free trial on offer,
// 100 ₽ of bonus on the balance (as in the Figma "пробный период" frame).
export const SCENARIO = process.env.MOCK_SCENARIO || 'active';
if (SCENARIO === 'trial') {
  db.subscriptions = [];
  db.devices = [];
  db.transactions = [];
  db.user.balance_kopeks = 10000;
  db.user.balance_rubles = 100;
}
// MOCK_SCENARIO=expired — the paid subscription ended yesterday; devices (some
// on an outdated app) stay attached, 100 ₽ left on the balance.
if (SCENARIO === 'expired') {
  for (const sub of db.subscriptions) {
    sub.end_date = inDays(-1);
    sub.status = 'expired';
    sub.autopay_enabled = false;
  }
  db.user.balance_kopeks = 10000;
  db.user.balance_rubles = 100;
}
db.trialUsed = SCENARIO !== 'trial';
