import { NextResponse } from 'next/server';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function jsonError(error: unknown) {
  const status = errorStatus(error);
  const message =
    error instanceof Error ? error.message : 'Unexpected server error.';
  return NextResponse.json({ error: message }, { status });
}

function errorStatus(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }

  return 500;
}
