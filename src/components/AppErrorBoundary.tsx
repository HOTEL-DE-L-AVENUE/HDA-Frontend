import React from 'react';

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<React.PropsWithChildren, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Erreur d’affichage de l’application HDA :', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-primary">
          <section className="w-full max-w-md rounded-2xl border border-base bg-surface p-7 text-center shadow-xl">
            <h1 className="text-xl font-semibold">L’application a rencontré un problème</h1>
            <p className="mt-3 text-sm text-secondary">
              Actualisez la page. Si la connexion vient de revenir, patientez quelques secondes puis réessayez.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-black"
            >
              Actualiser l’application
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
