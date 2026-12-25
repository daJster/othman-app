import type { AndroidSymbol, SFSymbol } from 'expo-symbols';
import type { LucideIcon } from 'lucide-react-native';
import { Platform } from 'react-native';
import BookOpen from 'lucide-react-native/icons/book-open';
import BookOpenText from 'lucide-react-native/icons/book-open-text';
import Heart from 'lucide-react-native/icons/heart';
import HandHeart from 'lucide-react-native/icons/hand-heart';
import Headphones from 'lucide-react-native/icons/headphones';
import Lightbulb from 'lucide-react-native/icons/lightbulb';
import NotebookPen from 'lucide-react-native/icons/notebook-pen';
import Bell from 'lucide-react-native/icons/bell';
import Bookmark from 'lucide-react-native/icons/bookmark';
import Copy from 'lucide-react-native/icons/copy';
import Calendar from 'lucide-react-native/icons/calendar';
import CalendarCheck from 'lucide-react-native/icons/calendar-check';
import Camera from 'lucide-react-native/icons/camera';
import ChartLine from 'lucide-react-native/icons/chart-line';
import Check from 'lucide-react-native/icons/check';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import CircleAlert from 'lucide-react-native/icons/circle-alert';
import CircleCheck from 'lucide-react-native/icons/circle-check';
import CircleChevronsRight from 'lucide-react-native/icons/circle-chevrons-right';
import CircleQuestionMark from 'lucide-react-native/icons/circle-question-mark';
import CircleSlash from 'lucide-react-native/icons/circle-slash';
import CircleX from 'lucide-react-native/icons/circle-x';
import Clock from 'lucide-react-native/icons/clock';
import ClockCheck from 'lucide-react-native/icons/clock-check';
import ExternalLink from 'lucide-react-native/icons/external-link';
import Eye from 'lucide-react-native/icons/eye';
import EyeOff from 'lucide-react-native/icons/eye-off';
import FileText from 'lucide-react-native/icons/file-text';
import Flame from 'lucide-react-native/icons/flame';
import Globe from 'lucide-react-native/icons/globe';
import GraduationCap from 'lucide-react-native/icons/graduation-cap';
import House from 'lucide-react-native/icons/house';
import Inbox from 'lucide-react-native/icons/inbox';
import Info from 'lucide-react-native/icons/info';
import Languages from 'lucide-react-native/icons/languages';
import Layers from 'lucide-react-native/icons/layers';
import LogOut from 'lucide-react-native/icons/log-out';
import MapPin from 'lucide-react-native/icons/map-pin';
import Menu from 'lucide-react-native/icons/menu';
import Minus from 'lucide-react-native/icons/minus';
import Monitor from 'lucide-react-native/icons/monitor';
import Moon from 'lucide-react-native/icons/moon';
import Palette from 'lucide-react-native/icons/palette';
import Pause from 'lucide-react-native/icons/pause';
import Pencil from 'lucide-react-native/icons/pencil';
import Play from 'lucide-react-native/icons/play';
import Plus from 'lucide-react-native/icons/plus';
import Search from 'lucide-react-native/icons/search';
import Send from 'lucide-react-native/icons/send';
import Star from 'lucide-react-native/icons/star';
import Sun from 'lucide-react-native/icons/sun';
import SunMoon from 'lucide-react-native/icons/sun-moon';
import Target from 'lucide-react-native/icons/target';
import Trash from 'lucide-react-native/icons/trash';
import User from 'lucide-react-native/icons/user';
import Users from 'lucide-react-native/icons/users';
import Video from 'lucide-react-native/icons/video';
import Volume2 from 'lucide-react-native/icons/volume-2';
import X from 'lucide-react-native/icons/x';
import { useResolveClassNames } from 'uniwind';
import type { IconName } from '@/core/config';

/**
 * Icon registry.
 *
 * `core` declares logical names as strings (it may not import components), and
 * this file binds them to Lucide components. Lucide draws one stroked icon set
 * on web, iOS and Android, so an icon looks the same everywhere — the icon-font
 * and SF Symbol branches are gone.
 *
 * Imports are **subpath** imports (`lucide-react-native/icons/house`), not the
 * package barrel. The barrel re-exports every icon and pulls thousands of
 * modules into the Metro graph for the thirty we use.
 *
 * `satisfies` makes the table exhaustive: adding a name in
 * `core/config/types.ts` without a mapping here is a compile error instead of a
 * blank square on device.
 *
 * The native tab bar is the one exception. `NativeTabs` renders platform icons
 * itself and cannot host an arbitrary component, so `TAB_GLYPHS` keeps the SF
 * Symbol / Material Symbol names for the four tab roots only.
 */
const ICON_COMPONENTS = {
  'book-open': BookOpen,
  'chart-line': ChartLine,
  'check-circle': CircleCheck,
  'external-link': ExternalLink,
  'file-text': FileText,
  video: Video,
  home: House,
  user: User,
  'alert-circle': CircleAlert,
  inbox: Inbox,
  bell: Bell,
  calendar: Calendar,
  'calendar-check': CalendarCheck,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'circle-chevrons-right': CircleChevronsRight,
  'circle-question': CircleQuestionMark,
  'circle-slash': CircleSlash,
  'circle-x': CircleX,
  clock: Clock,
  'clock-check': ClockCheck,
  'graduation-cap': GraduationCap,
  'map-pin': MapPin,
  users: Users,
  palette: Palette,
  'sun-moon': SunMoon,
  languages: Languages,
  globe: Globe,
  camera: Camera,
  info: Info,
  logout: LogOut,
  check: Check,
  flame: Flame,
  monitor: Monitor,
  moon: Moon,
  send: Send,
  star: Star,
  sun: Sun,
  target: Target,
  plus: Plus,
  minus: Minus,
  trash: Trash,
  bookmark: Bookmark,
  menu: Menu,
  search: Search,
  layers: Layers,
  pencil: Pencil,
  headphones: Headphones,
  'book-open-text': BookOpenText,
  'notebook-pen': NotebookPen,
  copy: Copy,
  volume: Volume2,
  play: Play,
  pause: Pause,
  heart: Heart,
  lightbulb: Lightbulb,
  'hand-heart': HandHeart,
  close: X,
  eye: Eye,
  'eye-off': EyeOff,
} satisfies Readonly<Record<IconName, LucideIcon>>;

/** `text-` class per intent, so callers do not have to know the prefix. */
const TONE_CLASS = {
  foreground: 'text-foreground',
  muted: 'text-muted-foreground',
  primary: 'text-primary',
  'primary-foreground': 'text-primary-foreground',
  brass: 'text-brass',
  success: 'text-success',
  warning: 'text-warning',
  info: 'text-info',
  destructive: 'text-destructive',
  parchment: 'text-parchment',
} as const;

export type IconTone = keyof typeof TONE_CLASS;

type TabGlyph = { ios: SFSymbol; mdSymbol: AndroidSymbol };

/**
 * Native tab glyphs.
 *
 * Only the four tab roots can appear here. Keeping this table separate from
 * `ICON_COMPONENTS` states the platform constraint instead of pretending Lucide
 * can render inside `NativeTabs`.
 */
const TAB_GLYPHS = {
  home: { ios: 'house', mdSymbol: 'home' },
  'book-open': { ios: 'book', mdSymbol: 'menu_book' },
  video: { ios: 'video', mdSymbol: 'videocam' },
  user: { ios: 'person', mdSymbol: 'person' },
} satisfies Partial<Record<IconName, TabGlyph>>;

/**
 * Platform glyph names for a logical tab icon.
 *
 * Throws for a name outside the tab table: a missing native glyph is a
 * programming error, and failing loudly is better than a blank tab.
 */
export function getIconGlyph(name: IconName): TabGlyph {
  const glyph = (TAB_GLYPHS as Partial<Record<IconName, TabGlyph>>)[name];

  if (!glyph) {
    throw new Error(`No native tab glyph registered for "${name}"`);
  }

  return glyph;
}

export type IconProps = {
  name: IconName;
  size?: number;
  tone?: IconTone;
};

export function Icon({ name, size = 20, tone = 'foreground' }: IconProps) {
  const Component = ICON_COMPONENTS[name];
  const { color } = useResolveClassNames(TONE_CLASS[tone]);

  return (
    <Component
      color={color}
      size={size}
      strokeWidth={1.8}
      // React Native props only: on web Lucide renders a raw `<svg>` and both
      // leak to the DOM as unknown attributes (dev warnings). `aria-hidden`
      // below is the web equivalent and stays on every platform. The object is
      // conditional rather than undefined-valued because React warns on a key
      // that exists at all, even when its value is undefined.
      {...(NATIVE_HIDDEN as Record<string, unknown>)}
      {...({ 'aria-hidden': true } as Record<string, unknown>)}
    />
  );
}

const NATIVE_HIDDEN =
  Platform.OS === 'web'
    ? {}
    : {
        accessible: false,
        importantForAccessibility: 'no-hide-descendants' as const,
      };
