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
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import avatarUrl from '@mascot/avatar.svg';
import { initials } from '@/lib/format';
import { useAuthMutations, useMe, useSettingsMutation, useSummary } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { useToast } from './toast';
import { CountBadge, cx, IconButton, Menu, MenuItem } from './ui';

export const INDONESIA_TZ = [
  { value: 'Asia/Jakarta', label: 'WIB · Asia/Jakarta' },
  { value: 'Asia/Makassar', label: 'WITA · Asia/Makassar' },
  { value: 'Asia/Jayapura', label: 'WIT · Asia/Jayapura' },
];

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: ReactNode;
  soon?: boolean;
}

function Sidebar({ collapsed, onCollapse, onNavigate }: { collapsed: boolean; onCollapse?: () => void; onNavigate?: () => void }) {
  const { data: summary } = useSummary();
  const overdue = summary?.counts.overdue ?? 0;
  const inbox = summary?.counts.inbox ?? 0;

  const sections: { title: string; items: NavItem[] }[] = [
    {
      title: 'Utama',
      items: [
        { to: '/', label: 'Dashboard', icon: <LayoutDashboard className="size-5" /> },
        {
          to: '/tasks',
          label: 'Tasks',
          icon: <ListTodo className="size-5" />,
          badge: overdue > 0 ? <CountBadge tone="red">{overdue}</CountBadge> : inbox > 0 ? <CountBadge tone="muted">{inbox}</CountBadge> : null,
        },
        { to: '/projects', label: 'Projects', icon: <FolderKanban className="size-5" /> },
        { to: '/calendar', label: 'Calendar', icon: <CalendarDays className="size-5" />, soon: true },
      ],
    },
    { title: 'Akun', items: [{ to: '/settings', label: 'Settings', icon: <Settings className="size-5" /> }] },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className={cx('flex h-18 items-center gap-3 px-5', collapsed && 'justify-center px-0')}>
        <img src={avatarUrl} alt="" className="size-10 shrink-0" />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="text-lg font-extrabold tracking-tight text-brand-700 dark:text-brand-300">Azrael</p>
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">task tracker</p>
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

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-2" aria-label="Navigasi utama">
        {sections.map((s) => (
          <div key={s.title}>
            {!collapsed && (
              <p className="mb-2 flex items-center gap-3 px-3 text-xs font-semibold uppercase tracking-wider text-muted">
                {s.title}
                <span className="h-px flex-1 bg-line" />
              </p>
            )}
            <ul className="space-y-1">
              {s.items.map((item) => (
                <li key={item.to}>
                  {item.soon ? (
                    <span
                      className={cx('flex h-11 cursor-not-allowed items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted/60', collapsed && 'justify-center')}
                      title={`${item.label} (segera)`}
                    >
                      {item.icon}
                      {!collapsed && (
                        <>
                          {item.label}
                          <span className="ml-auto rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">Segera</span>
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
                          'flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-150',
                          collapsed && 'justify-center',
                          isActive
                            ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25'
                            : 'text-fg hover:bg-surface-2',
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
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="m-3 rounded-2xl bg-brand-50 p-4 text-xs text-brand-900 dark:bg-brand-900/30 dark:text-brand-200">
          <p className="font-semibold">Tips</p>
          <p className="mt-1 leading-relaxed">
            Kirim <span className="font-mono">besok jam 3 sore laporan #kerja</span> ke bot Telegram untuk menambah task dari mana saja.
          </p>
        </div>
      )}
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

  const tz = me?.timezone ?? 'Asia/Jakarta';
  const options = INDONESIA_TZ.some((o) => o.value === tz) ? INDONESIA_TZ : [...INDONESIA_TZ, { value: tz, label: tz }];

  return (
    <header className="sticky top-0 z-20 flex h-18 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur sm:px-6">
      <IconButton label="Buka menu" className="lg:hidden" onClick={onOpenNav}>
        <MenuIcon className="size-5" />
      </IconButton>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <label className="sr-only" htmlFor="tz">
          Zona waktu
        </label>
        <select
          id="tz"
          value={tz}
          onChange={(e) =>
            saveSettings.mutate(
              { timezone: e.target.value },
              { onSuccess: () => toast.success('Zona waktu diperbarui'), onError: toast.error },
            )
          }
          className="h-10 cursor-pointer rounded-xl border border-line bg-surface px-3 text-sm font-medium text-fg focus:border-brand-500 focus:outline-none"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <IconButton label={theme === 'dark' ? 'Mode terang' : 'Mode gelap'} onClick={toggle}>
          {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </IconButton>
        <Menu
          trigger={(p) => (
            <button
              type="button"
              {...p}
              aria-label="Menu akun"
              className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white ring-2 ring-brand-100 transition hover:bg-brand-700 dark:ring-brand-900"
            >
              {initials(me?.name ?? '?')}
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="border-b border-line px-3.5 py-2.5">
                <p className="text-sm font-semibold text-fg">{me?.name}</p>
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
      <aside
        className={cx(
          'sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-surface transition-[width] duration-200 lg:block',
          collapsed ? 'w-20' : 'w-68',
        )}
      >
        <Sidebar collapsed={collapsed} onCollapse={() => setCollapsed((c) => !c)} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="relative h-full w-72 border-r border-line bg-surface shadow-xl" aria-label="Menu">
            <IconButton label="Tutup menu" className="absolute top-4 right-3" onClick={() => setMobileOpen(false)}>
              <X className="size-5" />
            </IconButton>
            <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Header onOpenNav={() => setMobileOpen(true)} />
        <main id="main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
