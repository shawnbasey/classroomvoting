# ClassPulse Classroom Voting (`classroomvoting`)

Real-time interactive classroom voting and 2D spatial clustering application built with ES modules and hardened Supabase Postgres RPCs.

## Features
- **Student Mobile View (`src/student/`)**: Room code entry (with `?room=CODE` deep-linking), 18-character display name + 24-emoji avatar picker, interactive 2D touch/drag grid (`-100..100`), lettered MCQ voting, live reveal summary, and enforced removal (`kicked`) state.
- **Instructor Host View (`src/host/`)**: PIN-protected room creation and resume (`deriveHostToken` + `session_secrets`), live `d3-force` SVG stage (`LOBBY`, `VOTING`, `REVEAL` with `Current Q (X/Y)` and `Evolving Segments` similarity springs), MCQ live tally cards, bulk CSV question import (`<= 200` rows / `<= 64 KB`), roster management, and formula-injection-safe Attendance CSV export.
- **Hardened Supabase Schema (`supabase/supabase_setup.sql`)**: RLS enabled on all tables, private `session_secrets` table with no client policies, `SELECT`-only public policies for Realtime, and `SECURITY DEFINER` RPCs for all mutations.

## Standalone Usage
1. Run `supabase/supabase_setup.sql` in your Supabase SQL Editor.
2. Copy `standalone/config.example.js` to `standalone/config.js` and add your Supabase URL and anon key.
3. Serve the repository over HTTP (for example `npx serve .`) and open `/standalone/host.html` (instructor) and `/standalone/index.html` (students).

## Tests
```bash
npm test
```
