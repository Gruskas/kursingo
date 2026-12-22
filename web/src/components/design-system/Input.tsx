import type { ChangeEvent, ReactNode } from 'react';

import { IconChevronDown } from './icons';

export interface SelectOption {
  value: string;
  label: string;
}

interface TextFieldProps {
  id: string;
  name?: string;
  label?: string;
  placeholder?: string;
  type?: string;
  value?: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  className?: string;
  leadingIcon?: ReactNode;
  autoComplete?: string;
}

export function TextField({
  id,
  name,
  label,
  placeholder,
  type = 'text',
  value,
  onChange,
  className = '',
  leadingIcon,
  autoComplete,
}: TextFieldProps) {
  const paddingLeft = leadingIcon ? 'pl-10' : 'pl-3.5';
  const inputClasses = `h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface ${paddingLeft} pr-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring`;
  const wrapperClasses = `flex flex-col gap-1.5 ${className}`.trim();

  return (
    <div className={wrapperClasses}>
      {label ? (
        <label htmlFor={id} className="text-xs font-medium text-ink-secondary">
          {label}
        </label>
      ) : null}
      <div className="relative flex items-center">
        {leadingIcon ? (
          <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
            {leadingIcon}
          </span>
        ) : null}
        <input
          id={id}
          name={name}
          type={type}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          className={inputClasses}
        />
      </div>
    </div>
  );
}

interface SelectFieldProps {
  id: string;
  name?: string;
  label?: string;
  placeholder?: string;
  options: SelectOption[];
  value?: string;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  className?: string;
  leadingIcon?: ReactNode;
}

export function SelectField({
  id,
  name,
  label,
  placeholder,
  options,
  value,
  onChange,
  className = '',
  leadingIcon,
}: SelectFieldProps) {
  const paddingLeft = leadingIcon ? 'pl-10' : 'pl-3.5';
  const selectClasses = `h-11 w-full appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface ${paddingLeft} pr-9 text-sm text-ink shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring cursor-pointer`;
  const wrapperClasses = `flex flex-col gap-1.5 ${className}`.trim();

  return (
    <div className={wrapperClasses}>
      {label ? (
        <label htmlFor={id} className="text-xs font-medium text-ink-secondary">
          {label}
        </label>
      ) : null}
      <div className="relative flex items-center">
        {leadingIcon ? (
          <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
            {leadingIcon}
          </span>
        ) : null}
        <select
          id={id}
          name={name}
          value={value}
          onChange={onChange}
          className={selectClasses}
        >
          {placeholder ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-3 flex items-center text-ink-muted">
          <IconChevronDown className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}
