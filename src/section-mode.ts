import "./section-mode.css";

export function textSwitch() {
  const label=document.createElement("label"),toggle=document.createElement("input");
  label.className="section-mode";
  toggle.type="checkbox";toggle.role="switch";toggle.ariaLabel="Text mode";
  label.append("Text mode",toggle);
  return {label,toggle};
}
