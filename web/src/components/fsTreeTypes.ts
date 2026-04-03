export interface TreeNode {
  name: string;
  relPath: string;
  kind: 'directory' | 'file';
  size: number;
  mtime: string;
  children?: TreeNode[];
  expanded?: boolean;
  loaded?: boolean;
}
