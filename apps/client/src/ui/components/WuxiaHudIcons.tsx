import type { ReactNode } from 'react';

export type NavIconKey =
  | 'inventory'
  | 'forge'
  | 'skills'
  | 'qigong'
  | 'paragon'
  | 'quests'
  | 'map'
  | 'party'
  | 'social'
  | 'endgame'
  | 'stall'
  | 'dance'
  | 'leave';

function IconSvg({
  children,
  className = 'h-5 w-5',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/**
 * 右下角江湖百阁 13 枚国风双色图标
 */
export function NavMedallionIcon({
  icon,
  className = 'h-5 w-5',
}: {
  icon: NavIconKey;
  className?: string;
}) {
  switch (icon) {
    case 'inventory':
      // 行囊包袱
      return (
        <IconSvg className={className}>
          <path d="M9 5.5c0-1.1 1.3-2 3-2s3 .9 3 2" />
          <path d="M8.5 5.5h7l1.2 2.2c2.2 1.2 3.3 3.4 3.3 6.2 0 4-3 6.6-8 6.6s-8-2.6-8-6.6c0-2.8 1.1-5 3.3-6.2l1.2-2.2Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M8.5 8.5h7" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </IconSvg>
      );
    case 'forge':
      // 百炼神锤与铁砧
      return (
        <IconSvg className={className}>
          <path d="M5 18.5h14M7.5 18.5l1-3h7l1 3" fill="currentColor" fillOpacity="0.18" />
          <path d="M6.5 12h11l-1.5 3.5H8L6.5 12Z" fill="currentColor" fillOpacity="0.22" />
          <path d="M13.5 5.2l3.8 2.2-1.8 3.1-3.8-2.2 1.8-3.1Z" fill="currentColor" fillOpacity="0.25" />
          <path d="M12.5 8.8l-3.2 2.4" />
        </IconSvg>
      );
    case 'skills':
      // 武功双刃秘籍
      return (
        <IconSvg className={className}>
          <path d="M6 18L17.5 6.5M14.5 4.5l5 5" />
          <path d="M17.5 6.5c-2.8.5-6.2 3.2-8.2 5.8l2.4 2.4c2.6-2 5.3-5.4 5.8-8.2Z" fill="currentColor" fillOpacity="0.24" />
          <path d="M5.5 15.5l3 3M4.5 19.5l1.5-1.5" />
        </IconSvg>
      );
    case 'qigong':
      // 气功盘膝周天
      return (
        <IconSvg className={className}>
          <circle cx="12" cy="6.2" r="2.1" fill="currentColor" fillOpacity="0.24" />
          <path d="M12 9.4v5.2" />
          <path d="M8.5 11.8c1.5-1.2 5.5-1.2 7 0" />
          <path d="M6.5 17.2c1.8-1.6 3.6-2.4 5.5-2.4s3.7.8 5.5 2.4c-1.8 1.4-3.7 2-5.5 2s-3.7-.6-5.5-2Z" fill="currentColor" fillOpacity="0.2" />
          <path d="M5 10.2a8 8 0 0 1 2.2-3.7M19 10.2a8 8 0 0 0-2.2-3.7" strokeWidth="1.3" />
        </IconSvg>
      );
    case 'paragon':
      // 巅峰雪峰星芒
      return (
        <IconSvg className={className}>
          <path d="M3.5 18.5L9.5 8l3.5 5.2L15.5 9.5 20.5 18.5H3.5Z" fill="currentColor" fillOpacity="0.2" />
          <path d="M12 3.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" fill="currentColor" stroke="none" />
        </IconSvg>
      );
    case 'quests':
      // 任务书卷
      return (
        <IconSvg className={className}>
          <path d="M6 5.5h10.5c1.1 0 2 .9 2 2v11c0 1.1-.9 2-2 2H6.5a2 2 0 0 1-2-2v-11c0-1.1.7-2 1.5-2Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M8.5 9.5h6.5M8.5 13h6.5M8.5 16.5h4" />
        </IconSvg>
      );
    case 'map':
      // 折扇舆图
      return (
        <IconSvg className={className}>
          <path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2v-13Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M9 4.5v13M15 6.5v13" />
          <circle cx="12" cy="11.5" r="1.4" fill="currentColor" stroke="none" />
        </IconSvg>
      );
    case 'party':
      // 组队双侠
      return (
        <IconSvg className={className}>
          <circle cx="9.2" cy="8.2" r="2.6" fill="currentColor" fillOpacity="0.2" />
          <path d="M4.2 18.5c.6-3.2 2.4-4.8 5-4.8s4.4 1.6 5 4.8" fill="currentColor" fillOpacity="0.16" />
          <circle cx="16.2" cy="9.4" r="2.1" />
          <path d="M14.8 14.3c2.4.1 4 1.4 4.7 4.2" />
        </IconSvg>
      );
    case 'social':
      // 江湖太极交谊
      return (
        <IconSvg className={className}>
          <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.16" />
          <path d="M12 3.8a4.1 4.1 0 0 1 0 8.2 4.1 4.1 0 0 0 0 8.2" />
          <circle cx="12" cy="7.9" r="1.3" fill="currentColor" stroke="none" />
          <circle cx="12" cy="16.1" r="1.3" fill="none" strokeWidth="1.2" />
        </IconSvg>
      );
    case 'endgame':
      // 风云榜旗帜与印章
      return (
        <IconSvg className={className}>
          <path d="M6.5 4v16" />
          <path d="M6.5 5h11l-2.2 4 2.2 4h-11V5Z" fill="currentColor" fillOpacity="0.24" />
          <path d="M4.5 20h4" />
        </IconSvg>
      );
    case 'stall':
      // 集市竹篷小摊
      return (
        <IconSvg className={className}>
          <path d="M4.2 9.2L6.2 4.8h11.6l2 4.4" fill="currentColor" fillOpacity="0.22" />
          <path d="M3.5 9.2c0 1.4 1.2 2.4 2.8 2.4s2.8-1 2.8-2.4c0 1.4 1.3 2.4 2.9 2.4s2.9-1 2.9-2.4c0 1.4 1.2 2.4 2.8 2.4s2.8-1 2.8-2.4" />
          <path d="M5.5 12v7.2M18.5 12v7.2M4.2 19.2h15.6M9 15.6h6" />
        </IconSvg>
      );
    case 'dance':
      // 翩然起舞
      return (
        <IconSvg className={className}>
          <circle cx="12.5" cy="5.5" r="2" fill="currentColor" fillOpacity="0.24" />
          <path d="M7.5 8.5c1.8 1.5 3.4 2 5 2 2 0 3.7-1.1 5-2.8" />
          <path d="M12.5 10.5l-1 4.2-3.5 4.3M11.5 14.7l4 1.8 1.5 3" />
          <path d="M6.2 12.2c.8 1.6 2 2.4 3.4 2.4" strokeWidth="1.3" />
        </IconSvg>
      );
    case 'leave':
      // 归隐选角门扉
      return (
        <IconSvg className={className}>
          <path d="M14.5 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8" />
          <path d="M11 12h8.5M16.5 8.8L19.8 12l-3.3 3.2" />
        </IconSvg>
      );
  }
}

export function CoinIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="8.2" fill="#e2b451" stroke="#7c5215" strokeWidth="1.4" />
      <circle cx="10" cy="10" r="6" stroke="#fff0c0" strokeWidth="0.8" strokeOpacity="0.7" />
      <rect x="7.6" y="7.6" width="4.8" height="4.8" rx="0.6" fill="#7c5215" />
    </svg>
  );
}

export function CompassZoomIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <IconSvg className={className}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15.2 15.2L19.5 19.5M8 10.5h5M10.5 8v5" />
    </IconSvg>
  );
}

export function SoundIcon({ muted, className = 'h-3.5 w-3.5' }: { muted: boolean; className?: string }) {
  return (
    <IconSvg className={className}>
      <path d="M4.5 9.5h3.2L12 5.8v12.4l-4.3-3.7H4.5V9.5Z" fill="currentColor" fillOpacity="0.2" />
      {muted ? (
        <path d="M15.5 9.5l4.2 5M19.7 9.5l-4.2 5" />
      ) : (
        <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4" />
      )}
    </IconSvg>
  );
}

export function MusicIcon({ active, className = 'h-3.5 w-3.5' }: { active: boolean; className?: string }) {
  return (
    <IconSvg className={className}>
      <path d="M9.5 17.5V6.5l8-1.8v11" />
      <circle cx="7.2" cy="17.5" r="2.3" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? '0.45' : '0'} />
      <circle cx="15.2" cy="15.7" r="2.3" fill={active ? 'currentColor' : 'none'} fillOpacity={active ? '0.45' : '0'} />
    </IconSvg>
  );
}

export function PeaceSwordIcon({ pkMode, className = 'h-3.5 w-3.5' }: { pkMode: boolean; className?: string }) {
  return pkMode ? (
    <IconSvg className={className}>
      <path d="M5 19L19 5M19 5l-5 .5M19 5l-.5 5" />
      <path d="M5 5l14 14M6.5 15l2.5 2.5M15 17.5l2.5-2.5" />
    </IconSvg>
  ) : (
    <IconSvg className={className}>
      <path d="M12 3.5l6.8 2.8v5.5c0 4.3-2.9 7.6-6.8 8.9-3.9-1.3-6.8-4.6-6.8-8.9V6.3L12 3.5Z" fill="currentColor" fillOpacity="0.22" />
      <path d="M9.2 12l2 2 3.8-4" />
    </IconSvg>
  );
}

export function PotionGourdIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <IconSvg className={className}>
      <path d="M10 3.5h4M10.5 3.5v2.2c-1.5.5-2.5 1.8-2.5 3.2 0 1 .6 2 1.5 2.5-1.6.9-2.8 2.7-2.8 4.6 0 2.7 2.3 4.5 5.3 4.5s5.3-1.8 5.3-4.5c0-1.9-1.2-3.7-2.8-4.6.9-.5 1.5-1.5 1.5-2.5 0-1.4-1-2.7-2.5-3.2V3.5" fill="currentColor" fillOpacity="0.22" />
    </IconSvg>
  );
}

export function AutoHuntIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <IconSvg className={className}>
      <path d="M6.5 17.5L17 7M14.2 6.8l3.3.2-.2 3.3" />
      <path d="M17.5 17.5L7 7M9.8 6.8l-3.3.2.2 3.3" />
      <circle cx="12" cy="12" r="2" fill="currentColor" fillOpacity="0.28" strokeWidth="1.2" />
    </IconSvg>
  );
}
