/** The parts of a SeaTable export's content.json (format_version 9) that the sync reads. */

export type SeaTableColumnType =
  | "text"
  | "long-text"
  | "number"
  | "date"
  | "checkbox"
  | "single-select"
  | "multiple-select"
  | "url"
  | "image"
  | "formula"
  | "auto-number"
  | (string & {});

export interface SeaTableOption {
  id: string;
  name: string;
  color?: string;
}

export interface SeaTableColumn {
  key: string;
  name: string;
  type: SeaTableColumnType;
  data?: { options?: SeaTableOption[] } & Record<string, unknown>;
}

export interface SeaTableRow {
  _id: string;
  _ctime?: string;
  _mtime?: string;
  [columnKey: string]: unknown;
}

export interface SeaTableView {
  _id: string;
  name: string;
  hidden_columns?: string[];
}

export interface SeaTableTable {
  _id: string;
  name: string;
  columns: SeaTableColumn[];
  rows: SeaTableRow[];
  views?: SeaTableView[];
}

export interface SeaTableContent {
  version?: number;
  format_version?: number;
  description?: { text?: string };
  tables: SeaTableTable[];
}

export interface SeaTableLongText {
  text?: string;
  preview?: string;
}
