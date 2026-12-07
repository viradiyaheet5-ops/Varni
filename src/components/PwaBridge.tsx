import { useEffect, useState } from 'react';
import { WifiOff, Download, X } from 'lucide-react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

function readSWState(): 'unsupported' | 'registering' | 'active' | 'failed' {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  if (navigator.serviceWorker.controller) return 'active';
  return 'registering';
}

/**
 * Registers the service worker and shows two unobtrusive banners:
 * an offline notice when the network drops, and an install prompt
 * on platforms that fire beforeinstallprompt.
 * Dismissal of the install prompt is remembered for the session.
 */
export default function PwaBridge() {
  const [swState, setSwState] = useState(readSWState);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('varni_install_dismissed') === '1');

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').then(
        () => setSwState('active'),
        () => setSwState('failed')
      );
    }
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
    };
  }, []);

  const handleInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };

  const handleDismiss = () => {
    sessionStorage.setItem('varni_install_dismissed', '1');
    setDismissed(true);
  };

  return (
    <>
      {offline && (
        <div className="fixed top-14 lg:top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-lg animate-fade-in">
          <WifiOff className="w-3.5 h-3.5" />
          You're offline — data will refresh when you reconnect
        </div>
      )}
      {swState === 'failed' && null}
      {installEvent && !dismissed && !offline && (
        <div className="lg:hidden fixed bottom-20 left-3 right-3 z-40 bg-white border border-slate-200 rounded-2xl shadow-xl p-4 flex items-center gap-3 animate-modal-panel">
          <div className="w-10 h-10 rounded-xl bg-[#174d2a] flex items-center justify-center flex-shrink-0">
            <img src="/pwa-192.png" alt="" className="w-7 h-7 object-contain" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">Install Varni CRM</p>
            <p className="text-xs text-slate-500">Add to your home screen for a full-screen app experience.</p>
          </div>
          <button
            onClick={handleInstall}
            className="flex items-center gap-1.5 bg-teal-600 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl active:scale-95 transition-transform flex-shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> Install
          </button>
          <button onClick={handleDismiss} className="text-slate-400 p-1.5 -m-1.5 flex-shrink-0" aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
