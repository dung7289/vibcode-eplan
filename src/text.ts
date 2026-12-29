/** Text typed on several lines ("ĐỎ" / "Dừng") as one line, for lists, names and comparisons. */
export function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** The lines to draw: line ends of any system, blank lines at the end left out. */
export function textLines(text: string): string[] {
  const t = text.replace(/\r\n?/g, '\n').trimEnd();
  return t ? t.split('\n') : [];
}
