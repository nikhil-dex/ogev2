import { androidNotes } from '../../../../lib/android-notes.js';

export const GET = request => androidNotes(request, false);
export const PUT = request => androidNotes(request, true);
