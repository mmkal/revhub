import { type NextRequest, NextResponse } from 'next/server';

import { jsonError } from '@/lib/server/errors';
import { readGitHubSession } from '@/lib/server/session';

export async function GET(request: NextRequest) {
  try {
    const session = await readGitHubSession(request);
    return NextResponse.json({ user: session?.user || null });
  } catch (error) {
    return jsonError(error);
  }
}
