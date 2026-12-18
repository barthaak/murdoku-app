// Where the book's puzzles are. They are the book's content, so they can live in a separate (private) repo next to
// this one; the app works without them too (it then shows a made-up example puzzle). The first that exists wins:
//   1. the folder in the environment variable MURDOKU_PUZZLES
//   2. web/puzzles in this repo (an all-in-one copy)
//   3. the puzzle repo next to this one: ../murdoku-puzzles/puzzles (older names: murdoku-puzzels, murdoku_puzzels)
// A puzzle folder has index.json (the list of puzzles); chapters.json and the puzzles are next to it.
//
// Usage:
//   node scripts/puzzles.mjs              print the folder that is used
//   node scripts/puzzles.mjs --into DIR   put the puzzles in DIR/puzzles (for a build: Android, iOS, web)
import { existsSync, rmSync, cpSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIBLINGS = ['murdoku-puzzles', 'murdoku-puzzels', 'murdoku_puzzels'];

export function findPuzzles(repo = REPO) {
  const env = process.env.MURDOKU_PUZZLES;
  if (env) {
    if (!existsSync(path.join(env, 'index.json'))) throw new Error(`MURDOKU_PUZZLES: geen index.json in ${env}`);
    return path.resolve(env);
  }
  const options = [path.join(repo, 'web', 'puzzles'), ...SIBLINGS.map((n) => path.join(repo, '..', n, 'puzzles'))];
  const found = options.find((dir) => existsSync(path.join(dir, 'index.json')));
  return found ? path.resolve(found) : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = findPuzzles();
  const i = process.argv.indexOf('--into');
  if (i < 0) {
    console.log(dir || '');
  } else {
    const target = path.resolve(process.argv[i + 1] || '', 'puzzles');
    if (!dir) {
      console.log('Puzzels: geen gevonden. De app krijgt alleen de voorbeeldpuzzel (zie scripts/puzzles.mjs).');
    } else if (dir === target) {
      console.log(`Puzzels: ${dir}`);
    } else {
      rmSync(target, { recursive: true, force: true });
      cpSync(dir, target, { recursive: true });
      console.log(`Puzzels: ${dir} -> ${target}`);
    }
  }
}
