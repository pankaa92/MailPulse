import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Chrome,
  LayoutDashboard,
  Link2,
  LogOut,
  Mail,
  Menu,
  MousePointerClick,
  Radio,
  Settings,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate.tsx';
import {
  AnalyticsView,
  LinkClicksView,
  OpenActivityView,
} from './components/ActivityAndAnalyticsViews.tsx';
import { EmailDetailView } from './components/EmailDetailView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ExtensionPopupModal } from './components/ExtensionPopupModal.tsx';
import {
  ConnectedAccountsView,
  NotificationsView,
} from './components/NotificationsAndAccountsViews.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TrackedEmailsView } from './components/TrackedEmailsView.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { apiFetch } from './lib/apiClient.ts';
import type {
  AnalyticsOverview,
  ConnectedAccountData,
  DailyActivityPoint,
  EmailProvider,
  NotificationItem,
  NotificationSettingsData,
  ProviderMetric,
  TrackedEmailSummary,
  TrackingEventRecord,
  UserPreferencesData,
  UserProfileData,
} from './types/api.ts';

type NavSection =
  | 'overview'
  | 'emails'
  | 'opens'
  | 'clicks'
  | 'analytics'
  | 'notifications'
  | 'accounts'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'emails', label: 'Tracked Emails', icon: Mail },
  { id: 'opens', label: 'Open Activity', icon: Radio },
  { id: 'clicks', label: 'Link Clicks', icon: MousePointerClick },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'accounts', label: 'Connected Accounts', icon: Link2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function DashboardShell() {
  const { user, authReady, backendVerified, backendError, retryBackendSync, resendVerification, logout, deleteAccount } = useAuth();
  const [section, setSection] = useState<NavSection>('overview');
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [days, setDays] = useState(30);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [daily, setDaily] = useState<DailyActivityPoint[]>([]);
  const [recentEvents, setRecentEvents] = useState<TrackingEventRecord[]>([]);
  const [providers, setProviders] = useState<ProviderMetric[]>([]);
  const [emails, setEmails] = useState<TrackedEmailSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [profile, setProfile] = useState<UserProfileData | null>(null);
  const [preferences, setPreferences] = useState<UserPreferencesData | null>(null);
  const [notifSettings, setNotifSettings] = useState<NotificationSettingsData | null>(null);
  const [accounts, setAccounts] = useState<ConnectedAccountData[]>([]);
  const [verificationSent, setVerificationSent] = useState(false);

  const refreshData = useCallback(async () => {
    if (!user || !backendVerified) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setDataError(null);
    try {
      const qs = new URLSearchParams({
        days: String(days),
        provider: providerFilter,
        status: statusFilter,
        search,
      });

      const [ov, act, prov, em, notifs, settings] = await Promise.all([
        apiFetch<AnalyticsOverview>(`/api/analytics/overview?days=${days}`),
        apiFetch<{ daily: DailyActivityPoint[]; recentEvents: TrackingEventRecord[] }>(
          `/api/analytics/activity?days=${Math.min(90, Math.max(7, days))}`,
        ),
        apiFetch<{ providers: ProviderMetric[] }>('/api/analytics/providers'),
        apiFetch<{ emails: TrackedEmailSummary[] }>(`/api/emails?${qs.toString()}`),
        apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiFetch<{
          profile: UserProfileData;
          preferences: UserPreferencesData;
          notifications: NotificationSettingsData;
          accounts: ConnectedAccountData[];
        }>('/api/settings'),
      ]);

      setOverview(ov);
      setDaily(act.daily);
      setRecentEvents(act.recentEvents);
      setProviders(prov.providers);
      setEmails(em.emails);
      setNotifications(notifs.notifications);
      setProfile(settings.profile);
      setPreferences(settings.preferences);
      setNotifSettings(settings.notifications);
      setAccounts(settings.accounts);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
      setDataError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [user, backendVerified, days, providerFilter, statusFilter, search]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Periodically refresh overview, tracked emails, and activity events without flickering skeletons
  useEffect(() => {
    if (!user || !backendVerified) return undefined;
    const timer = window.setInterval(async () => {
      try {
        const qs = new URLSearchParams({
          days: String(days),
          provider: providerFilter,
          status: statusFilter,
          search,
        });
        const [ov, act, em, notifs] = await Promise.all([
          apiFetch<AnalyticsOverview>(`/api/analytics/overview?days=${days}`),
          apiFetch<{ daily: DailyActivityPoint[]; recentEvents: TrackingEventRecord[] }>(
            `/api/analytics/activity?days=${Math.min(90, Math.max(7, days))}`,
          ),
          apiFetch<{ emails: TrackedEmailSummary[] }>(`/api/emails?${qs.toString()}`),
          apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
        ]);
        setOverview(ov);
        setDaily(act.daily);
        setRecentEvents(act.recentEvents);
        setEmails(em.emails);
        setNotifications(notifs.notifications);
      } catch {
        // Silent background poll retry on next tick
      }
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [user, backendVerified, days, providerFilter, statusFilter, search]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center text-sm text-slate-400">
        Initializing MailPulse...
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  const handleSelectEmail = (emailId: string) => {
    setSelectedEmailId(emailId);
    setSection('emails');
  };

  const handleSavePreferences = async (patch: Record<string, unknown>) => {
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    await refreshData();
  };

  const handleSaveNotificationSettings = async (patch: Record<string, unknown>) => {
    await apiFetch('/api/settings/notifications', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    await refreshData();
  };

  const currentSectionTitle = selectedEmailId
    ? 'Email Activity Detail'
    : NAV_ITEMS.find((i) => i.id === section)?.label || 'Overview';

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-800/80 bg-[#080D18] shrink-0">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/80">
          <div className="w-8 h-8 rounded-lg bg-violet-600 flex items-center justify-center text-white font-bold text-sm">
            M
          </div>
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap">
            MailPulse
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id && !selectedEmailId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedEmailId(null);
                  setSection(item.id);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-violet-600/20 text-white border border-violet-500/40'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="text-xs font-mono tabular-nums text-violet-300">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="text-xs">
            <div className="font-medium text-white truncate">
              {user.displayName || profile?.display_name || user.email}
            </div>
            <div className="text-slate-400 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-64 h-full bg-[#080D18] border-r border-slate-800 p-4 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold text-white">MailPulse</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 text-slate-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedEmailId(null);
                        setSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm text-slate-300 hover:bg-slate-900"
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="py-2 px-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300"
            >
              Sign out
            </button>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-slate-800/80 flex items-center justify-between gap-4 bg-[#070B14]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base font-semibold text-white truncate">
              {currentSectionTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setPopupOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Chrome className="w-3.5 h-3.5 text-violet-400" />
              <span>Extension Popup</span>
            </button>
          </div>
        </header>

        {!user.emailVerified && (
          <div className="mx-6 mt-4 p-3.5 rounded-lg bg-amber-950/40 border border-amber-700/40 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
            <span>
              Verify your email address to enable cross-device Firestore settings sync.
            </span>
            <button
              type="button"
              onClick={async () => {
                await resendVerification();
                setVerificationSent(true);
              }}
              className="px-3 py-1 rounded bg-amber-800/50 hover:bg-amber-800 text-amber-100 font-medium"
            >
              {verificationSent ? 'Verification Email Sent' : 'Resend Verification'}
            </button>
          </div>
        )}

        {(backendError || dataError) && (
          <div className="mx-6 mt-4 p-3.5 rounded-lg bg-red-950/50 border border-red-700/50 flex flex-wrap items-center justify-between gap-3 text-xs text-red-200">
            <span>{backendError || dataError}</span>
            <button
              type="button"
              onClick={() => void (backendError ? retryBackendSync() : refreshData())}
              className="px-3 py-1 rounded bg-red-800/60 hover:bg-red-800 text-red-100 font-medium"
            >
              Retry Connection
            </button>
          </div>
        )}

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {selectedEmailId ? (
            <EmailDetailView
              emailId={selectedEmailId}
              onBack={() => setSelectedEmailId(null)}
              onUpdated={() => void refreshData()}
            />
          ) : section === 'overview' ? (
            <OverviewView
              overview={overview}
              daily={daily}
              providers={providers}
              emails={emails}
              recentEvents={recentEvents}
              days={days}
              search={search}
              providerFilter={providerFilter}
              statusFilter={statusFilter}
              loading={loading}
              onDaysChange={setDays}
              onSearchChange={setSearch}
              onProviderFilterChange={setProviderFilter}
              onStatusFilterChange={setStatusFilter}
              onSelectEmail={handleSelectEmail}
              onOpenComposeLab={() => setSection('accounts')}
            />
          ) : section === 'emails' ? (
            <TrackedEmailsView
              emails={emails}
              loading={loading}
              search={search}
              providerFilter={providerFilter}
              statusFilter={statusFilter}
              onSearchChange={setSearch}
              onProviderFilterChange={setProviderFilter}
              onStatusFilterChange={setStatusFilter}
              onSelectEmail={handleSelectEmail}
              onRevokeEmail={async (id) => {
                await apiFetch(`/api/emails/${id}/revoke`, { method: 'POST' });
                await refreshData();
              }}
              onDeleteEmail={async (id) => {
                await apiFetch(`/api/emails/${id}`, { method: 'DELETE' });
                await refreshData();
              }}
              onOpenComposeLab={() => setSection('accounts')}
            />
          ) : section === 'opens' ? (
            <OpenActivityView events={recentEvents} onSelectEmail={handleSelectEmail} />
          ) : section === 'clicks' ? (
            <LinkClicksView events={recentEvents} onSelectEmail={handleSelectEmail} />
          ) : section === 'analytics' ? (
            <AnalyticsView daily={daily} providers={providers} />
          ) : section === 'notifications' ? (
            <NotificationsView
              notifications={notifications}
              settings={notifSettings}
              onMarkRead={async (id) => {
                await apiFetch(`/api/notifications/${id}/read`, { method: 'PUT' });
                await refreshData();
              }}
              onMarkAllRead={async () => {
                await apiFetch('/api/notifications/read-all', { method: 'POST' });
                await refreshData();
              }}
              onSaveSettings={handleSaveNotificationSettings}
            />
          ) : section === 'accounts' ? (
            <ConnectedAccountsView
              accounts={accounts}
              onAddAccount={async (provider: EmailProvider, email_address: string, display_name: string) => {
                await apiFetch('/api/accounts', {
                  method: 'POST',
                  body: JSON.stringify({ provider, email_address, display_name }),
                });
                await refreshData();
              }}
              onToggleAccount={async (id, enabled) => {
                await apiFetch(`/api/accounts/${id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ enabled }),
                });
                await refreshData();
              }}
              onDeleteAccount={async (id) => {
                await apiFetch(`/api/accounts/${id}`, { method: 'DELETE' });
                await refreshData();
              }}
              onEmailCreated={refreshData}
              onOpenEmailDetail={handleSelectEmail}
            />
          ) : (
            <SettingsView
              profile={profile}
              preferences={preferences}
              onSavePreferences={handleSavePreferences}
              onDeleteAccount={deleteAccount}
            />
          )}
        </main>
      </div>

      <ExtensionPopupModal
        open={popupOpen}
        userEmail={user.email || ''}
        overview={overview}
        preferences={preferences}
        emails={emails}
        recentEvents={recentEvents}
        onTogglePreference={async (key, val) => {
          await handleSavePreferences({ [key]: val });
        }}
        onSelectEmail={handleSelectEmail}
        onNavigate={(tab) => {
          setSelectedEmailId(null);
          setSection(tab);
        }}
        onClose={() => setPopupOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <DashboardShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
