import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { saveStoredAuth, verifyExtensionSession } from '../services/authService.ts';
import { useExtensionStore } from '../store/extensionStore.ts';

const PROVIDER_ORIGINS = [
  { id: 'gmail', label: 'Gmail', origin: 'https://mail.google.com/*' },
  { id: 'outlook_live', label: 'Outlook Live', origin: 'https://outlook.live.com/*' },
  { id: 'outlook_office', label: 'Outlook 365', origin: 'https://outlook.office.com/*' },
  { id: 'yahoo', label: 'Yahoo Mail', origin: 'https://mail.yahoo.com/*' },
];

export function SettingsApp() {
  const {
    apiBaseUrl,
    userEmail,
    connected,
    notifications,
    setApiBaseUrl,
    setNotificationPref,
    hydrateFromStorage,
  } = useExtensionStore();
  const [urlDraft, setUrlDraft] = useState(apiBaseUrl);
  const [tokenBundleInput, setTokenBundleInput] = useState('');
  const [connectStatus, setConnectStatus] = useState<string | null>(null);
  const [grantedOrigins, setGrantedOrigins] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void hydrateFromStorage();
    if (typeof chrome !== 'undefined' && chrome.permissions) {
      for (const item of PROVIDER_ORIGINS) {
        chrome.permissions.contains({ origins: [item.origin] }, (has) => {
          setGrantedOrigins((prev) => ({ ...prev, [item.id]: has }));
        });
      }
    }
  }, [hydrateFromStorage]);

  useEffect(() => {
    setUrlDraft(apiBaseUrl);
  }, [apiBaseUrl]);

  const requestProviderAccess = (id: string, origin: string) => {
    if (typeof chrome === 'undefined' || !chrome.permissions) return;
    chrome.permissions.request({ origins: [origin] }, (granted) => {
      setGrantedOrigins((prev) => ({ ...prev, [id]: granted }));
    });
  };

  const handleConnectAccount = async () => {
    setConnectStatus(null);
    try {
      const parsed = JSON.parse(tokenBundleInput.trim()) as {
        apiBaseUrl?: string;
        uid?: string;
        email?: string;
        displayName?: string;
        idToken?: string;
        refreshToken?: string;
        apiKey?: string;
      };
      if (!parsed.idToken || !parsed.uid || !parsed.email) {
        setConnectStatus('Invalid connection code. Copy it from MailPulse Dashboard > Settings.');
        return;
      }
      const targetUrl = (parsed.apiBaseUrl || urlDraft).replace(/\/+$/, '');
      const check = await verifyExtensionSession(targetUrl, parsed.idToken);
      if (!check.ok) {
        setConnectStatus(
          check.error || 'Session verification failed or token expired. Copy a fresh connection code from the dashboard.',
        );
        return;
      }
      setApiBaseUrl(targetUrl);
      await saveStoredAuth({
        uid: parsed.uid,
        email: parsed.email,
        displayName: parsed.displayName || parsed.email,
        idToken: parsed.idToken,
        refreshToken: parsed.refreshToken,
        apiKey: parsed.apiKey,
      });
      await hydrateFromStorage();
      setTokenBundleInput('');
      setConnectStatus(`Connected as ${parsed.email} (${targetUrl}).`);
    } catch {
      setConnectStatus('Could not parse connection code. Paste the full JSON copied from Dashboard Settings.');
    }
  };

  return (
    <div style={{ maxWidth: '680px', margin: '0 auto', padding: '32px', fontFamily: 'system-ui, sans-serif', color: '#F1F5F9' }}>
      <header style={{ borderBottom: '1px solid #1E293B', paddingBottom: '16px', marginBottom: '24px' }}>
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>MailPulse Extension Settings</h1>
        <p style={{ fontSize: '13px', color: '#94A3B8', marginTop: '6px' }}>
          Connect your MailPulse account, grant inbox permissions, and configure desktop notifications.
        </p>
      </header>

      <section style={{ padding: '20px', borderRadius: '12px', background: '#0D1322', border: '1px solid #1E293B', marginBottom: '20px' }}>
        <h2 style={{ fontSize: '14px', fontWeight: 600, margin: '0 0 8px 0' }}>
          1. Connect MailPulse Account ({connected ? `Signed in as ${userEmail}` : 'Not connected'})
        </h2>
        <p style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '12px' }}>
          In your MailPulse Dashboard, open <strong>Settings</strong> and click <strong>Copy Extension Connection Code</strong>, then paste it below.
        </p>
        <textarea
          rows={3}
          value={tokenBundleInput}
          onChange={(e) => setTokenBundleInput(e.target.value)}
          placeholder='Paste connection code from MailPulse Dashboard...'
          style={{ width: '100%', padding: '10px', borderRadius: '8px', background: '#070B14', border: '1px solid #334155', color: '#F1F5F9', fontSize: '12px', fontFamily: 'monospace', boxSizing: 'border-box' }}
        />
        <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            type="button"
            onClick={() => void handleConnectAccount()}
            style={{ padding: '8px 14px', borderRadius: '8px', background: '#7C3AED', border: 'none', color: '#FFFFFF', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
          >
            Connect Account
          </button>
          {connectStatus && <span style={{ fontSize: '12px', color: '#A7F3D0' }}>{connectStatus}</span>}
        </div>
      </section>

      <section style={{ padding: '20px', borderRadius: '12px', background: '#0D1322', border: '1px solid #1E293B', marginBottom: '20px' }}>
        <h2 style={{ fontSize: '14px', fontWeight: 600, margin: '0 0 8px 0' }}>2. Provider Host Permissions</h2>
        <p style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '12px' }}>
          MailPulse requests host permissions strictly for the webmail providers you enable.
        </p>
        <div>
          {PROVIDER_ORIGINS.map((p) => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #1E293B' }}>
              <div>
                <div style={{ fontSize: '13px', fontWeight: 500 }}>{p.label}</div>
                <div style={{ fontSize: '11px', color: '#94A3B8', fontFamily: 'monospace' }}>{p.origin}</div>
              </div>
              <button
                type="button"
                onClick={() => requestProviderAccess(p.id, p.origin)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: grantedOrigins[p.id] ? '#064E3B' : '#7C3AED',
                  border: '1px solid #4C1D95',
                  color: '#FFFFFF',
                }}
              >
                {grantedOrigins[p.id] ? 'Access Granted' : 'Grant Access'}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section style={{ padding: '20px', borderRadius: '12px', background: '#0D1322', border: '1px solid #1E293B', marginBottom: '20px' }}>
        <h2 style={{ fontSize: '14px', fontWeight: 600, margin: '0 0 12px 0' }}>3. Desktop Notification Preferences</h2>
        <div style={{ display: 'grid', gap: '10px', fontSize: '13px' }}>
          <label style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Open signal notifications</span>
            <input
              type="checkbox"
              checked={notifications.openNotifications}
              onChange={(e) => setNotificationPref('openNotifications', e.target.checked)}
            />
          </label>
          <label style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Link click notifications</span>
            <input
              type="checkbox"
              checked={notifications.clickNotifications}
              onChange={(e) => setNotificationPref('clickNotifications', e.target.checked)}
            />
          </label>
          <label style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Quiet hours</span>
            <input
              type="checkbox"
              checked={notifications.quietHoursEnabled}
              onChange={(e) => setNotificationPref('quietHoursEnabled', e.target.checked)}
            />
          </label>
          <label style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Notification sound</span>
            <input
              type="checkbox"
              checked={notifications.soundEnabled}
              onChange={(e) => setNotificationPref('soundEnabled', e.target.checked)}
            />
          </label>
        </div>
      </section>

      <section style={{ padding: '20px', borderRadius: '12px', background: '#0D1322', border: '1px solid #1E293B', marginBottom: '20px' }}>
        <h2 style={{ fontSize: '14px', fontWeight: 600, margin: '0 0 8px 0' }}>Backend API Endpoint</h2>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            style={{ flex: 1, padding: '8px 12px', borderRadius: '8px', background: '#070B14', border: '1px solid #334155', color: '#F1F5F9', fontSize: '13px' }}
          />
          <button
            type="button"
            onClick={() => setApiBaseUrl(urlDraft)}
            style={{ padding: '8px 14px', borderRadius: '8px', background: '#7C3AED', border: 'none', color: '#FFFFFF', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
          >
            Save URL
          </button>
        </div>
      </section>

      <section style={{ padding: '16px', borderRadius: '12px', background: '#0D1322', border: '1px solid #1E293B', fontSize: '12px', color: '#94A3B8' }}>
        <div style={{ fontWeight: 600, color: '#E2E8F0', marginBottom: '4px' }}>Tracking & Privacy Disclosure</div>
        <p style={{ margin: 0, lineHeight: 1.5 }}>
          MailPulse never reads unrelated inbox emails, attachments, or mailbox passwords. Tracking pixels provide
          estimated open signals and can be triggered or blocked by image proxies, security scanners, and recipient privacy settings.
        </p>
      </section>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<SettingsApp />);
}
