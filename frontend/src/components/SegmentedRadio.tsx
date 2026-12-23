interface SegmentedRadioProps<Value extends string> {
  name: string
  options: { value: Value; label: string; disabled?: boolean }[]
  value: Value | undefined
  onChange: (value: Value) => void
}

export function SegmentedRadio<Value extends string>({ name, options, value: current, onChange }: SegmentedRadioProps<Value>) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg border border-rim bg-slot p-1">
      {options.map(({ value, label, disabled }) => (
        <label
          key={label}
          className="cursor-pointer rounded-md py-1 text-center text-sm hover:bg-hover has-[:checked]:bg-highlight has-[:checked]:text-on-highlight has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-highlight has-[:disabled]:cursor-default has-[:disabled]:opacity-50"
        >
          <input type="radio" name={name} className="sr-only" checked={current === value} disabled={disabled} onChange={() => onChange(value)} />
          {label}
        </label>
      ))}
    </div>
  )
}
