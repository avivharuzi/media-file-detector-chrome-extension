export interface MediaFile {
  type: 'image' | 'video';
  src: string;
  width?: number;
  height?: number;
  /** Seen earlier on this page, but not found in the current scan. */
  captured?: boolean;
}
