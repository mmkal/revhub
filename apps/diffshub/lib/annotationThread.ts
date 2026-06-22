import type { DiffLineAnnotation } from '@pierre/diffs';

export type AnnotationThreadPosition = 'single' | 'first' | 'middle' | 'last';

export interface AnnotationThreadState {
  hasDraft: boolean;
  isLast: boolean;
  position: AnnotationThreadPosition;
}

export function getAnnotationThreadState<T extends { kind: string }>(
  annotation: DiffLineAnnotation<T>,
  annotations: readonly DiffLineAnnotation<T>[] | undefined
): AnnotationThreadState {
  const thread = (annotations || []).filter(
    (candidate) =>
      candidate.side === annotation.side &&
      candidate.lineNumber === annotation.lineNumber
  );
  const index = thread.findIndex((candidate) => candidate === annotation);
  const hasDraft = thread.some((candidate) => candidate.metadata.kind === 'draft');

  if (thread.length <= 1 || index === -1) {
    return { hasDraft, isLast: true, position: 'single' };
  }

  const isLast = index === thread.length - 1;
  if (index === 0) {
    return { hasDraft, isLast, position: 'first' };
  }
  return {
    hasDraft,
    isLast,
    position: isLast ? 'last' : 'middle',
  };
}

export function annotationThreadClassName(
  position: AnnotationThreadPosition
): string {
  if (position === 'single') {
    return 'm-2 rounded-md';
  }
  if (position === 'first') {
    return 'mx-2 mt-2 mb-0 rounded-t-md rounded-b-none border-b-0';
  }
  if (position === 'middle') {
    return 'mx-2 my-0 rounded-none border-b-0';
  }
  return 'mx-2 mt-0 mb-2 rounded-t-none rounded-b-md';
}
