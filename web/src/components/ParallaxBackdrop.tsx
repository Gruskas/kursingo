import {
  IconActivity,
  IconCalendar,
  IconCode,
  IconDumbbell,
  IconGlobe,
  IconMusic,
  IconPalette,
  IconSparkles,
  IconUtensils,
} from '@/components/design-system/icons';

export function ScrollProgressBar() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2.5px] bg-transparent"
    >
      <div
        data-scroll-progress=""
        className="h-full w-full origin-left scale-x-0 bg-gradient-to-r from-brand-500 via-brand-400 to-indigo-400 dark:from-brand-500 dark:via-brand-400 dark:to-violet-300 opacity-90 will-change-transform"
      />
    </div>
  );
}

export function HomeParallaxBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[1] overflow-hidden select-none"
    >
      <div
        data-parallax-el=""
        data-parallax-speed="0.24"
        data-parallax-x="-0.03"
        className="parallax-el absolute -left-28 top-[1.5%] h-[32rem] w-[32rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.30)_0%,rgba(139,92,246,0.12)_48%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.28)_0%,rgba(120,88,255,0.09)_46%,transparent_72%)] blur-2xl"
      />

      <div
        data-parallax-el=""
        data-parallax-speed="0.30"
        data-parallax-x="0.04"
        className="parallax-el absolute -right-36 top-[14%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(99,102,241,0.26)_0%,rgba(56,189,248,0.11)_48%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(99,102,241,0.24)_0%,rgba(120,88,255,0.08)_48%,transparent_72%)] blur-3xl"
      />

      <div
        data-parallax-el=""
        data-parallax-speed="0.26"
        data-parallax-x="0.035"
        className="parallax-el absolute -left-32 top-[41%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(139,92,246,0.28)_0%,rgba(232,121,249,0.10)_50%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(139,92,246,0.24)_0%,rgba(217,70,239,0.07)_50%,transparent_74%)] blur-3xl"
      />

      <div
        data-parallax-el=""
        data-parallax-speed="0.32"
        data-parallax-x="-0.035"
        className="parallax-el absolute -right-28 top-[66%] h-[36rem] w-[36rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.28)_0%,rgba(56,189,248,0.12)_50%,transparent_74%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.26)_0%,rgba(56,189,248,0.08)_48%,transparent_72%)] blur-3xl"
      />

      <div
        data-parallax-el=""
        data-parallax-speed="0.20"
        data-parallax-x="0.025"
        className="parallax-el absolute left-[4%] top-[85%] h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(circle,rgba(109,74,255,0.26)_0%,rgba(157,138,255,0.11)_50%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(120,88,255,0.24)_0%,rgba(167,150,255,0.07)_50%,transparent_72%)] blur-2xl"
      />

      <svg
        data-parallax-el=""
        data-parallax-speed="0.18"
        data-parallax-x="-0.02"
        data-parallax-rotate="16"
        className="parallax-el absolute -right-20 top-[2%] h-[22rem] w-[22rem] text-brand-500/38 dark:text-brand-400/22 hidden sm:block"
        viewBox="0 0 320 320"
        fill="none"
      >
        <circle cx="160" cy="160" r="148" stroke="currentColor" strokeWidth="1.35" strokeDasharray="6 8" />
        <circle cx="160" cy="160" r="108" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.75" />
        <circle cx="160" cy="160" r="64" stroke="currentColor" strokeWidth="1.25" strokeDasharray="3 6" strokeOpacity="0.65" />
        <circle cx="268" cy="160" r="4.5" fill="currentColor" fillOpacity="0.8" />
        <circle cx="96" cy="70" r="3.5" fill="currentColor" fillOpacity="0.65" />
      </svg>

      <svg
        data-parallax-el=""
        data-parallax-speed="0.22"
        data-parallax-x="0.025"
        className="parallax-el absolute left-4 lg:left-8 top-[14%] h-44 w-44 text-brand-500/42 dark:text-brand-400/24 hidden md:block"
        viewBox="0 0 160 160"
        fill="none"
      >
        <pattern id="kursingo-dots-1" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.9" fill="currentColor" />
        </pattern>
        <rect width="160" height="160" fill="url(#kursingo-dots-1)" />
      </svg>

      <div
        data-parallax-el=""
        data-parallax-speed="0.28"
        data-parallax-x="-0.03"
        data-parallax-rotate="-24"
        className="parallax-el absolute right-[2%] top-[26.5%] h-36 w-36 rounded-[2rem] border border-brand-400/50 dark:border-brand-400/24 bg-gradient-to-br from-brand-200/50 via-brand-100/25 to-transparent dark:from-brand-500/12 dark:via-transparent shadow-xs hidden lg:block"
      />

      <svg
        data-parallax-el=""
        data-parallax-speed="0.21"
        data-parallax-x="0.025"
        data-parallax-rotate="-18"
        className="parallax-el absolute -left-24 top-[39%] h-[24rem] w-[24rem] text-brand-500/35 dark:text-brand-400/20 hidden sm:block"
        viewBox="0 0 360 360"
        fill="none"
      >
        <circle cx="180" cy="180" r="164" stroke="currentColor" strokeWidth="1.35" />
        <circle cx="180" cy="180" r="118" stroke="currentColor" strokeWidth="1.25" strokeDasharray="5 9" />
        <circle cx="180" cy="16" r="4.5" fill="currentColor" fillOpacity="0.8" />
      </svg>

      <svg
        data-parallax-el=""
        data-parallax-speed="0.24"
        data-parallax-x="-0.02"
        className="parallax-el absolute right-4 lg:right-10 top-[53%] h-48 w-40 text-brand-500/40 dark:text-brand-400/22 hidden md:block"
        viewBox="0 0 140 180"
        fill="none"
      >
        <pattern id="kursingo-dots-2" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.9" fill="currentColor" />
        </pattern>
        <rect width="140" height="180" fill="url(#kursingo-dots-2)" />
      </svg>

      <div
        data-parallax-el=""
        data-parallax-speed="0.27"
        data-parallax-x="0.03"
        data-parallax-rotate="28"
        className="parallax-el absolute left-[2.5%] top-[69%] h-32 w-32 rounded-[1.75rem] border border-brand-400/48 dark:border-brand-400/24 bg-gradient-to-tr from-brand-200/48 via-brand-100/20 to-transparent dark:from-brand-500/14 dark:via-transparent shadow-xs hidden lg:block"
      />

      <svg
        data-parallax-el=""
        data-parallax-speed="0.19"
        data-parallax-x="-0.02"
        data-parallax-rotate="14"
        className="parallax-el absolute -right-20 top-[81%] h-[20rem] w-[20rem] text-brand-500/35 dark:text-brand-400/20 hidden sm:block"
        viewBox="0 0 300 300"
        fill="none"
      >
        <circle cx="150" cy="150" r="136" stroke="currentColor" strokeWidth="1.35" strokeDasharray="4 7" />
        <circle cx="150" cy="150" r="92" stroke="currentColor" strokeWidth="1.25" />
      </svg>

      <svg
        data-parallax-el=""
        data-parallax-speed="-0.22"
        data-parallax-rotate="35"
        className="parallax-el absolute left-[10%] top-[9.5%] h-6 w-6 text-brand-500/50 dark:text-brand-400/45 hidden md:block"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
      </svg>
      <svg
        data-parallax-el=""
        data-parallax-speed="0.34"
        data-parallax-rotate="-30"
        className="parallax-el absolute right-[9%] top-[34%] h-5 w-5 text-brand-500/45 dark:text-brand-400/45 hidden lg:block"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
      </svg>
      <svg
        data-parallax-el=""
        data-parallax-speed="-0.20"
        data-parallax-rotate="40"
        className="parallax-el absolute left-[8%] top-[61.5%] h-5 w-5 text-brand-500/45 dark:text-brand-400/45 hidden lg:block"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
      </svg>
      <svg
        data-parallax-el=""
        data-parallax-speed="0.30"
        data-parallax-rotate="-35"
        className="parallax-el absolute right-[10%] top-[88%] h-6 w-6 text-brand-500/48 dark:text-brand-400/45 hidden md:block"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
      </svg>
    </div>
  );
}

const MEDALLIONS = [
  {
    key: 'music',
    label: 'Muzyka',
    position: 'left-[2.5%] 2xl:left-[4.5%] top-[4.5%]',
    speed: '-0.16',
    x: '0.015',
    rotate: '-12',
    before: false,
    icon: <IconMusic className="h-5 w-5" />,
  },
  {
    key: 'sport',
    label: 'Sport',
    position: 'right-[2.5%] 2xl:right-[4.5%] top-[7%]',
    speed: '0.32',
    x: '-0.015',
    rotate: '11',
    before: true,
    icon: <IconDumbbell className="h-5 w-5" />,
  },
  {
    key: 'ceramics',
    label: 'Ceramika',
    position: 'right-5 2xl:right-[3%] top-[19.5%]',
    speed: '-0.14',
    x: '-0.01',
    rotate: '-10',
    before: true,
    icon: <IconPalette className="h-5 w-5" />,
  },
  {
    key: 'languages',
    label: 'Języki',
    position: 'left-5 2xl:left-[3%] top-[29.5%]',
    speed: '0.34',
    x: '0.01',
    rotate: '12',
    before: false,
    icon: <IconGlobe className="h-5 w-5" />,
  },
  {
    key: 'coding',
    label: 'Kodowanie',
    position: 'right-5 2xl:right-[3%] top-[42.5%]',
    speed: '-0.16',
    x: '-0.01',
    rotate: '10',
    before: true,
    icon: <IconCode className="h-5 w-5" />,
  },
  {
    key: 'dance',
    label: 'Taniec',
    position: 'left-5 2xl:left-[3%] top-[55%]',
    speed: '0.30',
    x: '0.01',
    rotate: '-12',
    before: false,
    icon: <IconActivity className="h-5 w-5" />,
  },
  {
    key: 'workshops',
    label: 'Warsztaty',
    position: 'right-5 2xl:right-[3%] top-[66%]',
    speed: '-0.14',
    x: '-0.01',
    rotate: '13',
    before: true,
    icon: <IconUtensils className="h-5 w-5" />,
  },
  {
    key: 'calendar',
    label: 'Harmonogram',
    position: 'left-5 2xl:left-[3%] top-[78.5%]',
    speed: '0.28',
    x: '0.01',
    rotate: '-10',
    before: false,
    icon: <IconCalendar className="h-5 w-5" />,
  },
  {
    key: 'sparkles',
    label: 'Nowe pasje',
    position: 'right-5 2xl:right-[3%] top-[89%]',
    speed: '-0.14',
    x: '-0.01',
    rotate: '14',
    before: true,
    icon: <IconSparkles className="h-5 w-5" />,
  },
];

export function HomeParallaxMedallions() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[2] overflow-hidden select-none"
    >
      {MEDALLIONS.map((item) => {
        const alwaysVisible = item.key === 'music' || item.key === 'sport';
        const labelClass = alwaysVisible
          ? 'parallax-motif-label'
          : 'parallax-motif-label hidden 2xl:inline';
        const lineClass = alwaysVisible
          ? 'parallax-motif-line'
          : 'parallax-motif-line hidden 2xl:block';

        return (
          <div
            key={item.key}
            data-parallax-el=""
            data-parallax-speed={item.speed}
            data-parallax-x={item.x}
            data-parallax-rotate={item.rotate}
            className={`parallax-el parallax-motif absolute ${item.position} hidden xl:flex`}
          >
            {item.before ? (
              <>
                <span className={labelClass}>{item.label}</span>
                <span className={`${lineClass} rotate-180`} />
                <span className="parallax-motif-icon">{item.icon}</span>
              </>
            ) : (
              <>
                <span className="parallax-motif-icon">{item.icon}</span>
                <span className={lineClass} />
                <span className={labelClass}>{item.label}</span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
