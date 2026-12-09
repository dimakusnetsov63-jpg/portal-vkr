/** Keep the exact stored values for existing equality filters. Normalize only the query. */
export function cityOptionsFrom(values: readonly string[]): string[] {
  return [...new Set(values.filter(value => value.trim() !== ""))].sort((a,b) => a.localeCompare(b,"ru"));
}
const normalize = (s:string) => s.trim().toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ");
export function searchCityOptions(options: readonly string[], query: string): string[] {
  const q = normalize(query);
  if (!q) return [...options];
  const starts: string[] = [], contains: string[] = [];
  for (const option of options) {
    const value = normalize(option);
    if (value.startsWith(q)) starts.push(option);
    else if (value.includes(q)) contains.push(option);
  }
  return [...starts,...contains];
}
