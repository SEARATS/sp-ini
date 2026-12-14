export const precisionSetting = "seapowerIni.export.decimalPlaces";
export const defaultDecimalPlaces = 4;

export function exportPrecision(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 7
    ? value : defaultDecimalPlaces;
}
