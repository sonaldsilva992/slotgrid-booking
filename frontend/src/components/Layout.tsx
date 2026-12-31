import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarClock,
  CalendarPlus,
  ClipboardList,
  Clock,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { RoleBadge } from './StatusBadge';

export function Layout() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const navItems = [
    ...(user.role === 'ADMIN'
      ? [
          { to: '/reports', label: 'Analytics & Reports', icon: BarChart3 },
          { to: '/bookings', label: 'All Bookings', icon: ClipboardList },
          { to: '/book', label: 'New Booking', icon: CalendarPlus },
          { to: '/services', label: 'Services', icon: Briefcase },
          { to: '/staff', label: 'Staff Directory', icon: Users },
          { to: '/availability', label: 'Availability', icon: Clock },
          { to: '/audit-logs', label: 'Audit Logs', icon: ShieldCheck },
        ]
      : user.role === 'STAFF'
      ? [
          { to: '/bookings', label: 'Assigned Bookings', icon: ClipboardList },
          { to: '/availability', label: 'My Availability', icon: Clock },
        ]
      : [
          { to: '/book', label: 'Book Appointment', icon: CalendarPlus },
          { to: '/bookings', label: 'My Bookings', icon: ClipboardList },
        ]),
  ];

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out', 'Your session has been securely ended.');
    navigate('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <CalendarClock className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-slate-900">SlotGrid</p>
            <p className="text-[11px] font-medium text-slate-500">Multi-Tenant Booking</p>
          </div>
        </div>
        <button
          className="rounded-lg p-1 text-slate-500 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Tenant Context Pill */}
      <div className="mx-3 mt-4 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 shrink-0 text-indigo-600" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-800">
              {user.organizationName}
            </p>
            <p className="font-mono text-[10px] text-slate-500">{user.organizationSlug}</p>
          </div>
        </div>
      </div>

      <nav className="mt-4 flex-1 space-y-1 px-3">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-900">{user.fullName}</p>
            <div className="mt-1 flex items-center gap-1.5">
              <RoleBadge role={user.role} />
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:fixed lg:inset-y-0 lg:flex lg:flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative h-full w-72 bg-white shadow-xl">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-bold text-slate-900">SlotGrid</span>
          </div>
          <RoleBadge role={user.role} />
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
