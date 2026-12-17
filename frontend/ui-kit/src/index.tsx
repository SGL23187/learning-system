import type { ButtonHTMLAttributes, ReactNode } from 'react';
export function Button({ variant = 'secondary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' }) { return <button className={`ui-button ui-button--${variant} ${className}`.trim()} {...props} />; }
export function Spinner({ label = '加载中' }: { label?: string }) { return <span className="ui-spinner" role="status" aria-label={label} />; }
export function Pill({ tone = 'neutral', children }: { tone?: 'neutral' | 'good' | 'warn' | 'bad'; children: ReactNode }) { return <span className={`ui-pill ui-pill--${tone}`}>{children}</span>; }
export function VisuallyHidden({ children }: { children: ReactNode }) { return <span className="ui-visually-hidden">{children}</span>; }
