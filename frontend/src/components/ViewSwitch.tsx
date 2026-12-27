type ViewOption = { label: string; count?: number; active: boolean; onSelect: () => void }

export function ViewSwitch({ label, options }: { label: string; options: ViewOption[] }) {
  return <div className="seg view-switch" role="group" aria-label={label}>
    {options.map((option) => <button key={option.label} type="button" className={option.active ? 'on' : ''}
      aria-pressed={option.active} onClick={option.onSelect}>{option.label}
      {option.count !== undefined && <span className="view-count">{option.count}</span>}</button>)}
  </div>
}
