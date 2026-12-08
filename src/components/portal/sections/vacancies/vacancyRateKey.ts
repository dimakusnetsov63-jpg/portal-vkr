/** Match explicit project aliases only; do not merge distinct shift/rotation projects. */
export function projectRateKey(title: string): string {
  const key = title.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
  const aliases: Record<string,string> = {
    "бургер кинг": "бургер кинг россия",
    "кранчи дрим": "донатскофе",
    "донатс кофе": "донатскофе",
    "газпромнефть": "газпром",
    "сборщик_самокат_": "самокат",
  };
  return aliases[key] ?? key;
}
