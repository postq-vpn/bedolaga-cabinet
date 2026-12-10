import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  init,
  restoreInitData,
  mountMiniApp,
  miniAppReady,
  mountViewport,
  expandViewport,
  mountSwipeBehavior,
  disableVerticalSwipes,
  mountClosingBehavior,
  disableClosingConfirmation,
  mountBackButton,
  bindThemeParamsCssVars,
  bindViewportCssVars,
  requestFullscreen,
  isFullscreen,
} from '@telegram-apps/sdk-react';
import { clearStaleSessionIfNeeded } from './utils/token';
import { installEncodingSurrogateGuard } from './utils/installEncodingSurrogateGuard';
import { getTelegramInitData } from './utils/telegramInitData';
import { useAuthStore } from './store/auth';
import { AppWithNavigator } from './AppWithNavigator';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initLogoPreload } from './api/branding';
import { checkBackendOnStartup } from './api/health';
import { getCachedFullscreenEnabled, isTelegramMobile } from './hooks/useTelegramSDK';
import { i18nReady } from './i18n';
import { themeColorsQueryOptions } from './api/themeColors';
import { applyThemeColors } from './hooks/useThemeColors';
import { readThemeColorsHint } from './utils/themeColorsHint';
import { UI } from './config/constants';
import { scheduleBootPreloaderHide } from './components/postq/bootPreloader';
import './styles/globals.css';
import { preloadTelegramAvatar } from './hooks/useUserAvatar';

// Harden the global encoders against lone UTF-16 surrogates (truncated emoji in
// backend names/remarks) BEFORE anything renders or fetches — otherwise such a
// string crashes any encodeURI/encodeURIComponent/btoa path on iOS WebKit,
// including qrcode.react's internal encodeURI. See installEncodingSurrogateGuard.
installEncodingSurrogateGuard();

// Polyfill Object.hasOwn for older iOS/Android WebViews (Safari < 15.4, old Chrome).
// @telegram-apps/sdk v3 depends on valibot which uses Object.hasOwn internally.
// Without this, init() and any launch-params retrieval below throw
// LaunchParamsRetrieveError on affected devices.
// See: https://github.com/Telegram-Mini-Apps/tma.js/issues/683
// Тело полифила берёт hasOwnProperty из прототипа заранее: автофикс biome
// (noPrototypeBuiltins) переписывает прямой вызов на Object.hasOwn(), то есть на
// вызов самого полифила — бесконечная рекурсия и падение tsc на target ниже es2022.
const objectHasOwnProperty = Object.prototype.hasOwnProperty;
const ObjectWithHasOwn = Object as { hasOwn?: (obj: object, prop: PropertyKey) => boolean };
if (typeof ObjectWithHasOwn.hasOwn !== 'function') {
  ObjectWithHasOwn.hasOwn = (obj: object, prop: PropertyKey): boolean =>
    objectHasOwnProperty.call(obj, prop);
}

// Only initialize Telegram SDK when running inside Telegram
const isTelegramEnv =
  !!(window as unknown as Record<string, unknown>).TelegramWebviewProxy ||
  location.hash.includes('tgWebApp') ||
  location.search.includes('tgWebApp');

const HMR_KEY = '__tg_sdk_initialized';
const alreadyInitialized = (window as unknown as Record<string, unknown>)[HMR_KEY] === true;

if (isTelegramEnv && !alreadyInitialized) {
  (window as unknown as Record<string, unknown>)[HMR_KEY] = true;

  try {
    init();
    restoreInitData();

    clearStaleSessionIfNeeded(getTelegramInitData());

    // Each mount in its own try/catch so one failure doesn't block others.
    // mountMiniApp() internally mounts themeParams in SDK v3,
    // so we don't call mountThemeParams() separately to avoid ConcurrentCallError.
    try {
      mountMiniApp();
    } catch {}
    try {
      bindThemeParamsCssVars();
    } catch {}
    try {
      mountSwipeBehavior();
      disableVerticalSwipes();
    } catch {}
    try {
      mountClosingBehavior();
      disableClosingConfirmation();
    } catch {}
    try {
      mountBackButton();
    } catch {}
    // Viewport must be mounted before requesting fullscreen
    mountViewport()
      .then(() => {
        bindViewportCssVars();
        expandViewport();

        // Auto-enter fullscreen if enabled in settings (mobile only)
        if (getCachedFullscreenEnabled() && isTelegramMobile()) {
          if (!isFullscreen()) {
            requestFullscreen();
          }
        }
      })
      .catch(() => {});

    miniAppReady();
  } catch {}
} else if (!isTelegramEnv) {
  // Outside Telegram — still clear stale session tokens if any
  clearStaleSessionIfNeeded(null);
}

// Bootstrap auth after the Telegram SDK is initialised so CloudStorage-backed
// refresh-token recovery can run inside initialize() (launch params + CloudStorage
// are only available post-init()).
void useAuthStore.getState().initialize();

// In parallel with auth bootstrap, eagerly check backend liveness so a dead
// backend paints the ServiceUnavailableScreen immediately instead of flashing
// the /login page first.
void checkBackendOnStartup();

// Фото из Telegram начинает качаться сейчас, а не когда появится шапка.
preloadTelegramAvatar();

if ('requestIdleCallback' in window) {
  requestIdleCallback(() => initLogoPreload());
} else {
  setTimeout(initLogoPreload, 100);
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Палитра оператора для самого первого визита: подсказки в localStorage ещё нет,
// и без ожидания первый кадр ушёл бы в цветах по умолчанию (повторные визиты
// закрывает инлайн-скрипт index.html). Ответ ставится на :root до рендера и
// попадает в подсказку. Ждём не дольше таймаута: мёртвый бэкенд не должен
// держать пустой экран, getColors на ошибке сам отдаёт дефолт.
const themeColorsReady: Promise<void> = readThemeColorsHint()
  ? Promise.resolve()
  : Promise.race([
      queryClient
        .fetchQuery(themeColorsQueryOptions())
        .then((colors) => applyThemeColors(colors))
        .catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, UI.THEME_COLORS_FIRST_PAINT_TIMEOUT_MS)),
    ]);

// Рисуем только после словарей. Локали лежат в отдельных ленивых чанках, а
// react.useSuspense выключен: без ожидания первая отрисовка на холодном кэше
// уходила с сырыми ключами (`auth.login`, `auth.email`), а ключи с инлайн-
// дефолтом — по-английски, отчего форма выглядела наполовину переведённой.
// i18nReady не реджектится и сам снимается по таймауту, так что не приехавший
// чанк даёт непереведённый текст, а не белый экран.
void Promise.all([i18nReady, themeColorsReady]).then(() => {
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Root element #root not found');
  }
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary level="app">
        <QueryClientProvider client={queryClient}>
          <AppWithNavigator />
        </QueryClientProvider>
      </ErrorBoundary>
    </React.StrictMode>,
  );
  // index.html's boot preloader: lifted once no PageLoader holds it.
  scheduleBootPreloaderHide();
});
