import { type CSSProperties, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { ticketNotificationsApi } from '@/api/ticketNotifications';
import { balanceApi } from '@/api/balance';
import { API } from '@/config/constants';
import { useCurrency } from '@/hooks/useCurrency';
import { useCompactOnScroll } from '@/hooks/useCompactOnScroll';
import { useSecretAdminTap } from '@/hooks/useSecretAdminTap';
import { HIDDEN_UNDER_KEYBOARD, useVirtualKeyboard } from '@/hooks/useVirtualKeyboard';
import { cn } from '@/lib/utils';
import { usePlatform } from '@/platform';
import { useAuthStore } from '@/store/auth';
import { BackSlot, useShowBackButton } from './BackButton';
import { useDashboardAccent } from './dashboardAccent';
import { RdIcon } from './RdIcon';
import { RdImg } from './RdImg';
import { TabIcon } from './TabIcon';
import { ThemeIcon, useThemeSwitch } from './ThemeToggle';
import { useSnowStore } from '@/store/snow';
import { UserAvatar } from './UserAvatar';
import { USEFUL_LINKS, externalProps } from './links';

const NEWS_URL = 'https://t.me/postq_news';

/**
 * Свёрнут ли логотип в шапке на прошлом экране. Маршруты монтируют шапку
 * заново, и без памяти логотип появлялся бы уже свёрнутым — анимация
 * «расщепления» была видна только там, где шапка случайно переживала переход.
 */
let lastCollapsed = false;

/** `showBack`, но меняется кадром позже монтирования — чтобы переход успел сыграть. */
function useAnimatedCollapse(showBack: boolean): boolean {
  const [collapsed, setCollapsed] = useState(lastCollapsed);
  useEffect(() => {
    lastCollapsed = showBack;
    if (collapsed === showBack) return;
    // Два кадра: первый рисует прошлое состояние, второй запускает transition.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setCollapsed(showBack));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [showBack, collapsed]);
  return collapsed;
}

export { MOBILE_TABS, isMobileTabScreen } from './menuScreens';

function useUnreadTickets(): number {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  // Same query (and cache key) as the desktop header.
  const { data } = useQuery({
    queryKey: ['ticket-notifications-count'],
    queryFn: ticketNotificationsApi.getUnreadCount,
    enabled: isAuthenticated,
    refetchInterval: 60000,
    staleTime: 30000,
  });
  return data?.unread_count ?? 0;
}

/**
 * Phone header of the cabinet: the logo and the balance as two separate
 * frosted pills (postq-site's mobile header). The balance leads to «Оплата».
 * There is no burger: gifts and referrals are on the dashboard, theme and
 * links in the profile (MobileMoreCard), the main sections in the bottom bar.
 */
export function MobileHeader({ topInset }: { topInset: number }) {
  const { t } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { formatAmount, currencySymbol } = useCurrency();
  const { data: balance } = useQuery({
    queryKey: ['balance'],
    queryFn: balanceApi.getBalance,
    enabled: isAuthenticated,
    staleTime: API.BALANCE_STALE_TIME_MS,
  });
  const rubles = balance?.balance_rubles;
  const softTopUp = useDashboardAccent((st) => st.softTopUp);
  const showBack = useAnimatedCollapse(useShowBackButton());

  return (
    // Fixed: two compact 56px glass pills — the logo, and the balance with a
    // top-up plus — so the header can stay on screen while the page scrolls.
    <header
      className="fixed inset-x-0 z-40 px-[max(1rem,env(safe-area-inset-left,0px))] lg:hidden"
      style={{ top: `calc(12px + ${topInset}px)` }}
    >
      <div className="flex items-center justify-between gap-3">
        {/* Off the menu's screens the logo «splits»: the wordmark slides away
            into the mark and «Назад» grows out of it on the left, so the
            balance pill still fits. One image, clipped — no swap. */}
        <div className="flex shrink-0 items-center">
          <BackSlot visible={showBack} variant="mobile" />
          <Link
            to="/"
            aria-label={t('nav.dashboard')}
            className={cn(
              'rd-liquid-glass flex h-14 shrink-0 items-center rounded-full transition-[padding] duration-300 ease-out motion-reduce:transition-none',
              // Свёрнутый — ровный круг 56×56, как «Назад» рядом. Знак
              // 24.67px в окне 26px (чтобы не срезать скругление), поэтому
              // справа на 1.33px меньше: рамка 1 + 14.67 + 26 + 13.33 + 1,
              // и видимые зазоры вокруг знака равны.
              showBack ? 'pl-[14.67px] pr-[13.33px]' : 'px-4',
            )}
          >
            {/* 26px window over the mark (24.67px at this height). Narrow
                phones (iPhone SE 1st gen, 320px) always show the mark alone. */}
            <span
              className={cn(
                'block h-[26px] overflow-hidden transition-[width] duration-300 ease-out motion-reduce:transition-none',
                showBack ? 'w-[26px]' : 'w-[26px] min-[360px]:w-[129px]',
              )}
            >
              <RdImg
                name="nav-logo"
                width={154}
                height={31}
                className="block h-[26px] w-auto max-w-none"
              />
            </span>
          </Link>
        </div>
        {/* Balance: the amount and a plus that tops up; the whole pill leads
            to «Оплата». */}
        <Link
          to="/balance"
          data-onboarding="balance"
          aria-label={`${t('postq.dashboard.balance')}: ${t('postq.dashboard.topUp')}`}
          className="rd-liquid-glass flex h-14 min-w-0 shrink items-center gap-3 rounded-full pl-4 pr-3 transition-transform active:scale-[0.98]"
        >
          <span className="truncate whitespace-nowrap text-[20px] font-bold leading-6 text-[var(--rd-heading)]">
            {rubles == null
              ? '—'
              : `${formatAmount(rubles, Number.isInteger(rubles) ? 0 : 2)}\u00A0${currencySymbol}`}
          </span>
          <span
            aria-hidden
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors',
              softTopUp
                ? 'bg-[var(--rd-action-soft)] text-[var(--rd-on-soft)]'
                : 'bg-[var(--rd-action)] text-[var(--rd-on-action)]',
            )}
          >
            <RdIcon name="cabinet/plus" size={16} />
          </span>
        </Link>
      </div>
    </header>
  );
}

/**
 * Phones only (no burger there): theme and the outside links, at the bottom of
 * the profile.
 */
export function MobileMoreCard() {
  const { t } = useTranslation();
  const { isDark, canToggle, switchTheme } = useThemeSwitch();
  const snowEnabled = useSnowStore((state) => state.enabled);
  const toggleSnow = useSnowStore((state) => state.toggle);
  const links = [{ label: t('nav.news', 'Новости'), href: NEWS_URL }, ...USEFUL_LINKS];
  const rowClass =
    'rd-p-lg flex min-h-14 items-center justify-between gap-3 py-3 text-[var(--rd-heading)]';

  // Rows are 56px with the text centred, so 8px of card padding puts the
  // first and last labels 24px from the edge — same as on the sides.
  return (
    <section className="rd-card flex flex-col !py-2 lg:hidden">
      {canToggle && (
        <button
          type="button"
          onClick={(e) => switchTheme(e.currentTarget)}
          className={cn(rowClass, 'border-b border-[var(--rd-divider)] text-left')}
        >
          {isDark ? t('postq.more.lightTheme') : t('postq.more.darkTheme')}
          <span className="text-[var(--rd-caption)]">
            <ThemeIcon size={20} strokeWidth={2} />
          </span>
        </button>
      )}
      <div className={cn(rowClass, 'border-b border-[var(--rd-divider)]')}>
        <span>{t('postq.profile.snowTitle')}</span>
        <button
          type="button"
          role="switch"
          aria-checked={snowEnabled}
          aria-label={t('postq.profile.snowTitle')}
          onClick={toggleSnow}
          className="rd-switch !h-7 !w-12 after:!size-[22px] aria-checked:after:!translate-x-5"
        />
      </div>
      {links.map((item, i) => (
        <a
          key={item.href}
          href={item.href}
          {...externalProps(item.href)}
          className={cn(rowClass, i < links.length - 1 && 'border-b border-[var(--rd-divider)]')}
        >
          {item.label}
          <RdIcon name="cabinet/arrow-up-right" size={20} className="text-[var(--rd-caption)]" />
        </a>
      ))}
    </section>
  );
}

/**
 * Bottom bar on phones: the cabinet's main sections, as in servix — a full
 * pill with one pill-shaped lozenge sliding to the active tab — with a small
 * caption under each icon. The tab's accessible name also carries the badge.
 * Scrolling down folds it to icons only on a smaller bar; scrolling up
 * brings it back (iOS tab bar).
 */
export function MobileTabBar({ hidden }: { hidden?: boolean }) {
  const { t } = useTranslation();
  const location = useLocation();
  const { haptic } = usePlatform();
  const isKeyboardOpen = useVirtualKeyboard();
  const unread = useUnreadTickets();
  const onSupportTap = useSecretAdminTap('/admin/tickets');
  const compact = useCompactOnScroll(!(isKeyboardOpen || hidden));

  // Навигация идёт в startTransition: адрес меняется, только когда новый экран
  // отрисован. Подложка и иконка переезжают сразу по нажатию, а не ждут этого —
  // иначе на телефоне пауза, и анимация совпадает с монтированием экрана.
  const [tap, setTap] = useState<{ to: string; from: string } | null>(null);
  // Экран сменился (дошло нажатие или вернулись иначе, по логотипу) — нажатие отработало.
  const [seenPath, setSeenPath] = useState(location.pathname);
  if (seenPath !== location.pathname) {
    setSeenPath(location.pathname);
    setTap(null);
  }
  const tappedTo = tap && tap.from === location.pathname ? tap.to : null;
  const isActive = (path: string) => {
    if (tappedTo) return path === tappedTo;
    return path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);
  };

  const tabs = [
    { to: '/', label: t('nav.dashboard'), icon: 'home' as const },
    { to: '/balance', label: t('nav.payment', 'Оплата'), icon: 'card' as const },
    { to: '/support', label: t('nav.support'), icon: 'support' as const, badge: unread },
    { to: '/profile', label: t('nav.profile'), icon: null },
  ];

  const activeIndex = tabs.findIndex((tab) => isActive(tab.to));

  return (
    <nav
      aria-label={t('nav.main', 'Навигация кабинета')}
      data-compact={compact || undefined}
      className={cn(
        // Сворачивание — только transform и opacity (postq.css, .rd-tabbar):
        // размер и место панели в раскладке не меняются, кадры собирает GPU.
        'rd-tabbar fixed z-50 flex h-[var(--mobile-nav-height)] items-stretch gap-1 p-[9px] transition-opacity duration-200 lg:hidden',
        (isKeyboardOpen || hidden) && HIDDEN_UNDER_KEYBOARD,
      )}
      style={{
        bottom: 'var(--mobile-nav-offset)',
        left: 'max(16px, env(safe-area-inset-left, 0px))',
        right: 'max(16px, env(safe-area-inset-right, 0px))',
      }}
    >
      {/* Стекло с подложкой — свой слой: при сворачивании он целиком
          масштабируется от нижней кромки, а иконки над ним только сдвигаются. */}
      <div aria-hidden className="rd-tabbar__glass rd-liquid-glass pointer-events-none">
        <div className="absolute inset-2">
          {/* One lozenge that slides to the active tab (iOS tab bar), instead of
            each tab painting its own background. */}
          <span
            className={cn(
              'rd-liquid-glass__active rd-liquid-glass__slider absolute inset-y-0 left-0 rounded-full',
              activeIndex < 0 && 'opacity-0',
            )}
            style={{
              width: `calc((100% - ${(tabs.length - 1) * 4}px) / ${tabs.length})`,
              transform: `translateX(calc(${Math.max(activeIndex, 0)} * (100% + 4px)))`,
            }}
          />
        </div>
      </div>
      {tabs.map((tab, index) => {
        const active = isActive(tab.to);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            data-onboarding={tab.to === '/support' ? 'support' : undefined}
            aria-current={active ? 'page' : undefined}
            aria-label={tab.badge ? `${tab.label}: ${tab.badge}` : tab.label}
            onClick={(e) => {
              haptic.impact('light');
              if (tab.to === '/support' && onSupportTap()) {
                e.preventDefault();
                return;
              }
              if (!active) setTap({ to: tab.to, from: location.pathname });
            }}
            // Место таба от центра панели, в ширинах таба: по нему он съезжает
            // к центру, когда стекло сжимается.
            style={{ '--tab-offset': index - (tabs.length - 1) / 2 } as CSSProperties}
            className={cn(
              // Нажатие сжимает иконку, а не весь таб: ячейка широкая и
              // пустая, её масштаб только дёргал иконку вокруг далёкого центра.
              'rd-mobile-tab rd-tabbar__tab relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full',
              active
                ? 'text-[var(--rd-heading)]'
                : 'text-[var(--rd-body)] hover:text-[var(--rd-heading)]',
            )}
          >
            <span className="rd-mobile-tab__icon relative flex size-6 items-center justify-center">
              {tab.icon ? <TabIcon name={tab.icon} active={active} /> : <UserAvatar size={24} />}
              {!!tab.badge && (
                <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--rd-action)] px-1 text-[12px] font-medium leading-none text-white">
                  {tab.badge > 9 ? '9+' : tab.badge}
                </span>
              )}
            </span>
            <span
              aria-hidden
              className="rd-tabbar__label max-w-full truncate px-1 text-[11px] font-medium leading-[13px]"
            >
              {tab.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
