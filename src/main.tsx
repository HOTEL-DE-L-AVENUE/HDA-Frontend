import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { HDAProvider } from './context/HDAContext';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <HDAProvider>
        <App />
      </HDAProvider>
    </AppErrorBoundary>
  </React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Le mode hors connexion ne peut pas être activé :', error);
    });
  }, { once: true });
}
