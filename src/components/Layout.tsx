import { useState, type ReactNode } from 'react';
import { Menu, X, LogOut, Bell } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { NAV_ITEMS, MOBILE_NAV_KEYS, type NavKey, type NavItem } from '@/lib/navigation';

interface LayoutProps {
  activeKey: NavKey;
  onNavigate: (key: NavKey) => void;
  children: ReactNode;
}

export default function Layout({ activeKey, onNavigate, children }: LayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, signOut } = useAuth();
  const activeItem = NAV_ITEMS.find((n) => n.key === activeKey)!;

  const handleNavigate = (key: NavKey) => {
    onNavigate(key);
    setDrawerOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#f7f9f6] flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-[#062d22] fixed inset-y-0 left-0 z-30 shadow-[8px_0_24px_rgba(6,45,34,0.08)]">
        <SidebarContent activeKey={activeKey} onNavigate={handleNavigate} userEmail={user?.email} onSignOut={signOut} />
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <>
          <div className="lg:hidden fixed inset-0 bg-black/50 z-40 animate-fade-in" onClick={() => setDrawerOpen(false)} />
          <aside className="lg:hidden fixed inset-y-0 left-0 w-72 bg-[#062d22] z-50 flex flex-col animate-drawer shadow-2xl">
            <button
              onClick={() => setDrawerOpen(false)}
              className="absolute right-3 top-3 text-slate-400 hover:text-white"
            >
              <X className="w-6 h-6" />
            </button>
            <SidebarContent activeKey={activeKey} onNavigate={handleNavigate} userEmail={user?.email} onSignOut={signOut} />
          </aside>
        </>
      )}

      {/* Main content */}
      <div className="flex-1 lg:ml-64 flex flex-col min-h-screen">
        {/* Top bar */}
        <header className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between sticky top-0 z-20 pt-[max(0.625rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-6 h-6" />
            </button>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{activeItem.label}</h2>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button className="relative text-slate-500 hover:text-slate-900">
              <Bell className="w-5 h-5" />
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center animate-notification-pulse">3</span>
            </button>
            <div className="w-8 h-8 rounded-full bg-[#145d49] text-lime-200 flex items-center justify-center text-sm font-semibold">
              {user?.email?.charAt(0).toUpperCase() ?? 'A'}
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-3 sm:p-4 pb-24 lg:pb-8 overflow-x-hidden">
          {children}
        </main>

        {/* Mobile bottom nav */}
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 z-30 pb-[env(safe-area-inset-bottom)]">
          <div className="flex items-center justify-around px-1 py-1.5">
            {MOBILE_NAV_KEYS.map((key) => {
              const item = NAV_ITEMS.find((n) => n.key === key)!;
              const Icon = item.icon;
              const isActive = key === activeKey;
              return (
                <button
                  key={key}
                  onClick={() => handleNavigate(key)}
                  className={`flex flex-col items-center gap-0.5 px-1 py-1.5 rounded-xl transition-colors min-w-0 flex-1 active:scale-95 ${
                    isActive ? 'text-teal-600' : 'text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5 flex-shrink-0" strokeWidth={isActive ? 2.5 : 2} />
                  <span className="text-[10px] font-medium truncate">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

function SidebarContent({
  activeKey,
  onNavigate,
  userEmail,
  onSignOut,
}: {
  activeKey: NavKey;
  onNavigate: (key: NavKey) => void;
  userEmail?: string;
  onSignOut: () => void;
}) {
  const groups: { label: string; items: NavItem[] }[] = [
    { label: 'Main', items: NAV_ITEMS.filter((n) => n.group === 'main') },
    { label: 'Insurance', items: NAV_ITEMS.filter((n) => n.group === 'insurance') },
    { label: 'Operations', items: NAV_ITEMS.filter((n) => n.group === 'operations') },
    { label: 'Business', items: NAV_ITEMS.filter((n) => n.group === 'business') },
    { label: 'AI & Automation', items: NAV_ITEMS.filter((n) => n.group === 'ai') },
  ];

  return (
    <>
      {/* Logo */}
      <div className="px-4 py-4 border-b border-white/10">
        <div className="bg-white rounded-2xl px-3 py-2.5 shadow-lg shadow-black/10">
          <img
            src="/20230809_152739.png"
            alt="Varni Insurance"
            className="w-full h-auto max-h-24 object-contain"
          />
        </div>
        <p className="text-lime-300/80 text-[11px] font-semibold tracking-wide text-center mt-2">Insurance workspace</p>
      </div>

      {/* Nav items */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="text-slate-400/70 text-[11px] font-semibold uppercase tracking-wider px-3 mb-2">{group.label}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = item.key === activeKey;
                return (
                  <button
                    key={item.key}
                    onClick={() => onNavigate(item.key)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium motion-card ${
                      isActive
                        ? 'bg-teal-500/10 text-teal-400'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="w-5 h-5 flex-shrink-0" strokeWidth={isActive ? 2.5 : 2} />
                    <span className="truncate">{item.label}</span>
                    {isActive && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-teal-400" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User footer */}
      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-[#d8b35d] text-[#062d22] flex items-center justify-center text-sm font-semibold flex-shrink-0">
            {userEmail?.charAt(0).toUpperCase() ?? 'A'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-white text-sm font-medium truncate">{userEmail ?? 'Agent'}</p>
            <p className="text-slate-400 text-xs">Insurance Agent</p>
          </div>
        </div>
        <button
          onClick={onSignOut}
          className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-all"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </>
  );
}
