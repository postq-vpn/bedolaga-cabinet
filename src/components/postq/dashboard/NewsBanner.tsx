import { useTranslation } from 'react-i18next';

const NEWS_URL = 'https://t.me/postq_news';

/**
 * Компактный мобильный блок канала новостей на главной (на десктопе «Новости»
 * стоят в верхней шапке): 3D-логотип слева, заголовок с коротким описанием
 * по центру и стандартная кнопка `rd-btn-soft` справа.
 */
export function NewsBanner() {
  const { t } = useTranslation();

  return (
    <section
      aria-label={t('postq.dashboard.newsLabel')}
      className="rd-card rd-news-banner relative flex items-center gap-4 overflow-hidden !p-4 lg:hidden"
    >
      <img
        src="/redesign/cabinet/logo-3d.webp"
        alt=""
        aria-hidden
        width={64}
        height={66}
        draggable={false}
        decoding="async"
        className="pointer-events-none w-16 shrink-0 select-none drop-shadow-[0_4px_12px_rgba(255,33,129,0.28)]"
      />
      <div className="relative min-w-0 flex-1">
        <h2 className="rd-p-md font-bold text-[var(--rd-heading)]">
          {t('postq.dashboard.newsChannelTitle')}
        </h2>
        <p className="rd-p-sm text-[var(--rd-caption)]">{t('postq.dashboard.newsChannelText')}</p>
      </div>
      <a
        href={NEWS_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="rd-btn-soft relative shrink-0 !px-5 !py-3"
      >
        {t('postq.dashboard.newsAction')}
      </a>
    </section>
  );
}
