import { memo } from 'react';
import type { EditorObject } from '../../../model/types';
import {
  ImageView,
  InkView,
  LinkView,
  MarkupView,
  NoteView,
  RedactView,
  ShapeView,
  SignatureView,
  StampView,
  WhiteoutView,
} from './ObjectViews';
import { TextEditView } from '../../content/TextEditView';

export * from './ObjectViews';
export { TextView } from './TextView';

/** SVG renderer for one object. Text objects render in the HTML layer instead (see TextView). */
export const SvgObject = memo(function SvgObject({ o, interactive }: { o: EditorObject; interactive: boolean }) {
  switch (o.type) {
    case 'ink':
      return <InkView o={o} interactive={interactive} />;
    case 'shape':
      return <ShapeView o={o} interactive={interactive} />;
    case 'image':
      return <ImageView o={o} interactive={interactive} />;
    case 'signature':
      return <SignatureView o={o} interactive={interactive} />;
    case 'stamp':
      return <StampView o={o} interactive={interactive} />;
    case 'note':
      return <NoteView o={o} interactive={interactive} />;
    case 'markup':
      return <MarkupView o={o} interactive={interactive} />;
    case 'whiteout':
      return <WhiteoutView o={o} interactive={interactive} />;
    case 'redact':
      return <RedactView o={o} interactive={interactive} />;
    case 'link':
      return <LinkView o={o} interactive={interactive} />;
    case 'textEdit':
      return <TextEditView o={o} interactive={interactive} />;
    case 'text':
      return null;
  }
});
