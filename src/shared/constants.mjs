/** Shared constants, avatar palette, room alphabet, and question CSV template. */
export const AVATARS = [
  '🦊', '🐼', '🦉', '🐙', '🦄', '🐝',
  '🐢', '🦁', '🐸', '🐧', '🦋', '🐳',
  '🦖', '🦔', '🦩', '🐨', '🐯', '🦝',
  '🦜', '🐬', '🦥', '🦦', '🦚', '🐉'
];

export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_RE = /^[A-Z2-9]{4,8}$/;

export const DEFAULT_2D_LABELS = {
  xMin: 'Strongly Disagree',
  xMax: 'Strongly Agree',
  yMin: 'Low Impact',
  yMax: 'High Impact'
};

export const CSV_HEADERS = [
  'mode', 'prompt', 'x_min', 'x_max', 'y_min', 'y_max', 'options'
];

export const CSV_TEMPLATE = [
  'mode,prompt,x_min,x_max,y_min,y_max,options',
  '2d,"How confident are you with AI-assisted coding vs traditional debugging?",Skeptical,Confident,Low Daily Use,High Daily Use,',
  'mcq,"Which factor matters most when choosing a software architecture?",,,,,Maintainability|Performance|Time to Market|Team Familiarity'
].join('\n');
