import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';
import { applyLook } from './lib/appearance';
import { initRestAudio } from './lib/restAudio';
import { useStore } from './lib/store';

applyLook();
initRestAudio();

// Nowa wersja przeładowuje aplikację – ale nie w środku treningu, tylko przy pierwszym odłożeniu telefonu po nim.
registerSW({
  immediate: true,
  onNeedReload: () => {
    const reload = () => { if (!useStore.getState().active) window.location.reload(); };
    reload();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') reload(); });
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
