export type PwaInstallState = {
  available: boolean;
  installed: boolean;
};

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

type InstallResult = 'accepted' | 'dismissed' | 'unavailable' | 'installed';

let deferredPrompt: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<(state: PwaInstallState) => void>();

const getInstalledState = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const standaloneNavigator = navigator as Navigator & { standalone?: boolean };
  const displayModeStandalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return displayModeStandalone || standaloneNavigator.standalone === true;
};

const notify = () => {
  const state = getPwaInstallState();
  listeners.forEach((listener) => listener(state));
};

if (typeof window !== 'undefined') {
  installed = getInstalledState();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as InstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    notify();
  });
}

export function getPwaInstallState(): PwaInstallState {
  return {
    available: deferredPrompt !== null,
    installed: installed || getInstalledState(),
  };
}

export function subscribeToPwaInstall(listener: (state: PwaInstallState) => void): () => void {
  listeners.add(listener);
  listener(getPwaInstallState());
  return () => listeners.delete(listener);
}

export async function promptPwaInstall(): Promise<InstallResult> {
  if (getPwaInstallState().installed) return 'installed';
  if (!deferredPrompt) return 'unavailable';

  const prompt = deferredPrompt;
  deferredPrompt = null;
  await prompt.prompt();
  const choice = await prompt.userChoice;
  notify();
  return choice.outcome;
}
