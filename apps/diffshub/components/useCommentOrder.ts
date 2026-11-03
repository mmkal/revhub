'use client';

import { useSyncExternalStore } from 'react';

import type { CommentOrder } from '@/lib/orderCommentSections';

// The comments list's sort order, remembered across diffs in localStorage.
// Defaults to 'time' (the order comments were written).
const STORAGE_KEY = 'diffshub:comment-order';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CommentOrder {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'file' ? 'file' : 'time';
  } catch {
    return 'time';
  }
}

function getServerSnapshot(): CommentOrder {
  return 'time';
}

export function setCommentOrder(order: CommentOrder) {
  try {
    window.localStorage.setItem(STORAGE_KEY, order);
  } catch (error) {
    console.warn('Failed to save the comment order', error);
  }
  for (const listener of listeners) {
    listener();
  }
}

export function useCommentOrder(): CommentOrder {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
