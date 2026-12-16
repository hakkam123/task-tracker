import {
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu as MenuIcon,
  Moon,
  Settings,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { initials } from '@/lib/format';
import { useMascotMood, type Mood } from '@/lib/mascot';
import { useOnline } from '@/lib/online';
import { useAuthMutations, useMe, useSettingsMutation, useSummary } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { Azrael } from './Azrael';
import { useToast } from './toast';
import { CountBadge, cx, IconButton, Menu, MenuItem } from './ui';

export const INDONESIA_TZ = [
  { value: 'Asia/Jakarta', label: 'WIB · Jakarta' },
  { value: 'Asia/Makassar', label: 'WITA · Makassar' },
  { value: 'Asia/Jayapura', label: 'WIT · Jayapura' },
];

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: ReactNode;
  soon?: boolean;
}

const TIPS = [
  <>
    Kirim <b>besok jam 3 rapat #kerja</b> ke bot. Aku yang catat.
  </>,
  <>
    Tulis <b>!tinggi</b> biar aku tahu itu penting.
  </>,
  <>
    Balas reminder dengan <b>snooze 1j</b> kalau belum sempat.
  </>,
];

/** Azrael in the sidebar: always on screen, so every reaction (a task done anywhere) shows up here. */
function Buddy() {
  const { data: s } = useSummary();
  const c = s?.counts;
  const base: Mood = !c ? 'idle' : c.overdue > 0 ? 'alert' : c.pending === 0 ? 'sleep' : 'idle';
  const { mood, nonce } = useMascotMood(base);
  const [tip] = useState(() => Math.floor(Math.random() * TIPS.length));

  const line =
    mood === 'celebrate' ? (
      <>Yeay, satu beres!</>
    ) : c && c.overdue > 0 ? (
      <>
        Psst, ada <b>{c.overdue}</b> yang lewat tenggat.
      </>
    ) : c && c.pending === 0 ? (
      <>Kosong. Aku tidur dulu ya.</>
    ) : (
      TIPS[tip]
    );

  return (
    <div className="relative mx-3 mb-3 flex items-end gap-1">
      <Azrael key={nonce} mood={mood} size={76} follow className="shrink-0" />
      <p className="sticker relative mb-8 flex-1 rounded-2xl rounded-bl-sm px-3 py-2 text-xs leading-snug text-fg" aria-live="polite">
        {line}
      </p>
    </div>
  );
}

function Sidebar({ collapsed, onCollapse, onNavigate }: { collapsed: boolean; onCollapse?: () => void; onNavigate?: () => void }) {
  const { data: summary } = useSummary();
  const overdue = summary?.counts.overdue ?? 0;
  const inbox = summary?.counts.inbox ?? 0;

  const items: NavItem[] = [
    { to: '/', label: 'Dashboard', icon: <LayoutDashboard className="size-5" /> },
    {
      to: '/tasks',
      label: 'Tasks',
      icon: <ListTodo className="size-5" />,
      badge: overdue > 0 ? <CountBadge tone="red">{overdue}</CountBadge> : inbox > 0 ? <CountBadge tone="muted">{inbox}</CountBadge> : null,
    },
    { to: '/projects', label: 'Projects', icon: <FolderKanban className="size-5" /> },
    { to: '/calendar', label: 'Calendar', icon: <CalendarDays className="size-5" /> },
    { to: '/settings', label: 'Settings', icon: <Settings className="size-5" /> },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className={cx('flex h-20 items-center gap-2.5 px-5', collapsed && 'justify-center px-0')}>
        <img src="/favicon.svg" alt="" className="size-11 shrink-0 rounded-full border-2 border-ink" />
        {!collapsed && (
          <div className="min-w-0 leading-none">
            <p className="text-2xl font-extrabold tracking-tight text-fg">azrael</p>
            <p className="mt-1 inline-block -rotate-2 rounded-md border-2 border-ink bg-sun px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-on-accent uppercase">
              task tracker
            </p>
          </div>
        )}
        {onCollapse && !collapsed && (
          <IconButton label="Ciutkan sidebar" className="ml-auto" onClick={onCollapse}>
            <ChevronsLeft className="size-5" />
          </IconButton>
        )}
      </div>
      {onCollapse && collapsed && (
        <IconButton label="Lebarkan sidebar" className="mx-auto mb-2" onClick={onCollapse}>
          <ChevronsRight className="size-5" />
        </IconButton>
      )}

      <nav className="flex-1 overflow-y-auto px-3 py-2" aria-label="Navigasi utama">
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li key={item.to}>
              {item.soon ? (
                <span
                  className={cx('flex h-11 cursor-not-allowed items-center gap-3 rounded-xl px-3 text-[15px] font-semibold text-muted/70', collapsed && 'justify-center')}
                  title={`${item.label} (segera)`}
                >
                  {item.icon}
                  {!collapsed && (
                    <>
                      {item.label}
                      <span className="ml-auto rounded-md border-2 border-dashed border-muted/60 px-1.5 text-[10px] font-bold uppercase">segera</span>
                    </>
                  )}
                </span>
              ) : (
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    cx(
                      'flex h-11 items-center gap-3 rounded-xl border-2 px-3 text-[15px] font-bold transition-[background-color,transform] duration-150',
                      collapsed && 'justify-center',
                      isActive ? 'border-ink bg-sun text-on-accent shadow-[3px_3px_0_var(--shadow)]' : 'border-transparent text-fg hover:bg-surface-2',
                    )
                  }
                >
                  {item.icon}
                  {!collapsed && (
                    <>
                      <span>{item.label}</span>
                      {item.badge && <span className="ml-auto">{item.badge}</span>}
                    </>
                  )}
                </NavLink>
              )}
            </li>
          ))}
        </ul>
      </nav>

      {!collapsed && <Buddy />}
    </div>
  );
}

function Header({ onOpenNav }: { onOpenNav: () => void }) {
  const { data: me } = useMe();
  const { theme, toggle } = useTheme();
  const saveSettings = useSettingsMutation();
  const { logout } = useAuthMutations();
  const navigate = useNavigate();
  const toast = useToast();
  const online = useOnline();

  const tz = me?.timezone ?? 'Asia/Jakarta';
  const options = INDONESIA_TZ.some((o) => o.value === tz) ? INDONESIA_TZ : [...INDONESIA_TZ, { value: tz, label: tz }];

  return (
    <header className="sticky top-0 z-20 flex h-18 items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
      <IconButton label="Buka menu" className="lg:hidden" onClick={onOpenNav}>
        <MenuIcon className="size-5" />
      </IconButton>
      {!online && (
        <span className="sticker-sm flex items-center gap-2 bg-surface-2 px-3 py-1.5 text-xs font-bold text-fg" role="status">
          <WifiOff className="size-4" aria-hidden /> Offline · data terakhir, hanya baca
        </span>
      )}
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <label className="sr-only" htmlFor="tz">
          Zona waktu
        </label>
        <select
          id="tz"
          value={tz}
          disabled={!online}
          onChange={(e) =>
            saveSettings.mutate({ timezone: e.target.value }, { onSuccess: () => toast.success('Zona waktu diperbarui'), onError: toast.error })
          }
          className="sticker-sm h-10 cursor-pointer bg-surface px-2.5 text-sm font-bold text-fg focus:outline-none"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={toggle}
          aria-label={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
          title={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
          className="sticker-sm press flex size-10 cursor-pointer items-center justify-center bg-surface text-fg"
        >
          {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
        <Menu
          trigger={(p) => (
            <button
              type="button"
              {...p}
              aria-label="Menu akun"
              className="sticker-sm press flex size-10 cursor-pointer items-center justify-center rounded-full bg-grape text-sm font-extrabold text-on-accent"
            >
              {initials(me?.name ?? '?')}
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="border-b-2 border-ink px-3.5 pt-1 pb-2.5">
                <p className="text-sm font-extrabold text-fg">{me?.name}</p>
                <p className="truncate text-xs text-muted">{me?.email}</p>
              </div>
              <MenuItem
                icon={<Settings className="size-4" />}
                onClick={() => {
                  close();
                  navigate('/settings');
                }}
              >
                Settings
              </MenuItem>
              <MenuItem
                danger
                icon={<LogOut className="size-4" />}
                onClick={() => {
                  close();
                  logout.mutate(undefined, { onSettled: () => navigate('/login') });
                }}
              >
                Keluar
              </MenuItem>
            </>
          )}
        </Menu>
      </div>
    </header>
  );
}

export function Layout() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebar') === 'collapsed');
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => localStorage.setItem('sidebar', collapsed ? 'collapsed' : 'open'), [collapsed]);
  useEffect(() => setMobileOpen(false), [location.pathname]);

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">
        Lompat ke konten
      </a>
      <aside className={cx('sticky top-0 hidden h-dvh shrink-0 p-3 pr-0 transition-[width] duration-200 lg:block', collapsed ? 'w-24' : 'w-72')}>
        <div className="sticker h-full overflow-hidden">
          <Sidebar collapsed={collapsed} onCollapse={() => setCollapsed((c) => !c)} />
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-[#1f1b2e]/45" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="sticker relative m-2 h-[calc(100%-1rem)] w-72" aria-label="Menu">
            <IconButton label="Tutup menu" className="absolute top-5 right-3" onClick={() => setMobileOpen(false)}>
              <X className="size-5" />
            </IconButton>
            <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenNav={() => setMobileOpen(true)} />
        <main id="main" className="flex-1 px-4 pt-2 pb-10 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
