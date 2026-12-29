import './settingSwitch.css';

interface SettingSwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function SettingSwitch({ label, checked, onChange }: SettingSwitchProps) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label}
      className="setting-switch" onClick={() => onChange(!checked)}>
      {label}
      <span aria-hidden="true">{checked ? '开' : '关'}</span>
    </button>
  );
}
