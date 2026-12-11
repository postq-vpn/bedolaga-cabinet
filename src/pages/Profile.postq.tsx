import { getLocalizedApiErrorMessage } from '../utils/api-error-display';
import { uiLocale } from '@/utils/uiLocale';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform } from '@/platform';
import { copyToClipboard } from '@/utils/clipboard';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useAuthStore } from '../store/auth';
import { useSnowStore } from '@/store/snow';
import { displayName } from '../utils/displayName';
import { authApi } from '../api/auth';
import { isValidEmail } from '../utils/validation';
import { useCountdown } from '../hooks/useCountdown';
import { getApiErrorMessage } from '../utils/api-error';
import { brandingApi, type EmailAuthEnabled } from '../api/branding';
import { RdIcon } from '@/components/postq/RdIcon';
import { UserAvatar } from '@/components/postq/UserAvatar';
import { useSecretAdminTap } from '@/hooks/useSecretAdminTap';
import { LoginMethods } from '@/components/postq/profile/LoginMethods';
import { EmailLinkForm } from '@/components/postq/profile/EmailLinkForm';
import { AutoDebitSection } from '@/components/postq/profile/AutoDebitSection';
import { NotificationsCard } from '@/components/postq/profile/NotificationsCard';
import { InfoCard } from '@/components/postq/profile/InfoCard';
import { ThemeIcon, useThemeSwitch } from '@/components/postq/ThemeToggle';
import { useBackHandler } from '@/components/postq/backOverride';
import { USEFUL_LINKS, externalProps } from '@/components/postq/links';
import { cn } from '@/lib/utils';
import { UI } from '../config/constants';
import { RD_FIELD as FIELD } from '@/components/postq/ui';

const DESKTOP_QUERY = '(min-width: 1024px)';
const NEWS_URL = 'https://t.me/postq_news';

/** Same 24×24 / strokeWidth=2 grid as ThemeIcon so every settings row matches. */
function BellIcon() {
  return (
    <svg
      aria-hidden
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-[var(--rd-caption)]"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function SnowflakeIcon() {
  return (
    <svg
      aria-hidden
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-[var(--rd-caption)]"
    >
      <line x1="2" x2="22" y1="12" y2="12" />
      <line x1="12" x2="12" y1="2" y2="22" />
      <path d="m20 16-4-4 4-4" />
      <path d="m4 8 4 4-4 4" />
      <path d="m16 4-4 4-4-4" />
      <path d="m8 20 4-4 4 4" />
    </svg>
  );
}

type MobileSection = 'root' | 'account' | 'notifications';

function useIsDesktop(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(DESKTOP_QUERY).matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const update = () => setMatches(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return matches;
}

export default function Profile() {
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const snowEnabled = useSnowStore((state) => state.enabled);
  const toggleSnow = useSnowStore((state) => state.toggle);
  const { isDark, canToggle, switchTheme } = useThemeSwitch();
  const isDesktop = useIsDesktop();
  const [mobileSection, setMobileSection] = useState<MobileSection>('root');

  const openMobileSection = useCallback((section: MobileSection) => {
    setMobileSection(section);
    window.scrollTo({ top: 0 });
  }, []);

  useBackHandler(!isDesktop && mobileSection !== 'root', () => openMobileSection('root'));

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Inline email change flow
  const [changeEmailStep, setChangeEmailStep] = useState<'email' | 'code' | 'success' | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [changeCode, setChangeCode] = useState('');
  const [changeError, setChangeError] = useState<string | null>(null);
  const [resendCooldown, startResendCooldown] = useCountdown();
  const [verificationResendCooldown, startVerificationResendCooldown] = useCountdown();
  const newEmailInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  // Check if email auth is enabled
  const { data: emailAuthConfig } = useQuery<EmailAuthEnabled>({
    queryKey: ['email-auth-enabled'],
    queryFn: brandingApi.getEmailAuthEnabled,
    staleTime: 60000,
  });
  const isEmailAuthEnabled = emailAuthConfig?.enabled ?? true;
  const isEmailVerificationEnabled = emailAuthConfig?.verification_enabled ?? true;

  const resendVerificationMutation = useMutation({
    mutationFn: authApi.resendVerification,
    onSuccess: () => {
      setSuccess(t('postq.authStatus.verificationResent'));
      setError(null);
      startVerificationResendCooldown(UI.RESEND_COOLDOWN_SEC);
    },
    onError: (err: unknown) => {
      setError(getLocalizedApiErrorMessage(err, t('common.error'), t));
      setSuccess(null);
    },
  });

  // Email change mutations
  const requestEmailChangeMutation = useMutation({
    mutationFn: (emailAddr: string) => authApi.requestEmailChange(emailAddr),
    onSuccess: async (data) => {
      setChangeError(null);
      if (data.expires_in_minutes === 0) {
        // Unverified email was replaced directly
        setChangeEmailStep('success');
        const updatedUser = await authApi.getMe();
        setUser(updatedUser);
      } else {
        setChangeEmailStep('code');
        startResendCooldown(UI.RESEND_COOLDOWN_SEC);
      }
    },
    onError: (err: unknown) => {
      const detail = getApiErrorMessage(err, '');
      if (detail.includes('already registered') || detail.includes('already in use')) {
        setChangeError(t('postq.authStatus.emailUsed'));
      } else if (detail.includes('same as current')) {
        setChangeError(t('postq.authStatus.sameEmail'));
      } else if (detail.includes('rate limit') || detail.includes('too many')) {
        setChangeError(t('postq.authStatus.tooManyRequests'));
      } else {
        setChangeError(getLocalizedApiErrorMessage(err, t('common.error'), t));
      }
    },
  });

  const verifyEmailChangeMutation = useMutation({
    mutationFn: (verificationCode: string) => authApi.verifyEmailChange(verificationCode),
    onSuccess: async () => {
      setChangeError(null);
      setChangeEmailStep('success');
      const updatedUser = await authApi.getMe();
      setUser(updatedUser);
      // Note: auth user lives in the zustand store, not in React Query —
      // the explicit setUser above IS the refresh. No ['user'] query exists.
    },
    onError: (err: unknown) => {
      const detail = getApiErrorMessage(err, '');
      if (detail.includes('invalid') || detail.includes('wrong')) {
        setChangeError(t('postq.authStatus.codeWrong'));
      } else if (detail.includes('expired')) {
        setChangeError(t('postq.authStatus.codeExpired'));
      } else {
        setChangeError(getLocalizedApiErrorMessage(err, t('common.error'), t));
      }
    },
  });

  // Auto-focus inputs on step change (skip on Telegram — keyboard hides bottom nav)
  const { platform: profilePlatform } = usePlatform();
  const isTelegram = profilePlatform === 'telegram';
  const logout = useAuthStore((state) => state.logout);
  const onAvatarTap = useSecretAdminTap();
  useEffect(() => {
    if (profilePlatform === 'telegram') return;
    const timer = setTimeout(() => {
      if (changeEmailStep === 'email') newEmailInputRef.current?.focus();
      else if (changeEmailStep === 'code') codeInputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, [changeEmailStep, profilePlatform]);

  const resetChangeEmail = useCallback(() => {
    setChangeEmailStep(null);
    setNewEmail('');
    setChangeCode('');
    setChangeError(null);
    startResendCooldown(0);
  }, [startResendCooldown]);

  // Auto-close success after 3s
  useEffect(() => {
    if (changeEmailStep !== 'success') return;
    const timer = setTimeout(() => resetChangeEmail(), 3000);
    return () => clearTimeout(timer);
  }, [changeEmailStep, resetChangeEmail]);

  const handleSendChangeCode = () => {
    setChangeError(null);
    if (!newEmail.trim()) {
      setChangeError(t('postq.authStatus.emailRequired'));
      return;
    }
    if (!isValidEmail(newEmail.trim())) {
      setChangeError(t('postq.authStatus.invalidEmail'));
      return;
    }
    if (user?.email && newEmail.toLowerCase().trim() === user.email.toLowerCase()) {
      setChangeError(t('postq.authStatus.sameEmail'));
      return;
    }
    requestEmailChangeMutation.mutate(newEmail.trim());
  };

  const handleVerifyChangeCode = () => {
    setChangeError(null);
    if (!changeCode.trim()) {
      setChangeError(t('profile.changeEmail.enterCode'));
      return;
    }
    if (changeCode.trim().length < 4) {
      setChangeError(t('postq.authStatus.codeWrong'));
      return;
    }
    verifyEmailChangeMutation.mutate(changeCode.trim());
  };

  const handleResendChangeCode = () => {
    if (resendCooldown > 0) return;
    requestEmailChangeMutation.mutate(newEmail.trim());
  };

  const registered = user?.created_at
    ? new Date(user.created_at).toLocaleDateString(uiLocale())
    : null;

  const copyTelegramId = async () => {
    if (!user?.telegram_id) return;
    try {
      await copyToClipboard(String(user.telegram_id));
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    } catch {
      // clipboard unavailable
    }
  };

  const userTitle = displayName(user) || (user?.username ? `@${user.username}` : user?.email);
  const userSubtitle = user?.username
    ? `@${user.username}`
    : user?.email || t('postq.profile.personalAccount');
  const needsEmailLink = isEmailAuthEnabled && Boolean(user?.telegram_id) && !user?.email;

  const accountCard = (
    <section className="rd-card rd-card--lg flex flex-col gap-6">
      <div className="flex items-center gap-4">
        {/* Hidden admin entry: five taps on the avatar (admins only). */}
        <span onClick={onAvatarTap} className="flex shrink-0 select-none">
          <UserAvatar size={56} animate="always" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="rd-h6 truncate text-[var(--rd-heading)]">{userTitle}</span>
          <span className="rd-p-md truncate text-[var(--rd-caption)]">{userSubtitle}</span>
        </div>
      </div>
      {/* Reference data as label/value rows — secondary, so compact. */}
      {(user?.telegram_id || registered) && (
        <dl className="rd-p-md flex flex-col gap-3">
          {user?.telegram_id && (
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--rd-caption)]">{t('postq.profile.telegramId')}</dt>
              {/* Same as CopyField: «Скопировано» for a second, the icon in action colour. */}
              <dd>
                <button
                  type="button"
                  onClick={copyTelegramId}
                  aria-label={t('postq.profile.copyId')}
                  title={t('postq.profile.copyId')}
                  className="flex h-5 items-center gap-2 text-[var(--rd-heading)]"
                >
                  {copied ? t('postq.dashboard.copied') : user.telegram_id}
                  <RdIcon
                    name="cabinet/copy"
                    size={16}
                    className={copied ? 'text-[var(--rd-action)]' : 'text-[var(--rd-caption)]'}
                  />
                </button>
              </dd>
            </div>
          )}
          {registered && (
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--rd-caption)]">{t('postq.profile.registeredAt')}</dt>
              <dd className="text-[var(--rd-heading)]">{registered}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );

  const loginMethodsCard = (
    <section className="rd-card rd-card--lg flex flex-col gap-6">
      <h2 className="rd-h6 text-[var(--rd-heading)]">{t('postq.profile.loginMethods')}</h2>

      {isEmailAuthEnabled && (
        <div className="flex flex-col gap-4">
          {/* Email row, same shape as the Telegram row below: name and
              address, the action as a text button on the right. */}
          <div className="flex items-start justify-between gap-4">
            <div className="rd-p-md flex min-w-0 flex-col gap-1">
              <span className="font-medium text-[var(--rd-heading)]">Email</span>
              {user?.email && (
                <span className="truncate text-[var(--rd-caption)]">
                  {user.email}
                  {!user.email_verified && isEmailVerificationEnabled && (
                    <span className="text-[var(--rd-warn-icon)]">
                      {', '}
                      {t('profile.notVerified').toLowerCase()}
                    </span>
                  )}
                </span>
              )}
            </div>
            {!user?.email && (
              <span className="rd-p-md shrink-0 text-[var(--rd-caption)]">
                {t('postq.profile.emailNotLinked')}
              </span>
            )}
            {user?.email && changeEmailStep === null && (
              <button
                type="button"
                onClick={() => setChangeEmailStep('email')}
                className="rd-p-md rd-link-action shrink-0"
              >
                {t('profile.changeEmail.button')}
              </button>
            )}
          </div>

          {user?.email ? (
            <>
              {!user.email_verified && isEmailVerificationEnabled && changeEmailStep === null && (
                <div className="flex flex-col gap-3">
                  <p className="rd-p-md text-[var(--rd-caption)]">
                    {t('postq.authStatus.verificationRequired')}
                  </p>
                  <button
                    type="button"
                    onClick={() => resendVerificationMutation.mutate()}
                    disabled={
                      verificationResendCooldown > 0 || resendVerificationMutation.isPending
                    }
                    className="rd-btn-soft self-start"
                  >
                    {verificationResendCooldown > 0
                      ? t('profile.resendIn', { seconds: verificationResendCooldown })
                      : t('profile.resendVerification')}
                  </button>
                </div>
              )}

              {changeEmailStep === 'email' && (
                <div className="flex flex-col gap-3">
                  <input
                    ref={newEmailInputRef}
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSendChangeCode();
                      }
                    }}
                    placeholder={t('postq.authStatus.newEmail')}
                    aria-label={t('postq.authStatus.newEmail')}
                    className={FIELD}
                    autoComplete="email"
                  />
                  {changeError && (
                    <p role="alert" className="rd-p-md text-[var(--rd-error-text)]">
                      {changeError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleSendChangeCode}
                      disabled={!newEmail.trim() || requestEmailChangeMutation.isPending}
                      className="rd-btn"
                    >
                      {requestEmailChangeMutation.isPending
                        ? t('common.loading')
                        : t('profile.changeEmail.sendCode')}
                    </button>
                    <button
                      type="button"
                      onClick={resetChangeEmail}
                      className="rd-p-md rd-link px-4"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              )}

              {changeEmailStep === 'code' && (
                <div className="flex flex-col gap-3">
                  <p className="rd-p-md text-[var(--rd-caption)]">
                    {t('profile.changeEmail.codeSentTo', { email: newEmail })}
                  </p>
                  <input
                    ref={codeInputRef}
                    type="text"
                    inputMode="numeric"
                    value={changeCode}
                    onChange={(e) => setChangeCode(e.target.value.replace(/\D/g, ''))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleVerifyChangeCode();
                      }
                    }}
                    placeholder={t('profile.changeEmail.verificationCode')}
                    aria-label={t('profile.changeEmail.verificationCode')}
                    maxLength={6}
                    className={FIELD}
                    autoComplete="one-time-code"
                  />
                  {changeError && (
                    <p role="alert" className="rd-p-md text-[var(--rd-error-text)]">
                      {changeError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleVerifyChangeCode}
                      disabled={!changeCode.trim() || verifyEmailChangeMutation.isPending}
                      className="rd-btn"
                    >
                      {verifyEmailChangeMutation.isPending
                        ? t('common.loading')
                        : t('profile.changeEmail.verify')}
                    </button>
                    <button
                      type="button"
                      onClick={handleResendChangeCode}
                      disabled={resendCooldown > 0 || requestEmailChangeMutation.isPending}
                      className="rd-p-md rd-link px-4 disabled:opacity-50"
                    >
                      {resendCooldown > 0
                        ? t('profile.changeEmail.resendIn', { seconds: resendCooldown })
                        : t('profile.changeEmail.resendCode')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setChangeEmailStep('email');
                        setChangeCode('');
                        setChangeError(null);
                      }}
                      className="rd-p-md rd-link px-4"
                    >
                      {t('common.back')}
                    </button>
                  </div>
                </div>
              )}

              {changeEmailStep === 'success' && (
                <p className="rd-p-md text-[var(--rd-success-text)]">
                  {t('postq.authStatus.emailChanged')}
                </p>
              )}
            </>
          ) : (
            <EmailLinkForm />
          )}

          {(error || success) && user?.email && (
            <p
              role={error ? 'alert' : 'status'}
              className={`rd-p-md ${error ? 'text-[var(--rd-error-text)]' : 'text-[var(--rd-success-text)]'}`}
            >
              {error || success}
            </p>
          )}
          <div className="h-px w-full bg-[var(--rd-divider)]" />
        </div>
      )}

      <LoginMethods telegramUsername={user?.username ?? null} />
    </section>
  );

  // Mobile: grouped settings list (Crypto Bot pattern) + dedicated sub-screens
  // for account data and notifications with native BackButton support.
  if (!isDesktop) {
    if (mobileSection === 'account') {
      return (
        <div className="flex flex-col gap-6">
          <h1 className="rd-h3 text-[var(--rd-heading)]">{t('postq.profile.accountTitle')}</h1>
          {accountCard}
          {loginMethodsCard}
          <div className="empty:hidden">
            <AutoDebitSection />
          </div>
        </div>
      );
    }

    if (mobileSection === 'notifications') {
      return (
        <div className="flex flex-col gap-6">
          <h1 className="rd-h3 text-[var(--rd-heading)]">{t('postq.profile.notifications')}</h1>
          <NotificationsCard hideTitle />
        </div>
      );
    }

    const rowClass =
      'rd-p-lg flex min-h-14 items-center justify-between gap-3 py-3 text-left text-[var(--rd-heading)]';
    const externalLinks = [{ label: t('nav.news', 'Новости'), href: NEWS_URL }, ...USEFUL_LINKS];

    return (
      <div className="flex flex-col gap-4">
        <h1 className="rd-h3 text-[var(--rd-heading)]">{t('postq.profile.title')}</h1>

        <button
          type="button"
          onClick={() => openMobileSection('account')}
          className="rd-card relative flex w-full items-center gap-4 !py-4 text-left transition-transform active:scale-[0.99]"
        >
          {needsEmailLink && (
            <span className="rd-p-sm absolute -top-3 -right-2 z-[1] rounded-full bg-[var(--rd-action-soft)] px-3 py-1 font-medium text-[var(--rd-on-soft)] shadow-[0_0_0_4px_var(--rd-page)]">
              {t('postq.profile.linkEmailPill')}
            </span>
          )}
          <span className="flex shrink-0 select-none">
            <UserAvatar size={56} animate="always" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="rd-h6 truncate text-[var(--rd-heading)]">{userTitle}</span>
            <span className="rd-p-md truncate text-[var(--rd-caption)]">{userSubtitle}</span>
          </div>
          <RdIcon
            name="cabinet/chevron-up"
            size={20}
            className="shrink-0 rotate-90 text-[var(--rd-caption)]"
          />
        </button>

        <section className="rd-card flex flex-col !py-2">
          <button
            type="button"
            onClick={() => openMobileSection('notifications')}
            className={cn(rowClass, 'border-b border-[var(--rd-divider)]')}
          >
            <span className="flex items-center gap-3">
              <BellIcon />
              {t('postq.profile.notifications')}
            </span>
            <RdIcon
              name="cabinet/chevron-up"
              size={20}
              className="shrink-0 rotate-90 text-[var(--rd-caption)]"
            />
          </button>
          {canToggle && (
            <button
              type="button"
              onClick={(e) => switchTheme(e.currentTarget)}
              className={cn(rowClass, 'border-b border-[var(--rd-divider)]')}
            >
              <span className="flex items-center gap-3">
                <span className="flex shrink-0 text-[var(--rd-caption)]">
                  <ThemeIcon size={20} strokeWidth={2} />
                </span>
                {isDark ? t('postq.more.lightTheme') : t('postq.more.darkTheme')}
              </span>
            </button>
          )}
          <div className={rowClass}>
            <span className="flex items-center gap-3">
              <SnowflakeIcon />
              {t('postq.profile.snowTitle')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={snowEnabled}
              aria-label={t('postq.profile.snowTitle')}
              onClick={toggleSnow}
              className="rd-switch !h-7 !w-12 after:!size-[22px] aria-checked:after:!translate-x-5"
            />
          </div>
        </section>

        <div className="empty:hidden">
          <InfoCard compact />
        </div>

        <section className="rd-card flex flex-col !py-2">
          {externalLinks.map((item, i) => (
            <a
              key={item.href}
              href={item.href}
              {...externalProps(item.href)}
              className={cn(
                rowClass,
                i < externalLinks.length - 1 && 'border-b border-[var(--rd-divider)]',
              )}
            >
              {item.label}
              <RdIcon
                name="cabinet/arrow-up-right"
                size={20}
                className="shrink-0 text-[var(--rd-caption)]"
              />
            </a>
          ))}
        </section>

        {!isTelegram && (
          <button
            type="button"
            onClick={logout}
            className="rd-p-md rd-link flex items-center gap-3 self-start px-4 py-2"
          >
            <RdIcon name="cabinet/log-out" size={20} />
            {t('postq.profile.logout')}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <h1 className="rd-h3 text-[var(--rd-heading)]">{t('postq.profile.title')}</h1>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="flex w-[400px] shrink-0 flex-col gap-6">
          {accountCard}
          {!isTelegram && (
            <button
              type="button"
              onClick={logout}
              className="rd-p-md rd-link flex items-center gap-3 self-start px-6 py-2"
            >
              <RdIcon name="cabinet/log-out" size={20} />
              {t('postq.profile.logout')}
            </button>
          )}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {loginMethodsCard}
          <div className="empty:hidden">
            <AutoDebitSection />
          </div>
          <NotificationsCard />
          <section className="rd-card rd-card--lg flex items-center justify-between gap-8">
            <div className="rd-p-md flex min-w-0 flex-1 flex-col gap-1">
              <span className="font-medium text-[var(--rd-heading)]">
                {t('postq.profile.snowTitle')}
              </span>
              <span className="text-[var(--rd-placeholder)]">
                {t('postq.profile.snowDescription')}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={snowEnabled}
              aria-label={t('postq.profile.snowTitle')}
              onClick={toggleSnow}
              className="rd-switch !h-7 !w-12 after:!size-[22px] aria-checked:after:!translate-x-5"
            />
          </section>
          <div className="empty:hidden">
            <InfoCard />
          </div>
        </div>
      </div>
    </div>
  );
}
