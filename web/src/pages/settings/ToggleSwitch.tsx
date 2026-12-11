import type React from "react";
import { Toggle } from "../../components/ui";

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange }) => (
  <Toggle checked={checked} onChange={onChange} />
);
