export interface Found {
  text: string;
  line: number;
}
export function scan(
  file: string,
  source?: string,
): { keys: Found[]; bare: Found[]; dynamic: Found[]; suspect: Found[] };
export function marks(text: string): string[];
