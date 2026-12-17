import type { parse } from "./ini";

export function parseMaterialColor(value?: string) {
  if (!value) return;
  const raw = value.replace(/^Color\s*,\s*/i, "").trim();
  let hex = raw.match(/^(?:\{\*\}|#)([\da-f]+)$/i)?.[1] ?? namedColors[raw.toLowerCase()];
  if (typeof hex !== "string" || ![3, 4, 6, 8].includes(hex.length)) return;
  if (hex.length <= 4) hex = [...hex].map(c => c + c).join("");
  const [red, green, blue, alpha = 1] = hex.match(/../g).map(s => parseInt(s, 16) / 255);
  return {red, green, blue, alpha};
}

export function baseTint(doc?: ReturnType<typeof parse>) {
  const props = doc?.sections.find(s => /^properties$/i.test(s.name))?.keys;
  const get = (name: string) => parseMaterialColor(props?.find(k => k.name.toLowerCase() === name)?.value);
  return get("_basecolor") ?? get("_color");
}

const namedColors: Record<string, string> = {
  red: "ff0000", cyan: "00ffff", blue: "0000ff", darkblue: "0000a0", lightblue: "add8e6",
  purple: "800080", yellow: "ffff00", lime: "00ff00", fuchsia: "ff00ff", white: "ffffff", silver: "c0c0c0", grey: "808080",
  black: "000000", orange: "ffa500", brown: "a52a2a", maroon: "800000", green: "008000", olive: "808000", navy: "000080",
  teal: "008080", aqua: "00ffff", magenta: "ff00ff"
};

export function rgbHex(color:ReturnType<typeof baseTint>) {
  return "#"+[color.red,color.green,color.blue].map(n=>Math.round(255*n).toString(16).padStart(2,"0")).join("");
}
