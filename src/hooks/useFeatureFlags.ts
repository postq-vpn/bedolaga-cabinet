import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { brandingApi } from '@/api/branding';
import { referralApi } from '@/api/referral';
import { wheelApi } from '@/api/wheel';
import { contestsApi } from '@/api/contests';
import { pollsApi } from '@/api/polls';

// Последние известные значения флагов. Пока запросы в полёте, флаги были
// undefined -> табы «Рефералы»/«Колесо» появлялись с задержкой и нижняя
// навигация прыгала на каждом холодном старте. Кэш убирает layout shift;
// при изменении флага на бэке UI догонит после ответа запроса.
const FLAGS_CACHE_KEY = 'cabinet-feature-flags';

type CachedFlags = {
  referralEnabled?: boolean;
  wheelEnabled?: boolean;
  hasContests?: boolean;
  hasPolls?: boolean;
  giftEnabled?: boolean;
};

function readFlagsCache(): CachedFlags {
  try {
    return JSON.parse(localStorage.getItem(FLAGS_CACHE_KEY) || '{}') as CachedFlags;
  } catch {
    return {};
  }
}

export function useFeatureFlags() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const cached = readFlagsCache();

  const { data: referralTerms, isFetched: referralFetched } = useQuery({
    queryKey: ['referral-terms'],
    queryFn: referralApi.getReferralTerms,
    enabled: isAuthenticated,
    staleTime: 60000,
    retry: false,
  });

  const { data: wheelConfig } = useQuery({
    queryKey: ['wheel-config'],
    queryFn: wheelApi.getConfig,
    enabled: isAuthenticated,
    staleTime: 60000,
    retry: false,
  });

  const { data: contestsCount } = useQuery({
    queryKey: ['contests-count'],
    queryFn: contestsApi.getCount,
    enabled: isAuthenticated,
    staleTime: 60000,
    retry: false,
  });

  const { data: pollsCount } = useQuery({
    queryKey: ['polls-count'],
    queryFn: pollsApi.getCount,
    enabled: isAuthenticated,
    staleTime: 60000,
    retry: false,
  });

  const { data: giftConfig, isFetched: giftFetched } = useQuery({
    queryKey: ['gift-enabled'],
    queryFn: brandingApi.getGiftEnabled,
    enabled: isAuthenticated,
    staleTime: 60000,
    retry: false,
  });

  const referralEnabled = referralTerms ? referralTerms.is_enabled : cached.referralEnabled;
  const wheelEnabled = wheelConfig ? wheelConfig.is_enabled : cached.wheelEnabled;
  const hasContests = contestsCount ? contestsCount.count > 0 : cached.hasContests;
  const hasPolls = pollsCount ? pollsCount.count > 0 : cached.hasPolls;
  const giftEnabled = giftConfig ? giftConfig.enabled : cached.giftEnabled;
  const hasAnyQueryData = Boolean(
    referralTerms || wheelConfig || contestsCount || pollsCount || giftConfig,
  );

  useEffect(() => {
    if (!hasAnyQueryData) return;
    try {
      localStorage.setItem(
        FLAGS_CACHE_KEY,
        JSON.stringify({ referralEnabled, wheelEnabled, hasContests, hasPolls, giftEnabled }),
      );
    } catch {
      // квоты/приватный режим — некритично
    }
  }, [hasAnyQueryData, referralEnabled, wheelEnabled, hasContests, hasPolls, giftEnabled]);

  return {
    referralEnabled,
    wheelEnabled,
    hasContests,
    hasPolls,
    giftEnabled,
    // Известно ли значение: из ответа (или его ошибки) либо из кэша. Главная
    // ждёт этого, чтобы баннер подарка и рефералка не появлялись позже
    // остального и не сдвигали страницу.
    giftFlagKnown: giftFetched || cached.giftEnabled !== undefined || !isAuthenticated,
    referralFlagKnown: referralFetched || cached.referralEnabled !== undefined || !isAuthenticated,
  };
}
