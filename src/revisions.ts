import type { Project, Revision } from './types';

/** Next revision mark after `last`: "A" → "B", "Z" → "AA", "01" → "02", "1" → "2", none → "A". */
export function nextRevMark(last: string | undefined): string {
  const s = (last ?? '').trim();
  if (!s) return 'A';
  const num = /^(.*?)(\d+)$/.exec(s);
  if (num) {
    const n = String(Number(num[2]) + 1).padStart(num[2].length, '0');
    return num[1] + n;
  }
  const letters = /^(.*?)([A-Za-z]+)$/.exec(s);
  if (letters) {
    const upper = letters[2] === letters[2].toUpperCase();
    const chars = letters[2].toUpperCase().split('');
    let i = chars.length - 1;
    while (i >= 0 && chars[i] === 'Z') {
      chars[i] = 'A';
      i -= 1;
    }
    if (i < 0) chars.unshift('A');
    else chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
    const out = chars.join('');
    return letters[1] + (upper ? out : out.toLowerCase());
  }
  return `${s}.1`;
}

/**
 * Project with a new revision list: the newest revision (the last one) fills the
 * {REVISION} and {REVISION_DATE} fields of the title block.
 */
export function withRevisions(project: Project, revisions: Revision[]): Pick<Project, 'revisions' | 'titleInfo'> {
  const info = { ...project.titleInfo };
  const last = revisions[revisions.length - 1];
  if (last) {
    info.REVISION = last.rev;
    info.REVISION_DATE = last.date;
  } else if (project.revisions?.length) {
    // The list was emptied: the fields it was filling are cleared too.
    delete info.REVISION;
    delete info.REVISION_DATE;
  }
  return { revisions, titleInfo: info };
}
