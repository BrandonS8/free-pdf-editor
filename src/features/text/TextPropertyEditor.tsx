import type { PropertyEditorProps } from '../overlay/propertyRegistry';
import { TextControls } from './TextControls';

/** Properties-panel section for selected text objects (same controls as the format bar). */
export function TextPropertyEditor(_props: PropertyEditorProps) {
  return <TextControls vertical />;
}
