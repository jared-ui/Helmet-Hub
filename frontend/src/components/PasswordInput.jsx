import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { PASSWORD_HINT, missingPasswordRules } from '../validators';

// Password field with a show/hide eye button (same as PASKIL's PasswordInput).
// showHint: shows the password rules under the field and, while typing, what is still missing.
export default function PasswordInput({
  value,
  onChange,
  placeholder = 'Enter password',
  autoComplete,
  required = true,
  showHint = false,
  className = '',
  hintClassName = 'text-white/45',
  okClassName = 'text-emerald-400',
  missingClassName = 'text-[#ff995f]',
  eyeClassName = 'text-white/50 hover:text-white',
  id,
}) {
  const [visible, setVisible] = useState(false);
  const current = typeof value === 'string' ? value : '';
  const missing = missingPasswordRules(current);

  return (
    <div>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          required={required}
          autoComplete={autoComplete}
          value={current}
          onChange={onChange}
          placeholder={placeholder}
          className={`${className} pr-11`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className={`absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md transition ${eyeClassName}`}
          aria-label={visible ? 'Hide password' : 'Show password'}
          title={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      {showHint && (
        <p className={`mt-1.5 text-xs leading-5 ${current && missing.length === 0 ? okClassName : hintClassName}`}>
          {current === ''
            ? PASSWORD_HINT
            : missing.length === 0
              ? '✓ Strong password'
              : <>Still needs: <span className={missingClassName}>{missing.join(', ')}</span></>}
        </p>
      )}
    </div>
  );
}
