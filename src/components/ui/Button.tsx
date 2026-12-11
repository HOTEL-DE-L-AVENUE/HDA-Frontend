// src/components/UI/Button.tsx
import React from 'react';
import { LoaderCircle } from 'lucide-react';

interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
}

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', children, className, loading = false, onClick, disabled, ...props }) => {
  const [isPending, setIsPending] = React.useState(false);
  const isLoading = loading || isPending;
  const handleClick: React.MouseEventHandler<HTMLButtonElement> = (event) => {
    if (isLoading || disabled) return;
    const result = onClick?.(event);
    if (result && typeof result.then === 'function') {
      setIsPending(true);
      void Promise.resolve(result).then(() => setIsPending(false), () => setIsPending(false));
    }
  };

  const baseClasses = 'h-10 px-4 rounded-xl font-medium transition-colors flex items-center justify-center';
  let variantClasses = '';
  if (variant === 'primary') variantClasses = 'bg-accent text-black hover:bg-accent-2 shadow-accent';
  else if (variant === 'secondary') variantClasses = 'bg-surface-2 text-secondary hover:bg-surface-3 border border-base';
  else if (variant === 'danger') variantClasses = 'bg-danger text-white hover:bg-danger-dark';

  return (
    <button className={`${baseClasses} ${variantClasses} ${className} disabled:cursor-wait disabled:opacity-70`} style={{ backgroundColor: variant === 'primary' ? 'var(--color-accent)' : undefined }} {...props} onClick={handleClick} disabled={disabled || isLoading} aria-busy={isLoading || undefined}>
      {isLoading && <LoaderCircle size={16} className="mr-2 shrink-0 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
};
