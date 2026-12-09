/**
 * Shared types for the forms feature. Geometry is in model space (PDF points, page-local,
 * y-down, origin = top-left of the unrotated view box) unless stated otherwise.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---- AcroForm (real fillable fields) ---------------------------------------------------

export type FormFieldType =
  | 'text'
  | 'multiline'
  | 'checkbox'
  | 'radio'
  | 'dropdown'
  | 'listbox'
  | 'signature'
  | 'button';

export interface FormOption {
  /** Export value (what is stored in the field). */
  value: string;
  /** Display text. */
  label: string;
}

export interface FormWidget {
  rect: Rect;
  /** Radio: the button's own export value. Checkbox: the "on" value. */
  exportValue?: string;
}

export interface FormFieldInfo {
  /** Fully qualified field name (the key used in `DocState.formValues`). */
  name: string;
  type: FormFieldType;
  pageIndex: number;
  /** Bounding rect of all widgets of this field on `pageIndex` (equals `widgets[0].rect` for single widgets). */
  rect: Rect;
  widgets: FormWidget[];
  /** string for text/dropdown/radio, boolean for checkbox, string[] for list boxes. */
  value: string | boolean | string[];
  options: FormOption[];
  /** Checkbox "on" value (usually "Yes"). Radio: use `options`. */
  exportValue?: string;
  maxLen?: number;
  comb: boolean;
  readOnly: boolean;
  required: boolean;
  /** Points; 0 = auto. */
  fontSize: number;
  align: 'left' | 'center' | 'right';
  /** Combo box that also accepts free text. */
  editable?: boolean;
  /** List box allowing multiple selection. */
  multiSelect?: boolean;
}

// ---- Smart detection on flat forms -------------------------------------------------------

export type FieldKind =
  | 'name'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'address'
  | 'city'
  | 'state'
  | 'zip'
  | 'country'
  | 'company'
  | 'jobTitle'
  | 'date'
  | 'dob'
  | 'signature'
  | 'initials'
  | 'generic';

export type TargetShape = 'underline' | 'box' | 'comb' | 'checkbox' | 'cell';

export interface FieldTarget {
  id: string;
  pageIndex: number;
  /** Area a text object should fill. For underlines: a strip sitting on the line. */
  rect: Rect;
  shape: TargetShape;
  kind: FieldKind;
  /** Nearest label text ("" when none was found). */
  label: string;
  /** Number of cells for comb targets. */
  comb?: number;
  /** Model-space y of the text baseline. */
  baselineY: number;
  suggestedFontSize: number;
}

// ---- Creating new fields -----------------------------------------------------------------

export type NewFieldType = 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'signature';

/** A form field the user created in the editor; turned into a real AcroForm field on export. */
export interface FormFieldSpec {
  name: string;
  type: NewFieldType;
  /** Page index in the OUTPUT document. */
  pageIndex: number;
  rect: Rect;
  /** Dropdown options, or (radio) unused; radio buttons use `exportValue`. */
  options?: string[];
  /** Radio button / checkbox export value. */
  exportValue?: string;
  value?: string | boolean;
  fontSize?: number;
  /** Text only: number of comb cells (sets maxLength and combing). */
  comb?: number;
  maxLen?: number;
  align?: 'left' | 'center' | 'right';
  readOnly?: boolean;
  required?: boolean;
  /** Draw a thin border (default false). */
  border?: boolean;
}
