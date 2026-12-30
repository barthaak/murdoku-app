// The colours of the things on the board in short form: one colour per kind for the whole puzzle, as the books print
// it. That is how a scan gives them ("objectColors", far fewer words than a colour on every chair); in a stored puzzle
// every object carries its own `color` / `color2`. No DOM.
//   { "armchair": "#c98f7c", "plant": ["#5c9b3a", "#c46a3a"] }    key: the object's icon, else its type

const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v ?? ''));
// things that always look the same (or have a colour of their own already: marked squares, doors and windows)
const FIXED = new Set(['mark', 'door', 'window', 'fire', 'campfire', 'blood', 'gold', 'dynamite']);
const word = (s) => String(s ?? '').trim().toLowerCase();
const kindOf = (o) => word(o.icon) || word(o.type);
const colourable = (o) => !FIXED.has(word(o.type)) && !FIXED.has(kindOf(o));

// A copy of the puzzle with the objects' colours in short form. A kind that comes in several colours is left as it is.
export function foldObjectColors(p) {
  const kinds = new Map();
  for (const o of p.objects || []) {
    if (!colourable(o) || !(isHex(o.color) || isHex(o.color2))) continue;
    const look = JSON.stringify([o.color, o.color2]);
    kinds.set(kindOf(o), new Set([...(kinds.get(kindOf(o)) || []), look]));
  }
  const objectColors = {};
  for (const [kind, looks] of kinds) {
    const [color, color2] = JSON.parse([...looks][0]);
    if (looks.size === 1 && isHex(color)) objectColors[kind] = isHex(color2) ? [color, color2] : color;
  }
  if (!Object.keys(objectColors).length) return p;
  const objects = p.objects.map((o) => {
    if (!colourable(o) || !(kindOf(o) in objectColors)) return o;
    const { color, color2, ...rest } = o;
    void color; void color2;
    return rest;
  });
  return { ...p, objects, objectColors: { ...p.objectColors, ...objectColors } };
}

// The short form written out on the objects (changes the puzzle). An object with a colour of its own keeps it.
export function spreadObjectColors(p) {
  const given = new Map(Object.entries(p.objectColors && typeof p.objectColors === 'object' ? p.objectColors : {}).map(([k, v]) => [word(k), v]));
  delete p.objectColors;
  for (const o of Array.isArray(p.objects) ? p.objects : []) {
    if (!colourable(o) || isHex(o.color)) continue;
    const [color, color2] = [given.get(kindOf(o)) ?? given.get(word(o.type))].flat();
    if (isHex(color)) o.color = color;
    if (isHex(color2)) o.color2 = color2;
  }
  return p;
}
