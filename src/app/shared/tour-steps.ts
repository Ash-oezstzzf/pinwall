import { LIMITS } from '../core/board-model';
import { TourStep } from './tour.service';

/** The home page tour. The last step can carry on into a sample board. */
export function homeTour(tourSampleBoard: () => void): TourStep[] {
  return [
    {
      title: 'Welcome to Pinwall',
      body: 'A shared wall of sticky notes for retros, kanban and brainstorms. Everyone with the link edits it live, there are no accounts, and it keeps working offline. This tour takes about a minute.',
    },
    {
      target: 'board-name',
      title: 'Name your board',
      body: 'Give it a name people will recognise, like "Sprint 14 retro". You can rename it later on the board.',
    },
    {
      target: 'templates',
      title: 'Pick a starting layout',
      body: 'Each template sets up the columns for you. Retrospective, Kanban and Brainstorm are ready to use, and you can rename, move, add or delete columns later.',
    },
    {
      target: 'create',
      title: 'Create a board, or try the sample',
      body: 'Create board makes a new, empty board saved in this browser. Open a sample retro makes one with a few notes so you can try things out first.',
    },
    {
      target: 'your-boards',
      title: 'Your boards',
      body: 'Every board you create or open from a link is listed here, on this device only. Removing one deletes it from this device; anyone else who has it keeps their copy.',
    },
    {
      target: 'profile',
      title: 'This is you',
      body: 'Pinwall gives you a random name and colour. Others see them on your notes and next to the board while you are on it. Click here to change them.',
    },
    {
      target: 'theme',
      title: 'Light or dark',
      body: 'Switch the theme here. Pinwall starts with your system setting and remembers your choice.',
    },
    {
      target: 'help',
      title: 'Help is always here',
      body: 'Open this tour again from the ? button at any time. On a board, it explains notes, voting, sharing and the AI assistant.',
      action: { label: 'Tour a sample board', run: tourSampleBoard },
    },
  ];
}

/** The board tour. Steps for parts the board doesn't show (no notes yet) are skipped. */
export const BOARD_TOUR: readonly TourStep[] = [
  {
    title: 'This is your board',
    body: 'Notes sit in columns. Every change is saved in this browser straight away and reaches everyone else who has the board open.',
  },
  {
    target: 'title',
    title: 'Board name',
    body: 'Click the name to rename the board. Everyone sees the new name.',
  },
  {
    target: 'status',
    title: 'Sync and people',
    body: 'The chip shows whether the board is syncing with others ("Live") or kept in this browser only. The round badges are the people here now; yours is first.',
  },
  {
    target: 'composer',
    title: 'Add a note',
    body: 'Type in the dashed box and press Enter. Shift+Enter starts a new line. Pick a colour with the dots before you add it.',
  },
  {
    target: 'note',
    title: 'Work with notes',
    body: 'Click the text to edit it; others see who is typing.',
    points: [
      'Drag the dotted handle to move it, or use the arrow keys on it.',
      '▲ votes; click again to take your vote back.',
      '⋯ changes the colour, moves or deletes it.',
    ],
  },
  {
    target: 'column-head',
    title: 'Columns',
    body: 'The number counts the notes. Double-click the column name to rename it, or use ⋯ to rename, move or delete the column.',
  },
  {
    target: 'undo',
    title: 'Undo and redo',
    body: "Ctrl+Z undoes your own last change and Ctrl+Shift+Z redoes it. You never undo someone else's edits.",
  },
  {
    target: 'sort',
    title: 'Most votes first',
    body: 'Sorts every column by votes, handy at the end of a retro. Click again to go back to your own order.',
  },
  {
    target: 'export',
    title: 'Download as Markdown',
    body: 'Saves the whole board as a Markdown file, ready for meeting notes, a wiki page or a ticket.',
  },
  {
    target: 'add-column',
    title: 'Add a column',
    body: `Adds a new column at the end. A board holds up to ${LIMITS.columns} columns.`,
  },
  {
    target: 'assistant',
    title: 'AI assistant',
    body: 'Groups similar notes, summarises the board or suggests action items. It runs on a simple demo model in your browser, or on your own open-source model through Ollama.',
    points: ['It only suggests. Nothing changes until you apply it, and Undo takes it back.'],
  },
  {
    target: 'share',
    title: 'Invite your team',
    body: "Copy the link and send it. The part after # is the board's secret key and never reaches a server; browsers then sync with each other directly, encrypted.",
  },
  {
    target: 'help',
    title: "That's the tour",
    body: 'Open it again from the ? button whenever you need it.',
  },
];
