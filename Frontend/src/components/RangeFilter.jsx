import { useEffect, useRef } from "react";

export default function RangeFilter({
  id,
  label,
  value,
  min,
  max,
  step,
  formatValue,
  scaleLabels,
  onChange,
  onCommit,
}) {
  const commitTimer = useRef(null);
  useEffect(() => () => window.clearTimeout(commitTimer.current), []);
  const commit = (event) => {
    window.clearTimeout(commitTimer.current);
    onCommit?.(event.currentTarget.value);
  };
  const scheduleKeyboardCommit = (event) => {
    if (!onCommit) return;
    const target = event.currentTarget;
    window.clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => {
      commitTimer.current = null;
      onCommit(target.value);
    }, 140);
  };
  const displayValue = formatValue(value);

  return (
    <div className="range-filter">
      <div className="range-filter-heading">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{displayValue}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={displayValue}
        onChange={(event) => onChange(event.currentTarget.value)}
        onPointerUp={commit}
        onKeyUp={scheduleKeyboardCommit}
        onBlur={commit}
      />
      <div className="range-scale" aria-hidden="true">
        {scaleLabels.map((item) => <span key={item}>{item}</span>)}
      </div>
    </div>
  );
}
