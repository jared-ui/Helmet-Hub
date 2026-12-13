import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

// Light / dark theme switch. The choice is saved in localStorage and applied as
// <html class="dark">; index.html applies it before React loads (no white flash).
const KEY = 'helmethub_theme';

export function getTheme() {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

export function setTheme(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#121416' : '#151614');
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* private mode: theme just won't be remembered */
  }
  window.dispatchEvent(new Event('helmethub-theme'));
}

export default function ThemeToggle({ className = '' }) {
  const [theme, setLocal] = useState(getTheme);

  useEffect(() => {
    const sync = () => setLocal(getTheme());
    window.addEventListener('helmethub-theme', sync);
    return () => window.removeEventListener('helmethub-theme', sync);
  }, []);

  const dark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      className={`hh-theme-toggle grid size-10 shrink-0 place-items-center rounded-full border transition ${className}`}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
    >
      {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}
